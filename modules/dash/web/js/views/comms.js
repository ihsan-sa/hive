// Comms (Chat, in the app): conversations on the left, one conversation on the right, the composer under it.
// #comms              in the app: home — start something, and what needs you. On the developer route: everything.
// #comms/~new         the same home, open on a phone (where the list and a conversation take turns)
// #comms/~all         every message · #comms/<thread> · #comms/@name by or to one name · #comms/@a+b between two names
//
// The thread list and the message list are data-own: morph leaves them alone and sync() below writes them, once the
// render has been mounted. A poll with nothing new touches nothing in them; a new post is appended, not redrawn, before
// the messages still on their way (.cm-out), which sync() keeps apart.
import { lookA, laPinned, laPin, laView, sideTop, sideFoot, laPhone, laDrawer, laDrawerOpen } from "../ui/looka.js";
import { h, morph, tr, morphInto, lit, titled } from "../core/dom.js";
import { sideOn } from "../ui/chatlook.js";
import { S, SYS, can, OUTSIDE, post as apiPost, poll, jget, emit, heldStill, streamDrafts, allPosts, olderMissing, postsMissing, mayKeep } from "../core/store.js";
import { lastHome, keepHome } from "../core/lasthome.js";
import { simpleOn, plainName, hiveName } from "../core/simple.js";
import { loadNeedsYou, needsKnown, needsN, needsSplit, needsKinds, needsHref, waitsOn, waitOf, headWait, waitingOn, waitingNow, waitingOlder, queueOn, whatWaits, soonestDay, rowWords, waitHref, opensIn, askedAt, standsIn, putAwayIn, rowForLine } from "../core/needs.js";
import { workBar, workBarHeld } from "../ui/workbar.js";
import { loadFoci, fociFailed, fociOld, fociAt, fociUnread, fociOrder, agedThreads, focusOf, focusById, activeThreads, threadsOf, askedOf, yoursN, needAt, agentsOf, stateOf, pills, plainPills, needSource, isCode, scrub, railSay, railTitle, threadLine, focusName, MISC, activityOf, shareOf, fractionWords, pct, usd, needsOf, moveFocus, foci, workingIn, leadOf, cardSince, newSince, hiddenAsks, markSeen as lookAt, seenLeave } from "../core/foci.js";
import { newIn } from "./focus.js";
import { tracksOn, projectBlocks, personTimes } from "../ui/tracks.js";
import { homeDaysSec } from "../ui/homedays.js";
import { machineLine, SIDE_THREAD, SPAWN_WORDS, agentCard, modelName, liveHelpersBy, agentLabel, capFirst, ownStep, plainStep, inConversation, labelCodes, keepNames, chatText, inkSaid, agentState, summing, agentStatus, btwParent, threadParent, threadChildren, isAgent, agentish, tierOf, threadTitle, shortName, threadState, threadStand, jobsFor, heldForYou, carryOn, threadPeople, isSystemThread, SHOW, postKind, threadKinds, closingPosts, displayText, postSource, inUse, limitStop, retryWords, fresh7, asksQuestion, fileInfo, stepAnswered, askShort, dueDay, plainFact } from "../core/model.js";
import { ago, dayName, stamp, clock, dur, short, mdPlain, fenceWords, bareLinks, now, plural, DAY, MIN, HOUR, money, weekday, monthDay } from "../core/format.js";
import { href, threadHref, postHref, chatAddress, go, parse } from "../core/router.js";
import { loadOrdersWait, ordersWait } from "../ui/orderwait.js";
import { yoursSearch, yoursText, personLastAt } from "../core/yours.js";
import { fillThread, threadFilling, fillIds, inRest, wordsBusy, wordsBad, wordsAgain, textVer } from "../core/oldtext.js";
import { tier, status } from "../core/status.js";
import { askTier, askStop, stopNow, stopButton } from "../actions.js";
import { seen, unreadIn, markRead, onInbox, IB } from "../core/inbox.js";
import { newAnswer, sawChat } from "../core/answers.js";
import { MN, onMail } from "../core/mailnew.js";
import { heldRoom } from "../core/room.js";
import { confirm as askDialog } from "../ui/dialog.js";
import { bar as skBar, button, empty, icon, input, list, openFold, scrim, seg, skeleton, statusDot, statusWord } from "../ui/kit.js";
import { agentRef, avatars, copyButton, threadRef } from "../ui/refs.js";
import { message, isAppNote, messageHead, messageReceipt, messageFiles, localMessage, draftMessage, keepWhole, markWords, pollDelivered, marksSig, approvalLine, onJump, helperFolds, helperResults, chatPages, pageEdit, cutRan, wordAct, shownAs } from "../ui/message.js";
import { runsOn } from "../ui/helpers.js";
import { chatView } from "../rich/artifact.js";
import { openSideChat, openSideList, resolved as resolvedChat, sideChats, sync as scSync } from "../ui/sidechat.js";
import { cvSync } from "../ui/cvmsg.js";
import { sync as inkSync, inkHand, inkDown, inkLetGo } from "../ink/over.js";
import { penButton, penStrip, inkEyeButton } from "../ink/toolbar.js";
import { TOOL as INK, writePage as inkPage } from "../ink/store.js";
import { openQuick, quickOpen, closeQuick, quickPanel, laterButtons, moveTo, moveErr, decideBar, picksToo, popup } from "../ui/quick.js";
import { pickBar, onPick, shownByAsk } from "../ui/pick.js";
import { chatAsks, askCard, cardHas, hushPicks } from "../ui/askcard.js";
import { docked, dock, dockSig, openItems, isDown } from "../ui/dock.js";
import { when } from "../ui/when.js";
import { loadTiers, focusTierChip, threadTierChip, pauseOf, askPause, pausedStrip, pausedWords, tiersUnread } from "../ui/worktiers.js";
import { downloadMarkdown, printScript } from "../ui/export.js";
import { remember as keepForOffline } from "../core/offline.js";
import { shareDialog } from "../ui/share.js";
import { pinned, important, faded, meta as tmeta, archived, setMeta, renameDialog, openCard, openFor, markSeen, threadCrumb, titleExtras } from "../ui/threadmeta.js";
import { callFor, hangUp } from "../ui/phone.js";
import { brought } from "../ui/brought.js";
import { firstJobs, closeLine } from "../ui/firstjobs.js";
import { hiveStopped, TOPX } from "../ui/shell.js";
import { openApproval, forCard, cardWhy, pollCard } from "../ui/rootword.js";
import { pendingCount, openApprovals } from "../ui/approvals.js";   // Approvals here (120114136f34)
import { runMeta } from "../ui/runmeta.js";
import { currentPlan, planAt } from "../rich/plan_parse.js";
import { stageWords } from "../rich/plan.js";
import { composer, interruptButton, cancelReply, replyTo, yesNoFor, say, outFor, outSig, actions as outActions, dropZone, recipient, hasDraft, quoteRef, prefill, boxAgent } from "../ui/composer.js";
import { boxOrigin } from "../ui/rootbox.js";
const sideChat = () => document.querySelector("aside.pv")?.dataset.chat;   // the conversation open in the side panel (ui/preview.js), if any

/** What a search, an empty chat or an empty list says while the older messages didn't load (core/store.js postsMissing). */
export const PART = "Nothing in the messages that loaded. The older ones are missing.";
const STEP = 500, FIRST = 250, NEAR = 60, GROUP = 10 * MIN;
const NONE = [];
const app = () => S.app.app;
// What a list row says of a conversation's last message.
const rowSays = p => { const ink = inkSaid(p); return ink != null ? mdPlain(ink) : yoursText(p); };

// What the person chose. C.next: the message search a thread opened from the search box starts with.
// The conversation list's width: drag its edge, or use the arrow keys on it. Kept on this device.
const SIDE_MIN = 220, SIDE_MAX = 640, CHAT_MIN = 480;
let sideW = (() => { try { return Math.min(SIDE_MAX, Math.max(SIDE_MIN, +localStorage.getItem("cm.side") || 280)); } catch (e) { return 280; } })();
try { document.documentElement.style.setProperty("--rail-now", sideW + "px"); } catch (e) {}   // the New cell in Chat's bar follows the stored rail width (Nov 9 handoff §A.3)
// The list never takes the conversation's room: a width saved in a wide window waits for the window to grow again (the same limit is in .cm's columns, components.css).
const sideRoom = box => Math.max(SIDE_MIN, box.clientWidth - CHAT_MIN), sideNow = box => Math.min(sideW, sideRoom(box));
const setSide = (box, w) => { sideW = Math.round(Math.min(SIDE_MAX, sideRoom(box), Math.max(SIDE_MIN, w))); box.style.setProperty("--cm-w", sideW + "px"); railNow(); try { localStorage.setItem("cm.side", sideW); } catch (e) {} };
// A conversation head narrower than 600 px (a list pane dragged wide in a 1100 window) drops the crumb and says "All" for "Show every message",
// so the title keeps its room (round 16: it was cut to one letter). #main is the CSS container, so a container query can't see the column;
// a container on the head would pull in every phone rule written for #main. The render carries the mark, since morph() drops attributes it didn't set.
let headTight = false, headSeen = null;
// Look A floats the head over the messages, which run up under it (k3342, as in the Claude app): --cm-head-h pads their top and flash() clears it.
let headH = 0;
const headOver = () => lookA() && !(INK.pen && can("post")) ? headH : 0;   // with the pen on, its strip stands between the two
const headRO = typeof ResizeObserver === "function" ? new ResizeObserver(es => { for (const e of es) { headTight = e.contentRect.width < 600; e.target.toggleAttribute("data-tight", headTight); headH = e.target.offsetHeight; document.documentElement.style.setProperty("--cm-head-h", headH + "px"); } }) : null;
const watchHead = () => { const n = document.querySelector(".cm-head"); if (headRO && n && n !== headSeen) { if (headSeen) headRO.unobserve(headSeen); headRO.observe(headSeen = n); } };
// Hide the whole list so the conversation and the side panel get the full width (the person, 111412344c7d). Kept on this device; desktop only
// (the phone's list is its own page). Ctrl+\ or the head's first button toggles it; the New cell in the bar then drops its rail width.
let sideHid = (() => { try { return localStorage.getItem("cm.sidehid") === "1"; } catch (e) { return false; } })();
const railNow = () => document.documentElement.style.setProperty("--rail-now", sideHid ? "auto" : sideW + "px");
railNow();
function toggleSide() {
  if (lookA() && laPhone()) {   // the phone: the drawer (looka.js). It opens on the whole list: the last search's word was still there and hid the chats (everyday E525)
    if (!laDrawerOpen()) { clearTimeout(C.tqT); C.tq = C.tqBox = ""; }
    laDrawer(!laDrawerOpen()); return; }
  if (lookA()) { laPin(); L.ctx && L.ctx.update();
    // keep focus on the button that now stands for the sidebar; leaving it inside a hidden sidebar would hold the sidebar out
    requestAnimationFrame(() => { if (!laPinned()) document.activeElement?.blur?.(); document.querySelector(laPinned() ? ".la-pinb" : ".la-peekb")?.focus({ preventScroll: true }); }); return; } sideHid = !sideHid; try { localStorage.setItem("cm.sidehid", sideHid ? "1" : "0"); } catch (e) {} railNow(); L.ctx && L.ctx.update(); }
if (typeof document !== "undefined") document.addEventListener("keydown", e => {
  if (e.key !== "\\" || !(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || !document.querySelector(".cm .cm-side")) return;
  e.preventDefault(); toggleSide();
});
const sideBtn = (cls = "") => { if (lookA() && laPhone()) { const open = laDrawerOpen(), shut = cls === " la-pinb";   // the phone: ≡ opens the drawer, the drawer's own button closes it
    return h("button", { type: "button", class: "btn cm-sidebtn" + cls, "data-kind": "icon", "data-key": "sidebtn" + cls, "aria-expanded": String(open), "aria-label": shut ? "Close the menu" : "Menu", title: shut ? "Close the menu" : "Menu", onclick: toggleSide }, icon(shut ? "close" : "menu")); }
  const hid = lookA() ? !laPinned() : sideHid;
  return h("button", { type: "button", class: "btn cm-sidebtn" + cls, "data-kind": "icon", "data-key": "sidebtn" + cls, "aria-pressed": String(!hid), "aria-label": hid ? (lookA() ? "Keep the sidebar open" : "Show the conversation list") : (lookA() ? "Hide the sidebar" : "Hide the conversation list"),
  title: lookA() ? (hid ? "Keep the sidebar open (Ctrl+\\). It also opens when the pointer reaches the left edge." : "Hide the sidebar (Ctrl+\\)") : (hid ? "Show" : "Hide") + " the conversation list (Ctrl+\\)", onclick: toggleSide }, icon("sidebar")); };
// Hide the whole top area (the app bar with Chat's pages, and the conversation's header and status line) so the page gets the height
// (the person, 112720497dfd). A small button at the top corner brings it back. Kept on this device; it holds only while a conversation is open.
let topHid = (() => { try { return localStorage.getItem("cm.tophid") === "1"; } catch (e) { return false; } })();
function toggleTop() { topHid = !topHid; try { localStorage.setItem("cm.tophid", topHid ? "1" : "0"); } catch (e) {} C.menu = C.more = null; L.ctx && L.ctx.update();
  requestAnimationFrame(() => document.querySelector(topHid ? ".cm-topshow" : ".cm-tophide")?.focus({ preventScroll: true })); }
const topBtn = () => h("button", { type: "button", class: "btn cm-tophide", "data-kind": "icon", "data-key": "tophide", "aria-label": "Hide the top area", "aria-expanded": topHid ? "false" : "true", title: "Hide the top area: the bar, this header and the status line", onclick: toggleTop }, icon("chevron-up"));
const topShow = () => h("button", { type: "button", class: "btn cm-topshow", "data-kind": "icon", "data-key": "topshow", "aria-label": "Show the top area", "aria-expanded": "false", title: "Show the top area", onclick: toggleTop }, icon("chevron-down"));
const grip = () => h("div", { class: "cm-grip", role: "separator", "aria-orientation": "vertical", "aria-label": "Resize the conversation list", tabindex: "0", "data-key": "grip", title: "Drag to resize, or click to widen a step (from the widest it goes back to the narrowest); double-click resets",
  // A click that doesn't move is the one-press way (WCAG 2.5.7): a step wider, and from the widest back to the narrowest.
  onpointerdown: e => { e.preventDefault(); const g = e.target.closest(".cm-grip"), box = g.closest(".cm"), x0 = e.clientX, w0 = sideNow(box); g.setPointerCapture(e.pointerId); g.dataset.on = "1";
    g.onpointermove = m => { if (Math.abs(m.clientX - x0) >= 4) setSide(box, w0 + m.clientX - x0); };
    g.onpointercancel = () => { delete g.dataset.on; g.onpointermove = g.onpointerup = g.onpointercancel = null; };
    g.onpointerup = u => { g.onpointercancel(); if (Math.abs(u.clientX - x0) < 4) setSide(box, w0 >= Math.min(SIDE_MAX, sideRoom(box)) - 4 ? SIDE_MIN : w0 + 80); }; },
  ondblclick: e => setSide(e.target.closest(".cm"), 280),
  onkeydown: e => { const d = e.key === "ArrowLeft" ? -24 : e.key === "ArrowRight" ? 24 : 0; if (d) { e.preventDefault(); const box = e.target.closest(".cm"); setSide(box, sideNow(box) + d); } } });
// The side list's two views (the person, 11071518 2bab): "focus" (the default) puts each conversation under its focus, in the order of the
// home cards, Other last, helpers folded under the one they came from; "recent" is every conversation in one flat list,
// newest activity first, helpers included. hideFaded leaves out the ones marked Likely not needed. Both kept in this browser.
const VIEW_KEY = "hive.comms.view", HIDE_KEY = "hive.comms.hidefaded";
const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this page only */ } };
const C = { laN: null, laP: null, view: (() => { try { const v = localStorage.getItem(VIEW_KEY); return v === "recent" ? v : "focus"; } catch (e) { return "focus"; } })(),
  hideFaded: (() => { try { return localStorage.getItem(HIDE_KEY) !== "0"; } catch (e) { return true; } })(),   // on unless the person turned it off (2026-11-08)
  err: "", pdf: "", imp: false, full: /[?&]lafull=1(&|$)/.test(location.search), conv: undefined, q: "", show: null, commsNew: true, limit: FIRST, tq: "", scope: "recent", next: null, menu: null, more: null, find: false, strip: false };
/** A change to a conversation (pin, star, archive) is shown at once; when the server refuses it the list goes back, and this says why for a few seconds. */
// a failed action's line, in the reader's words: h() only swaps whole strings, so the lead and the reason are swapped one by one
const oops = (lead, e) => tr(lead) + " " + tr(String((e && e.message) || e || "the server didn't answer")) + ".";
// An export holds every message in full, or says why it didn't start.
const allText = (th, ctx, go) => fillThread(th).then(ok => { if (ok) go(); else { C.pdf = ""; C.err = "Older messages didn't load."; ctx.update(); } });
const errLine = ctx => C.err ? h("p", { class: "fmsg cm-err", "data-tone": "bad", role: "alert", "data-key": "err" }, C.err, " ", button("Close", () => { C.err = ""; ctx.update(); }, { size: "s", kind: "quiet" })) : null;
// Export as PDF ends in the browser's own print window. Some browsers never open one, so the page says what to do and offers a file.
const pdfLine = (th, ctx) => { const shut = () => { C.pdf = ""; ctx.update(); };
  return th && C.pdf === th && !C.err ? h("p", { class: "fmsg cm-err", role: "status", "data-key": "pdf" }, h("span", null, "Save it as a PDF from the print window. No window?"), button("Download as text", () => { shut(); allText(th, L.ctx, () => downloadMarkdown(th)); }, { size: "s" }), button("Close", shut, { size: "s", kind: "quiet" })) : null; };
// Where it shows: over the chat when one is open, where it is seen (a phone and a narrow window show the chat alone, and look A's list slides away), else under the list.
const errOver = c => lookA() || !!c.thread;
const tryMeta = (th, patch, ctx) => setMeta(th, patch).catch(e => { C.err = oops("Couldn't save that:", e); ctx.update(); });   // the error stays until its Close: no clock (WCAG 2.2.1)
// What the message list holds. matched grows as posts arrive; pend is what sync() still has to append.
const L = { key: null, src: null, seen: 0, matched: [], pend: [], evs: new Set(), rebuild: true, keep: false, shown: 0, day: "", prev: null, names: new Set(), opts: null,
  box: null, out: null, jump: null, unseen: 0, outSig: "", ro: null, stuck: true, heads: "", near: new Set(), io: null, tl: null, tlSig: "", tlConv: null, saved: null, ctx: null, jumpTo: null, marked: "", early: [], fold: new Set(), back: null, backTo: null };
let qTimer = 0;
onInbox(() => L.ctx && L.ctx.update());
onMail(() => L.ctx && L.ctx.update());
// Sending clears a search, so what was just sent shows (the person, 11040214d468).
if (typeof window !== "undefined") window.addEventListener("ink:tool", () => { if (L.inkPen !== INK.pen) { L.inkPen = INK.pen; L.ctx && L.ctx.update(); } });   // the pen-on strip
if (typeof window !== "undefined") window.addEventListener("cp:sent", () => { L.back = null; if (C.q.trim() || C.find) { C.q = ""; C.find = false; L.ctx && L.ctx.update(); } });

/** What the address says to show. */
function conversation(arg) {
  if (!arg) return app() ? { arg: null, home: true } : { arg: null, all: true };
  if (arg === "~new") return { arg, home: true, open: true };
  if (arg === "~all") return { arg, all: true };
  if (arg === "~list") return { arg, home: true, list: true };
  if (arg === "~archived") return { arg, home: true, archived: true };   // the archived conversations, each with Bring back   // R14: on a phone, the rail as a page of its own (search, Show, By focus / By recency, + per focus); elsewhere the home
  if (arg[0] !== "@") return { arg, thread: arg };
  const names = arg.slice(1).split("+");
  return names.length === 2 ? { arg, pair: names } : { arg, agent: names[0] };
}

const words = s => s.toLowerCase().split(/\s+/).filter(Boolean);
// The search box shows each key at once; the list searches once typing pauses (the person, k3337: a scan of every message on each key made
// typing lag). Clearing the box, a single word's first letters, and an @question go through at once: nothing to scan, or nothing slow.
const TQ_WAIT = 180;
function typed(v, ctx) {
  C.tqBox = v; clearTimeout(C.tqT);
  const go = () => { C.tq = C.tqBox; ctx.update(); };
  if (!v.trim() || v.trim().startsWith("@")) go(); else C.tqT = setTimeout(go, TQ_WAIT);
}
/** What a search looks through in a post: its text, author and attachment names. */
const hay = p => (p.lc ??= [p.text, p.from, ...(p.files || []).map(f => f.name)].join(" ").toLowerCase());
/** A word of a search found in a post: tag:x matches its tags (tag:focus:site that tag, tag:site that id under any kind, as the board search command does); any other word its hay. */
const hit = (p, w) => (w.startsWith("tag:") && w.length > 4 ? (p.tags || []).some(t => (w.includes(":", 4) ? t.toLowerCase() === w.slice(4) : t.toLowerCase().split(":").slice(1).join(":") === w.slice(4))) : hay(p).includes(w) || inRest(p, w));

// What to show: any of For you, Updates and Agent comms, as a mask of SHOW bits. Kept in this browser. Searching ignores it, so a hidden message can still be found.
// The stored number also carries COMMS_NEW while Agent comms has never been on in this browser (C.commsNew): it once hid the chip (E10); since
// 2026-11-16 the chip is always drawn (showChips) and the mark is only kept so stored choices read the same.
const SHOW_KEY = "hive.comms.kinds", OLD_KEY = "hive.comms.show", OLD = { you: SHOW.you, updates: SHOW.you | SHOW.updates, all: SHOW.ALL }, COMMS_NEW = 8;
function showMask() {
  if (simpleOn()) return SHOW.you | SHOW.updates;   // fixed: there's no Show bar here
  if (C.show === null) {
    try {
      const v = localStorage.getItem(SHOW_KEY); C.show = v !== null ? Number(v) & SHOW.ALL : OLD[localStorage.getItem(OLD_KEY)];
      C.commsNew = v !== null ? !!(Number(v) & COMMS_NEW) : C.show == null;
    } catch (e) { /* no storage: the default, for this page */ }
    if (C.show == null) C.show = app() ? SHOW.you | SHOW.updates : SHOW.ALL;
    if (C.show & SHOW.comms) C.commsNew = false;
  }
  return C.show;
}
function setShow(mask, ctx) {
  C.show = mask; if (mask & SHOW.comms) C.commsNew = false;
  try { localStorage.setItem(SHOW_KEY, mask | (C.commsNew ? COMMS_NEW : 0)); } catch (e) { /* no storage: this page only */ }
  ctx.update();
}
/** What this conversation's messages are cut to. By or to a name you asked for by name, and a search, show everything. */
const maskFor = c => (simpleOn() || ((c.thread || c.all) && !words(C.q).length) ? showMask() : SHOW.ALL);
/** A conversation this person is part of. In simple mode the hive's own (its upkeep, its agents between themselves) stay out of the list. */
const theirs = d => !simpleOn() || d.posts.some(p => p.from === "person");
// counted once per board state: a run's end comes in as a log line, which moves S.ver
const ENDED = { k: null, n: 0 };
const endedRuns = () => { const k = S.ver + ":" + S.sessions.length; if (ENDED.k !== k) { let n = 0; for (const s of S.sessions) if (s.end) n++; ENDED.k = k; ENDED.n = n; } return ENDED.n; };

// a run's closing post: model.js keeps the set per read (a run's end and its last post can reach us in either order); it is shared, so only read it
function matcher(c, mask) {
  const q = words(C.q), last = mask & SHOW.you ? closingPosts() : null;
  return p => {
    if (!(postKind(p) & mask) && !(last && last.has(p.id)) && c.thread !== SIDE_THREAD) return false;   // the sidebar agent's posts are in no list, but its own thread opens from Agents
    if (c.agent && p.from !== c.agent && !p.men.includes(c.agent)) return false;
    if (c.pair && !((p.from === c.pair[0] && p.men.includes(c.pair[1])) || (p.from === c.pair[1] && p.men.includes(c.pair[0])))) return false;
    if (q.length && !q.every(w => hit(p, w) || (!c.thread && (p.th + " " + threadTitle(p.th)).toLowerCase().includes(w)))) return false;
    return true;
  };
}

// Things that happened to the agents in a thread, shown in the conversation in the order they happened: a stop at a usage
// limit, a run that ended in an error. Only trouble: start and end are in each message's head and the strip under the list.
// E203j (the E203i reader: header "started 20s ago", sidebar "11s"): a row's age is when the conversation last moved, and a run starting in it
// is a move, so the rail says the header's clock; both are live spans the one ticker below redraws, so neither stands still while the other counts.
// While a run is on it the row says when that run began, the very clock the header's "started … ago" reads (a post the run makes on the way would
// otherwise put the two seconds apart); with none it is the last post.
const railAt = d => { const r = (S.live ? S.live.agents : []).filter(a => a.thread === d.name && a.since).map(a => a.since * 1e3); return r.length ? Math.min(...r) : d.last || 0; };
const railAge = d => liveAgo(railAt(d), true);
export const liveAgo = (t, bare) => h("span", { "data-ago": String(t), "data-bare": bare ? "" : null }, bare ? ago(t).replace(" ago", "") : ago(t));
setInterval(() => { if (document.hidden) return; for (const e of document.querySelectorAll("[data-ago]")) { const t = ago(Number(e.dataset.ago)), w = e.dataset.bare != null ? t.replace(" ago", "") : t; if (e.textContent !== w) e.textContent = w; } }, 1000);
// E203j: which pointer the person is using, for chat.css (Edit under their message waits for a mouse's hover, stays for a finger). The media
// query alone misses a laptop with a touch screen and a browser that reports no hover; the last pointer used says it.
for (const k of ["pointermove", "pointerdown"]) addEventListener(k, e => { const p = e.pointerType === "mouse" ? "mouse" : e.pointerType ? "touch" : null; if (p && document.documentElement.dataset.pointer !== p) document.documentElement.dataset.pointer = p; }, { passive: true, capture: true });
function threadEvents(th) { return inConversation(th, () => threadEventsHere(th)); }   // E203j: named as the conversation names its agents ("The agent"), not "Seeds' agent"
function threadEventsHere(th) {
  const out = [], posts = (S.threads.get(th) || { posts: NONE }).posts;
  if (!app()) return out;
  // E203j (the E203i reader): "its last message above" only when the run wrote one; a run that failed before writing points at the next step
  const wrote = s => posts.some(p => p.from === s.name && p.t >= s.start - 1e3 && p.t <= s.end + 1e3);
  // While a run is still held, the line over the box says so and when it carries on, so its row here waits until the run has carried on: then the row
  // says what happened and when, with no promise left in it. Another agent's held run, which that line doesn't name, keeps its row.
  const st = threadState(th, seen), held = s => s === S.lastSess[s.name] && (S.limitedNow.has(s.session) || S.diedNow.has(s.session)), said = s => st.key === "limited" && st.who === s.name && held(s);
  for (const s of S.sessions) {
    if (s.thread !== th || !s.end) continue;
    if (s.limited) out.push({ said: said(s), ev: true, key: "ev:" + s.session + ":" + s.start, t: s.end, tone: "limited", text: simpleOn() ? "Your Hive took a break" : `${(w => w[0].toUpperCase() + w.slice(1))(agentLabel(s.name))} stopped at a usage limit`, sub: !held(s) ? "" : (u => (u ? `It carries on by itself after ${stamp(u)}.` : "It carries on by itself once there's room."))(carryOn(S.limitedUntil[s.session], limitStop(), now(), !!S.limitedScope[s.session]).at) });   // when it carries on while it still holds, as the strip says (carryOn, HA-15); an older stop of a session that has carried on since names no new time
    else if (s.retry) out.push({ said: said(s), ev: true, key: "ev:" + s.session + ":" + s.start, t: s.end, tone: "limited", text: simpleOn() ? "Your Hive took a break" : `${(w => w[0].toUpperCase() + w.slice(1))(agentLabel(s.name))} stopped (${retryWords(s.retry)})`, sub: held(s) ? "It carries on by itself." : "" });
    else if (s.exit && s.exit !== 143) out.push({ ev: true, key: "ev:" + s.session + ":" + s.start, t: s.end, tone: "failed", text: simpleOn() ? "Your Hive ran into a problem" : `${(w => w[0].toUpperCase() + w.slice(1))(agentLabel(s.name))} stopped with an error (exit ${s.exit})`, sub: simpleOn() || !wrote(s) ? "Send a message and it tries again." : "Its last message above is where it got to." });
  }
  // A new name is one quiet line at its time, "Renamed to “Email”" (the person, 11301557c3fa): the person's own, and an agent's short ones; a long title an agent gave is no name shown
  const first = posts.length ? posts[0].t : Infinity, rn = (S.threadMeta[th] || {}).renames || [];
  for (const r of rn) if (r && r.title && r.at > first && (r.by === "person" || shortName(r.title))) out.push({ ev: true, rename: true, key: "rn:" + r.at, t: r.at, text: r.title });
  // A chat that changed project says so at its time, beside the rename line (add8f, 1130165305d0); an undone move is no line
  for (const m of (S.foci && S.foci.moves && S.foci.moves.chats && S.foci.moves.chats[th]) || []) if (m && !m.undone && m.to_name && m.at * 1e3 > first)
    out.push({ ev: true, rename: true, key: "mv:" + m.at + ":" + m.to_name, t: m.at * 1e3, text: m.kind === "merge" ? `Moved to the project ${m.to_name} when ${m.from_name} was merged into it` : m.kind === "split" ? `Moved to the project ${m.to_name} when ${m.from_name} was split` : `Moved to the project ${m.to_name}`, plain: true });
  return sameInARow(out, posts);
}

// The same trouble twice with no message between says nothing new: one line stays, the later one, and says how many times (E203i).
export function sameInARow(evs, posts) {
  evs.sort((a, b) => a.t - b.t);
  const out = [];
  for (const e of evs) {
    const prev = out[out.length - 1];
    if (prev && prev.text === e.text && prev.tone === e.tone && !posts.some(p => p.t > prev.t && p.t < e.t)) { const n = (prev.times || 1) + 1; out[out.length - 1] = { ...e, key: prev.key, times: n, sub: e.sub ? `${e.sub} (${n} times in a row)` : `(${n} times in a row)` }; }
    else out.push(e);
  }
  return out;
}

/** A search in a conversation takes the list to its matches; closing it (Escape, Clear search, the button, emptying the box) puts the reader back
 *  on the message they were on (a6f78, J19: every way of closing went to the newest message). L.back is that place while the search is on, and
 *  L.backTo asks the next redraw to go there. Someone at the end when the search began goes to the end, as does a sent message (cp:sent). */
function searchPlace(c) {
  const conv = c.arg || "", on = !!words(C.q).length, box = L.box;
  if (L.qConv !== conv) { L.back = L.backTo = null; L.qOn = on; L.qConv = conv; return; }
  if (on && !L.qOn) {
    const at = !L.stuck && box && box.isConnected && !atEnd(box) ? readAt(box) : null;
    L.back = at ? { key: at[0], off: at[1] - box.getBoundingClientRect().top, fromEnd: box.scrollHeight - box.scrollTop, limit: C.limit, n: L.all.length } : null;
  } else if (!on && L.qOn && L.back) {
    L.backTo = L.back; L.back = null; C.limit = L.backTo.limit;
  }
  L.qOn = on;
}

/** Bring the matches up to date, looking only at posts not yet seen unless the conversation or filter changed. */
function refresh(c) {
  const src = c.thread ? (S.threads.get(c.thread) || { posts: NONE }).posts : c.home || c.focus != null || c.place ? NONE : S.posts;
  // With For you on, a run ending can promote a post already in the list, so the list is redone then. That must not move someone who has scrolled up.
  L.th = c.thread || null; if (c.thread && L.ctx) loadShown(c.thread, L.ctx);
  if (c.thread) fillThread(c.thread);
  const mask = maskFor(c), ended = mask & SHOW.you ? endedRuns() : 0, every = !!c.thread && showAll(c.thread), q = words(C.q).length ? C.q : "", base = [c.arg, q, mask, every].join("\0"), match = matcher(c, mask);
  const evAll = c.thread && !q ? threadEvents(c.thread) : [], evs = evAll.filter(e => !e.said);
  const key = base + "\0" + ended + "\0" + evAll.filter(e => e.said).map(e => e.key).join(" ") + "\0" + textVer();   // a run that carries on brings its row in at its own time: the list is built again
  // In one conversation, what the Show setting hides is kept in its place, to draw as one line per run (foldRow), not left out
  // (a machine's line to an agent is left out until Show every message: machineLine)
  const inAll = c.thread && c.thread !== SIDE_THREAD && mask !== SHOW.ALL && !words(C.q).length ? matcher(c, SHOW.ALL) : null, fold = inAll && (p => inAll(p) && (every || !machineLine(p)));
  // One "New" rule above the first For-you message not yet on screen, taken once as the conversation opens (the Nov 8 handoff §8.2)
  // Taken again on every visit (leave() forgets it), and not before the conversation's posts are read; "Got it" on the card clears it too.
  if (c.thread !== L.newTh && (!c.thread || S.threads.has(c.thread))) { L.newTh = c.thread; const o = c.thread ? openFor(c.thread) : null, wrote = o ? S.threads.get(c.thread).lastYou || 0 : 0, fresh = o ? o.items.filter(p => p.t > wrote) : []; L.newId = fresh.length ? fresh.reduce((a, p) => (p.t < a.t ? p : a)).id : null; }
  if (key !== L.key || src !== L.src) {
    const m = [], all = [], fd = new Set();
    for (const p of src) if (match(p)) { m.push(p); all.push(p); } else if (fold && fold(p)) { fd.add(p.id); all.push(p); }
    // The same conversation with a new posts list (the whole board landing seconds after a cold open) keeps the reader's place: keeping
    // only on the same list sent a reader who had scrolled up back to the end (a43dd, 113019313b30)
    Object.assign(L, { key, base, src, matched: m, fold: fd, seen: src.length, pend: [], evs: new Set(evs.map(e => e.key)), rebuild: true, keep: base === L.base && !L.stuck, unseen: 0, pin: null, mark: null });
    L.all = evs.length ? [...all, ...evs].sort((a, b) => a.t - b.t) : all;
    if (L.backTo) C.limit += Math.max(0, L.all.length - L.backTo.n);   // what came in during the search doesn't push the message out of what is drawn
    return;
  }
  for (let i = L.seen; i < src.length; i++) if (match(src[i])) { L.matched.push(src[i]); L.pend.push(src[i]); L.all.push(src[i]); } else if (fold && fold(src[i])) { L.fold.add(src[i].id); L.pend.push(src[i]); L.all.push(src[i]); }
  for (const e of evs) if (!L.evs.has(e.key)) { L.evs.add(e.key); L.pend.push(e); L.all.push(e); }
  L.seen = src.length;
}

// ---- the message list ----
/** A card item whose message has been on screen is seen: it leaves the card (110401502e1a). */
function cardSeen(box) {
  const ids = [...document.querySelectorAll(".tm-items li[data-key]")].map(li => li.dataset.key), b = box.getBoundingClientRect();
  const on = ids.filter(id => { const el = box.querySelector(`[data-key="${CSS.escape(id)}"]`); if (!el) return false; const r = el.getBoundingClientRect(); return r.top >= b.top - 4 && r.top < b.bottom - 40; });
  if (on.length && markSeen(on)) L.ctx && L.ctx.update();
}
const atEnd = b => b.scrollTop + b.clientHeight > b.scrollHeight - NEAR;
// The message the reader is on (the first one in view) and where it sits, so a list drawn again puts that one back in the same place:
// keeping the distance from the end moved it by whatever changed below it (a new question, a Retry going away when a run starts).
// The row held in place is the first that starts in view, not one cut off at the top: when that one changes (a one-line post the new
// rule shows in full, 48 to 425 px) it grows upward out of sight instead of pushing everything read below it down (a43dd, 113019313b30).
// A row that fills the view (no row starts in it) is held itself.
// The Latest button is no place to hold: it floats over the list and is drawn hidden, so in a long answer the list went back by its
// height on the screen (a4c5b, 12302252ba44). A row that is hidden by the redraw has no place either.
const readAt = b => { const box = b.getBoundingClientRect(); let cut = null; for (const c of b.children) { if (!c.dataset || !c.dataset.key || c === L.jump) continue; const r = c.getBoundingClientRect(); if (r.bottom <= box.top + 1) continue; if (r.top >= box.top - 1 && r.top < box.bottom) return [c.dataset.key, r.top]; if (r.top >= box.bottom) break; cut = cut || [c.dataset.key, r.top]; } return cut; };
const putBack = (b, at) => { const el = at && b.querySelector(`:scope > [data-key="${CSS.escape(at[0])}"]`); const r = el && el.getBoundingClientRect(); if (!r || !r.height) return false; b.scrollTop += r.top - at[1]; return true; };
const sameTo = (a, b) => a.men.join() === b.men.join();
// Opening a folded message (a one-line post, the middle of a long one, its steps) holds that message still and lets it grow downward
// (the person, 11292353e9c2: "make it lock in place and then the content just expands"). Until the reader scrolls, or for PIN_MS,
// whatever else would move the list (the redraw, a picture landing above, staying at the end) puts the message back where it was instead.
const PIN_MS = 2500, PIN_SEL = ".cm-one-b, .msg-more, .msg-relayed-t, .ran-all, summary, [aria-expanded]:not([aria-haspopup]), [data-hold]";   // data-hold: a control that changes its message's size (an ink sheet's Widen, a collapsed sheet's strip)
function pinFrom(box, e) {
  const b = e.target.closest && e.target.closest(PIN_SEL); if (!b || b.closest(".cm-jump, .cm-older")) return;
  let row = b; while (row && row.parentElement !== box) row = row.parentElement;
  if (!row || !row.dataset.key) return;
  // Closing (Hide, a fold back, an open section's title) holds the control the reader pressed, not the top of its message: a message whose top is
  // above the view would otherwise end above it, and the reader would land among the messages after it.
  const closing = b.getAttribute("aria-expanded") === "true" || (b.tagName === "SUMMARY" && b.parentElement && b.parentElement.open) || (b.matches(".msg-relayed-t") && b.textContent.trim() === tr("Hide")) || b.matches(".msg-less");
  const sel = closing ? (b.tagName === "SUMMARY" ? "summary" : "." + [...b.classList].find(c => /^(msg-more|msg-relayed-t|ran-all|cm-one-b)$/.test(c))) : null;
  const t = performance.now(), held = closing ? b : row, s = sel && sel !== ".undefined" ? sel : null;
  L.pin = { key: row.dataset.key, ctl: closing ? b : null, sel: s, nth: s ? [...row.querySelectorAll(s)].indexOf(b) : -1, top: held.getBoundingClientRect().top, at: t, until: t + PIN_MS, wasStuck: L.stuck }; L.stuck = false; inkLetGo();   // from here on this holds, not the last line
  setTimeout(() => { if (L.box === box && L.pin && L.pin.at === t) heldOpen(box); }, PIN_MS + 10);
}
/** Something the reader did outside the list (sending, a jump, the new-messages button) ends the hold at once. */
const unpin = () => { L.pin = null; inkLetGo(); };
// The message under the pen stays under it (ink/over.js): a new message at the end pulled it up 219 px in the middle of a rub. Whoever
// followed the end still does (L.stuck stays): L.owe takes the list there once the pen has rested. A control pressed since holds instead.
const penRow = box => { const h = inkHand(); return h && !(L.pin && L.pin.at > h.at) && box.querySelector(`:scope > [data-key="${CSS.escape(h.key)}"]`); };
function penHeld(box) {
  const row = penRow(box); if (!row) return false;
  const d = row.getBoundingClientRect().top - inkHand().top; if (Math.abs(d) >= 0.5 && (inkDown() || !swiping())) box.scrollTop += d;   // never under a finger's swipe
  return true;
}
/** The list scrolled: true when that left the message under the pen where it was. A reader's own scroll lets go of it, or, with the pen down, moves it. */
function penStill(box, grown) {
  const row = penRow(box); if (!row) return false;
  const h = inkHand(), top = row.getBoundingClientRect().top; if (Math.abs(top - h.top) < 1) return true;
  if (grown && L.hand <= h.at && penHeld(box)) return true;   // a wheel, a touch or a key since the pen: the reader's scroll
  if (inkDown()) h.top = top; else inkLetGo();
  return false;
}
/** While a message is held, put it back where it was and say so; once the hold is over (time, or the reader scrolled), let go. */
function heldOpen(box) {
  if (penHeld(box)) { if (L.stuck) L.late = true; return true; }
  return pinHeld(box);
}
function pinHeld(box) {
  const p = L.pin; if (!p) return false;
  // let go: at the end now (or the reader went there during the hold) keeps following new messages
  const row = box.querySelector(`:scope > [data-key="${CSS.escape(p.key)}"]`);
  const el = !p.ctl ? row : p.ctl.isConnected ? p.ctl : row && p.sel ? row.querySelectorAll(p.sel)[p.nth] : null;   // a control drawn again is found by its place in its message
  if (!el || performance.now() > p.until || L.hand > p.at + 50) {
    // let go: at the end now (or the reader went there) keeps following new messages; so does a reader who was following when they opened it,
    // if all of the opened message still shows (a reply still coming in below would otherwise never be followed again)
    L.pin = null;
    L.stuck = L.stuck || atEnd(box) || (p.wasStuck && L.hand <= p.at + 50 && !!row && row.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1);
    L.mark = L.stuck ? null : markAt(box); return false;   // no jump now: the next thing to land below brings the end back
  }
  const d = el.getBoundingClientRect().top - p.top; if (Math.abs(d) >= 0.5) box.scrollTop += d;
  return true;
}
// Reading back (not at the end), whatever grows above the view (a picture landing, a section opening, a message drawn late) would
// push what the reader is on down the page: on a phone the browser's own anchoring is off (phone.css), so it skipped (the person,
// 11292359e65f: "scrolling sometimes skips too especially when there are other media"). The mark is the innermost thing at the top
// of the view and where it sat; when the list changes size it goes back there.
function markAt(b) {
  const line = b.getBoundingClientRect().top + headOver() + 1;
  // only the rows that are drawn: one that isn't (no send on its way, .cm-out) measures 0, which sent the search past the message being read
  const cs = [...b.children].filter(c => c.getClientRects().length); let lo = 0, hi = cs.length;   // the rows run top to bottom: the first whose bottom is under the line, without measuring all of them
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cs[mid].getBoundingClientRect().bottom > line) hi = mid; else lo = mid + 1; }
  let el = null, top = 0;
  for (let i = lo; i < cs.length; i++) { const c = cs[i]; if (!c.dataset || !c.dataset.key) continue; const r = c.getBoundingClientRect(); if (r.bottom > line) { el = c; top = r.top; break; } }
  if (!el) return null;
  const key = el.dataset.key, rowTop = top, row = el;
  for (let n = 0; top < line && n < 12; n++) {   // down into whatever crosses the line, to the first thing at or under it
    let next = null;
    if (el !== b && el.scrollHeight > el.clientHeight + 1 && el.children.length && /auto|scroll|hidden/.test(getComputedStyle(el).overflowY)) break;   // code and output that scroll inside themselves
    for (const c of el.children) { const r = c.getBoundingClientRect(); if (r.height && r.bottom > line && !/sticky|fixed/.test(getComputedStyle(c).position)) { next = c; top = r.top; break; } }
    if (!next) break; el = next;
  }
  // and the first row that starts under the line: when the thing marked is drawn again inside its row (maths or an ink card drawn late
  // replaces what was there), that row holds still and the change grows upward out of sight (12121943ae1e: "chats in h4 keep jimping")
  let below = null; if (rowTop < line) for (let r = row.nextElementSibling; r; r = r.nextElementSibling) if (r.dataset && r.dataset.key) { below = [r.dataset.key, r.getBoundingClientRect().top]; break; }
  return { el, top, at: [key, rowTop], below, st: b.scrollTop, sh: b.scrollHeight };
}
// A reply being read while it is written: its draft goes and its post comes in as a new row, so neither the mark nor its row is there to go
// back to, and on a phone the reader landed somewhere else (a4c5b, J46). The place is the draft's innermost block at the top of the view that
// has words, each block around it too, and its row last: the first of them the post has as well goes back to where it was.
const blockWords = el => el.textContent.trim().slice(0, 80);
function draftPlace(box, art) {
  const m = markAt(box), out = [], b = box.getBoundingClientRect(), line = b.top + headOver(); if (!m) return null;
  let el = m.el;
  if (!art.contains(el) || !el.closest(".md")) {   // at its start, with the message above it or its name at the top of the view: by its first words in sight, once it starts in the upper half
    if (art.getBoundingClientRect().top > (line + b.bottom) / 2) return null;
    el = [...art.querySelectorAll(".md :is(p, li, h1, h2, h3, h4, pre)")].find(x => x.getBoundingClientRect().top >= line); if (!el) return null;
  }
  for (; el !== art && !el.matches(".md, .msg-b, .msg-c"); el = el.parentElement) {
    const w = blockWords(el); if (!w) continue;
    out.push({ tag: el.tagName, w, n: [...art.querySelectorAll(".msg-b " + el.tagName)].filter(x => blockWords(x) === w).indexOf(el), top: el.getBoundingClientRect().top });
  }
  return { out, top: art.getBoundingClientRect().top };
}
function toPlace(box, row, at) {
  for (const x of at.out) {
    const same = [...row.querySelectorAll(".msg-b " + x.tag)].filter(el => blockWords(el).startsWith(x.w)), el = same[x.n] || same[0];
    if (el) { box.scrollTop += el.getBoundingClientRect().top - x.top; return; }
  }
  box.scrollTop += row.getBoundingClientRect().top - at.top;
}
/** The post about to be drawn whose draft the reader is in (not at the end of the chat): it is drawn whole, and syncDrafts puts them back on the line. */
function landing(box) {
  if (L.stuck || atEnd(box) || L.pin || !L.held || L.held.th !== L.th) return;
  const b = box.getBoundingClientRect(), line = b.top + headOver() + 1;
  for (const p of L.pend) {
    const a = !p.ev && L.held.m.get(p.from)?.a, art = a && box.querySelector(`[data-key="${CSS.escape("draft:" + p.from)}"][data-state=draft]`); if (!art) continue;
    if (!String(p.text || "").includes(a.draft.text.trim().slice(0, 60)) && !(a.draft.at && p.t >= a.draft.at * 1000 - 1000)) continue;   // as syncDrafts tells that a draft is posted
    const r = art.getBoundingClientRect(); if (r.top >= b.bottom || r.bottom <= line) continue;
    keepWhole(p.id); L.land = { id: p.id, name: p.from, at: draftPlace(box, art) };
  }
}
// a finger on the list (a touchend on a row drawn again never comes back here, so a finger counts for 4 s from its last touch), or the glide after it
const swiping = () => { const t = performance.now(); return (!!L.touch && t - L.touch < 4000) || t - (L.swipe || -1e9) < 200 || t < L.fly; };   // L.fly: a drawing's card is gliding the list to its sheet ("rc-fly")
// the row now under a row: the one that was may have a reply between them since, as when a draft is posted, and going by it took the reader to the end
const nextKey = (box, key) => { const ks = [...box.children].map(r => r.dataset && r.dataset.key).filter(Boolean), i = ks.indexOf(key); return i < 0 ? null : ks[i + 1]; };
function holdMark(box, scrolled) {
  const m = L.mark; if (!m) return;
  // scrolled: the list scrolled since the mark, so the mark moved by that much on its own; only the rest is a shift from above
  if (m.el.isConnected && box.contains(m.el)) { const d = m.el.getBoundingClientRect().top - m.top + (scrolled ? box.scrollTop - m.st : 0); if (Math.abs(d) >= 0.5) box.scrollTop += d; }
  else if (!scrolled && !(m.below && nextKey(box, m.at[0]) === m.below[0] && putBack(box, m.below))) putBack(box, m.at);   // drawn again: by the row under the line, else its own (a scroll since then would be undone, so not then)
  L.mark = markAt(box);
}
const sameSource = (a, b) => { const x = postSource(a), y = postSource(b); return (x && x.name + x.how) === (y && y.name + y.how); };

// One-line rule (the person, 11101818169f): the server says per post whether to draw it full, as one line or not at all (/api/thread-shown, modules/dash/shown_rule.py).
// A line opens on click or Enter and stays open for the visit; "Show every message" is one switch per conversation, remembered, so nobody is stuck behind the rule.
// SWITCHED OFF (SHOWN_RULE_OFF below, design-pass-1221 #5): loadShown returns at once, so SH stays empty and shownHeld, shownOf, lineRow, the
// "line" branches in pageRows and the "Show every message" button in the head never draw. Kept, not removed: the rule's next arm (G4,
// projects/rsi-lab/shown/READER-TEST.md) goes back in by setting the flag false. Each dormant spot says "(rule off)".
const SH = new Map(), OPENED = new Set(), ALL_KEY = "h2.showAllPosts";
const showAll = th => { try { return (JSON.parse(localStorage.getItem(ALL_KEY)) || []).includes(th); } catch { return false; } };
function setShowAll(th, on) { try { const l = new Set(JSON.parse(localStorage.getItem(ALL_KEY)) || []); on ? l.add(th) : l.delete(th); localStorage.setItem(ALL_KEY, JSON.stringify([...l])); } catch { /* this visit only */ } }
// Off since the step 2 verdict (projects/rsi-lab/shown/READER-TEST.md, 2026-12-21): G2 missed the line on the latest result (-14.4 lower end). Set false to put it back.
const SHOWN_RULE_OFF = true;
function loadShown(th, ctx) {
  if (SHOWN_RULE_OFF) return;
  const e = SH.get(th); if (!th || !app() || (e && now() - e.at < 5 * MIN)) return;
  // The first time a conversation opens, its messages wait for the rule (about a second) rather than draw in full and then fold
  // to a fifth of their height under the reader's eyes; past HOLD_MS, or if the rule fails, they draw in full.
  // A read again after a failed one finds the messages already drawn in full: it doesn't wait again, and its rule keeps the reader's place
  // (a cold first read failed; 15 s later the rule landed as if on time and threw a reader scrolled up back to the end, 12122034da9c)
  const first = !(e && e.map), done = v => { const ok = v && v.posts, held = !!(SH.get(th) || {}).wait, late = first && !held;
    // a failed read (the Hive away) keeps the last rule and tries again in 15 s, not after 5 min; a stale one (the server still deciding the newest posts) in 5 s
    SH.set(th, { map: ok ? v.posts : e ? e.map : null, at: ok && !v.stale ? now() : now() - 5 * MIN + (ok ? 5e3 : 15e3) });
    // the same rule again (a stale one is re-read every 5 s, a failed one every 15 s): nothing to redraw
    if (!ok ? !held : !first && JSON.stringify(v.posts) === JSON.stringify(e.map)) return;   // a failure redraws only messages waiting on it
    // past the hold the chat is already drawn in full: a rule landing then folds the posts above the reader, so it keeps their place
    // (keep off sent a reader scrolling up back to the end, a43dd 113019313b30); at the end it stays at the end
    L.rebuild = true; L.keep = !first || (late && L.th === th && !L.stuck); ctx.update(); };
  SH.set(th, { map: e ? e.map : null, at: now(), wait: first && !e });
  if (first && !e) setTimeout(() => { const x = SH.get(th); if (x && x.wait) { x.wait = false; L.rebuild = true; ctx.update(); } }, HOLD_MS);
  jget("/api/thread-shown?thread=" + encodeURIComponent(th)).then(done).catch(() => done(null));
}
const HOLD_MS = 3000;
// The person's own posts never fold, so a conversation of only theirs (a new one) shows what was just sent at once.
const shownHeld = items => { if (C.q.trim() || !L.th || showAll(L.th) || !items.some(p => !p.ev && p.from !== "person")) return false; const e = SH.get(L.th); return !!(e && e.wait && !e.map); };
const shownOf = p => { if (C.q.trim() || !L.th || showAll(L.th)) return null; const e = SH.get(L.th); return e && e.map ? e.map[p.id] || null : null; };
function lineRow(p, sh, ctx) {
  // "14:10 ac5f5: ac5f5 taking round 17" read the agent's name twice once codes became names (design round 1111b): drop the author's own code when the post starts with it
  // named as the conversation's own messages name the agent ("Agent A"), not as it is named elsewhere ("Friction dash review2's agent A", a0ad9 #4)
  const line = inConversation(L.th || p.th, () => labelCodes(String(sh.line || "").replace(/^(\d\d:\d\d (@?[\w-]+): )@?\2\b[:,]?\s*/, "$1")));
  // The server writes the line's time from the board's UTC stamp; show it in the viewer's own clock, as every other time here is (the person, 112012278aed).
  const t = p.t || Date.parse(p.at), lt = t ? line.replace(/^\d\d:\d\d /, clock(t) + " ") : line;
  const open = () => { OPENED.add(p.id); L.rebuild = true; L.keep = true; L.ctx && L.ctx.update(); };
  return h("div", { class: "cm-oneline", "data-key": p.id, "data-show": KIND_NAME[postKind(p)] || "" },
    h("button", { type: "button", class: "cm-one-b", "aria-label": tr("Open the whole message") + ": " + tr(lt), title: "Open the whole message", onclick: open }, h("span", { class: "cm-one-t" }, lt)),
    (sh.also || []).map(a => h("p", { class: "cm-one-also meta" }, inConversation(L.th || p.th, () => labelCodes(a)))));
}
// Notes sent from a document's viewer (ui/docviewer.js) or a file preview (preview/markup.js) are the app's words, not the person's:
// the chat draws them as one line, "Comments on DOC sent", opened in full on a click; only what the person typed shows as their message (the person, 112211212a89).
const NOTES_RE = /^(?:\([^)\n]*\)\s*)?(?:@[\w-]+\s+)*Notes on (?:"([^"\n]+)"|([^\n]+?)) \([^)\n]*\), from (?:the side panel in this conversation|the Documents page|the file preview in this conversation)\.\s*\n/;
const PINS_RE = /^(?:\([^)\n]*\)\s*)?(?:@[\w-]+\s+)*Comments on ([^\n]+?)(?: \([^)\n]*\))?, pinned in the design viewer:\s*\n/;   // the board, schematic and 3D viewers (preview/model3d.js sendRow)
export function docNotes(p) {
  if (!p || p.ev || p.from !== "person") return null;
  const t = String(p.text || ""), m = NOTES_RE.exec(t) || PINS_RE.exec(t);
  if (!m) return null;
  const n = (t.slice(m[0].length).match(/^(?:#\d+ |\d+\. )/gm) || []).length;
  return { title: m[1] || m[2], n };
}
function notesRow(p, dn) {
  const line = tr("Comments on") + " “" + dn.title + "” " + tr("sent") + (dn.n > 1 ? " · " + dn.n + " " + tr("notes") : "");
  const open = () => { OPENED.add(p.id); L.rebuild = true; L.keep = true; L.ctx && L.ctx.update(); };
  return h("div", { class: "cm-oneline cm-notes", "data-key": p.id, "data-show": "you", role: "note" },
    h("button", { type: "button", class: "cm-one-b", "aria-label": tr("Open the whole message") + ": " + line, title: "Open the whole message", onclick: open },
      icon("doc"), h("span", { class: "cm-one-t" }, line), h("span", { class: "meta" }, " · " + clock(p.t || Date.parse(p.at)))));
}
function evRow(e) {
  if (e.rename) return h("div", { class: "cm-ev cm-rename", "data-key": e.key, role: "note" }, ...(e.plain ? [h("span", null, e.text)] : [h("span", null, "Renamed to"), h("b", null, "“" + e.text + "”")]), h("span", { class: "meta" }, clock(e.t)));
  return h("div", { class: "cm-ev", "data-key": e.key, "data-tone": status(e.tone).tone, role: "note" }, statusDot(e.tone), h("b", null, e.text), h("span", { class: "meta" }, clock(e.t) + (e.sub ? " · " + e.sub : "")));
}
const KIND_NAME = { [SHOW.you]: "you", [SHOW.updates]: "updates", [SHOW.comms]: "comms" };
// ---- E12: edited messages and replies tried again, with the older versions kept ----
// The board only grows, so an edit is a new post with edit_of (its first version's id) and a retry a hidden post with retry_of (the reply's first id).
// A version runs from where it starts to where the next one starts; the chat draws the chosen one (the newest unless arrows picked another).
const VSEL = new Map(), V = { info: new Map(), old: false, wait: false, edit: null, retry: null, retryRoot: null };
// Only in one conversation, in the app's look, with no search: elsewhere every version shows as it was posted.
// Only the person's edit_of/retry_of count (posting refuses them from anyone else; this is the page's own check too).
function versioned(items) {
  V.info = new Map(); V.old = V.wait = false; V.edit = V.retry = V.retryRoot = null;
  if (!L.th || !app() || C.q.trim()) return items;
  const starts = new Map();
  for (const p of items) { const r = !p.ev && p.from === "person" && (p.edit_of || p.retry_of); if (r) (starts.get(r) || starts.set(r, []).get(r)).push(p); }
  const out = starts.size ? walk(items, starts) : items;
  if (!V.old) {   // Edit on your last message (its files go with the edit); Retry on the last reply once nothing of yours follows it.
    // Edit works while the reply is still being written: the starter stops that run and hands the agent the new ask (E12d). Retry waits until the run ends: under a "Taking this:" line it read as if that post had failed (friction-dash 3); Interrupt is there meanwhile.
    const posts = out.filter(p => !p.ev && !p.retry_of), li = posts.findLastIndex(p => p.from === "person" && !docNotes(p)), lastMe = posts[li];   // notes from a document aren't a message to edit
    V.edit = lastMe && !pageEdit(lastMe) ? lastMe.id : null;   // a page edited by hand is changed with the page's own Edit (E43)
    const after = posts.slice(li + 1).filter(p => isAgent(p.from)), lastAg = after.at(-1);
    // E203k (the E203j reader): a stopped answer is the last reply too, with the same Copy and Retry as any other, as the chat apps give it
    const stopped = posts.length && posts.at(-1).stopped && posts.at(-1).from === "dash";
    const end = stopped && posts.length - 1 > li ? posts.at(-1) : lastAg, first = after[0] || end;
    if (end && !V.wait && !workingIn(L.th)) { V.retry = end.id; V.retryRoot = (V.info.get(first.id) || {}).root || first.id; }
  }
  return out;
}
// A version's part runs from its start to the next one's. A retry no reply has come to yet has no part to draw: the one before stays, and V.wait says one is coming.
function walk(seg, starts) {
  const ins = new Set(seg), i = seg.findIndex(p => !p.ev && starts.has(p.id) && starts.get(p.id).some(s => ins.has(s)));
  if (i < 0) return seg.filter(p => !p.retry_of);
  const root = seg[i], vs = [root, ...starts.get(root.id).filter(s => ins.has(s))], pos = vs.map(v => seg.indexOf(v));
  const part = j => seg.slice(pos[j], j + 1 < vs.length ? pos[j + 1] : seg.length);
  const idx = vs.map((_, j) => j).filter(j => part(j).some(p => !p.ev && !p.retry_of)), n = idx.length;
  if (n < vs.length) V.wait = true;
  const k = VSEL.has(root.id) ? Math.min(VSEL.get(root.id), n - 1) : n - 1; if (k < n - 1) V.old = true;
  const pt = part(idx[k]), head = pt.find(p => !p.ev && !p.retry_of);
  if (n > 1) V.info.set(head.id, { root: root.id, i: k, n });
  return [...seg.slice(0, i).filter(p => !p.retry_of), ...walk(pt, starts)];
}
const verRedraw = () => { L.rebuild = true; L.keep = true; L.ctx && L.ctx.update(); };
onPick(() => { L.rebuild = true; L.keep = !L.stuck; });   // a one-tap choice held, undone or sent: the conversation's cached messages redraw
const verPick = (root, i, n) => { if (i >= n - 1) VSEL.delete(root); else VSEL.set(root, i); verRedraw(); };
const verOpts = p => ({ ver: V.info.get(p.id) || null, canEdit: V.edit === p.id, canRetry: V.retry === p.id, retryRoot: V.retry === p.id ? V.retryRoot : null, pick: verPick, redraw: verRedraw });
// E13: in one conversation, in the app's look, with no search, a page posted again shows as the newest version of the earlier one.
const pagesOn = () => L.th && app() && !C.q.trim();
function pagesOf(all) { if (pagesOn()) chatPages(L.th, all); }
const pageRows = items => (pagesOn() ? chatView(L.th, () => rows(items)) : rows(items));
// The message an app's note is about, when something else was said between them; null when the note stands right under it.
function noteOf(items, i) {
  const id = items[i].reply_to, k = items.slice(0, i).findLastIndex(q => !q.ev && !(isAppNote(q) && q.reply_to === id));
  return !id || k < 0 || items[k].id === id ? null : items.slice(0, k).findLast(q => q.id === id) || null;
}
function rows(items) {
  const out = [];
  let openTo = -1, openRun = null;   // the end of a run of hidden messages opened in place: drawn one by one, then a Show less under it
  for (let i = 0; i <= items.length; i++) {
    if (openRun && i > openTo) { const r = openRun, k = r[0].id; out.push(lessRow("fold:" + k, "less:fold:" + k, () => { FOLD_OPEN.delete(k); for (const q of r) FOLD_WANT.delete(q.id); })); L.prev = null; openRun = null; }
    if (i === items.length) break;
    const p = items[i];
    // R-1205-g3: helper folds and results go in before any row at a later time, a one-line, notes, event or folded row too; they were only added before a full message, so a run of them landed under a one-line post they came before and pushed it off screen (case 10, 12021708a922)
    if (!L.opts.showThread && L.helpers) { const hs = helperFolds(p.th, p.t, L.helpers, L.opts); if (hs.length) { out.push(...hs); L.prev = null; } }   // side conversations fold where they began (R7)
    if (!L.opts.showThread && L.helperRes) { const rs = helperResults(p.th, p.t, L.helperRes); if (rs.length) { out.push(...rs); L.prev = null; } }   // HA-28w: a helper's result at its own time
    const d = dayName(p.t);
    if (d !== L.day) { L.day = d; L.prev = null; out.push(h("div", { class: "cm-day", "data-key": "d:" + d }, h("span", null, d))); }
    if (p.ev) { out.push(evRow(p)); L.prev = null; continue; }
    const sh = shownOf(p);
    if (sh && sh.show === "hidden") continue;
    if (S.app.app && !L.opts.showThread && isAppNote(p)) { out.push(message(p, { ...L.opts, noteOf: noteOf(items, i) })); continue; }   // a line of the message above it: your next message still joins that one
    if (i > openTo && L.fold.has(p.id) && !showAll(L.th)) {
      const run = foldRun(items, i, d), open = FOLD_OPEN.has(p.id) || run.some(q => FOLD_WANT.has(q.id));
      out.push(foldRow(run, open)); L.prev = null;
      if (open) { FOLD_OPEN.add(p.id); openTo = items.indexOf(run.at(-1)); if (run.length > 1 || String(run[0].text || "").length > 600) openRun = run; } else { i = items.indexOf(run.at(-1)); continue; }
    }
    const dn = !OPENED.has(p.id) && docNotes(p);
    if (dn) { out.push(notesRow(p, dn)); L.prev = null; continue; }
    if (sh && sh.show === "line" && sh.line && !OPENED.has(p.id)) {   /* (rule off): sh is null while SHOWN_RULE_OFF */ out.push(lineRow(p, sh)); L.prev = null; continue; }
    L.names.add(p.from); for (const m of p.men) L.names.add(m);
    if (p.id === L.newId) { out.push(h("p", { class: "msg-new", role: "separator", "aria-label": "New messages", "data-key": "new:" + p.id }, "New")); L.prev = null; }
    const q = L.prev, cont = !!q && q.from === p.from && q.th === p.th && !p.reply_to && p.t - q.t < GROUP && sameTo(q, p) && sameSource(q, p);
    const pm = docNotes(p) ? { ...p, text: p.text.replace(/\n(?=(?:#\d+ |\d+\. ))/g, "\n\n") } : p;   // opened notes: one paragraph per comment, not one run-on block
    const a = message(pm, { ...L.opts, cont, ...verOpts(p) }); a.dataset.show = KIND_NAME[postKind(p)] || ""; if (a.dataset.show === "you" && asksQuestion(p)) a.dataset.ask = "";   // For you, Updates or Agent comms, marked in the list (11040113eacf)
    L.prev = p; a._head = L.heads; L.io.observe(a); out.push(a);
    if (sh && sh.show === "line" && sh.line && OPENED.has(p.id)) { out.push(lessRow(p.id, "less:" + p.id, () => OPENED.delete(p.id))); L.prev = null; }   // opened from its one line: it folds back
  }
  return out;
}
// Show less under what the reader opened (a run of hidden messages, a one-line message), for when its top is far above (the person, 11301616:
// "it should also be possible to collapse an expanded message"). The line it folds back to takes the place of the button pressed, so the
// reader stays where they were reading instead of landing among the messages after it.
function lessRow(to, key, shut) {
  const go = (e, b) => { shut(); const t = performance.now(); L.pin = { key: to, ctl: null, sel: null, nth: -1, top: b.getBoundingClientRect().top, at: t, until: t + PIN_MS, wasStuck: L.stuck }; L.stuck = false; inkLetGo();
    setTimeout(() => { if (L.box && L.pin && L.pin.at === t) heldOpen(L.box); }, PIN_MS + 10); L.rebuild = true; L.keep = true; L.ctx && L.ctx.update(); };
  return h("div", { class: "cm-less", "data-key": key }, h("button", { type: "button", class: "btn cm-less-b", "data-kind": "quiet", "data-size": "s", onclick: go }, icon("chevron-up"), h("span", null, "Show less")));
}

// What the Show setting hides (Behind the scenes, by default) is not dropped from a conversation: each run of it in a row is one line in its place,
// "3 messages between Agent A and Agent B · 2:10–2:32 pm", that opens there for the visit (the person, 11301444c93e). Search and Show every message draw them all.
const FOLD_OPEN = new Set(), FOLD_WANT = new Set();
function foldRun(items, i, d) {
  const run = [items[i]];
  for (let j = i + 1; j < items.length; j++) {
    const q = items[j]; if (q.ev || isAppNote(q) || dayName(q.t) !== d) break;
    if (L.fold.has(q.id)) run.push(q);
    else if (shownOf(q)?.show !== "hidden") break;   // a message the one-line rule leaves out is no break in the run
  }
  return run;
}
function foldWords(run) {
  const n = run.length, kinds = new Set(run.map(postKind)), who = [];
  inConversation(L.th, () => { for (const q of run) for (const m of [q.from, ...q.men.filter(m => !SPAWN_WORDS.has(m))]) { const w = m !== "person" && capFirst(agentLabel(m)); if (w && !who.includes(w)) who.push(w); } });
  const names = who.length > 1 ? who.slice(0, -1).join(", ") + " and " + who.at(-1) : who[0] || "";
  if (kinds.size === 1 && kinds.has(SHOW.updates)) { const s = plural(n, "update"); return names && names.length <= 40 ? s + " from " + names : s; }
  const s = plural(n, "message");
  if (kinds.size > 1) return s + " behind the scenes";
  return who.length > 1 && names.length <= 40 ? s + " between " + names : who.length === 1 ? s + " from " + names : s + " between agents";
}
// What the run came to, so a closed fold says more than a count: the closing Done:/Waiting:/Blocked: line of its last message that has one, else
// the last message's first sentence (the person, 1201162503bd: "I cannot follow what is getting done in a thread"). Cut to one line by the CSS.
// In the person's words: no leading @names, post ids or agent codes (labelCodes names them as the chat does), no markdown marks; _ kept for file names.
function foldGist(run) {
  const clean = q => inConversation(L.th, () => labelCodes(scrub(displayText(q).replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*]+/g, "").replace(/^[ \t]*(?:#+|>)[ \t]*/gm, "").replace(/(^|[\s(])@[\w.-]+[,:]?[ \t]*/g, "$1")))).trim();
  const STATE = /^(Done|Waiting|Blocked|Needs the person|Told to stop|Next):/;   // `hive post` moves the closing line into p.reason
  for (let i = run.length - 1; i >= 0; i--) {
    const r = run[i].reason && clean({ text: String(run[i].reason) }).split("\n").map(x => x.trim()).find(x => STATE.test(x));
    if (r) return r;
    const lines = clean(run[i]).split("\n").map(x => x.trim()).filter(Boolean);
    const end = [...lines].reverse().find(x => STATE.test(x));
    if (end) return end;
  }
  const first = clean(run.at(-1)).split("\n").map(x => x.trim()).find(Boolean) || "";
  const gist = (first.match(/^.*?[.!?](\s|$)/) || [first])[0].trim();
  // "You carry on: ..." from one agent to another reads as said to the person (run 3b, 122617186650): the count and names alone, then
  return run.at(-1).men.some(agentish) && /\byou(rs?|rself)?\b/i.test(gist) ? "" : gist;
}
function foldRow(run, open) {
  const key = run[0].id, t0 = run[0].t || Date.parse(run[0].at), t1 = run.at(-1).t || Date.parse(run.at(-1).at);
  const when = clock(t0) + (clock(t1) !== clock(t0) ? "\u2013" + clock(t1) : "");
  const gist = open ? "" : foldGist(run);
  const flip = () => { if (open) FOLD_OPEN.delete(key); else FOLD_OPEN.add(key); for (const q of run) FOLD_WANT.delete(q.id); L.rebuild = true; L.keep = true; L.ctx && L.ctx.update(); };
  return h("div", { class: "cm-fold", "data-key": "fold:" + key, "data-open": open ? "" : null },
    h("button", { type: "button", class: "cm-one-b cm-fold-b", "aria-expanded": String(open), title: open ? "Fold them back into one line" : "Show them here", onclick: flip },
      icon(open ? "chevron-down" : "chevron-right"), h("span", { class: "cm-one-t" }, (open ? "Hide " : "") + foldWords(run)), h("span", { class: "cm-fold-at" }, h("span", { class: "cm-fold-dot", "aria-hidden": "true" }, "\u00b7 "), when), !gist ? null : h("span", { class: "cm-fold-g" }, gist)));   // the time never cut: the words take the "…"
}

function paint(box, ctx) {
  const all = versioned(L.all), shown = all.slice(-C.limit), older = all.length - shown.length;
  pagesOf(all);
  L.day = ""; L.prev = null; L.names = new Set(); L.shown = shown.length; L.helpers = new Set(); L.helperRes = new Set();
  if (older && shown.length && !L.opts.showThread) { helperFolds(shown[0].th, shown[0].t - 1, L.helpers); helperResults(shown[0].th, shown[0].t - 1, L.helperRes); }   // the ones begun before what is drawn stay with it
  L.io.disconnect(); L.near.clear();
  const out = h("div", { class: "cm-out", "data-key": "out", "data-own": "", "data-sig": "own" }), drafts = h("div", { class: "cm-drafts", "data-key": "drafts", "aria-live": "polite", "data-own": "", "data-sig": "own" });
  L.jump = h("button", { type: "button", class: "cm-jump", "data-key": "jump", hidden: true, onclick: () => { unpin(); box.scrollTop = box.scrollHeight; } });
  const q = C.q.trim();   // a search narrows the messages: say so where they are, so a sent one never seems lost (11040214d468)
  // Morphed by key, not replaced: a redraw (the one-line rule re-read, a run ending, a focus named) used to make every message a new node,
  // so pictures, maths and charts drew again and the place the reader was reading moved (the person, 12121943ae1e: "they need to act static").
  morphInto(box, [
    ...(q ? [h("div", { class: "cm-qbar", role: "status" }, h("span", null, `${plural(L.all.length, "match", "matches")} for “${short(q, 40)}”`),
      button("Clear search", () => { C.q = ""; C.find = false; ctx.update(); }, { size: "s", kind: "quiet", icon: "close" }))] : []),
    ...(older ? [h("div", { class: "cm-older" }, button(`Show older (${older} more)`, () => { C.limit += STEP; L.rebuild = true; L.keep = true; ctx.update(); }, { size: "s" }))] : []),
    ...(shown.length && (shownHeld(shown) || L.th && threadFilling(L.th) && shown.some(p => p.cut)) ? [h("div", { class: "empty cm-held", "data-kind": "loading", role: "status", "aria-busy": "true" }, "Loading the conversation…")]
      : shown.length ? [...pageRows(shown), ...(L.opts.showThread ? [] : [...helperFolds(shown.at(-1).th, Infinity, L.helpers, L.opts), ...helperResults(shown.at(-1).th, Infinity, L.helperRes)])] : [!S.history && !S.offline && !C.q ? h("div", { class: "empty", "data-kind": "loading", role: "status", "aria-busy": "true" }, "Loading the conversation…") : empty(postsMissing() && (C.q || !L.src.length || simpleOn()) ? PART : C.q ? (S.history || S.offline ? "No messages match." : "Nothing yet, still loading older messages") : L.src.length && !simpleOn() ? (app() ? "Nothing here for you yet. The rest is agents talking among themselves: Show hidden, in the title's menu, shows it." : "Nothing here with what Show has on. Turn on Agent comms to see all the messages.") : "No messages yet.")]),
    out, drafts, L.jump]);
  const at = k => box.querySelector(`:scope > [data-key="${k}"]`);
  L.out = at("out"); L.drafts = at("drafts"); L.jump = at("jump");
  if (L.out === out) L.outSig = "";   // a fresh .cm-out: syncOut must fill it again
  L.draftSig = "";   // steps placed above a message (L.early) were children of the list: syncDrafts puts the same nodes back
  for (const a of box.querySelectorAll(":scope > article")) { a._head = L.heads; L.io.observe(a); }
}
// design-pass-1221 #1: with nothing folded a long talk runs to dozens of phone screens, and the jump only showed for new posts. More than
// 1.5 screens up from the end it shows as "Latest ↓" too; new posts still name their count. Set on scroll only when its words change.
function setJump() {
  if (!L.jump) return;
  const b = L.box, far = !!b && b.scrollHeight - b.scrollTop - b.clientHeight > 1.5 * b.clientHeight;
  const text = L.unseen ? tr(`${plural(L.unseen, "new message")} ↓`) : far ? tr("Latest") + " ↓" : "";
  if (L.jump.textContent !== text) L.jump.textContent = text;
  // the button sits in the list's flow at the end: showing it grows scrollHeight, which the scroll hold reads as a shift from above and
  // writes scrollTop mid-swipe (drive_chat_halfpx). Growth at the end moves nothing above, so the mark takes the new height.
  if (L.jump.hidden !== !text) { const sh = b && b.scrollHeight; L.jump.hidden = !text; if (b && L.mark && L.mark.sh === sh) L.mark.sh = b.scrollHeight; }
}
// R-1205-g4: an agent often sends one message as two posts seconds apart, an update and then its "For you:" step (shown_rule.py SPLIT keeps
// both whole). Opening at the end showed the step and cut off the update above it, where the figures were (case 10: 2.18 sat 103 px above
// the screen). A first open whose newest For you post has such an update right above it starts at the update's top; the reader scrolls on.
const OPEN_SPLIT = true, SPLIT_MS = 20e3, FOR_YOU = /^\s*(\*\*)?For you:/im;
function splitOpen(box) {
  if (!OPEN_SPLIT) return false;
  const rows = [...box.children].filter(el => el.tagName === "ARTICLE" && el.dataset.key && S.byId[el.dataset.key]);
  for (let i = rows.length - 1; i > 0; i--) {
    const p = S.byId[rows[i].dataset.key];
    if (p.from === "person") return false;   // the person wrote after it: the end is where they are
    if (!isAgent(p.from) || !FOR_YOU.test(displayText(p) || "")) continue;
    const up = rows[i - 1], q = S.byId[up.dataset.key];
    if (q.from !== p.from || p.t - q.t > SPLIT_MS || p.t < q.t || rows[i].offsetTop + rows[i].offsetHeight - up.offsetTop <= box.clientHeight) return false;
    box.scrollTop = Math.max(0, up.offsetTop - 24 - headOver());
    L.stuck = atEnd(box); return true;
  }
  return false;
}
function flash(box, el) {
  unpin();
  // a short message sits a third down; a tall one starts near the top so it reads from its first line
  box.scrollTop = Math.max(0, el.offsetTop - (el.offsetHeight > box.clientHeight * 0.6 ? 24 + headOver() : box.clientHeight / 3));
  L.stuck = atEnd(box);
  el.setAttribute("data-flash", ""); el.setAttribute("data-hl", ""); setTimeout(() => el.removeAttribute("data-flash"), 1800); setTimeout(() => el.removeAttribute("data-hl"), 2400);
}
/** Back after a jump lands where the link was pressed (R-1230-back). A jump pressed in the chat writes the reader's place, the first row in view and
 * how far down it is, into the browser's entry for this page; the popstate below reads it when Back comes to that entry. It is read once: the chat
 * left again from that entry, without a jump, opens at its end as ever. Another page's jump, or one from a menu (its entry is
 * ui/backclose.js's, which Back skips), writes nothing. */
const keepPlace = () => {
  const b = L.box, st = history.state, at = b && b.isConnected && L.th && parse().id === "comms" && !(st && st.h2back) ? readAt(b) : null;
  if (at) history.replaceState({ ...st, h2at: [L.th, at[0], Math.round(at[1] - b.getBoundingClientRect().top)] }, "");
  return !!at;
};
addEventListener("popstate", e => {
  const at = e.state && e.state.h2at; if (!at || parse().id !== "comms") return;
  const { h2at, ...rest } = e.state; history.replaceState(Object.keys(rest).length ? rest : null, "");
  const el = L.box && L.box.isConnected && L.th === at[0] && L.box.querySelector(`:scope > [data-key="${CSS.escape(at[1])}"]`);
  if (el) return settle(L.box, at);
  L.jumpTo = at[1]; L.placeAt = at; L.wantTh = at[0]; L.wantAt = performance.now();   // the chat isn't up yet, or is drawn less far back: paint() goes there
  if (L.th === at[0] && L.ctx) { L.rebuild = true; queueMicrotask(L.ctx.update); }
});
const settle = (box, at) => { unpin(); putBack(box, [at[1], box.getBoundingClientRect().top + at[2]]); L.stuck = atEnd(box); };
const jumpTo = (id, link) => {
  const p = S.byId[id], box = L.box; L.placeAt = null;
  // from a link to one message (app.js route(), which opens the conversation itself): paint() goes to it, once the older messages are in if it is one of those
  L.wantTh = link || null; L.wantAt = performance.now();
  if (link && (!p || !box || !box.isConnected || L.th !== link || p.th !== link)) {
    if (!p && S.history && !postsMissing()) return;   // no such message: the conversation opens as it always does
    L.jumpTo = id; if (L.th === link) { L.rebuild = true; L.keep = true; }
    if (L.ctx) queueMicrotask(L.ctx.update);
    return;
  }
  if (!p) return;
  // a quote inside the side panel (ui/sidechat.js) is found there; the main conversation stays where it is
  const there = btwParent(p.th) && document.querySelector(`.sc-log [data-key="${CSS.escape(id)}"]`);
  if (there) { there.scrollIntoView({ block: "center" }); there.setAttribute("data-flash", ""); there.setAttribute("data-hl", ""); setTimeout(() => { there.removeAttribute("data-flash"); there.removeAttribute("data-hl"); }, 1800); return; }
  // from another page (Yours), or another conversation: open the post's conversation first; paint() finishes the jump
  if (!box || parse().id !== "comms" || !box.isConnected || (L.opts && conversation(L.ctx && L.ctx.arg).thread !== p.th)) { keepPlace(); L.jumpTo = id; return go("comms", p.th); }
  const el = box.querySelector(`[data-key="${CSS.escape(id)}"]`), i = L.all.indexOf(p);
  // a jump inside the chat that leaves the screen is a step of its own, so Back returns to the link and not to the chat before
  const r = el && el.getBoundingClientRect(), b = box.getBoundingClientRect();
  // (with a file open beside it, the step on top is the file's: Back closes the file, as ever)
  if (!link && !(history.state && history.state.h2pv) && (r ? r.bottom < b.top || r.top > b.bottom : i >= 0) && keepPlace()) history.pushState(null, "", location.href);
  if (el) return flash(box, el);
  if (L.fold.has(id)) FOLD_WANT.add(id);   // folded into a line: its run opens
  if (i < 0) { if (showMask() === SHOW.ALL || !L.src.includes(p)) return; L.jumpTo = id; return setShow(SHOW.ALL, L.ctx); }   // a reply quoting a message this setting hides
  C.limit = L.all.length - i + 20; L.rebuild = true; L.jumpTo = id; L.ctx.update();
};
onJump(jumpTo);

function syncOut(c, box) {
  const th = c.thread; if (!th || !L.out) return;
  const byAsk = shownByAsk(box), out = outFor(th).filter(it => !byAsk.has(it));   // an answer tapped on a question drawn here shows in the question
  const all = outSig(th), sig = all && all + "|" + out.map(it => it.lid).join();
  if (sig === L.outSig) { if (!sig) { L.outTh = th; L.outN = 0; } return; }   // nothing waiting here yet: note the chat, or the first message sent in it isn't counted as new and the list stays where the reader had scrolled (E503)
  const n = out.length, grew = th === L.outTh && n > L.outN; L.outSig = sig; L.outTh = th; L.outN = n;   // by count: a redraw empties the signature, and a send already waiting is not a new one
  L.out.replaceChildren(...out.map(it => localMessage(it, outActions)));
  if (grew) unpin();   // the reader's own message: show it
  if (heldOpen(box)) return;
  if (!grew && L.stuck && swiping()) L.owe && L.owe(true);   // not under a finger: once it lifts
  else if (grew || L.stuck) { box.scrollTop = box.scrollHeight; L.stuck = true; }
}

// A draft that opens by naming another agent (@rootwarden, @new) lands as Behind the scenes: with that off, typing it out only to drop it once posted
// was the flicker the person saw (thread dash-message-flicker). Its steps still show.
// person-test is the person in a test browser (store.js): a test round saw nothing of a reply that opened with it until it was posted (k5734).
const toAgents = a => ((String(a.draft.text || "").match(/^\s*((?:@[\w.-]+[\s,:]*)+)/) || [])[1] || "").split(/[\s,:]+/).some(m => { const n = m.replace(/^@/, "").toLowerCase(); return n && n !== a.name && n !== "person-test" && !OUTSIDE.has(n); });
// E11: a reply still being written shows under the messages and grows each read (0.1-0.2 s while it is written, E11b/E41; else the 1.5 s poll); it goes once the post is on the board.
const HOLD = 5000;
function syncDrafts(c, box) {
  const th = c.thread; if (!th || !L.drafts || heldStill(() => L.th === th && syncDrafts({ thread: th }, L.box), "drafts")) return;
  // Under the whiteboard (the Write page) the chat is covered: retyping a growing reply there (markdown, maths, its ink cards) every
  // 0.2 s stole the frames the pen needed, and writing froze for seconds while an agent answered (the person, 120116155d82). The
  // Write page draws the reply's ink itself; the chat catches up when it closes (closeFocus sends ink:change, which redraws).
  if (inkPage()) return;
  const posted = a => a.draft && (S.threads.get(th)?.posts || []).some(p => p.from === a.name && p.t > now() - 10 * MIN && String(p.text || "").includes(a.draft.text.trim().slice(0, 60)));
  // a post of its written after the draft last changed, even worded otherwise than the draft (posted needs the draft's opening words)
  const later = (n, a) => a.draft && a.draft.at && (S.threads.get(th)?.posts || []).some(p => p.from === n && p.t >= a.draft.at * 1000 - 1000);
  const fast = L.fast && L.fast.th === th ? L.fast.ds : [];   // E11b: the 0.3 s read is newer than the 1.5 s one
  // E42b: a fast read also brings the code each run here has run since its last post (steps), with or without a draft
  const ds = [...fast.map(f => ({ ...(S.running?.get(f.name) || {}), name: f.name, draft: f.draft, steps: f.steps || [], more: f.more || 0 })),
    ...(S.live ? S.live.agents : []).filter(a => a.alive !== false && a.draft && a.draft.thread === th && !fast.some(f => f.name === a.name)).map(a => ({ ...a, steps: [] }))]   // the live read's steps is a count, not the list
    .map(a => posted(a) || (a.draft && !(maskFor(c) & SHOW.comms) && toAgents(a)) ? { ...a, draft: null } : a).filter(a => a.draft || (a.steps && a.steps.length));
  // The handoff (rethink slice 1): a run's draft leaves the drafts read when its post command ends, and the post reaches this page a poll
  // later, so the reply blinked out for a moment. A draft that was shown here stays, as it last read, until its post is on the page
  // (posted) or for HOLD at most, and the board is read at once rather than at the next poll.
  const held = L.held && L.held.th === th ? L.held.m : new Map(); L.held = { th, m: held };
  for (const a of ds) if (a.draft) held.set(a.name, { a, gone: 0 });
  for (const [n, x] of held) {
    if (ds.some(a => a.name === n && a.draft) ) continue;
    if (posted(x.a) || (x.gone && now() - x.gone > HOLD) || later(n, x.a)) { held.delete(n); continue; }
    if (!x.gone) { x.gone = now(); poll(); setTimeout(() => L.th === th && syncDrafts({ thread: th }, L.box), HOLD + 50); }
    // a run that carries on after its post (its next command already shows as a step) still holds its reply: dropping it there blanked
    // the reply until the post landed (the person, 11281131e5a7: "disappears, appears, flashes")
    const i = ds.findIndex(a => a.name === n); if (i >= 0) ds[i] = { ...ds[i], draft: x.a.draft }; else ds.push(x.a);   // its new steps show under it
  }
  const sig = ds.map(a => a.name + ":" + (a.draft ? a.draft.text.length : "-") + ":" + (a.steps || []).map(s => (s.running ? "r" : "d") + (s.out || "").length).join("/")).join();
  // E203o: steps with no reply being written sit where they happened: above the first message the person sent after the newest of them started,
  // on the board or still on its way (L.out)
  const mine = (S.threads.get(th)?.posts || []).filter(p => p.from === "person"), sending = outFor(th).filter(x => x.state !== "failed");
  const above = ds.map(a => {
    const t = !a.draft && a.steps.at(-1).t; if (!t) return null;
    for (const p of mine) { const el = p.t > t * 1e3 + 999 && box.querySelector(`:scope > [data-key="${CSS.escape(p.id)}"]`); if (el) return el; }
    return sending.some(x => x.t > t * 1e3 + 999) ? L.out : null;   // a send still on its way only if it, too, came after the steps started
  });
  const full = sig + "|" + above.map(el => el && (el.dataset.key || "out")).join();
  // placed groups stay put while nothing but other placed groups sits between each and its message (a message appended since would)
  const kept = ([el, to]) => { let n = el.nextElementSibling; while (n && n !== to && n.matches('[data-key^="draft:"]')) n = n.nextElementSibling; return n === to; };
  if (full === L.draftSig && L.early.every(kept)) return;
  const stick = atEnd(box) || L.stuck; L.draftSig = full;
  // Each draft's article from the last read is morphed, not replaced, and moved only when out of place: replacing them made a growing
  // reply flicker and dropped any text selected in it (rethink slice 1).
  const was = new Map([...L.drafts.children, ...L.early.map(([el]) => el)].map(el => [el.dataset.key, el]));
  let land = L.land && !ds.some(a => a.name === L.land.name && a.draft) ? L.land : null;
  if (land) { L.land = null; if (land.late) land.at = was.has("draft:" + land.name) ? draftPlace(box, was.get("draft:" + land.name)) : null; }   // its draft was held on the screen a while longer: from where it is now
  const longs = () => box.querySelectorAll('[data-state=draft][data-cont][data-report]').length, had = longs(), mark = !stick && markAt(box);
  const els = ds.map(a => inConversation(th, () => draftMessage(a, was.get("draft:" + a.name))));   // the same scope as message(): a run still writing is named as its posts are
  const keep = new Set(els);
  for (const el of was.values()) if (!keep.has(el)) el.remove();
  L.early = [];
  els.filter((el, i) => !above[i]).forEach((el, i) => { const at = L.drafts.children[i]; if (at !== el) L.drafts.insertBefore(el, at || null); });
  els.forEach((el, i) => { if (!above[i]) return; if (el.nextElementSibling !== above[i]) above[i].before(el); L.early.push([el, above[i]]); });
  // a run's steps right under that agent's own reply carry on from it, with no second name over them (the person, 112918544e9c)
  els.forEach((el, i) => { const pv = msgBefore(el); el.toggleAttribute("data-cont", !!pv && !!pv.dataset.key && S.byId?.[pv.dataset.key]?.from === ds[i].name); });
  const row = land && land.at && !L.pin && !penRow(box) && box.querySelector(`:scope > [data-key="${CSS.escape(land.id)}"]`);
  if (row) { if (!swiping()) toPlace(box, row, land.at); L.stuck = false; L.mark = markAt(box); }
  else if (!heldOpen(box) && stick) { L.stuck = true; if (swiping()) L.owe && L.owe(true); else box.scrollTop = box.scrollHeight; }
  else if (mark && longs() > had && !swiping()) { L.mark = mark; holdMark(box); }   // a reply under its writer's last one got its name as it grew long: the line being read stays (k5742)
}
/** The message drawn just above el in the conversation, or null when something else is (a send on its way, Show older, a fold). */
function msgBefore(el) {
  let n = el.previousElementSibling;
  if (!n && el.parentElement === L.drafts) n = L.out && L.out.childElementCount ? null : (L.out || L.drafts).previousElementSibling;
  return n && n.matches("article.msg") ? n : null;
}
/** E11b: while the person's message here waits for its first reply (up to a minute), read just the drafts every 0.3 s,
 *  so the reply's first words show as they are written rather than at the next 1.5 s poll. */
function waitingReply(th) {
  const ps = S.threads.get(th)?.posts || [], last = ps[ps.length - 1], out = outFor(th).filter(x => x.state !== "failed").pop();
  if (last && pageEdit(last)) return false;   // a page edited by hand asks nobody (E43)
  const t = Math.max(out ? out.t : 0, last && last.from === "person" ? last.t : 0);
  return t > now() - MIN && !(last && last.from !== "person" && last.t >= t);
}
/** E41: a reply is being written in this chat right now (the last fast read had one, or the 1.5 s poll saw one): keep reading it
 *  fast to its last word, so a long reply, or a second post in the same run, streams instead of growing in 1.5 s steps. */
function draftLive(th) {
  return !!(L.fast && L.fast.th === th && L.fast.ds.some(d => d.draft)) || (S.live ? S.live.agents : []).some(a => a.alive !== false && a.draft && a.draft.thread === th);
}
/** E42b: an agent is working on this chat (its run is for this thread): read its steps every 0.5 s, so each command shows as it runs. */
function workingHere(th) {
  return (S.live ? S.live.agents : []).some(a => a.alive !== false && a.thread === th) || !!(L.fast && L.fast.th === th && L.fast.ds.length);
}
function fastDrafts(th) {
  if (!th || !can("read") || L.fastTh === th) return;   // its loop runs (L.fastTh is cleared only by the loop that owns it)
  if (!waitingReply(th) && !draftLive(th) && !workingHere(th)) { if (L.fast && L.fast.th === th) { L.fast = null; syncDrafts({ thread: th }, L.box); } return; }
  clearTimeout(L.fastTimer); L.fastTh = th;
  const tick = async () => {
    L.fastTimer = null;
    if (L.fastTh !== th) return;
    if (!L.box || !L.box.isConnected) { L.fastTh = null; return; }
    if (L.th !== th) { L.fast = null; L.fastTh = null; return; }   // the person opened another conversation: this one's reply must not be typed out there (person 11131127c75f)
    try { const sd = streamDrafts(th), ds = sd !== undefined ? sd : await jget("/api/drafts?steps=1&thread=" + encodeURIComponent(th)); if (L.fastTh === th && L.th === th) { L.fast = { th, ds: Array.isArray(ds) ? ds : [] }; syncDrafts({ thread: th }, L.box); } } catch (e) { /* the 1.5 s poll still carries drafts */ }
    if (L.fastTh !== th) return;   // another thread opened: its own loop runs
    if (waitingReply(th)) L.fastTimer = setTimeout(tick, 100);   // E11d: 0.1 s, not 0.3: only while a chat waits for its first reply (a few seconds), and the read is cached per out file
    else if (draftLive(th)) L.fastTimer = setTimeout(tick, 200);   // E41: 0.2 s while a draft grows (the model's text arrives every 0.2 s or less; a read costs under 1 ms)
    else if (workingHere(th)) L.fastTimer = setTimeout(tick, 500);   // E42b: 0.5 s while an agent works here, for its steps (the read is cached per log size)
    else { L.fast = null; L.fastTh = null; syncDrafts({ thread: th }, L.box); }
  };
  L.fastTimer = setTimeout(tick, 0);
}

function sync(c, ctx) {
  const box = document.querySelector("#main .cm-msgs");
  if (box) {
    const isNew = box !== L.box;
    if (isNew) {
      if (L.ro) { L.ro.disconnect(); L.io.disconnect(); }
      L.box = box; L.rebuild = true; L.stuck = true; L.splitWant = true;   // R-1205-g4: the first draw with its messages in may open at a split update
      const penOn = () => document.body.hasAttribute("data-ink-pen"); L.away = null;
      // was: whether the pen was on, when frame() asks before it draws the pen strip
      const onScroll = L.onScroll = was => {
        if (L.box !== box) return;
        // The list got shorter under a reader who was scrolling up, as when a side panel is in and the chat widens again: the browser pushed it to its end, not they
        const put = !L.stuck && !L.pin && L.mark && box.scrollHeight < L.sh && atEnd(box) && performance.now() - L.up < 1000 && !swiping(); if (put) holdMark(box);   // put back less than 60 px off the end: the resize below keeps that gap (L.gap)
        const on = gliding(), still = penStill(box, box.scrollHeight !== L.sh), g = gap(), same = box.scrollHeight === L.sh && box.clientHeight === L.ch; L.gap = same || put ? g : L.gap < NEAR ? Math.min(L.gap, g) : 0; seen();
        if (on) L.swipe = performance.now();   // a scroll under the finger, or the glide after it
        const end = atEnd(box); if (end) L.endTop = box.scrollTop;
        L.stuck = end || (L.stuck && (still || (!(performance.now() - L.hand < 1000) && !swiping())));   // only the reader unsticks it: a scroll the browser makes when a message reflows late (a chart, code) keeps the end; a swipe off it does, however long the finger rested first
        // Counts as at its end and isn't: Find in the browser scrolled it, with no hand on it. Where it stands is kept for the pen coming on (the resize below)
        if (!(was ?? penOn()) && box.offsetTop === L.boxTop) L.away = L.stuck && !end && !L.pin ? markAt(box) : null;
        if (L.stuck && L.unseen) L.unseen = 0;
        if (end) L.heldN = 0;   // seen: what was held back under the pen is no news any more
        setJump();
        cardSeen(box);
        L.saved = L.stuck ? null : { key: L.key, fromEnd: box.scrollHeight - box.scrollTop };
        if (L.pin && L.hand > L.pin.at + 50) L.pin = null;   // the reader scrolled: the opened message is theirs to move
        // with the browser's own anchoring off (phones, Safari), a picture or section that grew above in this same frame is put right first.
        // Only when the list changed height since the mark: a plain scroll has nothing to put right, and on an iPad its scrollTop (a whole
        // number in WebKit) and where the message sits (half pixels) differ by 0.5, which the hold took for a shift and wrote scrollTop in the
        // middle of the reader's swipe: iOS stops the swipe and throws the list back (the person, 12130021fe1e: "still randomly jumps", H4)
        if (!L.stuck && !L.pin && L.mark && !swiping() && getComputedStyle(box).overflowAnchor !== "auto" && box.scrollHeight !== L.mark.sh) holdMark(box, true);
        else if (L.stuck || L.pin || !L.mark || box.offsetTop === L.boxTop) L.mark = L.stuck || L.pin ? null : markAt(box);   // else the pen strip came or went in this frame: the resize below puts the list back by the mark from before it
      };
      const gap = () => box.scrollHeight - box.clientHeight - box.scrollTop; L.gap = 0;   // px above the end at the last scroll; a longer list or a lower box adds nothing
      const seen = () => { L.st = box.scrollTop; L.sh = box.scrollHeight; L.ch = box.clientHeight; };   // where the list stood at the last scroll event or change of size
      seen();
      // One slow frame (a busy iPad) is not the end of a glide: the list stands where nothing here put it, within a second of the last scroll
      const gliding = () => swiping() || (box.scrollTop !== L.st && performance.now() - L.swipe < 1000);
      box.addEventListener("scroll", () => onScroll(), { passive: true });
      for (const t of ["wheel", "touchstart", "pointerdown", "keydown"]) box.addEventListener(t, e => { L.hand = performance.now(); L.up = e.deltaY < 0 && !e.ctrlKey ? L.hand : -1e9; L.fly = 0; L.glide?.finish(); }, { passive: true });   // L.up: the last thing the hand did was turn the wheel up
      // A swipe on an iPad (the person, 12121943ae1e, H4: "chats in h4 keep jimping"): iOS stops a swipe and throws the list back when the
      // page writes scrollTop in it, and the hold above only knew a touch in the last second, so a finger that rested first, or the glide
      // after it lifts, had scrollTop written under it. The swipe is a finger on the list, and the glide: scrolls each within 200 ms of the
      // last, from a finger that moved the list. While it lasts nothing here writes scrollTop; what grew is taken where it is (marked again).
      L.touch = 0; L.swipe = -1e9;
      box.addEventListener("touchstart", () => { L.touch = performance.now(); }, { passive: true });
      box.addEventListener("touchmove", () => { L.touch = L.swipe = performance.now(); }, { passive: true });
      for (const t of ["touchend", "touchcancel"]) box.addEventListener(t, e => { L.touch = e.touches.length ? performance.now() : 0; if (performance.now() - L.swipe < 200) L.swipe = performance.now(); }, { passive: true });
      box.addEventListener("click", e => pinFrom(box, e), true);   // before the control's own click redraws anything
      box.addEventListener("toggle", e => { if (e.target.tagName === "DETAILS" && L.pin && performance.now() - L.pin.at < 100) heldOpen(box); }, true);
      // A drawing's card glides the list up to its sheet (sheet.js letGo). Until it lands nothing here writes scrollTop, as under a swipe: the box
      // growing, a message or a picture landing on the way took the reader back to the end (9 of 19 tries, drive_ink_jump)
      L.fly = 0; box.addEventListener("rc-fly", () => { L.fly = performance.now() + 1500; });
      // A wheel over a page in the chat (artifact.js) scrolls the chat without the chat hearing it; the page tells us, a moment late.
      // If the chat already moved up from the end by then, that was the reader: let go of the end (growth never moves it up).
      box.addEventListener("rc-hand", () => {
        L.hand = performance.now(); L.fly = 0;
        const held = L.owing; if (inkHand()) L.owe && L.owe();
        if (!held && L.stuck && L.endTop != null && box.scrollTop < L.endTop - 4) { L.stuck = false; L.saved = { key: L.key, fromEnd: box.scrollHeight - box.scrollTop }; }
        if (inkHand()) pinHeld(box);   // the pen came down: a message opened before it is let go, and who followed the end still does
      });
      // The box changes size when the composer grows, the keyboard opens or the window moves: stay at the end if that's where it was.
      // Not while the pen is on: the ink chip a stroke adds to the composer would slide the stroke just drawn out from under the pen.
      // On iOS the list scrolls off the main thread, so a resize can come before that frame's scroll event: the mark then sits where the
      // scroll took it, and holding it there as if nothing scrolled threw the reader back mid-swipe (12130021fe1e, a4ce3 121300404973).
      // So a scroll since the mark is counted as one, only when it can be the reader's (a touch or wheel in the last second, no browser
      // anchoring, which moves scrollTop itself); a mark whose row was drawn again still goes back by its row.
      // the end owed while a swipe ran is caught up once it is over; after the pen, only if something was held back (L.late)
      L.late = L.owing = false; L.heldN = 0;
      const owe = late => { if (late) L.late = true; L.owing = true; clearTimeout(L.owed); L.owed = setTimeout(() => { if (L.box !== box) return; if (swiping() || penHeld(box)) return owe(); const due = L.late, n = L.heldN; L.late = L.owing = false; L.heldN = 0;
        if (due && L.stuck && !heldOpen(box)) box.scrollTop = box.scrollHeight;
        else if (n && !L.stuck) { L.unseen += n; setJump(); }   // the reader moved on meanwhile (scrolled up, opened a section): the button says what came in
      }, 250); };
      L.owe = owe;
      const swiped = () => !!L.mark && L.mark.el.isConnected && box.scrollTop !== L.mark.st && performance.now() - L.hand < 1000 && getComputedStyle(box).overflowAnchor !== "auto";
      L.boxTop = box.offsetTop;
      // with the pen on, a change of size owes the end nothing: the first stroke's ink chip slid the message 58 px once the pen had rested
      const held = () => { const late = L.late, h = heldOpen(box); if (h && penOn()) L.late = late; return h; };
      const resized = () => {
        // the pen's strip came, went or wrapped above the list: at its end it stays at its end, at its very top the first message moves down with it, and between the two holdMark keeps the place
        const by = box.offsetTop - L.boxTop; L.boxTop += by;
        // The pen came on over a list somebody's Find had moved off its end: what is on the screen stays. The pen going off doesn't ask: with
        // it on, a list that grew or got narrower has left its end too, and goes back to it
        if (by && L.away && L.stuck && penOn() && !held()) { L.stuck = false; L.mark = L.away; }
        if (penOn()) L.away = null;
        if (by && !held()) { if (L.stuck) { L.gap = 0; if (!swiping()) box.scrollTop = box.scrollHeight; } else if (box.scrollTop <= 0) L.mark = L.pin ? null : markAt(box); }
        if (held()) return; if (!L.stuck) { if (gliding()) L.mark = L.pin ? null : markAt(box); else holdMark(box, swiped()); } else if (swiping()) owe(true); else if (!document.body.hasAttribute("data-ink-pen")) box.scrollTop = box.scrollHeight - (performance.now() - L.up < 1000 && L.gap > 4 && L.gap < NEAR ? box.clientHeight + L.gap : 0); };
      // The last line: a trackpad turned up leaves the end in small steps, and the list went back to the end at each one while a panel slid in beside it (120 px swallowed whole)
      L.resized = () => { resized(); seen(); };
      // The list was scrolled in this same frame and its event is still to come: the place is taken from there, not put back to before it.
      // Not when its height changed: then the browser may have moved it, or a message landed at the end the reader is at
      L.ro = new ResizeObserver(() => { const st = box.scrollTop; if (box.scrollHeight === L.sh && (L.stuck ? st < L.st - 4 : st !== L.st)) onScroll(); L.resized(); });
      L.ro.observe(box);
      box.addEventListener("load", () => { if (L.box === box && !heldOpen(box) && L.stuck) { if (swiping()) owe(true); else box.scrollTop = box.scrollHeight; } }, true);   // a picture arriving grows the list
      L.near = new Set();
      L.io = new IntersectionObserver(es => {
        for (const e of es) { if (e.isIntersecting) { L.near.add(e.target); refreshHead(e.target); } else L.near.delete(e.target); }
      }, { root: box, rootMargin: "800px 0px" });
    }
    const part = !S.history && !S.offline ? "loading" : postsMissing() ? "part" : "all";   // an empty chat says which it is: still loading, a part that didn't load, or no messages
    if (part !== L.part) { if (L.part && L.all && !L.all.length) L.rebuild = true; L.part = part; }
    const fsig = S.foci ? (S.foci.foci || []).map(f => f.id + ":" + f.name).join() : "";   // a focus chip names its focus: redraw once the foci arrive
    if (fsig !== L.fociSig) { if (L.fociSig !== undefined && L.all && L.all.some(p => p.tags && p.tags.length)) { L.rebuild = true; L.keep = true; } L.fociSig = fsig; }
    const wsig = L.th + ":" + workingIn(L.th);   // Retry shows once the run here ends, which brings no post of its own
    if (wsig !== L.workSig) { if (L.workSig && L.workSig.startsWith(L.th + ":") && (V.retry || V.edit)) { L.rebuild = true; L.keep = !L.stuck && !atEnd(box); } L.workSig = wsig; }
    // E12: a new post can move the Edit and Retry buttons or add a version: draw the list again, where the reader is (at the end if there)
    // Only when they do: a full redraw on every reply made each message in the chat new again, and the reply flashed as it landed
    if (!L.rebuild && L.pend.length) {
      versioned(L.all);   // Edit or Retry on a new post is drawn with it; on one already drawn (a run that ended, say) only a redraw puts it there
      const moved = [[V.edit, "edit"], [V.retry, "retry"]].some(([id, k]) => id && !L.pend.some(p => p.id === id) && !box.querySelector(`[data-key="${CSS.escape(id)}"] .msg-${k}`));
      if (moved || V.info.size || V.wait || L.pend.some(p => p.edit_of || p.retry_of || L.fold.has(p.id))) { L.rebuild = true; L.keep = !L.stuck && !atEnd(box); }
    }
    if (L.pend.length) landing(box);
    // under the Write page a full redraw waits until it closes (the person, 120117330a61: the first Pencil stroke redrew all of this, ~0.5 s)
    if (L.rebuild && inkPage()) { /* drawn on close: ink:change below */ }
    else if (L.rebuild) {
      const fromEnd = L.keep ? box.scrollHeight - box.scrollTop : isNew && L.saved && L.saved.key === L.key ? L.saved.fromEnd : null, at = L.keep ? readAt(box) : null;
      const back = L.backTo; L.backTo = null;
      paint(box, ctx);
      L.rebuild = false; L.keep = false;
      syncOut(c, box);
      if (heldOpen(box)) { /* the message opened stays where it was */ }
      else if (back) { if (!putBack(box, [back.key, box.getBoundingClientRect().top + back.off])) box.scrollTop = box.scrollHeight - back.fromEnd; L.stuck = atEnd(box); }   // the search closed: where the reader was
      else if (fromEnd != null) { if (!putBack(box, at)) box.scrollTop = box.scrollHeight - fromEnd; L.stuck = atEnd(box); }
      else if (L.splitWant && !L.jumpTo && splitOpen(box)) { /* opened at the top of a For you post's own update */ }
      else { box.scrollTop = box.scrollHeight; L.stuck = true; }
      if (L.splitWant && !box.querySelector(":scope > .cm-held")) L.splitWant = false;   // once, on the first draw past Loading
      if (L.jumpTo && L.wantTh && c.thread !== L.wantTh) L.jumpTo = null;   // another conversation was opened while a linked message was still being read in
      const far = L.jumpTo && L.wantTh && S.byId[L.jumpTo];
      if (far && far.th !== c.thread) { const id = L.jumpTo; L.jumpTo = null; queueMicrotask(() => jumpTo(id)); }   // the link names another conversation than the message is in
      if (L.jumpTo) {
        const id = L.jumpTo, sel = `[data-key="${CSS.escape(id)}"]`, p = S.byId[id]; let el = box.querySelector(sel);
        if (!el && p) {   // older than what is drawn, or hidden by the Show setting: draw down to it (one more paint), or show everything
          const i = L.all.indexOf(p);
          if (L.fold.has(id) && !FOLD_WANT.has(id)) { FOLD_WANT.add(id); paint(box, ctx); el = box.querySelector(sel); }
          if (!el && i >= 0 && L.all.length - i > C.limit) { C.limit = L.all.length - i + 20; paint(box, ctx); el = box.querySelector(sel); }
          else if (i < 0 && showMask() !== SHOW.ALL && L.src.includes(p)) { setShow(SHOW.ALL, ctx); return; }
        }
        const held = !el && (SH.get(L.th) && SH.get(L.th).wait || box.querySelector(":scope > .cm-held"));   // the messages wait for the one-line rule on a first visit, or for the rest of an old chat's words: keep the jump until they are drawn
        const unread = !p && L.wantTh && (!S.history || postsMissing()) && !(L.hand > L.wantAt);   // a linked message older than the part of the board read first: it lands with the rest, unless the reader has started reading
        if (!held && !unread) { const at = L.placeAt; L.jumpTo = L.placeAt = null; if (el) at && at[1] === id ? settle(box, at) : flash(box, el); }
      }
      setJump();   // drawn hidden, and a list that stays where it was brings no scroll to show it again
      L.mark = L.stuck || L.pin ? null : markAt(box);
      // Not the jump button: it shows partway through a jump up the chat (an ink card's), and its new size read as growth sent the list back to the end (drive_ink).
      for (const el of box.children) if (el !== L.jump) L.ro.observe(el);   // a message that grows after it lands (a table or code drawn late) keeps the list at its end
    } else if (L.pend.length) {
      const stick = atEnd(box) || L.stuck;
      box.querySelector(":scope > .empty")?.remove();
      pagesOf(versioned(L.all));   // E12: Edit and Retry move to the newest message and reply; E13: a page posted again repaints its older copies
      for (const b of box.querySelectorAll(".msg-vact")) { const k = b.closest("[data-key]")?.dataset.key; if (k !== V.edit && k !== V.retry) b.remove(); }
      const fresh = pageRows(L.pend); L.out.before(...fresh); fresh.forEach(el => el instanceof Element && L.ro.observe(el));
      L.shown += L.pend.length;
      if (heldOpen(box) && L.stuck) L.heldN += L.pend.filter(p => !p.ev && !OUTSIDE.has(p.from)).length;   // under the pen: L.owe follows it once the pen rests
      else if (heldOpen(box)) L.unseen += L.pend.filter(p => !p.ev && !OUTSIDE.has(p.from)).length, setJump();
      else if (stick && swiping()) { L.stuck = true; L.owe && L.owe(true); }
      else if (stick) box.scrollTop = box.scrollHeight;
      else { L.unseen += L.pend.filter(p => !p.ev && !OUTSIDE.has(p.from)).length; setJump(); }
    }
    L.pend = [];
    syncOut(c, box);
    if (c.thread) hushPicks(box, app() ? chatAsks(c.thread) : []);   // the card over the box has the buttons
    syncDrafts(c, box); if (L.land) L.land.late = true; fastDrafts(c.thread);
    refreshHeads(c.thread);
  }
  syncThreads(c, ctx);
}

// The panel over the message box goes once its question is answered. For a reader at the end the messages slide down into its place: they
// dropped its whole height in one frame, half a second after the press.
const DOCK_H = () => document.querySelector("#main .cm-convo>.dock")?.offsetHeight || 0;
/** Before a redraw: how tall the panel is and where the last few messages stand. */
function glideFrom() {
  const box = L.box; if (!box || !box.isConnected || !L.stuck || L.pin) return null;
  return { box, h: DOCK_H(), rows: [...box.children].slice(-8).filter(r => r.dataset.key).map(r => [r.dataset.key, r.getBoundingClientRect().top]) };
}
/** After it: when the panel's height changed, start the list from where it stood and let it slide. A press or a scroll ends the slide (L.glide). */
function glide(was) {
  const box = L.box; if (!was || was.box !== box || !L.stuck || L.pin || was.h === DOCK_H() || swiping() || document.body.hasAttribute("data-ink-pen")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.hasAttribute("data-still")) return;
  L.glide?.cancel(); L.glide = null; box.scrollTop = box.scrollHeight;
  for (const [key, top] of was.rows) {
    const el = box.querySelector(`:scope > [data-key="${CSS.escape(key)}"]`); if (!el) continue;
    const d = el.getBoundingClientRect().top - top; if (d < 4 || d > box.clientHeight) return;   // down only: up, it would show a gap at the top
    L.glide = box.animate([{ transform: `translateY(${-d}px)` }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.2,.7,.2,1)" });
    return;
  }
}

/** Names and read marks change with no new post. Only the head and receipt of a post are morphed, only near the viewport
 *  (at 1700 posts, all of them took half a second); the others catch up as they scroll into view. */
function refreshHeads(th) {
  let sig = S.ver + "|" + marksSig() + "|" + dockSig(th);   // which question or approval stands over the box: its own row says so
  for (const n of L.names) sig += "|" + agentStatus(n).key;
  if (sig === L.heads) return;
  L.heads = sig;
  for (const a of L.near) refreshHead(a);
  // The newest ones too, whatever the observer says: that's where receipts change, and it holds when the page isn't drawn.
  let n = L.out; for (let i = 0; n && i < 40; i++) { n = n.previousElementSibling; if (n && n.matches("article")) refreshHead(n); }
}
function refreshHead(a) {
  if (a._head === L.heads) return;
  a._head = L.heads;
  const p = shownAs(S.byId[a.getAttribute("data-key")]); if (!p) return;
  const ap = approvalLine(p);   // an approval line (rootword.js) is redrawn whole: what it says changes with root's record, and it may only now have become one
  if (ap || a.classList.contains("msg-appr")) { const n = ap || message(p, L.opts); n.dataset.show = a.dataset.show || ""; n._head = L.heads; const b = morph(a, n); b._head = L.heads; return; }
  if (!a.querySelector(":scope > .msg-cutran")) { const n = cutRan(p), c = n && a.querySelector(":scope > .msg-c"); if (c) c.before(n); }   // E203o: the stopped step shows as soon as the stop is logged
  const hd = a.querySelector(":scope > .msg-h, :scope > .msg-c > .msg-h"), rc = a.querySelector(":scope > .msg-rc, :scope > .msg-c > .msg-rc");
  if (hd) morph(hd, L.opts.showThread === false ? inConversation(p.th, () => messageHead(p, L.opts)) : messageHead(p, L.opts));   // the same scope as message(), or a refresh renames the agent
  if (rc) morph(rc, messageReceipt(p));
  const fl = a.querySelector(":scope > .msg-files, :scope > .msg-c > .msg-files");   // a design's revision and picture, a document's notes: known after the message was drawn
  if (fl && fl.querySelector("[data-dsg], [data-kind=doc]")) { const n = messageFiles(p); if (n) morph(fl, n); }
  const ws = a.querySelector(":scope > .msg-c > .msg-wordslot"), wn = ws && wordAct(p);   // the Approve button goes once the person has pressed
  if (wn) morph(ws, wn);
}

// ---- the thread list ----
/** The part of a post around the first word found, so the word is still in view when the row cuts it off. */
function snippet(p, ws) {
  const line = s => mdPlain(s).replace(/^\s*[-*•]\s+/gm, "").replace(/\s+/g, " ").trim(), spot = t => { const lc = t.toLowerCase(); return Math.min(...ws.map(w => lc.indexOf(w)).filter(i => i >= 0)); };
  const raw = displayText(p); let text = line(fenceWords(raw)), at = spot(text);
  if (at === Infinity) { const t = line(raw), i = spot(t); if (i !== Infinity) { text = t; at = i; } }   // the word stands inside a block: its own text, so the match shows
  if (at === Infinity) return short(text, 70);
  // one short word before the match, not 16 letters: the rail cuts the row at about 30 letters, name included, so "…it costs about $3,70…" hid the match (E202 outside read, E201d drive)
  let from = Math.max(0, at - 8); const sp = text.indexOf(" ", from);
  if (from && sp >= 0 && sp < at) from = sp + 1;
  return markWords((from ? "…" : "") + text.slice(from, from + 90), ws);
}
const authorName = n => (n === "person" ? "You" : plainName(n));
// who wrote a found line, as the conversation itself names them ("You", "Agent", "Agent B"), not the code id "ab12c" (E201d, GAPS row 27)
const whoSaid = (th, n) => (n === "person" ? "You" : app() ? inConversation(th, () => capFirst(agentLabel(n))) : authorName(n));
const tierLead = th => (app() ? null : h("span", { class: "ref-sw", "data-tone": tier(tierOf(th)).tone, title: tier(tierOf(th)).label }));

/** Threads with a post holding every word (a word in the thread's own name counts for all its posts). Looks through all of them. */
function searchRows(c, ctx, ws) {
  const open = (name, q) => () => { if (name === (c.thread ?? null)) C.q = q; else C.next = q; ctx.update(); };
  let total = 0; const found = [], busy = wordsBusy(ws);
  for (const d of S.threads.values()) {
    if (!theirs(d) || d.name === SIDE_THREAD) continue;
    const lc = (d.name + " " + threadTitle(d.name)).toLowerCase(), rest = ws.filter(w => !lc.includes(w));
    if (!rest.length) { total += d.posts.length; found.push({ d, hits: d.posts, rest }); continue; }
    const hits = d.posts.filter(p => rest.every(w => hit(p, w)));
    if (hits.length) { total += hits.length; found.push({ d, hits, rest }); }
  }
  found.sort((a, b) => a.rest.length - b.rest.length || b.hits.at(-1).t - a.hits.at(-1).t);   // a title or id that holds every search word before a thread that matched only in its posts (ae868, sidebar-sim)
  const all = C.tq.trim(); fillIds(found.slice(0, 60).filter(f => f.rest.length).map(f => f.hits.at(-1).id));   // so each row shows the words found
  return [
    busy && S.history ? { key: "(looking)", dim: true, title: "Still loading older messages" } : wordsBad(ws) ? { key: "(older)", dim: true, title: "Older messages didn't load.", onClick: wordsAgain } : null,
    simpleOn() ? (postsMissing() ? { key: "(loading)", dim: true, title: found.length ? "Older messages are missing" : PART } : S.history ? null : { key: "(loading)", dim: true, title: found.length ? "Still loading older messages" : "Nothing yet, still loading older messages" }) : { key: "(everything)", href: href("comms", "~all"), title: "All messages", text: (found.length ? `${plural(total, "match", "matches")} in ${plural(found.length, app() ? "conversation" : "thread")}` : postsMissing() ? PART : S.history ? "Nothing matches" : "Nothing yet") + (postsMissing() ? (found.length ? ", older messages missing" : "") : S.history ? "" : ", still loading older messages"), current: c.all, onClick: () => { if (c.all) C.q = all; else C.next = all; ctx.update(); } },
    ...found.map(({ d, hits, rest }) => ({ key: d.name, href: threadHref(d.name), current: c.thread === d.name, title: railTitle(d.name), own: true, meta: ago(hits.at(-1).t).replace(" ago", ""),
      lead: tierLead(d.name), onClick: open(d.name, rest.join(" ")),
      text: rest.length ? [`${hits.length > 1 ? hits.length + " · " : ""}${whoSaid(d.name, hits.at(-1).from)}: `, snippet(hits.at(-1), rest)] : `${d.posts.length} · name matches` })),
  ];
}

const NEED = new Set(["asks", "foryou", "stuck", "failed", "limited"]);
// A greyed row says so in words, and why on hover: the agents' guess that the person needn't look at it any more.
const fadeWhy = th => { const m = tmeta(th); return m.fadedBy ? `Marked by ${m.fadedBy === "auto" ? "the hive" : m.fadedBy}${m.fadedWhy ? ": " + m.fadedWhy : ""}. Write in it, or choose Needed again under More, and it comes back.` : "You marked this as not needed. Write in it, or choose Needed again under More, and it comes back."; };
const fadeTag = th => (faded(th) ? h("span", { class: "tm-faded", title: fadeWhy(th) }, "Likely not needed") : null);
// Needs you holds exactly what the one list counts (core/needs.js): a row there and a count that disagree was the R6 review's first finding.
// The new look has no Important section, star or filter (the person, 112814511023: "i never use important filtering"): a marked row sits where it would anyway.
const secOf = (th, st) => (pinned(th) ? "pin" : important(th) && !archived(th) && !lookA() ? "imp" : archived(th) ? "arch" : st && waitsOn(th) ? "need" : "rest");
// "@question" in the side search asks the sidebar agent (dash.py, side_ask): a normal agent in the hidden thread `side` that answers in one line, shown here, and brings threads up with `hive show` into the box above the list.
// Enter sends it; plain words search as before. A sign-in that can't post can't wake an agent, so it asks Haiku which threads fit (thread_find.py).
const AI = { q: "", st: "", res: [], tag: "", at: 0 };
const AI_WAIT = 2 * MIN;
const aiQ = () => (C.tq.trim().startsWith("@") ? C.tq.trim().slice(1).trim() : "");
async function aiAsk(ctx) {
  const q = aiQ(); if (!q || (AI.q === q && AI.st && AI.st !== "error")) return;
  Object.assign(AI, { q, st: "loading", res: [], tag: "", at: now() }); ctx.update();
  try {
    if (can("post")) { const r = await apiPost("/api/side-ask", { q }); if (AI.q === q) Object.assign(AI, { st: "asked", tag: r.tag }); }
    else { const r = await jget("/api/thread-find?q=" + encodeURIComponent(q)); if (AI.q === q) Object.assign(AI, r.error ? { st: "error" } : { st: "done", res: r.threads || [] }); }
  } catch (e) { if (AI.q === q) AI.st = "error"; }
  ctx.update();
}
/** The agent's post that answers the question asked: it starts with the question's tag. Its text without the tag, and who wrote it. */
function aiAnswer() {
  const d = AI.tag && S.threads.get(SIDE_THREAD), head = `[${AI.tag}]`;
  const p = d && d.posts.find(p => !SYS.has(p.from) && String(p.text).trim().startsWith(head));
  return p ? { from: p.from, at: p.t, text: mdPlain(String(p.text).trim().slice(head.length)).trim() } : null;
}
/** The person's own exchanges that hold the question's words (core/yours.js): the first answer, before any agent is asked. Up to four. */
function yoursHits(q, c) {
  const hits = yoursSearch(q).slice(0, 4);
  return hits.map(p => ({ key: "y:" + p.id, href: threadHref(p.th), current: c.thread === p.th, title: (p.from === "person" ? "You" : plainName(p.from)) + " in " + threadTitle(p.th),
    meta: ago(p.t).replace(" ago", ""), text: short(yoursText(p), 160), onClick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); jumpTo(p.id); } }));
}
function aiRows(c) { const q = aiQ(); return [...(q ? yoursHits(q, c) : []), ...askRows(c)]; }
function askRows(c) {
  const q = aiQ(), note = (title, text, extra) => [{ key: "(ai)", title, text, href: null, ...extra }];
  if (!q) return note("Ask anything", "Type your question, then press Enter");
  if (AI.q !== q || !AI.st) return note("Press Enter to ask", can("post") ? "An agent looks it up and answers here" : "Haiku reads the conversations and picks the ones that fit");
  if (AI.st === "error") return note("Couldn't ask", "Try again: press Enter");
  if (AI.st === "done") {
    const rows = AI.res.filter(r => S.threads.has(r.thread)).map(r => { const d = S.threads.get(r.thread);
      return { key: r.thread, href: threadHref(r.thread), current: c.thread === r.thread, title: railTitle(r.thread), own: true, meta: railAge(d), lead: tierLead(r.thread), text: r.why || "fits" }; });
    return rows.length ? rows : note("Nothing fits", "Try other words");
  }
  const a = aiAnswer();
  if (!a) return now() - AI.at < AI_WAIT ? note("Looking…", "An agent is looking it up") : note("No answer yet", "It shows here if it comes. Claude may be at its limit");
  const also = (S.shown || []).filter(r => r.from === a.from && r.at * 1000 >= AI.at - 5000 && S.threads.has(r.thread));   // the app's box above the list holds these; the developer look has no box
  return [...note(q, a.text, { whole: true }), ...(app() ? [] : also.map(r => ({ key: r.thread, href: threadHref(r.thread), current: c.thread === r.thread, title: railTitle(r.thread), own: true, text: r.why || "" })))];
}
// By focus: a conversation sits under its focus (core/foci.js: the tag, the focus's own thread, else its parent's), the rest under Other.
const byFocusOn = () => app() && !simpleOn() && !C.imp && C.view === "focus";
// Everything in no focus, the person's own chats and untagged work alike, is one list, "Other" ("f:"), under the foci, newest first and never folded
// (the person, 11081454b6bd: Misc and Conversations were two names for the same thing). A helper follows the chat it came from up its chain.
const focusSec = th => { let x = th; for (let i = 0; i < 8 && x; i++) { const f = focusOf(x); if (f) return "f:" + f; x = threadParent(x); } return "f:"; };
function threadRows(c, ctx) {
  if (C.tq.trim().startsWith("@")) return aiRows(c);
  const ws = words(C.tq);
  if (ws.length) return searchRows(c, ctx, ws).filter(Boolean);
  const t = now(), mask = showMask(), ran = new Set(S.live ? S.live.agents.map(a => a.thread) : []);
  // Pinned ones are always listed; archived ones go to their own fold at the end, unless something new is for the person (threads: a3100).
  let ds = [...S.threads.values()].filter(d => pinned(d.name) || important(d.name) || ((threadKinds(d) & mask) && theirs(d)) || d.name === c.thread);
  if (C.scope === "recent" && !simpleOn()) ds = ds.filter(d => pinned(d.name) || important(d.name) || archived(d.name) || d.last > t - (app() ? 7 : 1) * DAY || ran.has(d.name) || d.name === c.thread || (app() && threadState(d.name, seen).key === "asks"));
  if (C.imp) ds = ds.filter(d => important(d.name));
  if (C.hideFaded && app()) ds = ds.filter(d => !faded(d.name) || workingIn(d.name) || d.name === c.thread);   // live work stays in sight (IM-1b)
  const flat = !app() || C.imp || C.view === "recent";
  // A thread an agent started from a listed conversation folds under it (the person, 110601450d55: one chat made eight side entries
  // and the original got lost). A root is the top of its chain among the listed ones; its row sorts by the latest activity in the family.
  // By focus, the chain stops where the focus changes: a focus's own thread was started from some other conversation (the planning
  // one, 110400119446), and following that link put every focus and its helpers in one fold under Misc (the person, 110803020bbe).
  const listed = new Map(ds.map(d => [d.name, d]));
  const topic = byFocusOn() ? focusSec : null;
  const rootOf = d => { let x = d; for (let i = 0; i < 8; i++) { const p = listed.get(threadParent(x.name) || ""); if (!p || p === d || (topic && topic(p.name) !== topic(x.name))) break; x = p; } return x; };
  const kidsOf = new Map(), act = new Map();
  if (!flat) for (const d of ds) { const r = rootOf(d); if (r !== d) { (kidsOf.get(r.name) || kidsOf.set(r.name, []).get(r.name)).push(d); act.set(r.name, Math.max(act.get(r.name) || r.last, d.last)); } }
  const roots = ds.filter(d => flat || rootOf(d) === d);
  roots.sort((a, b) => (act.get(b.name) || b.last) - (act.get(a.name) || a.last));
  const mk = d => {
    const lp = shownAs(d.posts[d.posts.length - 1]), live = ran.has(d.name);
    // The developer route keeps its one-line log row: 100+ threads have to fit.
    if (!app()) {
      const who = lp.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return { key: d.name, href: threadHref(d.name), current: c.thread === d.name, title: railTitle(d.name), own: true, meta: railAge(d),
        lead: [tierLead(d.name), live ? h("span", { title: "an agent is on this thread now" }, statusDot("working", { live: true })) : null],
        text: `${d.posts.length} · ${lp.from}: ${short(mdPlain(lp.text).replace(new RegExp("^(@\\S+\\s+)*" + who + ":\\s*"), ""), 60)}`, sec: secOf(d.name, null), dim: faded(d.name) };
    }
    // The row says where the conversation stands in the mark and the word the top of its chat says it in (stand(), model.js threadStand), so the list
    // never says less or other than the chat it opens (HA-11; the board on 2026-11-16: 30 of 54 rows said nothing where the chat's top said Done,
    // Waiting on others, Asked earlier, Needs you, Stopped or Blocked). A conversation nothing was written about stands on who wrote last (HA-21: Replied, Quiet, or
    // Not picked up when the person wrote last and no agent read it), so only one with no message at all has a plain mark and no word.
    const s = stand(d.name), par = flat && threadParent(d.name), sLine = standLine(s);
    const say = inConversation(d.name, () => railSay(rowSays(lp))), fd = inConversation(d.name, () => fadeTag(d.name));
    const tag = standWord(s, sLine);
    const from = par ? [h("span", { class: "tm-from", title: "A side conversation, started from " + threadTitle(par) }, "from " + short(threadTitle(par), 28)), " · "] : null;
    const fresh = d.name !== c.thread && d.name !== sideChat() && !(s && s.running) && newAnswer(d.name);   // the side list's mark (laRail), in the full list too
    return { key: d.name, href: threadHref(d.name), current: c.thread === d.name, title: railTitle(d.name), own: true, meta: railAge(d),
      lead: [tierLead(d.name), standMark(s)],
      text: [from, fresh ? [h("span", { class: "cm-ans", title: "New answer since you last opened it" }, "new"), " · "] : null, d.name !== c.thread && d.name !== sideChat() && hasDraft(d.name) ? [h("span", { class: "cm-draft", title: "You left unsent text in this conversation" }, "Draft"), " · "] : null, tag, tag ? " · " : null, fd, fd ? " · " : null, lp.from === "person" ? ["You: ", ...lit(say)] : SYS.has(lp.from) ? say : lit(say)], sec: secOf(d.name, true), dim: faded(d.name) };   // no agent code on the row: the conversation names its agent
  };
  const dress = (r, th = r.key.replace(/~recent$/, "")) => {
    const im = important(th), pn = pinned(th), m = tmeta(th);
    if (im && !lookA()) r.lead = [h("span", { class: "tm-imp", title: m.impWhy ? `Important, from ${m.impBy || "an agent"}: ${m.impWhy}` : m.impBy ? `Important, marked by ${m.impBy}` : "Important" }, icon("star")), r.lead];
    if (pn && !im) r.lead = [h("span", { class: "tm-pin", title: "Pinned to the top" }, icon("pin")), r.lead];   // star and pin are set from the conversation's title menu (R6 review: two hover buttons on every row was clutter)
    if (app() && !simpleOn() && can("post")) r.acts = rowMore(th, ctx);   // the person, 11081252a9c1 / 110812537bec: one ⋯ on the right of the row, on hover, with pin, star, archive, not needed
    return r;
  };
  // Recent holds every conversation by last activity, so a pinned, important or needs-you one also keeps its place there (the person, 11060006f821):
  // a second row built fresh, since a row's icons are DOM nodes and one node can sit in one place only. Archived ones stay in their fold.
  // Helpers sit in a fold under the conversation they came from, in its Recent row; one that needs the person also keeps its own
  // row in Needs you (or Pinned, Important), so nothing waiting on them hides in a fold. The current conversation's fold is open.
  const kidRows = (d, sec) => {
    const kids = kidsOf.get(d.name) || []; if (!kids.length) return [];
    const open = KIDS.has(d.name) || kids.some(k => k.name === c.thread), { parts } = kidCount(kids.map(k => k.name));   // counted as their rows say it
    return [{ key: d.name + "~kids", sec, href: null, depth: 1, whole: true, expanded: open, title: plural(kids.length, "side conversation"), meta: parts.length > 1 ? h("span", { title: parts.join(" · ") }, parts[0]) : parts[0] || null,   // first part only, the rest in the tooltip
      lead: h("span", { class: "cm-stand-ch", "data-open": open ? "" : null }, icon("chevron-down")),
      onClick: e => holdScroll(e.currentTarget, () => { KIDS.has(d.name) ? KIDS.delete(d.name) : KIDS.add(d.name); ctx.update(); }) },
      ...(open ? kids.sort((a, b) => b.last - a.last).map(k => dress({ ...mk(k), key: d.name + "/" + k.name, sec, depth: 2 }, k.name)) : [])];
  };
  const rowsOut = !app() ? ds.map(mk) : roots.flatMap(d => {
    const r = dress(mk(d)), kids = kidsOf.get(d.name) || [], rest = topic ? topic(d.name) : "rest";   // by focus, "the rest" is the conversation's focus
    if (r.sec === "rest" || (topic && (r.sec === "imp" || r.sec === "need"))) r.sec = rest;   // By focus there are no Important or Needs you sections (the person, 11081223f77a): the row stays under its focus, its star and state tag still show
    const own = kids.filter(k => !["rest", "arch"].includes(secOf(k.name, threadState(k.name, seen))) && !(topic && ["imp", "need"].includes(secOf(k.name, threadState(k.name, seen))))).map(k => dress(mk(k)));   // a helper's own row where it needs the person
    if (C.imp || r.sec === rest || r.sec === "arch") return [r, ...kidRows(d, r.sec), ...own];
    return [r, dress({ ...mk(d), key: d.name + "~recent", sec: rest }), ...kidRows(d, rest), ...own];
  });
  if (topic && S.foci) noteMoves(rowsOut, c);   // not before the foci are read: every row would seem to move out of Other
  if (L.here && !topic) for (const r of rowsOut) if (r.href && focusSec(r.key.replace(/~recent$/, "").split("/").pop()) === L.here) r.here = true;   // Recent, with a focus page open beside it: its conversations marked
  if (!app()) rowsOut.unshift({ key: "(everything)", href: href("comms", "~all"), title: "Everything", text: `${S.posts.length} posts, newest last`, current: c.all });
  return rowsOut;
}
// A chat filed under a focus after it was listed elsewhere (the person, 112814511023: "i create a new chat and it goes in other and then it disappears
// ... maybe when chats get moved it should like open the focus and shade it until i open it"). The section each conversation was last listed in is
// kept in this browser; when it changes from Other to a focus, that focus's section opens and the row is shaded and says "Moved here" until the chat is opened.
const MOVE_KEY = "hive.comms.moves";
const MV = (() => { try { const o = JSON.parse(localStorage.getItem(MOVE_KEY) || "{}"); return { at: o.at || {}, moved: o.moved || {} }; } catch (e) { return { at: {}, moved: {} }; } })();
function noteMoves(rows, c) {
  let dirty = false;
  for (const r of rows) {
    if (!r.href || !r.sec || !r.sec.startsWith("f:") || r.depth) continue;
    const th = r.key.replace(/~recent$/, ""), was = MV.at[th];   // a pinned chat is listed here as name~recent
    if (was !== r.sec) { MV.at[th] = r.sec; dirty = true;
      if (was === "f:" && r.sec !== "f:" && th !== c.thread) { MV.moved[th] = r.sec; if (FOLD.delete(r.sec)) saveFold(); } }
    if (th === c.thread && MV.moved[th]) { delete MV.moved[th]; dirty = true; }
    if (MV.moved[th] === r.sec) { r.moved = true; r.text = [h("span", { class: "tm-moved" }, "Moved here"), " · ", r.text]; }
  }
  for (const o of [MV.at, MV.moved]) for (const th of Object.keys(o)) if (!S.threads.has(th)) { delete o[th]; dirty = true; }
  if (dirty) try { localStorage.setItem(MOVE_KEY, JSON.stringify(MV)); } catch (e) { /* this page only */ }
}
const KIDS = new Set();   // conversations whose helper fold is open, this page only
// The button that shows a chat's side conversations under its row in the list; it says whether they are shown (WCAG 4.1.2). A press changes it at once: the
// panel beside the chat is drawn again up to 0.4 s later, and a button that seems not to have worked gets pressed again.
const kidsWord = on => on ? "Hide in list" : "Show in list";
const kidsButton = (th, o = {}) => {
  const say = (b, on) => { b.setAttribute("aria-expanded", String(on)); return b; }, on = KIDS.has(th);
  return say(button(kidsWord(on), (e, b) => { const show = !KIDS.has(th); KIDS[show ? "add" : "delete"](th); b.textContent = tr(kidsWord(show)); say(b, show); L.ctx && L.ctx.update(); }, { size: "s", ...o }), on);
};
// Folded sections (the person, 11040202d77c): kept in this browser.
const FOLD_KEY = "hive.comms.folded";
const FOLD = new Set((() => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || "[]"); } catch (e) { return []; } })());
// First visit in this browser (nothing saved yet): every section starts collapsed (the person, 1108133751d8).
let foldFresh = (() => { try { return localStorage.getItem(FOLD_KEY) === null; } catch (e) { return false; } })();
function saveFold() { try { localStorage.setItem(FOLD_KEY, JSON.stringify([...FOLD])); } catch (e) { /* this page only */ } }
// Collapse or expand all (the person, 11061437ab67): the section heads and the helper folds in the list now. syncThreads fills L.foldSecs and L.foldKids.
// Which way it goes follows the sections, so a list with most of them open offers Collapse all; a list with no heads goes by its helper folds.
// HA-18: the open conversation always has a row. When every section that holds it is folded, the first of them opens for this visit (L.lift); FOLD,
// the person's own choice, is not touched, so the fold is back when they leave. Folding it again during the visit keeps it shut until the next one.
// A section once opened so stays open for the visit, so opening another one that holds the conversation does not fold it again (k2408: run_important).
const VISIT = { conv: undefined, shut: new Set(), lift: null };
const isShut = k => FOLD.has(k) && k !== L.lift;
const foldShut = () => { const ss = L.foldSecs || [], ks = L.foldKids || []; return ss.length ? ss.every(isShut) : !ks.some(n => KIDS.has(n)); };
const foldWord = () => foldShut() ? "Expand all" : "Collapse all";
const foldNone = () => !(L.foldSecs || []).length && !(L.foldKids || []).length;
function foldAll(ctx) {
  const open = foldShut(), ss = L.foldSecs || [], ks = L.foldKids || [];
  if (open) { ss.forEach(k => FOLD.delete(k)); ks.forEach(n => KIDS.add(n)); }
  else { ss.forEach(k => FOLD.add(k)); KIDS.clear(); if (L.lift) VISIT.shut.add(L.lift); }
  saveFold(); ctx.update();
}
// The list in parts: Pinned, Needs you, the rest, and a link to the Archived page at the end (#comms/~archived). A search is one list.
// By focus the rest is one section per focus ("f:<id>") in the home cards' order, every focus listed (its "+" starts a conversation in it), then
// Other ("f:"), every conversation in no focus, last and always open.
// The person's order of the foci (the person, 1108031067f6): drag a focus's heading in the list, or a card's head on the home, onto another; one order serves both.
// Without a mouse: Alt+Up/Down on a focus heading, or the card's move buttons. Other stays last and doesn't move.
const DND = { id: null, el: null, at: 0 }, DND_TYPE = "text/x-h2-focus";
const dropMark = el => { if (DND.el && DND.el !== el) DND.el.removeAttribute("data-drop"); DND.el = el; };
function moved(err, ctx) { if (err) C.err = oops((lookA() ? "Couldn't move the project:" : "Couldn't move the focus:"), err); ctx.update(); }
/** Drag-and-drop props for a focus's section (rail) or card (home): `grab` goes on the handle, `drop` on the whole block. */
function focusDnd(fid, ctx) {
  if (!fid || !can("post")) return { grab: {}, drop: {} };
  const isMe = e => DND.id && DND.id !== fid && e.dataTransfer && [...(e.dataTransfer.types || [])].includes(DND_TYPE);
  const after = (e, el) => { const r = el.getBoundingClientRect(), side = r.width < el.parentElement.getBoundingClientRect().width * 0.75;   // cards side by side: left or right half; a list: top or bottom
    return side ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2; };
  return {
    grab: { draggable: "true",
      ondragstart: e => { DND.id = fid; DND.at = Date.now(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(DND_TYPE, fid); e.dataTransfer.setData("text/plain", fid); e.stopPropagation(); },
      ondragend: () => { DND.id = null; dropMark(null); } },
    drop: {
      ondragover: (e, el) => { if (!isMe(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; dropMark(el); el.setAttribute("data-drop", after(e, el) ? "after" : "before"); },
      ondragleave: (e, el) => { if (!el.contains(e.relatedTarget)) { el.removeAttribute("data-drop"); if (DND.el === el) DND.el = null; } },
      ondrop: (e, el) => { if (!isMe(e)) return; e.preventDefault(); e.stopPropagation(); const id = DND.id, aft = after(e, el); DND.id = null; dropMark(null); el.removeAttribute("data-drop");
        const ids = foci().map(f => f.id).filter(x => x !== id), i = ids.indexOf(fid);
        moveFocus(id, { before: aft ? ids[i + 1] || null : fid }).then(err => moved(err, ctx)); } } };
}
/** Alt+Up / Alt+Down on a focus's heading moves it one place (the keyboard way to drag). */
const focusKeys = (fid, ctx) => !fid || !can("post") ? null : e => {
  if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
  e.preventDefault(); moveFocus(fid, { step: e.key === "ArrowUp" ? -1 : 1 }).then(err => { moved(err, ctx); requestAnimationFrame(() => { const a = document.querySelector(`#main .tm-sec[data-sec="f:${fid}"] .tm-sec-link`); if (a) a.focus(); }); });
};
const SECS = [["pin", "Pinned"], ["imp", "Important"], ["need", "Needs you"], ["rest", null]];
// Recent view: Important shows its 10 newest rows; the rest sit behind an "N more" row (sidebar-sim, a9ac6/ae868).
let impAll = false;
const IMP_CAP = 10, capImp = (k, rows) => k === "imp" && C.view === "recent" && !impAll && rows.length > IMP_CAP ? rows.filter((r, i) => i < IMP_CAP || r.current) : rows;   // the open conversation keeps its row (HA-18)
const moreImp = (k, rows, ctx) => k === "imp" && C.view === "recent" && !impAll && rows.length > IMP_CAP
  ? h("button", { type: "button", class: "tm-sec-more meta", onclick: () => { impAll = true; ctx.update(); } }, `${rows.length - IMP_CAP} more`) : null;
function sections(rs, ctx, opts) {
  if (words(C.tq).length) return list(rs, opts);
  const by = { pin: [], imp: [], need: [], rest: [], arch: [] }, tops = [];
  const byFocus = byFocusOn();
  if (byFocus) for (const f of fociOrder()) { const k = "f:" + (f.id || ""); if (!by[k]) { by[k] = []; tops.push(k); } }
  for (const r of rs) { const k = r.sec || "rest"; if (k.startsWith("f:") && !by[k]) { by[k] = []; tops.push(k); } (by[k] || by.rest).push(r); }
  // The rail's Focus view puts the focuses in the List's groups, Needs you first, while the home shows the List (the cards keep the person's own order, which the rail then keeps too), and marks each with the List's own dot (HA-7: one function, groupStand).
  const stands = new Map(); if (byFocus) for (const k of tops) { const f = k === "f:" ? null : focusById(k.slice(2)); if (f) stands.set(k, groupStand(f)); }
  const order = new Map(tops.map((k, i) => [k, k === "f:" ? 1e9 : (stands.get(k) && fociView() === "list" ? stands.get(k).at : 0) * 1e4 + i])); tops.sort((a, b) => order.get(a) - order.get(b));
  const label = k => k === "f:" ? (lookA() ? "Chats" : "Other") : focusName(focusById(k.slice(2)) || { name: k.slice(2) });
  const parts = [...(C.view === "recent" ? [SECS[0], SECS[2], SECS[1]] : SECS.slice(0, 3)), ...tops.map(k => [k, label(k)]), SECS[3]].filter(([k]) => by[k].length || (byFocus && k.startsWith("f:") && k !== "f:")), heads = parts.length > 1 || by.pin.length;
  L.foldSecs = heads ? parts.map(([k]) => k).filter(k => k !== "f:") : [];   // Other has no fold
  if (foldFresh && heads) { foldFresh = false; L.foldSecs.forEach(k => k !== L.here && FOLD.add(k)); saveFold(); }   // a focus page open beside it keeps its own section open
  // Look A draws this list beside every page (laFramed): a page that isn't a conversation doesn't start a new visit, or coming back would open a fold the person just shut
  if (VISIT.conv !== C.conv && !(lookA() && /^(place|focus):/.test(C.conv || ""))) { VISIT.conv = C.conv; VISIT.shut.clear(); VISIT.lift = null; }
  const curAt = heads ? parts.map(([k]) => k).filter(k => by[k].some(r => r.current)) : [];
  if (curAt.length && curAt.every(k => k !== "f:" && FOLD.has(k)) && !curAt.some(k => VISIT.shut.has(k))) VISIT.lift = curAt[0];
  L.lift = VISIT.lift && curAt.includes(VISIT.lift) && FOLD.has(VISIT.lift) && !VISIT.shut.has(VISIT.lift) ? VISIT.lift : null;
  const sec = (k, label, rows) => {
    if (!heads) return h("div", { class: "tm-sec", "data-key": "sec:" + k, "data-sec": k }, list(rows, { ...opts, empty: "" }));
    if (k === "f:") return h("div", { class: "tm-sec", "data-key": "sec:" + k, "data-sec": k },   // Other: a plain heading, its rows always shown
      h("div", { class: "tm-sec-hw" }, h("p", { class: "tm-sec-h tm-sec-other" }, label)), list(rows, { ...opts, empty: "" }));
    const here = L.here === k, shut = isShut(k), fid = k.startsWith("f:") ? k.slice(2) : null;   // the focus page open beside it: its section is marked; pressing its heading again folds it, the page stays
    // folding a section the open conversation is in keeps it shut for this visit too, or the lift above would open it again at once (k2408: drive_threads)
    const toggle = () => { if (k === L.lift) VISIT.shut.add(k); else { if (FOLD.has(k)) FOLD.delete(k); else { FOLD.add(k); VISIT.shut.add(k); } saveFold(); } ctx.update(); };
    // The count is its own span after the name, with a dot before it when a row waits on you or is working (the Nov 8 handoff §2.1); + takes its place on hover.
    const ths = rows.filter(r => r.href).map(r => r.key.replace(/~recent$/, "").split("/").pop()), n = rows.filter(r => !r.depth).length;   // n: without the "side conversations" line and what it opens
    const tone = ths.some(waitsOn) ? "info" : ths.some(t => threadState(t).key === "working") ? "good" : null;
    const count = h("span", { class: "tm-sec-n", title: plural(n, "conversation") + (tone === "info" ? ", one waits on you" : tone ? ", one working" : "") }, tone ? h("span", { class: "st", "data-tone": tone, "aria-hidden": "true" }) : null, String(n));
    const dnd = focusDnd(fid, ctx);
    // A focus's heading is a link to its page (the person, 11080309f795); the chevron before it folds the section. Other headings fold as a whole.
    return h("div", { class: "tm-sec", "data-key": "sec:" + k, "data-sec": k, "data-folded": shut ? "" : null, "data-here": here ? "" : null, ...dnd.drop },
      h("div", { class: "tm-sec-hw", "aria-current": here ? "true" : null, ...dnd.grab },
        fid != null ? [
          h("button", { type: "button", class: "tm-sec-ch", "aria-expanded": String(!shut), title: shut ? "Show this section" : "Fold this section", "aria-label": (shut ? "Show " : "Fold ") + label, onclick: toggle }, icon(shut ? "chevron-right" : "chevron-down")),
          stands.get(k) ? h("span", { class: "tm-sec-st", "data-key": "sec-st", "data-state": stands.get(k).key || "none", title: stands.get(k).head }, h("span", { class: "st", "data-tone": stands.get(k).tone, "aria-hidden": "true" }), stands.get(k).key ? h("span", { class: "vh" }, stands.get(k).head + ": ") : null) : null,
          h("a", { class: "tm-sec-h tm-sec-link", href: href("focus", fid || "misc"), title: fid && can("post") ? (lookA() ? `Open ${label}. Drag to reorder the projects (Alt+Up or Alt+Down moves it)` : `Open ${label}. Drag to reorder the focuses (Alt+Up or Alt+Down moves it)`) : `Open ${label}`, draggable: fid && can("post") ? "false" : null, onkeydown: focusKeys(fid, ctx),
            onclick: e => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return; if (here) { e.preventDefault(); toggle(); } else if (FOLD.has(k)) { FOLD.delete(k); saveFold(); } } }, h("span", { class: "tm-sec-nm" }, label)), count] :
        h("button", { type: "button", class: "tm-sec-h tm-fold", "aria-expanded": String(!shut), title: shut ? "Show this section" : "Fold this section", onclick: toggle },
          icon(shut ? "chevron-right" : "chevron-down"), h("span", { class: "tm-sec-nm" }, label), count),
        fid && can("post") ? h("button", { type: "button", class: "tm-sec-add", title: `New conversation in ${label}`, "aria-label": `New conversation in ${label}`, onclick: () => newIn(fid) }, icon("plus")) : null,
        fid && can("config") && focusById(fid) ? focusMore(focusById(fid), label, ctx) : null),
      shut ? null : rows.length ? [list(capImp(k, rows), { ...opts, empty: "" }), moreImp(k, rows, ctx)] : h("p", { class: "meta tm-sec-none" }, "Nothing this week."));
  };
  return h("div", { class: "tm-secs" },
    parts.length ? parts.map(([k, l]) => sec(k, l || (app() ? "Recent" : "Threads"), by[k])) : by.arch.length ? null : list([], opts),
    // Archived is a page of its own, where a conversation can be brought back (the person, 11081454b6bd); the list ends with the way there.
    // New focus at the foot of the Focus view: an empty group to move chats into, as both chat apps' New project (E201e, GAPS row 28).
    byFocus && can("post") && S.foci ? h("button", { type: "button", class: "tm-new-focus", "data-key": "new-focus", title: (lookA() ? "Make an empty project; move conversations into it from a row's ⋯ menu" : "Make an empty focus; move conversations into it from a row's ⋯ menu"), onclick: () => newFocusDialog(null, ctx) },
      icon("plus"), h("span", null, (lookA() ? "New project" : "New focus"))) : null,
    byFocus ? retiredFoot(ctx) : null,
    by.arch.length ? h("div", { class: "tm-sec", "data-key": "sec:arch", "data-sec": "arch" },
      h("a", { class: "tm-sec-h tm-arch-b", href: href("comms", "~archived"), "aria-current": C.conv === "~archived" ? "page" : null, title: "Conversations out of the list; bring one back from there" },
        icon("archive"), `Archived (${by.arch.length})`)) : null);
}
// What a row says is read from three things that are replaced whole when they change and don't move S.ver: the inbox's read marks, the summary file
// and the foci. Each object gets a number, so the list is redrawn when one of them is new and a row says what the top of its chat says (HA-11: a row
// kept "For you" for up to half a minute after the conversation was opened, and said nothing until then when the inbox landed after the first draw).
const readNo = new WeakMap(); let readN = 0;
const readSig = o => (o && typeof o === "object" ? readNo.get(o) || (readNo.set(o, ++readN), readN) : String(o));
// What moves a row's state between two board or log lines, so S.ver stays put: an agent joins or leaves the queue, and a running one goes quiet, gets
// stuck or picks its work up again (model.js agentState reads the clock and the live read's jobs). A row kept "working" for up to half a minute after
// the top of its conversation said "stuck" (HA-11). A stop at a limit or an error arrives as a log line, which moves S.ver by itself.
const liveSig = () => (S.live ? S.live.agents : []).map(a => a.name + ":" + (a.thread || "") + ":" + agentState(a).key).sort().join() + "/" +
  (S.live ? S.live.pending : []).map(p => p.name + ":" + (p.threads || []).join("+") + ":" + (p.why || "")).sort().join();
// Look A's sidebar list (the person, 11291212a0cc: "is the web view gonna get this view with the sidebar like this"): Projects, one line each with
// its state's mark, each a door to the project page; then Recent, one line per conversation with "working" or "needs you" after it, and the pages
// modules bring. A search (or ?lafull=1, for the drives) shows the whole grouped list (sections, below) with its View line; Back comes here again.
// The All chats link to it was dropped on 2026-11-30 (11301632): Show more reaches every chat, the not-needed ones at the bottom.
// The person, 11291512d7c1: "show more chats and recent ones … the currently active ones at the top … hide the projects that have been inactive for a
// while and have a show more show less button". Recent shows 12, those that wait on the person or have an agent at work first, then the newest; Show
// more adds 12 more and Show less goes back. A project with nothing waiting, nobody on it and nothing from the person in 3 days folds under Show N more; the open one stays.
const RECENT_N = 12, QUIET_FOR = 3 * 864e5;
const since = t => { const s = Math.max(0, now() - t) / 1e3; return s < 60 ? Math.max(1, Math.floor(s)) + "s" : s < 3600 ? Math.floor(s / 60) + "m" : s < 86400 ? Math.floor(s / 3600) + "h" : Math.floor(s / 86400) + "d"; };
const laN = (() => { try { return Math.max(RECENT_N, +localStorage.getItem("la.recent") || RECENT_N); } catch (e) { return RECENT_N; } })();
const laP = (() => { try { return localStorage.getItem("la.quiet") === "1"; } catch (e) { return false; } })();
// each section folds by its title, and stays as the person left it (the person, 11301634673c: "make each section collapsible")
const laFold = (() => { try { return new Set(JSON.parse(localStorage.getItem("la.fold") || "[]")); } catch (e) { return new Set(); } })();
// ?lafull=1 starts on the whole list: run_all --look a sets it for the drives written for that list (drive_la_rail tests this calm one)
export const laCalm = () => lookA() && app() && !simpleOn() && !C.full && !C.imp && !C.tq.trim();
export function laFull(on) { C.full = on; L.ctx && L.ctx.update(); }
// The chats, what waits on the person in each, where each stands and their order, kept per board state. A click on another chat redraws the rail
// but changes none of them, and working out every chat's stand again on each draw took 142 ms (a43dd, 1130180202b2).
const LA = { k: null };
function laRail(c) {
  // a put-off or a fade lands before the next read, so what waits on the person is in the key by its contents
  const lk = [S.ver, liveSig(), tmetaSig(), readSig(S.needsYou), readSig(IB.items), readSig(S.foci), waitingOn().map(w => [...standsIn(w)].join("+")).join(), showMask(), simpleOn(), Math.floor(now() / 3e4)].join("|");
  if (LA.k !== lk) { LA.k = lk; LA.W = new Map(); LA.St = new Map(); LA.ds = null; }
  // waits on the person, worked out once per thread: each waitsOn call filters the whole waiting list, and a row asked it 3-4 times (a43dd, 113017331c4a)
  const W = LA.W, wo = n => W.has(n) ? W.get(n) : (W.set(n, waitsOn(n)), W.get(n));
  const St = LA.St, st = n => St.has(n) ? St.get(n) : (St.set(n, stand(n)), St.get(n));
  if (C.laN == null) { C.laN = laN; C.laP = laP; C.laPN = RECENT_N; }
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const upd = () => L.ctx && L.ctx.update();
  const setN = n => { C.laN = n; keep("la.recent", n); upd(); }, setP = on => { C.laP = on; keep("la.quiet", on ? "1" : "0"); upd(); };
  const fold = key => { laFold.has(key) ? laFold.delete(key) : laFold.add(key); keep("la.fold", JSON.stringify([...laFold])); upd(); };
  const all = (S.foci && !S.foci.failed ? fociOrder() : []).filter(f => !f.misc), mask = showMask(), t0 = now();
  // quiet is the person's sense, not the agents': keepers post in every project every few hours, so a post there says nothing; what counts is that
  // nothing waits on them, no agent is at work and they haven't written in it for 3 days (19 of 24 projects showed on a post rule, 11-29)
  const mine = f => threadsOf(f.id).reduce((m, r) => Math.max(m, personLastAt(r.th) || 0), 0);
  const pst = f => { const nd = needsOf(f.id).length, wk = agentsOf(f.id).now.length; return { nd, wk, quiet: !nd && !wk && t0 - mine(f) > QUIET_FOR }; };
  const ps = new Map(all.map(f => [f.id, pst(f)]));
  const quiet = all.filter(f => ps.get(f.id).quiet && c.focus !== f.id), fs = C.laP ? all : all.filter(f => !quiet.includes(f));
  const proj = f => { const { nd, wk } = ps.get(f.id), key = nd ? "asks" : wk ? "working" : "done", on = c.focus === f.id;
    return h("li", { "data-key": "p:" + f.id, "data-quiet": ps.get(f.id).quiet ? "" : null }, h("a", { class: "la-li", href: href("focus", f.id), "aria-current": on ? "page" : null,
      title: nd ? `${focusName(f)}: waits on you` : wk ? `${focusName(f)}: agents are on it now` : focusName(f) },
      h("span", { class: "la-li-m" }, statusDot(key, { live: wk > 0 && !nd })), h("span", { class: "la-li-t" }, lit(focusName(f))))); };
  // Show more and Show less look like what they do (a chevron, the accent's ink, smaller), not like a chat row (the person, 113016123f72)
  const more = (key, label, title, on, down = true) => h("button", { type: "button", class: "la-li la-more", "data-key": key, title, "aria-expanded": String(!down), onclick: on }, icon(down ? "chevron-down" : "chevron-up"), h("span", { class: "la-li-t" }, label));
  // A chat shows here when it is the person's: they wrote in it, an agent there named them, or it waits on them; a helper chat agents keep among
  // themselves stays in the search (the person, 11301625c127: "else ... it's just clutter")
  // the posts part is kept on the thread by its post count: a scan of all 48k posts on every draw was a good part of each sidebar click (a43dd)
  const toMe = d => wo(d.name) || (d.meN === d.posts.length && d.meL === d.posts[d.posts.length - 1] ? d.me : (d.meN = d.posts.length, d.meL = d.posts[d.posts.length - 1], d.me = d.posts.some(p => p.from === "person" || (p.men || []).includes("person"))));
  // Project chats are those filed in a project; Chats is the one-off work (the person, 11301628bda6: "project work and other chats"). A project chat
  // that waits on the person shows in both lists' order as needs-you first.
  const pIds = new Set(all.map(f => f.id)), inProj = d => pIds.has(focusOf(d.name));
  // Not needed (the person's or an agent's fade) sinks a chat to the bottom, muted, with Bring back; it is never hidden (the person, 113016309f53:
  // "they should always be findable though. Marking not needed just puts it further down")
  // the person's own Not needed sinks it even while an agent works there; an agent's or the auto fade gives way to work. Only a chat waiting on them stays up.
  const sunk = d => !wo(d.name) && (archived(d.name) || faded(d.name) && !workingIn(d.name));
  if (!LA.ds) { LA.ds = [...S.threads.values()].filter(d => d.posts.length && !isSystemThread(d) && !btwParent(d.name) && (threadKinds(d) & mask) && theirs(d) && toMe(d));
    LA.rank = new Map(LA.ds.map(d => { const s = st(d.name); return [d.name, wo(d.name) ? 0 : sunk(d) ? 3 : s && s.running ? 1 : 2]; })); }
  const ds = LA.ds, rank = LA.rank;
  const order = xs => xs.sort((a, b) => rank.get(a.name) - rank.get(b.name) || b.last - a.last);
  const pds = order(ds.filter(inProj)), ods = order(ds.filter(d => !inProj(d)));
  const conv = d => { const s = st(d.name), nd = wo(d.name), on = c.thread === d.name, low = rank.get(d.name) === 3;
    const fresh = !on && !nd && !(s && s.running) && d.name !== sideChat() && newAnswer(d.name);   // answered while they were elsewhere: a bold name until they open it (E521)
    // a quiet chat says how long since its last message, on the right where a busy one says "working" (the person, 113016123f72)
    const tag = nd ? h("span", { class: "la-li-w", "data-tone": "warn" }, "needs you") : s && s.running ? h("span", { class: "la-li-w", "data-tone": "good" }, statusDot("working", { live: true }), "working")
      : fresh ? h("span", { class: "la-li-w", "data-tone": "good" }, "new")
      : d.last ? h("span", { class: "la-li-w la-li-ago" }, since(d.last)) : null;
    return h("li", { "data-key": "r:" + d.name, "data-sunk": low ? "" : null, "data-new": fresh ? "" : null }, h("a", { class: "la-li lr-in", href: threadHref(d.name), "aria-current": on ? "page" : null, title: [threadTitle(d.name), fresh ? "New answer since you last opened it" : "", standLine(s), low ? "marked not needed" : ""].filter(Boolean).join(" · ") },
      h("span", { class: "la-li-t" }, titled(railTitle(d.name))), !on && d.name !== sideChat() && hasDraft(d.name) ? h("span", { class: "cm-draft la-li-d", title: "You left unsent text in this conversation" }, "Draft") : null, tag),
      nd ? null : low ? h("button", { type: "button", class: "la-li-x", title: "Bring back: up the list again", "aria-label": `Bring back: ${railTitle(d.name)}`, onclick: e => { e.preventDefault(); tryMeta(d.name, { archived: false, faded: false }, L.ctx); } }, icon("arrow-up"))
        : h("button", { type: "button", class: "la-li-x", title: "Not needed: move it to the bottom of the list", "aria-label": `Not needed: ${railTitle(d.name)}`, onclick: e => { e.preventDefault(); tryMeta(d.name, { archived: true }, L.ctx); } }, icon("close"))); };
  // the open chat shows even when it is past Show more
  const cut = (xs, n) => { const t = xs.slice(0, n); if (c.thread && !t.some(d => d.name === c.thread)) { const d = xs.find(d => d.name === c.thread); if (d) t.push(d); } return t; };
  // Show less sits above Show more (the person, 1130163157cb)
  const moreLess = (key, xs, n, set) => [n > RECENT_N ? more(key + "-less", "Show less", "Back to the first " + RECENT_N, () => set(RECENT_N), false) : null,
    xs.length > n ? more(key + "-more", "Show more", `${plural(xs.length - n, "more chat")} after these`, () => set(n + RECENT_N)) : null];
  // Modules: every module with a dashboard page of its own, as the Modules page lists them under Pages (the person, 11301650a667: "only list the ones
  // with their own dedicated dashboard page")
  const pages = [...(S.app.pages || []).filter(p => p && p.href && p.label).map(p => [p.href, p.label]),
    ...[S.app.app && can("logins") && [href("design"), "Design"], [href("deck"), "Deck"]].filter(Boolean)];
  const modRow = ([to, label]) => h("li", { "data-key": "m:" + to }, h("a", { class: "la-li", href: to, "aria-current": location.hash.split("/")[0] === to.split("/")[0] ? "page" : null }, h("span", { class: "la-li-t" }, label)));
  const sec = (key, title, rows, ...foot) => { if (!rows.length && !foot.flat().some(Boolean)) return null; const shut = laFold.has(key);
    return h("section", { class: "la-sec", "data-key": key, "aria-label": title, "data-shut": shut ? "" : null },
      h("h2", { class: "la-sec-h" }, h("button", { type: "button", class: "la-sec-b", "aria-expanded": String(!shut), title: shut ? `Show ${title}` : `Fold ${title}`, onclick: () => fold(key) }, h("span", null, title), icon(shut ? "chevron-right" : "chevron-down"))),
      shut ? null : [h("ul", null, rows), ...foot.flat().filter(Boolean)]); };
  const gone = retiredOnes();
  return h("div", { class: "la-rail", "data-key": "la-rail" },
    sec("la-proj", "Projects", fs.map(proj),
      quiet.length ? more("la-pmore", C.laP ? "Show less" : `Show ${quiet.length} more`, C.laP ? "Fold the projects with nothing going on" : "Projects with nothing waiting on you, no agent at work and nothing from you in 3 days", () => setP(!C.laP), !C.laP) : null,
      // the archived ones sit past Show more, so the short list stays short; this is the only way back to one in this look
      gone.length && (C.laP || !quiet.length) ? [more("la-parch", `Archived projects (${gone.length})`, "Projects you archived; bring one back from here", () => { C.retOpen = !C.retOpen; upd(); }, !C.retOpen),
        C.retOpen ? retiredList(gone, L.ctx) : null] : null),
    sec("la-pchats", "Project chats", cut(pds, C.laPN).map(conv), moreLess("la-pc", pds, C.laPN, n => { C.laPN = n; upd(); })),
    sec("la-recent", "Chats", cut(ods, C.laN).map(conv), moreLess("la-r", ods, C.laN, setN)),
    sec("la-mods", "Modules", pages.map(modRow)),
    !all.length && !ds.length ? h("p", { class: "meta la-none" }, S.threads.size ? "Nothing here for you yet." : "No conversations yet. Start one with New chat.") : null);
}
function syncThreads(c, ctx) {
  const tl = document.querySelector("#main .cm-tl"); if (!tl) return;
  if (!simpleOn()) loadFoci();   // the foci (core/foci.js); a store emit when they change
  const held = byFocusOn() && S.foci === undefined && !C.tq.trim();   // Focus groups its rows by the focuses: grey rows until they're read, not a flat list that re-sorts
  const sig = [held, laCalm(), C.laN, C.laP, C.laPN, [...laFold].join(), c.focus, S.app.pages && S.app.pages.length, S.ver, C.view, impAll, C.hideFaded, S.foci && S.foci.at, S.foci && (S.foci.foci || []).map(f => f.id).join(), S.foci && (S.foci.retired || []).map(f => f.id).join(), !!C.retOpen, C.scope, C.conv, C.imp, tmetaSig(), [...FOLD].join(), [...VISIT.shut].join(), [...KIDS].join(), C.tq, AI.st + AI.res.length, AI.tag, S.shown && S.shown.length, showMask(), c.arg, Math.floor(now() / 3e4), S.runSig, liveSig(), marksSig().length, readSig(IB.items), readSig(S.needsYou), readSig(S.foci)].join("|");
  if (tl === L.tl && sig === L.tlSig) return;
  const fresh = tl !== L.tl || c.arg !== L.tlConv || L.tlHeld;
  L.tl = tl; L.tlSig = sig; L.tlConv = c.arg;
  if (C.tq !== L.tlQ) { L.tlQ = C.tq; tl.scrollTop = 0; }   // a new search starts at its best match, not wherever the list was scrolled to
  if (held || L.tlHeld) tl.replaceChildren();   // a skeleton and a list share no rows to morph
  L.tlHeld = held;
  if (held) { L.foldKids = []; tl.append(skeleton("rail")); return; }
  const calm = laCalm();
  if (calm !== L.tlCalm) { L.tlCalm = calm; tl.replaceChildren(); }   // the two lists share no rows to morph
  if (calm) { L.foldKids = []; const tree = laRail(c); if (tl.firstChild) morph(tl.firstChild, tree); else tl.append(tree);
    if (fresh) { const cur = tl.querySelector("[aria-current]"); if (cur) { const r = cur.getBoundingClientRect(), b = tl.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) tl.scrollTop += r.top - b.top - 40; } }
    return; }
  const rows = threadRows(c, ctx);
  L.foldKids = rows.filter(r => r.key.endsWith("~kids")).map(r => r.key.slice(0, -5));
  const tree = sections(rows, ctx, { dense: true, empty: simpleOn() ? "No conversations yet. Start one with New conversation." : S.threads.size ? (app() ? "Nothing here for you yet. The rest is agents talking among themselves." : "Nothing here with what Show has on. Turn on Agent comms to see all of them.") : app() ? "No conversations yet. Start one with New." : "No threads." });
  if (tl.firstChild) morph(tl.firstChild, tree); else tl.append(tree);
  const fb = document.querySelector("#main .cm-foldall");   // the list is built after the bar, so the bar's word catches up here
  if (fb) { fb.hidden = foldNone(); const w = tr(foldWord()); if (fb.title !== w) fb.title = w; }   // set by hand, so through tr as h() would
  if (fresh) { const cur = tl.querySelector("[aria-current]"); if (cur) { const r = cur.getBoundingClientRect(), b = tl.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) tl.scrollTop += r.top - b.top - 40; } }
}

// ---- what's happening: the strip above the composer ----
function hasRoom() { return !limitStop(); }
const AGENT_WORDS = { working: "is working", quiet: "is here, quiet", stuck: "looks stuck", queue: "is waiting for the machine", summing: "is writing itself a summary, then carries on" };
function line(key, text, act, opts = {}) {
  return h("div", { class: "cm-line", "data-key": opts.key || key, "data-tone": status(key).tone }, statusDot(key, { live: opts.live }), h("span", { class: "cm-line-x" }, text), act ? h("span", { class: "cm-line-a" }, act) : null);
}
/** An agent's name in a strip line: a link to it, without a second dot (the line has its own). */
const who = (n, cap = true) => (simpleOn() ? hiveName() : agentRef(n, { dot: false, cap }));
const d0 = th => { const d = S.threads.get(th); return d && d.posts[0] ? d.posts[0].from : "an agent"; };

/**
 * Where the conversation stands, in its head (the person, 11160014bf8b: "tell me what I need to know when"). An agent's summary (`hive status`) opens with
 * what the conversation is about, which its title says already, and ends with its state line ("Waiting: ...", "Needs the person: ..."), which the head
 * used to cut off. threadStand() reads the summary against the needs list and what is happening now; the bar leads with that state as a mark and a word,
 * then the one line, and opens to the whole summary. It says "Needs you" while an ask in the conversation is open (needs.js headWait), in the list's
 * words, so a conversation on the list has a bar even before an agent wrote it a summary. Its row in the list says it only when the count has it (waitOf).
 */
const stOpen = new Set();   // threads whose summary is open (Nov 8 §8.4): a redraw (a new post) keeps it open
// In the app look the head says only where the conversation stands and who is on it. The rest (the whole summary, who is on it with Interrupt and Stop,
// its jobs, its side chats and what it is part of) is in one place, the "This chat" panel beside it (sideParts, preview/chatside.js); it had a second
// panel under the head's ⋯ until 1223110433d2. Where that panel keeps to files (sideOn), nothing is folded: the head and the strip say it all.
const sideFold = th => sideOn() && !simpleOn() && !!th && !!stand(th);
// The head's ⋯ row (C.more), open in look A on a computer, closes on a press outside it; a press on one of its tools reaches the tool. Escape closes it too (escape, chatEscape).
if (typeof document !== "undefined") document.addEventListener("pointerdown", e => { if (C.more && lookA() && matchMedia("(min-width:700px)").matches && !(e.target.closest && e.target.closest(".cm-head[data-more] .cm-tools"))) { C.more = null; L.ctx && L.ctx.update(); } }, true);
const liveOn = th => (S.live ? S.live.agents : []).filter(a => a.thread === th);
// The stand as the app look says it: no post id, ask id or leading step id in its lines (R16: the person cannot read them, and the home and the
// focus pages never showed them). Taken out here, once, so a row, the line under a phone's title and the top of the chat say the same words
// (test/drive_focus_leaks.mjs, test/drive_stand_words.mjs). The developer look keeps them: a developer follows an id.
const standSay = s => {   // the bar and the list rows draw these as plain text: no markdown marks in them
  if (!s) return s; const say = app() ? t => mdPlain(scrub(t)) : mdPlain;
  return { ...s, text: say(s.text), also: say(s.also), more: s.more.map(say).filter(Boolean), lines: s.lines.map(say).filter(Boolean) };
};
// Work the person paused, with a run waiting to start in it: nothing starts while the pause holds, so it stands at Paused, not at "Waiting to start",
// which every list counts as work going on (12232044334c). The person's own message still starts it, so one of those waiting keeps the run's words.
const mineWaits = th => ((S.live && S.live.pending) || []).some(q => (q.ids || []).some(id => { const p = S.byId[id]; return !!p && p.th === th && p.from === "person"; }));
// Until the pauses and the projects are read, nobody knows which of the two it is: it says Checking…, and the read redraws it (J18, 122321194ec0).
const pauseUnknown = () => { if (!can("tier") || simpleOn()) return false; loadTiers(L.ctx && L.ctx.update); return tiersUnread() || fociUnread(); };
const standHeld = (th, s) => (!s || s.key !== "queued" || mineWaits(th) ? s
  : pauseUnknown() ? { ...s, word: "Checking…", text: "", also: null, more: [], lines: [], running: false }
  : pausedHere(th) ? { ...s, key: "limited", word: "Paused", running: false, held: true } : s);
const stand = th => inConversation(th, () => standHeld(th, standSay(threadStand(th, seen, waitOf(th)))));   // not held back until the count is known: like the rail's Needs you group, it settles as the reads land
const topStand = th => inConversation(th, () => standHeld(th, standSay(threadStand(th, seen, headWait(th)))));   // the open conversation's own top: Needs you for every ask still open in it, also one the count has next in line
// A stand in one line, for the places with no bar: the word, why the count doesn't have it when it is on the list but out of it ("You put this off":
// the bar says that as its second fact), then the one line. standLine is that line as a hover text; standTail is what follows the word where it is
// drawn (the line under a phone's title, a row on a phone's home), each part a text node of its own so the language table can match it whole.
const standLine = s => (s ? [s.word, s.why, s.text].filter(Boolean).map(tr).join(" · ") : "");   // each part through the language table by itself: the joined line is in no table
// The line over the box has it, so the title says only the word: a question on its card, or why a run is paused and when it carries on (one stop
// was said four times on one screen; test/drive_limit_once.mjs). A list row or a project page has no such line and keeps the words.
const onCard = (th, s) => (s.word === "Needs you" && chatAsks(th).length > 0) || (s.key === "limited" && s.word === "Paused" && threadState(th, seen).key === "limited");
const standTail = s => [s.why ? " · " : null, s.why || null, s.text ? " · " : null, s.text || null];
// The mark and the word of a row, made here for every list of conversations (the side list, a phone's home, the Archived page), so no list can say
// a stand its own way: the mark is the state's dot, pulsing while an agent is on the conversation, and the word is the one the top of the chat leads with.
const standMark = s => h("span", { class: "cm-row-st", "data-state": s ? s.key : "", title: standLine(s) }, statusDot(s ? s.key : "ended", { live: !!(s && s.running) }));
const standWord = (s, title) => (s ? h("span", { class: "cm-st", "data-state": s.key, "data-tone": status(s.key).tone, title: title || null }, s.word) : null);
// A helper conversation, counted for the fold in the list and the line in the chat (both count with this):
//   "need": the one count has it (waitsOn), so the number is the one the Needs you group and the home count give. Its row says Needs you, or Failed
//           or Stuck when the list has it because its run broke: those wait on the person too (a message is what moves them), and the row's word
//           says which kind it is.
//   "run":  an agent is on it now: its row says Working, Working quietly, Waiting its turn or Waiting to start.
//   "done": its row says Done. Not one that says Replied, Quiet or Not picked up: no agent said that work was finished (the review of HA-11: "3 done" over rows
//           that said Quiet).
// A helper that says anything else (Replied, Quiet, Not picked up, Paused, Stopped, Waiting on others, Blocked, Asked, You replied, or a failure the count
// doesn't have) is in no part, so the parts need not add up to the number of helpers.
const kidStand = th => { const s = stand(th); return waitsOn(th) ? "need" : s && s.running ? "run" : s && s.word === "Done" ? "done" : ""; };
function kidCount(ths) {
  const sts = ths.map(kidStand), n = k => sts.filter(x => x === k).length;
  return { run: n("run"), need: n("need"), parts: [["run", "working"], ["need", "needs you"], ["done", "done"]].map(([k, w]) => (n(k) ? `${n(k)} ${w}` : null)).filter(Boolean) };
}
const stAge = s => `updated ${ago(s.at)}${s.since ? ` · ${plural(s.since, "message")} since` : ""}`, stBy = (s, th) => `Summary by ${inConversation(th, () => agentLabel(s.from))}`;   // whole lines, so the language table can match them (lang-es-6.js); the app look names the author as the conversation does, not by its code
// HA-12: the chat's top offers what the Needs you list offers, where the person is reading. While the conversation waits on them (Needs you,
// Asked earlier) it has Later and Not needed; put off (Later, Not needed) it has Bring back. The same item as its row on the list (headWait's w),
// so the count, the rail's group and the top's word change together. menu: the phone's title menu, which closes on a pick like its other items.
// Not the thread's own Not needed (the title menu's fade): that greys the conversation; this settles the ask.
const topWait = th => { const wo = th && can("post") ? headWait(th) : null; return wo && wo.w ? wo : null; };
function topActs(th, menu) {
  const wo = topWait(th); if (!wo) return null;
  if ((wo.where === "now" || wo.where === "older") && chatAsks(th).some(a => a.x.w === wo.w)) return null;   // its card over the box has both
  const done = () => { if (menu) C.menu = null; C.err = ""; L.ctx && L.ctx.update(); }, fail = say => { C.err = say; L.ctx && L.ctx.update(); };   // the chat's own error line: a phone's menu has shut by then
  const bs = wo.where === "now" || wo.where === "older" ? laterButtons(wo.w, fail)
    : [button(wo.where === "aside" ? "Show again" : "Bring back", e => { if (e) e.stopPropagation(); moveTo(wo.w, "back", fail); }, { size: "s", kind: "quiet", cls: "nd-back" })];
  for (const b of bs) { const go = b._on && b._on.click; (b._on ||= {}).click = e => { go && go(e); done(); }; }
  return h("span", { class: "cm-st-acts", role: "group", "aria-label": "Later or not needed" }, bs);
}
// R-1205-g: two lines the closed head adds, so a reader of the top learns what the messages under it bury (cases 3 and 10 of reading 20261205-1434:
// an agent's message to the person sat among helper posts and the reader said the page didn't say).
//   toYou: the newest agent message written to the person since the summary (to them alone, or the first answer after their own message), cut to
//          about 200 characters, with its time.
//   lanes: the side conversations an agent is on now (kidStand "run"), up to 4, each its title and the line its own head leads with.
// Off by default since 2026-12-13 (R-1213-c): replaying all 14 questions of reading 20261205-1434 against one truth, with and without
// them, read 6 of 14 partly or better both ways (replays 20261213-0515 and -0527), so they didn't earn their room. localStorage "headLanes" = "1" turns both on.
const HEAD_LANES = (() => { try { return localStorage.getItem("headLanes") === "1"; } catch (e) { return false; } })();
function toYouLine(th, s) {
  const d = HEAD_LANES && S.threads.get(th); if (!d || !d.posts.length) return null;
  const at = s && !s.bare ? s.at : now() - DAY;
  // The newest agent post to the person since the summary; one that carries a "For you:" line (a step only they can take) wins over a later plain reply,
  // unless the person has posted since it: then they have answered it and the newest reply is the truth (R-1205-g, replay 20261213-0157: case 10's head kept "For you: paste
  // the kiln brief" after the person had sent the line and the agent had replied, so the reader took a done step as still waiting).
  let pick = null, spoke = false;
  for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > at; i--) {
    const p = d.posts[i]; if (p.from === "person") { spoke = true; continue; } if (!isAgent(p.from)) continue;
    const tos = (p.men || []).filter(m => m !== "new" && m !== p.from), prev = d.posts[i - 1];
    if (!(tos.length === 1 && tos[0] === "person") && !(prev && prev.from === "person")) continue;
    const raw = displayText(p) || ""; let t = mdPlain(fenceWords(raw)).replace(/\s+/g, " ").trim(); if (app()) t = scrub(t);
    if (!t) continue;
    const ask = /^\s*(\*\*)?For you:/im.test(raw);
    if (!pick) pick = { p, t };
    if (ask && !spoke) { pick = { p, t }; break; }
  }
  if (!pick) return null;
  const t = inConversation(th, () => labelCodes(pick.t, new Map()));
  return h("span", { class: "cm-st-you", title: t }, `To you, ${clock(pick.p.t)}: ${short(t, 200)}`);
}
function lanesLine(th) {
  if (!HEAD_LANES) return null;
  // The runs busy most recently lead (a run's last stream line, else its chat's newest post): sorted by the chat's post alone, a run working right now
  // whose chat had gone quiet fell behind "and 5 more" (R-1212-b: case 10's head left out the kiln run the question was about).
  const at = k => Math.max(S.threads.get(k).last || 0, ...liveOn(k).map(a => (a.last || 0) * 1e3));
  const ks = threadChildren(th).filter(k => kidStand(k) === "run").sort((a, b) => at(b) - at(a));
  if (!ks.length) return null;
  const one = k => { const st = stand(k); return `${threadTitle(k)}: ${[st && st.word, st && st.text].filter(Boolean).join(" · ")}`; };
  return h("span", { class: "cm-st-lanes" }, `On now: ${ks.slice(0, 4).map(one).join("; ")}${ks.length > 4 ? `; and ${ks.length - 4} more` : ""}`);
}
function statusBar(th) {
  const s = th && topStand(th); if (!s) return null;
  if (sideFold(th)) return foldedHead(th, s);
  // The head opens to the whole summary. With no summary it opens only when its one line may be cut short (a second fact, which a narrow bar
  // drops, or a long line): a bare "Working · started 5m ago" is all there, so it is not a button that does nothing.
  const you = toYouLine(th, s), lanes = lanesLine(th);
  const opens = !s.bare || !!s.also || (!onCard(th, s) && s.text.length > 60) || !!you || !!lanes, open = opens && stOpen.has(th), r = (S.threadStatus || {})[th];
  if (can("tier") && !simpleOn()) loadTiers(L.ctx && L.ctx.update);
  // Paused (ad748, friction-redesign): a "Paused" chip and Resume in place of the tier chip, so stopping it again is one press.
  const tierChip = can("tier") && !simpleOn() ? pausedStrip("thread", th, focusOf(th), L.ctx && L.ctx.update) || threadTierChip(th, focusOf(th)) : null;
  return h("div", { class: "cm-status cm-strip", "data-key": "status", "data-open": open ? "" : null, "data-state": s.key, "data-tone": status(s.key).tone, role: "note", "aria-label": "Where it stands" },
    h("b", opens ? { class: "cm-strip-a", role: "button", tabindex: "0", "aria-expanded": String(open), title: s.bare ? (open ? "Show less" : "Show all of it") : open ? "Hide the summary" : "Show the whole summary",
      onclick: e => { e.stopPropagation(); open ? stOpen.delete(th) : stOpen.add(th); L.ctx && L.ctx.update(); },
      onkeydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } } } : { class: "cm-strip-a" },
      // the state and its one line stay together; the second fact is dropped first when the row is short (chat.css)
      h("span", { class: "cm-st-main" }, statusDot(s.key, { live: s.running }), h("span", { class: "cm-st-w" }, s.word), s.text && !onCard(th, s) ? h("span", { class: "cm-st-t" }, " · ", s.text) : null),
      // data-dup: the open summary says this line already, so it shows only while the bar is closed
      you, s.also ? h("span", { class: "cm-st-also", "data-dup": s.dup ? "" : null }, s.also) : null, lanes),
    s.more.length ? h("span", { class: "cm-strip-b" }, s.more.map(l => h("span", { class: "cm-st-l" }, l))) : null,
    // The work tier, only when it isn't its focus's (a9179, rung WT-1): the focus card already says the focus's.
    tierChip,
    topActs(th),
    // bare: on the list with no summary yet, so there is no age and nothing to reply about; the conversation's own messages say the rest
    s.bare ? null : h("span", { class: "meta cm-st-age", title: stBy(s, th) }, stAge(s)),
    // One agent named per conversation (R6 review): the strip names who is on it; the summary's author is on hover.
    // Reply: the chip above the box and the quote on the board name the author as the conversation does (a message's Quote does the same); the quoted
    // lines go as the agent wrote them, codes and all, since an agent reads them.
    s.bare ? null : h("span", { class: "meta cm-status-m cm-strip-m", title: stBy(s, th) }, stAge(s),
      can("post") ? h("button", { type: "button", class: "cm-status-r", title: "Reply about this summary", onclick: () => quoteRef(th, { who: inConversation(th, () => capFirst(agentLabel(r.from))), where: "summary", text: r.text }) }, "Reply") : null));
}

// The folded head (sideFold): the state's dot and word, who is on it, where it stands (its summary's line, cut to the row; the person, 1201162503bd:
// a head that said only "Done" left them unable to follow), the tier chip and Later when they apply, and the age. One line.
function foldedHead(th, s) {
  const runs = liveOn(th), tierChip = can("tier") ? pausedStrip("thread", th, focusOf(th), L.ctx && L.ctx.update) || threadTierChip(th, focusOf(th)) : null;
  if (can("tier")) loadTiers(L.ctx && L.ctx.update);
  const on = runs.length ? inConversation(th, () => [" · ", who(runs[0].name), runs.length > 1 ? ` and ${runs.length - 1} more` : runMeta(runs[0], s.key === "working" && / helpers? working/.test(s.text || "") ? 0 : (liveHelpersBy().get(runs[0].name) || []).length)]) : null;   // the state line already counts its helpers (model.js agentState)
  return h("div", { class: "cm-status cm-strip", "data-key": "status", "data-fold": "", "data-state": s.key, "data-tone": status(s.key).tone, role: "note", "aria-label": "Where it stands" },
    h("b", { class: "cm-strip-a" }, h("span", { class: "cm-st-main", title: s.text || null }, statusDot(s.key, { live: s.running }), h("span", { class: "cm-st-w" }, s.word), on ? h("span", { class: "cm-st-t" }, on) : null, planHead(th),
      // a bare "started 56m ago" after the run's own "56m" said the same time twice (review-1204's shot of the head)
      s.text && !onCard(th, s) && !(s.bare && on && runs.length === 1 && /^started /.test(s.text)) ? h("span", { class: "cm-st-t cm-st-line" }, " · ", s.text) : null),
      // HA-28v (a5515): the second fact (the summary's newest finished result) shows here as in statusBar. Without it a queued run's head read
      // "Waiting to start · <its Waiting line>" and the Done line saying the Project page was built sat out of sight (case 4 of reading 20261202-0434).
      toYouLine(th, s), s.also ? h("span", { class: "cm-st-also", "data-dup": s.dup ? "" : null }, s.also) : null, lanesLine(th)),
    tierChip, topActs(th),
    s.bare ? null : h("span", { class: "meta cm-st-age", title: stBy(s, th) }, stAge(s)));
}
/**
 * What the panel beside the chat (js/preview/chatside.js) says of a conversation: where it stands, whose summary it is and how old, with Reply; who is on
 * it now, each with its step, Interrupt and Stop; its jobs; its side chats, the ones an agent split off and the ones you asked on the side; and the
 * conversation it is part of. stale: messages came after the summary was written.
 */
export function sideParts(th) {
  const s = topStand(th), r = (S.threadStatus || {})[th], post = can("post"), runs = inConversation(th, () => runLines(th, threadState(th, seen), post));
  // What an agent says it is on (its own line, S.agentStatus) reads better than the step it happens to be at; the step stays on hover, and stands where there is no such line.
  // Not while it writes itself a summary: that it reads nothing for a minute or two is what the reader needs then.
  for (const x of runs) {
    const n = String(x.dataset.key || "").replace(/^run:/, ""), m = !summing(S.running.get(n)) && (S.agentStatus || {})[n], say = m && now() - (m.at || 0) * 1e3 < DAY ? m.text || m.about : "", d = say && x.querySelector(".cm-line-do");
    if (d) { d.title = d.textContent; d.replaceChildren(h("span", { "data-content": "" }, ...lineText(capFirst(scrub(say)), { topic: false }))); }
  }
  // Working ones first, then by their newest message; ten at most and a count. A side chat you asked opens in this panel, an agent's opens as the conversation it is.
  const last = k => (S.threads.get(k) || {}).last || 0, kids = [...threadChildren(th)].sort((a, b) => (kidStand(b) === "run") - (kidStand(a) === "run") || last(b) - last(a));
  const mine = sideChats(th).filter(k => !resolvedChat(k)).sort((a, b) => last(b) - last(a)), n = kids.length + mine.length, cut = kids.slice(0, Math.max(10 - mine.length, 5));
  const rows = [...mine.slice(0, 5).map(k => { const ks = stand(k); return h("li", { class: "cs-lane", "data-key": "chat:" + k }, standMark(ks), h("button", { type: "button", class: "cs-go", title: "Open this side chat here", onclick: () => openSideChat(k, { main: th }) }, titled(threadTitle(k))), standWord(ks)); }),
    ...cut.map(k => { const ks = stand(k); return h("li", { class: "cs-lane", "data-key": "kid:" + k }, standMark(ks), h("a", { href: threadHref(k), title: standLine(ks) }, titled(threadTitle(k))), standWord(ks)); })];
  const over = n - rows.length, p0 = ((S.threads.get(th) || {}).posts || [])[0];
  const par = allPosts() || (p0 && p0.parent) || btwParent(th) ? threadParent(th) : null;   // before the older board is in, the first message held may not be the chat's first, and a parent guessed from it named one of its own side chats
  const chats = n ? [h("ul", { class: "cs-lanes", "data-key": "lanes" }, rows),
    over > 0 || (kids.length && post) ? h("div", { class: "cs-foot" }, over > 0 ? h("span", { class: "meta" }, `and ${over} more`) : null,
      kids.length && post ? kidsButton(th, { kind: "quiet", title: "Its side conversations, under its row in the list of chats" }) : null) : null] : null;
  return { stand: s, age: s && s.at ? stAge(s) : "", by: s && s.from ? stBy(s, th) : "", stale: !!(s && s.at && s.since), on: runs, jobs: jobList(th, true), chats, parent: par ? h("p", { class: "cs-part" }, "Part of ", h("a", { href: threadHref(par) }, titled(threadTitle(par)))) : null,
    reply: post && r && s && !s.bare ? () => quoteRef(th, { who: inConversation(th, () => capFirst(agentLabel(r.from))), where: "summary", text: r.text }) : null, jump: jumpTo,
    mark: s ? h("span", { class: "cs-state", title: standLine(s) }, standMark(s), h("span", null, s.word)) : null };
}

/**
 * HA-24: under the bar, each job running for this conversation with the newest line it wrote and how old that line is (model.js jobsFor,
 * dash.py job_lines): a long build or sweep said nothing in the chat until it ended, so the person asked how it was going. Then the jobs of a
 * conversation this one says it waits on, each a link to that conversation. One line a row, the line cut, at every width; where the job runs
 * (ui/helpers.js runsOn: its computer, GPU or CPU, its project) stands before the age, and on a phone under the row.
 * The simple look says none of it; a sign-in without the right to read agents' work gets who runs a job and since when, not its command or line.
 */
function jobRows(th) {
  if (simpleOn()) return null;
  return sideFold(th) ? null : jobList(th);   // the panel beside the chat has them (sideParts)
}
// side: the panel beside the chat, which has the height: what a job is for, then under it the newest line it wrote and how old that is.
function jobList(th, side) {
  const js = inConversation(th, () => jobsFor(th)); if (!js.length) return null;
  // A folder of this computer says nothing to the reader: "~/projects/y/test.log" is "test.log" here.
  const names = t => String(t).replace(/(?:~|\/home|\/tmp|\/mnt)(?:\/[\w.@+-]+)*\/([\w.@+-]+)\/?/g, "$1");
  const say = t => (app() ? scrub(side ? names(t) : t) : t), key = j => `job:${j.agent}:${j.kind}:${j.since ? Math.round(j.since) : j.cmd || 0}`, dot = j => statusDot(j.off ? "quiet" : j.waits ? "queue" : "working", { live: !j.off && !j.waits }), age = j => (j.line && j.at ? ago(j.at * 1e3) : j.since ? `started ${ago(j.since * 1e3)}` : "");
  if (side) return h("div", { class: "cm-jobs cs-jobs", "data-key": "jobs", role: "status", "aria-label": "Jobs running" },
    js.slice(0, 6).map(j => h("div", { class: "cm-job", "data-key": key(j), "data-there": j.there ? "" : null, title: j.line ? say(j.line) : null }, dot(j), h("div", { class: "cs-job-t" },
      h("div", null, j.there ? h("a", { class: "cm-job-w", href: threadHref(j.th), title: `A job in ${threadTitle(j.th)}` }, lit(short(threadTitle(j.th), 40))) : j.what ? null : h("span", { class: "cm-job-w" }, "Job"),
        j.there && j.what ? " " : null, j.what ? h("span", { "data-content": "" }, capFirst(say(j.what))) : null, age(j) ? [" ", h("span", { class: "meta cm-job-age" }, age(j))] : null),
      j.line || !j.what ? h("div", { class: "cs-job-l", "data-content": j.line ? "" : null }, j.line ? say(j.line) : "no output yet") : null,
      j.machine ? h("div", { class: "cs-job-on" }, runsOn(j, j.th || th)) : null))),
    js.length > 6 ? h("span", { class: "meta cm-job-more" }, `and ${js.length - 6} more`) : null);
  return h("div", { class: "cm-jobs", "data-key": "jobs", role: "status", "aria-label": "Jobs running" },
    js.slice(0, 4).map(j => {
      // The app look shows no shell command: "mkdir -p $TMPDIR/… && cd …" told the person nothing (friction-dash, 11-25). It is on hover; the job's own line says how it goes.
      const lead = j.there ? h("a", { class: "cm-job-w", href: threadHref(j.th), title: `A job in ${threadTitle(j.th)}` }, lit(short(threadTitle(j.th), 40))) : h("span", { class: "cm-job-w", title: app() && j.cmd ? plainStep("Running: " + j.cmd) : null }, "Job");
      const what = j.what ? say(j.what) : app() ? (j.line ? null : "no output yet") : j.cmd ? short(say(j.cmd), 60) : inConversation(th, () => `${capFirst(agentLabel(j.agent))}'s job`);
      return h("div", { class: "cm-job", "data-key": key(j), "data-there": j.there ? "" : null },
        dot(j), lead,
        what ? h("span", { class: "cm-job-c" + (app() ? " cm-job-who" : ""), title: app() ? null : j.cmd || null, "data-content": j.what ? "" : null }, what) : null,
        j.line ? h("span", { class: "cm-job-l", title: j.line }, say(j.line)) : null,
        j.machine ? h("span", { class: "cm-job-on" }, runsOn(j, j.th || th)) : null,
        age(j) ? h("span", { class: "meta cm-job-age" }, age(j)) : null);
    }),
    js.length > 4 ? h("span", { class: "meta cm-job-more" }, `and ${js.length - 4} more`) : null);
}

// Stop sits beside Interrupt on the running line, folded or open, with its word on it (E203, GAPS row 22: an icon that showed only on hover in the open strip went unfound).
// E203e: in the app look it stops at once (stopNow); the expert look keeps the window.
const stripStop = n => button("Stop", () => app() ? stopNow(n) : askStop(n, agentLabel(n)), { size: "s", icon: "stop", cls: "btn-stop", title: `Stop ${agentLabel(n)} now` });
// How long an agent has been at its summary, once that is a minute.
const sumFor = t => now() - t < 6e4 ? null : h("span", { class: "meta num cm-line-run", "data-key": "runmeta" }, " · " + dur(now() - t));
// Each agent on the conversation now: its step, how long ago, Interrupt and Stop (not for the agent the box writes to: the composer stops that one).
function runLines(th, st, post, open = true) {
  const out = [], run = liveOn(th), helpersByOwner = simpleOn() ? null : liveHelpersBy();
  const boxed = th ? boxAgent(th) : null;   // E203i/E203k: one place to stop the agent you're writing to: the composer (Send as Stop, or Stop and send once there are words), so its line here carries no buttons
  for (const a of run) {
    if (st.key === "asks" && a.name === st.who) continue;
    const s = agentState(a);
    if (simpleOn()) { if (!out.some(x => x.dataset.key === "run")) out.push(line("working", "Your Hive is working on it.", can("stop") ? stopButton("Stop this work", () => app() ? stopNow(a.name) : askStop(a.name)) : null, { key: "run", live: true })); continue; }
    // Closed it reads "a7c31 Editing fetch.py"; how long ago it was active shows only when open.
    const ended = Object.values(S.cut).some(c => c.name === a.name && c.did === "stopped the running command" && c.t > a.last * 1e3);   // E203o: the stop is logged before the session says its step ended
    const sum = summing(a);   // it answers nothing until its summary is done, so the line says that and for how long, in place of its last step and the run's own counts
    const step = ended || sum ? "" : a.doing && app() ? plainStep(a.doing) : a.doing;   // a bare command reads as plain words in the app look (a0ad9's re-check)
    // the step is the agent's own words (data-content, as in actions.js), and " · " is its own text node so the state after it translates whole
    const doing = step && !(app() && ownStep(a.doing)) ? h("span", { "data-content": "" }, step.charAt(0).toUpperCase() + step.slice(1)) : AGENT_WORDS[sum ? "summing" : s.key] || s.text;   // E10: its own board commands are not a step to read
    const kids = (helpersByOwner || new Map()).get(a.name) || [];
    // the step is the part that gives way: on one line it is cut with … and its hover keeps it whole
    const stepTitle = step && typeof doing !== "string" ? step : null;
    out.push(line(s.key, [who(a.name), " ", h("span", { class: "cm-line-do", title: stepTitle }, doing), sum ? sumFor(sum) : runMeta(a, open ? 0 : kids.length), sum ? null : h("span", { class: "meta cm-line-m" }, " · ", s.key === "working" && s.text === "working" ? ago(a.last * 1e3) : s.text, runModel(a))],
      a.name === boxed ? null : [post && th && !sum ? interruptButton(th, a.name) : null, can("stop") ? stripStop(a.name) : null], { key: "run:" + a.name, live: true }));
    if (open) out.push(...helperLines(kids, th));
  }
  return out;
}
// The model and effort it runs on, once the line is open: "· Opus 5.5 · high". The model is the one the run itself reports (agentCard); a.model is only the word it was asked for (E459).
const ranOn = a => { const r = agentCard(a.name)[0]; return r && r.v !== "login default" ? r.v : a.model ? modelName(a.model) : ""; };
const runModel = a => [ranOn(a) ? " · " + ranOn(a) : "", a.effort ? " · " + a.effort : ""].join("") || null;
// An agent's running helpers (subagents), each on its own line under the agent's: its kind, its task, its tool calls and how long it has run
// (post 120201188aec, the ideas list item 6), then where it runs. Their words are the agent's own, so they are data-content; four at most and a count.
function helperLines(rows, th) {
  if (!rows.length) return [];
  const out = rows.slice(0, 4).map(r => {
    const t0 = Date.parse(r.start || ""), kind = r.type && !/^general/i.test(r.type) ? capFirst(String(r.type).replace(/-/g, " ")) : "Helper";
    return h("div", { class: "cm-line cm-line-sub", "data-key": "sub:" + r.id, "data-tone": status("working").tone }, statusDot("working", { live: true }),
      h("span", { class: "cm-line-x" }, h("b", null, kind), " ", h("span", { "data-content": "" }, r.desc || ""),
        h("span", { class: "meta num cm-line-run" }, [" · " + plural(r.calls || 0, "tool call"), Number.isFinite(t0) ? " · " + dur(now() - t0) : ""].join("")),
        r.machine ? h("span", { class: "cm-line-on" }, runsOn(r, r.agent_thread || th)) : null));
  });
  if (rows.length > 4) out.push(h("div", { class: "cm-line cm-line-sub", "data-key": "sub:more" }, h("span", { class: "meta" }, `and ${rows.length - 4} more`)));
  return out;
}
const strip = th => inConversation(th, () => stripLines(th));
function stripLines(th) {
  const st = threadState(th, seen), out = [], post = can("post") && app(), asks = chatAsks(th);   // the card over the box says who waits (ui/askcard.js)
  const call = callFor(th);
  if (call) out.push(line("working", [who(call.agent), call.state === "hold" ? " is putting you through on your call" : " is on a call with you", h("span", { class: "meta cm-line-m" }, " · " + dur(now() - call.started * 1e3))], post ? button("Hang up", () => hangUp(call.id), { size: "s" }) : null, { key: "call", live: true }));
  // One line per state, no quoted question and no Answer: the composer is already addressed to it (the Nov 8 handoff §8.6).
  if (st.key === "asks" && !(asks.length && (!st.post || cardHas(asks, st.post)))) out.push(line("asks", [who(st.who), " waits for your answer"], null, { key: "asks" }));
  // A paused run reads what the person wrote when it carries on, and not before: the starter starts nothing for a name it is about to resume, so a
  // message does not wake it sooner (the line used to say it did, after a lost connection). With a message of theirs held for it, the line says so.
  const held = st.key === "limited" && heldForYou(th, st) ? " It reads your message then." : null;
  if (st.key === "limited" && st.retry) out.push(line("limited", [who(st.who), simpleOn() ? " is taking a break and carries on by itself." : ` stopped (${retryWords(st.retry)}) ${ago(st.t)} and carries on by itself.`, held], null, { key: "limited" }));
  else if (st.key === "limited") {
    // the run's own limit (a model's own share, days away) or the Hive's (the top bar's banner time): core/model.js carryOn, as the stand line says
    const { room, at, own } = carryOn(st.until, limitStop(), now(), st.scoped);
    out.push(line("limited", [who(st.who), simpleOn() ? " is taking a break. " : ` stopped at a usage limit ${ago(st.t)} and hasn't carried on. `, room ? "There's room again now, so it should carry on by itself soon." : at ? `It carries on by itself after ${stamp(at)}.` : "It carries on by itself once there's room.",
      // the starter resumes a run held on its model's own limit at once on another model a message asks for (core/starter.py resume_model_switched)
      own && !simpleOn() ? " A message that picks another model has it carry on now." : null, held],
      room && post && !held ? button("Carry on", () => say(th, "Please carry on where you stopped.", st.who), { size: "s", title: boxOrigin() ? "Opens the message box: ask it to carry on there" : null }) : null, { key: "limited" }));
  }
  if (st.key === "failed") out.push(line("failed", [who(st.who), simpleOn() ? " ran into a problem. Send a message and it tries again." : ` stopped with an error ${ago(st.t)}. A message wakes it to try again.`], null, { key: "failed" }));
  const folded = sideFold(th);   // the panel beside the chat has who is on it, where it came from and its side chats (sideParts)
  if (!folded) out.push(...runLines(th, st, post, !!C.strip));
  // after the working agents (11081336a82e: folded, the strip shows who works and its Interrupt, not where the conversation sits)
  // Where it sits (the person, 110601450d55): a helper's conversation names the one it came from, and that one lists its helpers.
  const par = app() && !folded && threadParent(th), kids = app() && !folded ? threadChildren(th) : [];
  if (par) out.push(line("ended", ["Part of ", h("a", { href: threadHref(par) }, lit(short(threadTitle(par), 60))), simpleOn() ? null : [": ", who(d0(th), false), " started it from there"]], null, { key: "parent" }));
  if (kids.length) {
    // Counted as the list counts them under this conversation's row (kidCount), in the same words, and each link's hover is its row's word:
    // the fold said "2 needs you" where this line said "1 waiting on you", and a helper waiting to start was working in one and not in the other.
    const ks = [...kids].sort((a, b) => S.threads.get(b).last - S.threads.get(a).last), { run: on, need: ask, parts } = kidCount(ks);
    const links = ks.slice(0, 5).flatMap((k, i) => [i ? ", " : "", h("a", { href: threadHref(k), title: standLine(stand(k)) }, lit(short(threadTitle(k), 40)))]);
    out.push(line(on ? "working" : ask ? "asks" : "ended", [plural(kids.length, "side conversation"), parts.length ? [" (", parts.flatMap((p, i) => (i ? [", ", p] : [p])), ")"] : "", ": ", ...links, ks.length > 5 ? ` and ${ks.length - 5} more` : ""],
      post ? kidsButton(th) : null, { key: "kids", live: !!on }));
  }
  // The app look says nothing when nobody is working (E10: "Nobody is on this right now. A message wakes a1b2c" read as hive talk around a plain answer); the developer look keeps the line.
  if (!out.length && th && !(app() && !simpleOn())) {
    const r = recipient(th);
    out.push(line("done", simpleOn() ? "Your Hive has stopped for now. Send a message when you want more." : r.who && r.who !== "new" ? `Nobody is on this right now. A message wakes ${r.who}.` : "Nobody is on this right now. A message starts an agent on it.", null, { key: "idle" }));
  }
  const more = out.length - 1, open = !C.strip ? false : true;
  // Closed it is one line: the second agent rides on it as a quiet note.
  const k2 = out.length > 1 && !open ? String(out[1].dataset.key) : "", x0 = out[0] && out[0].querySelector(".cm-line-x");
  if (/^run:/.test(k2) && x0) x0.append(h("span", { class: "meta cm-line-2" }, " · and ", agentLabel(k2.slice(4))));   // "· and" its own node, as lang-es-8 has it
  // data-folded: who is on it is in the panel beside the chat (sideFold), so the box draws no line of its own for it either (composer.js)
  return h("div", { class: "cm-strip", "data-key": "strip", "data-open": open ? "" : null, "data-folded": folded ? "" : null, role: "status", "aria-live": "polite" }, out,
    more > 0 && !open ? h("span", { class: "meta num cm-strip-n", "data-key": "n" }, "+" + more) : null,
    out.length > 1 || out.some(x => x.querySelector(".cm-line-a") || /^run:/.test(x.dataset.key)) ? stripToggle(open) : null);
}
function stripToggle(open) {
  const b = button(open ? "Show less" : "Show all", () => { C.strip = !open; L.ctx && L.ctx.update(); }, { kind: "icon", size: "s", icon: open ? "chevron-down" : "chevron-up", cls: "cm-strip-t", title: open ? "Show less" : "Show everyone and what you can do" });
  b.setAttribute("aria-expanded", String(open)); return b;
}

// ---- the head of a conversation ----
// One menu, opened by the title: the count, what you can do to the conversation, what shows, and the way out (export, share).
const sep = () => h("div", { class: "cm-sep", role: "separator" });
/** What this conversation's agent runs have cost: its usage files' totals, those that belong to this thread. null while usage hasn't come back. */
function threadCost(th) {
  const U = S.usage; if (!U || !U.files) return null; let t = 0;
  for (const [k, f] of Object.entries(U.files)) if (fileInfo(k).thread === th) t += f.c || 0;
  return t;
}
// A row's ⋯ (the person, 110812537bec): sits where the row's time is and shows on hover or keyboard focus. Its menu is put on <body>
// with a fixed place, so the rail's scroll box can't clip it, and goes on a pick, Escape, a press outside, or a scroll.
let rowM = null;
export const menuIs = key => !!rowM && rowM.th === key;   // for a menu button drawn outside this file (look A's project menu), so a re-render keeps it open
export function closeRowMenu() { if (!rowM) return; rowM.nodes.forEach(n => n.remove()); for (const x of new Set([rowM.btn, ...document.querySelectorAll(".lr-more-b[data-open]")])) { x.setAttribute("aria-expanded", "false"); x.removeAttribute("data-open"); } document.removeEventListener("keydown", rowM.key, true); window.removeEventListener("scroll", rowM.scroll, true); rowM = null; }
function rowMore(th, ctx) {
  const open = !!rowM && rowM.th === th;   // drawn from the open menu, so a poll's re-render of the row while it is open doesn't reset the button (churn walk, 390, 2026-11-21)
  return h("button", { type: "button", class: "lr-more-b", "aria-haspopup": "true", "aria-expanded": open ? "true" : "false", "data-open": open ? "" : null, title: lookA() ? "Pin, move, archive" : "Pin, mark important, move, archive", "aria-label": "Actions for this conversation",
    onclick: e => { e.preventDefault(); e.stopPropagation(); const b = e.target.closest(".lr-more-b"), was = rowM && rowM.btn === b; closeRowMenu(); if (!was) openRowMenu(b, th, ctx); } }, icon("more"));
}
// "New focus…" in both move lists (E201c, GAPS row 28): a newcomer has no focus to move a chat into, and both chat apps make a project from the move.
// The dash makes the focus (POST /api/focus {new}) and files the chat under it in one go.
function newFocusDialog(th, ctx) {
  const field = h("input", { class: "input", maxlength: "80", "aria-label": "Name", autocomplete: "off", placeholder: "Home, Work, Trip to Lisbon…",
    oninput: e => { const er = e.target.closest("dialog")?.querySelector(".dlg-err"); if (er) er.textContent = ""; } });   // a typed name clears "give it a name first" (E201c outside read)
  const dlg = askDialog({ title: (lookA() ? "New project" : "New focus"), ok: th ? "Make it and move" : "Make it", failText: "Not made",
    body: [h("label", { class: "field" }, h("span", { class: "field-l" }, "Name"), field),
      h("p", { class: "meta" }, th ? (lookA() ? "A project keeps conversations together, with its own page. This one moves into it." : "A focus groups conversations under one heading in the list and on the home, with its own page. This conversation moves into it.")
        : (lookA() ? "A project keeps conversations together, with its own page. Move some in from a row's ⋯ menu, or start one with its +." : "A focus groups conversations under one heading in the list and on the home, with its own page. Move conversations into it from a row's ⋯ menu, or start one with its +."))],
    onOk: async () => {
      const name = field.value.trim(); if (!name) { field.focus(); throw new Error("give it a name first"); }
      if (nameTaken(name)) { field.focus(); field.select(); throw new Error((lookA() ? `a project called ${name} already exists; pick another name` : `a focus called ${name} already exists; pick another name`)); }
      const r = await apiPost("/api/focus", th ? { new: { name, thread: th } } : { new: { name } }); await loadFoci(true);
      if (r && r.focus) { FOLD.delete("f:" + r.focus); saveFold(); }   // the new section shows open, so its "Nothing this week" says it is there
      ctx.update();
    } });
  queueMicrotask(() => field.focus());
  return dlg;
}

// Two focuses with one name can't be told apart in the list or a move menu (E201g): the dialogs say so before asking, and the server refuses too.
const nameTaken = (name, but) => { const k = name.split(/\s+/).join(" ").toLowerCase(); return k === "other" || k === "chats" || foci().some(x => x.id !== but && focusName(x).split(/\s+/).join(" ").toLowerCase() === k); };
// Retired focuses (E201g, GAPS row 28): one let go by mistake comes back under its old name with its conversations. The new look calls them Archived projects.
const retiredOnes = () => (can("config") && S.foci && S.foci.retired) || [];
function retiredFoot(ctx) {
  const rs = retiredOnes(), open = C.retOpen;
  if (!rs.length) return null;
  return h("div", { class: "tm-sec tm-ret", "data-key": "sec:retired" },
    h("button", { type: "button", class: "tm-sec-h tm-fold", "aria-expanded": String(!!open), onclick: () => { C.retOpen = !open; ctx.update(); } },
      icon(open ? "chevron-down" : "chevron-right"), h("span", { class: "tm-sec-nm" }, `Retired focuses (${rs.length})`)),
    open ? retiredList(rs, ctx) : null);
}
function retiredList(rs, ctx) {
  return h("ul", { class: "tm-ret-l" }, rs.map(r => h("li", { "data-key": "ret:" + r.id },
      h("span", { class: "tm-ret-n" }, r.name), r.merged_into && r.merged_into.name ? h("span", { class: "meta" }, `Merged into ${r.merged_into.name}`) : null,
      h("button", { type: "button", class: "btn", "data-kind": "quiet", "data-size": "s", "data-key": "restore", title: `Bring ${r.name} back with its conversations`,
        onclick: e => { const b = e.currentTarget; b.disabled = true;
          apiPost("/api/focus", { restore: r.id }).then(() => loadFoci(true), e2 => { C.err = oops("Couldn't bring it back:", e2); }).then(() => { FOLD.delete("f:" + r.id); saveFold(); ctx.update(); }); } }, "Bring back"))));
}
// A focus heading's ⋯ (E201e, GAPS row 28): rename it or retire it where it shows, as a chat app's project menu does. Only a full sign-in
// (the server says the same); retiring isn't offered for the person's priorities, which come from kb/priorities.md.
export function focusMore(f, label, ctx, o = {}) {
  // The heading in the list and the focus page's own ⋯ are two buttons for one focus: each is open only when it opened the menu (churn, state walks, 2026-11-26).
  const key = "f:" + f.id + "|" + (o.key || ""), open = !!rowM && rowM.th === key;
  return h("button", { type: "button", class: o.cls || "tm-sec-add tm-sec-menu", "data-key": o.key || null, ...(o.attrs || {}), "aria-haspopup": "true", "aria-expanded": open ? "true" : "false", "data-open": open ? "" : null,
    title: f.own ? `Rename ${label}` : (lookA() ? `Rename or archive ${label}` : `Rename or retire ${label}`), "aria-label": `Actions for ${label}`,
    onclick: e => { e.preventDefault(); e.stopPropagation(); const b = e.target.closest("button"), was = rowM && rowM.btn === b; closeRowMenu(); if (!was) openFocusMenu(b, f, ctx, o.after, key); } }, icon("more"), o.text ? h("span", null, o.text) : null);
}
export function renameFocusDialog(f, ctx) {
  const field = h("input", { class: "input", value: focusName(f), dir: "auto", maxlength: "80", "aria-label": "Name", autocomplete: "off" });
  const dlg = askDialog({ title: (lookA() ? "Rename this project" : "Rename this focus"), ok: "Rename", failText: "Not renamed",
    body: [h("label", { class: "field" }, h("span", { class: "field-l" }, "Name"), field),
      h("p", { class: "meta" }, "Its conversations, page and summary stay as they are. Agents still know it as ", h("code", null, f.id), ".")],
    onOk: async () => {
      const name = field.value.trim(); if (!name) { field.focus(); throw new Error("give it a name first"); }
      if (nameTaken(name, f.id)) { field.focus(); field.select(); throw new Error((lookA() ? `a project called ${name} already exists; pick another name` : `a focus called ${name} already exists; pick another name`)); }
      if (name !== focusName(f)) { await apiPost("/api/focus", { rename: { focus: f.id, name } }); await loadFoci(true); }
      ctx.update();
    } });
  queueMicrotask(() => { field.focus(); field.select(); });
  return dlg;
}
export function retireFocusDialog(f, n, ctx, after) {
  return askDialog({ title: (lookA() ? `Archive ${focusName(f)}?` : `Retire ${focusName(f)}?`), ok: (lookA() ? "Archive it" : "Retire it"), kind: "danger", failText: (lookA() ? "Not archived" : "Not retired"),
    body: [n === 1 ? (lookA() ? "Its one conversation goes back to Chats in the list. Nothing is deleted: the conversation stays as it is." : "Its one conversation goes back to Other in the list. Nothing is deleted: the conversation stays as it is.") : n ? (lookA() ? `Its ${n} conversations go back to Chats in the list. Nothing is deleted: the conversations stay as they are.` : `Its ${n} conversations go back to Other in the list. Nothing is deleted: the conversations stay as they are.`) : "It has no conversations. Nothing is deleted.",
      (lookA() ? "Its page goes too. Bring it back from Archived projects, at the end of the full project list." : "Its page, summary and to-do list leave the home. Bring it back with its conversations from Retired focuses, at the foot of the list by focus.")],
    onOk: async () => { await apiPost("/api/focus", { retire: f.id }); FOLD.delete("f:" + f.id); saveFold(); await loadFoci(true); if (after) after(); ctx.update(); } });
}
function openFocusMenu(b, f, ctx, after, key) {
  const n = [...S.threads.keys()].filter(th => focusOf(th) === f.id).length;
  const it = (label, ic, go, key, tip) => h("button", { type: "button", class: "menu-i", role: "menuitem", "data-key": key, title: tip || null, onclick: e => { e.stopPropagation(); closeRowMenu(); go(); } }, icon(ic), h("span", { class: "menu-i-t" }, label));
  // Move earlier / later: the one-press way to reorder (WCAG 2.5.7) beside the rail's drag, on every look (look A's home has no cards with their own menu)
  const all = foci().map(x => x.id), at = all.indexOf(f.id), mv = all.length > 1 && at >= 0 && can("config");
  const step = d => moveFocus(f.id, { step: d }).then(err => moved(err, ctx));
  const m = h("div", { class: "menu lr-menu", role: "menu", "aria-label": (lookA() ? "Project actions" : "Focus actions") },
    mv ? it("Move earlier", "chevron-up", () => step(-1), "move-up") : null,
    mv ? it("Move later", "chevron-down", () => step(1), "move-down") : null,
    it("Rename…", "edit", () => renameFocusDialog(f, ctx), "rename"),
    f.own ? null : it((lookA() ? "Archive project…" : "Retire focus…"), "archive", () => retireFocusDialog(f, n, ctx, after), "retire", (lookA() ? "Its conversations go back to Chats; it can be brought back" : "Its conversations go back to Other; it can be brought back")));
  popMenu(b, m, key);
}
/** A button's menu on the page: a scrim under it, below the button or above it where there is no room; Escape, the scrim or a scroll away closes it. */
export function popMenu(b, m, key) {
  closeRowMenu();
  const sc = h("button", { type: "button", class: "scrim", "aria-label": "Close the menu", tabindex: "-1", onclick: e => { e.stopPropagation(); closeRowMenu(); } });
  document.body.append(sc, m);
  const r = b.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  const top = r.bottom + 4 + mh > innerHeight - 8 ? Math.max(8, r.top - 4 - mh) : r.bottom + 4;
  // On a phone every menu is a sheet at the bottom edge (phone.css). A top set here as well stretched it from the button down, mostly empty.
  if (!matchMedia("(max-width:699px)").matches) Object.assign(m.style, { position: "fixed", top: top + "px", left: Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8)) + "px" });
  b.setAttribute("aria-expanded", "true"); b.dataset.open = "";
  // A scroll closes the menu only when it moved the button away from it: the scroll event of a scrollIntoView just before the press comes after it (state walk, #focus, 2026-11-26).
  rowM = { btn: b, th: key, nodes: [sc, m], key: e => { if (e.key === "Escape") { e.stopPropagation(); closeRowMenu(); b.focus(); } }, scroll: e => { if (!m.contains(e.target) && (!b.isConnected || Math.abs(b.getBoundingClientRect().top - r.top) > 2)) closeRowMenu(); } };
  document.addEventListener("keydown", rowM.key, true); window.addEventListener("scroll", rowM.scroll, true);
  m.querySelector(".menu-i")?.focus();
}

// Look A keeps an archived conversation in the list, grey and last; the classic list takes it out, to its Archived link.
const ARCHIVE_TIP = () => lookA() ? "Grey, at the bottom of the list, until something new is for you" : "Out of the list until something new is for you";
function openRowMenu(b, th, ctx) {
  const im = important(th), pn = pinned(th), ar = archived(th), fd = faded(th);
  const it = (label, ic, patch, tip) => h("button", { type: "button", class: "menu-i", role: "menuitem", title: tip || null, onclick: e => { e.stopPropagation(); closeRowMenu(); tryMeta(th, patch, ctx); } }, icon(ic), h("span", { class: "menu-i-t" }, label));
  const m = h("div", { class: "menu lr-menu", role: "menu", "aria-label": "Conversation actions" },
    it(pn ? "Unpin" : "Pin to the top", "pin", { pin: !pn }),
    lookA() ? null : it(im ? "Not important" : "Mark important", "star", { important: !im }),
    h("div", { class: "menu-sep", role: "separator" }),
    it(fd ? "Needed again" : "Not needed", "check", { faded: !fd }, fd ? null : "Grey it in the list; back by itself when something new is for you"),
    it(ar ? "Unarchive" : "Archive", "archive", { archived: !ar }, ar ? null : ARCHIVE_TIP()));
  // Move to a focus from the row, where both chat apps put move-to-project and a newcomer looks first (E201b, runs/e201/28-1-menu.png):
  // the title menu's Focus picker, as a list of the focuses in place of the menu's items, so it needs no opening of the chat.
  const fs = can("post") && S.foci ? fociOrder().filter(f => !f.misc) : [];
  if (can("post") && S.foci) {   // with no focus yet too: the list then offers New focus… (E201c)
    const cur = focusOf(th), items = [...m.children];
    const file = v => { closeRowMenu(); apiPost("/api/focus", v ? { thread: th, focus: v } : { thread: th, off: true }).then(() => loadFoci(true), e2 => { C.err = oops("Couldn't file it:", e2); }).then(() => ctx.update()); };
    const pick = (v, label) => h("button", { type: "button", class: "menu-i", role: "menuitemradio", "aria-checked": (v || null) === (cur || null) ? "true" : "false", "data-focus": v || "",
      onclick: e => { e.stopPropagation(); if ((v || null) === (cur || null)) closeRowMenu(); else file(v); } }, icon((v || null) === (cur || null) ? "check" : "blank"), h("span", { class: "menu-i-t" }, label));
    const list = () => { m.replaceChildren(
      h("button", { type: "button", class: "menu-i", role: "menuitem", "data-key": "back", onclick: e => { e.stopPropagation(); m.replaceChildren(...items); m.querySelector(".menu-i")?.focus(); } }, icon("chevron-left"), h("span", { class: "menu-i-t" }, (lookA() ? "Move to a project" : "Move to a focus"))),
      h("div", { class: "menu-sep", role: "separator" }),
      ...fs.map(f => pick(f.id, focusName(f))), pick("", (lookA() ? "No project" : "No focus")),
      h("div", { class: "menu-sep", role: "separator" }),
      h("button", { type: "button", class: "menu-i", role: "menuitem", "data-key": "new-focus", onclick: e => { e.stopPropagation(); closeRowMenu(); newFocusDialog(th, ctx); } }, icon("plus"), h("span", { class: "menu-i-t" }, (lookA() ? "New project…" : "New focus…"))));
      const r = b.getBoundingClientRect(), mh = m.offsetHeight; if (!matchMedia("(max-width:699px)").matches) m.style.top = (r.bottom + 4 + mh > innerHeight - 8 ? Math.max(8, r.top - 4 - mh) : r.bottom + 4) + "px";   // taller now: placed again like the first time
      (m.querySelector('[aria-checked="true"]') || m.querySelector(".menu-i")).focus(); };
    const mv = h("button", { type: "button", class: "menu-i", role: "menuitem", "aria-haspopup": "true", "data-key": "move", title: (lookA() ? "Put it in a project without opening it" : "File it under a focus without opening it"), onclick: e => { e.stopPropagation(); list(); } },
      icon("folder"), h("span", { class: "menu-i-t" }, (lookA() ? "Move to a project" : "Move to a focus")), cur && focusById(cur) ? h("small", null, lit(focusName(focusById(cur)))) : null);
    m.insertBefore(mv, m.querySelector(".menu-sep")); items.splice(2, 0, mv);
  }
  const sc = h("button", { type: "button", class: "scrim", "aria-label": "Close the menu", tabindex: "-1", onclick: e => { e.stopPropagation(); closeRowMenu(); } });
  document.body.append(sc, m);
  const r = b.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  const top = r.bottom + 4 + mh > innerHeight - 8 ? Math.max(8, r.top - 4 - mh) : r.bottom + 4;
  if (!matchMedia("(max-width:699px)").matches) Object.assign(m.style, { position: "fixed", top: top + "px", left: Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8)) + "px" });   // a sheet on a phone, as in popMenu
  b.setAttribute("aria-expanded", "true"); b.dataset.open = "";
  rowM = { btn: b, th, nodes: [sc, m], key: e => { if (e.key === "Escape") { e.stopPropagation(); closeRowMenu(); b.focus(); } }, scroll: e => { if (!m.contains(e.target) && (!b.isConnected || Math.abs(b.getBoundingClientRect().top - r.top) > 2)) closeRowMenu(); } };
  document.addEventListener("keydown", rowM.key, true); window.addEventListener("scroll", rowM.scroll, true);
  m.querySelector(".menu-i")?.focus();
}

// §8.4 phone: the head shows where it stands in one line under the title; the title's menu says it in full, with the rest of the summary (hidden above 699 px). Its own scroll box (chat.css), so a long summary doesn't push the menu's rows off the sheet.
function stMenu(th) {
  const s = th && topStand(th); if (!s) return null;
  return h("div", { class: "cm-menu-st", role: "note", "aria-label": "Where it stands", "data-state": s.key, "data-tone": status(s.key).tone },
    h("p", { class: "cm-menu-st-a" }, statusDot(s.key, { live: s.running }), h("b", null, s.word), s.text ? " · " : null, s.text || null),
    // with the panel beside the chat ("This chat", a row below) the line is enough here: whole, the summary pushed Rename, Pin and Focus out of sight (review-1204)
    ...(sideFold(th) ? [] : [s.also && !s.dup ? h("p", { class: "cm-menu-st-also" }, s.also) : null,   // the second fact, unless the summary's lines below say it
      s.more.map(l => h("p", null, l)),
      s.bare ? null : h("p", { class: "meta", title: stBy(s, th) }, stAge(s))]),
    topActs(th, true));
}
const checked = (on, b) => { b.setAttribute("role", "switch"); b.setAttribute("aria-checked", String(on)); return b; };
function titleMenu(c, n, d, off, ctx) {
  const th = c.thread, full = th && app() && !simpleOn(), mine = can("post");
  const act = (label, ic, fn, title, val) => button(val ? [label, h("small", null, val)] : label, () => { C.menu = null; fn(); ctx.update(); }, { size: "s", kind: "quiet", icon: ic, title });
  const link = (label, ic, to) => button(label, null, { href: to, size: "s", kind: "quiet", icon: ic });
  const t = th && tier(tierOf(th)), im = full && important(th), pin = full && pinned(th), arch = full && archived(th), fd = full && faded(th);
  const part = (...xs) => xs.filter(Boolean);
  // R7b S6: the hand-off's items first (Rename, Move to a focus, Pin, Star, Files here, Yours, Copy link, Stop); ours that it lacks go under a divider.
  const own = full ? part(
    mine ? act("Rename", "edit", () => renameDialog(th), "Give it a name of your own. Only the dash shows it.") : null,
    mine ? act(pin ? "Unpin" : "Pin to the top", "pin", () => tryMeta(th, { pin: !pin }, ctx), pin ? "Back among the others" : "Keep it at the top of the list, whatever is on") : null,
    mine && !lookA() ? act(im ? "Not important" : "Mark important", "star", () => tryMeta(th, { important: !im }, ctx), im ? "Take the important mark off" : "Keep it above the others in the list") : null) : [];
  const more = full ? part(
    mine ? act(arch ? "Unarchive" : "Archive", "archive", () => { tryMeta(th, { archived: !arch }, ctx); if (!arch) go("comms"); }, arch ? "Back in the list" : ARCHIVE_TIP()) : null,
    // while it waits on the person, the Not needed above (topActs) is the one: two of that name in one menu would do different things
    mine && (fd || !topWait(th)) ? act(fd ? "Needed again" : "Not needed", "check", () => tryMeta(th, { faded: !fd }, ctx), fd ? fadeWhy(th) : "Grey it in the list: still there to open and write in, and back by itself when something new is for you") : null) : [];
  const prio = th && simpleOn() ? null : th && can("tier") ? button([h("span", { class: "ref-sw", "data-tone": t.tone }), "Priority", h("small", null, t.label)], () => { C.menu = null; askTier(th); }, { size: "s", kind: "quiet", title: "Where this sits in the hive's priority list" })
    : th ? h("p", { class: "meta cm-tier", title: "This thread's priority" }, h("span", { class: "ref-sw", "data-tone": t.tone }), "Priority: " + t.label) : null;
  const fs = full && mine && S.foci ? fociOrder().filter(f => !f.misc) : [], cur = full ? focusOf(th) : null;
  const focusRow = full && mine && S.foci ? h("label", { class: "cm-focus-row" }, h("span", null, (lookA() ? "Project" : "Focus")),
    h("select", { class: "cm-focus-sel", "aria-label": (lookA() ? "The project this conversation is in" : "The focus this conversation is filed under"), title: (lookA() ? "Which project this conversation belongs to; No project leaves it in Chats" : "Which focus this conversation belongs to; No focus leaves it in Other"),
      onchange: e => { const v = e.target.value; C.menu = null; if (v === "+new") { ctx.update(); newFocusDialog(th, ctx); return; } apiPost("/api/focus", v ? { thread: th, focus: v } : { thread: th, off: true }).then(() => loadFoci(true), e2 => { C.err = oops("Couldn't file it:", e2); }).then(() => ctx.update()); } },
      h("option", { value: "", selected: !cur ? "" : null }, (lookA() ? "No project" : "No focus")), fs.map(f => h("option", { value: f.id, selected: f.id === cur ? "" : null }, lit(focusName(f)))), h("option", { value: "+new" }, (lookA() ? "New project…" : "New focus…")))) : null;
  const lead = part(...own,
    focusRow,
    full ? titleExtras(th, { files: () => import("../ui/preview.js").then(m => m.openFiles()), close: () => { C.menu = null; ctx.update(); },
      approvals: can("post") ? { n: pendingCount(th), open: () => openApprovals(th) } : null, share: () => shareDialog(th) }) : null);
  // Pause / Resume (ad748): through the work tiers, which the starter obeys; the dialog says what it does.
  const pz = full && can("tier") ? pauseOf("thread", th, focusOf(th)) : null;
  const pause = pz ? act(pz.held ? "Resume" : "Pause…", pz.held ? "play" : "pause", () => askPause("thread", th, focusOf(th), ctx.update), pz.held ? "Let agents start on it again" : "Nothing new starts on it until you resume it; an agent at work is asked to save and stop") : null;
  const where = part(...more,
    pause,
    prio,
    off > 0 && !simpleOn() && (showMask() | SHOW.comms) !== SHOW.ALL ? act(`Show ${off} hidden`, "filter", () => setShow(SHOW.ALL, ctx), "Turn on For you, Updates and Agent comms") : null,
    // The Show chips' Behind the scenes, here too: the new look keeps no Show menu in sight, and this is where a conversation's hidden lines are set
    th && app() && !simpleOn() ? (on => checked(on, button(["Behind the scenes", h("small", null, on ? "Shown in full" : "Folded into lines")], () => { C.menu = null; setShow(showMask() ^ SHOW.comms, ctx); },
      { size: "s", kind: "quiet", icon: "filter", cls: "cm-bts", title: on ? "Fold messages between agents into one line each run" : "Show messages between agents in full" })))(!!(showMask() & SHOW.comms)) : null,
    link("All messages", "chat", href("comms", "~all")),
    full ? link("On the timeline", "clock", href("timeline")) : null);
  const out = full ? part(
    act("Export as Markdown", "copy", () => allText(th, ctx, () => downloadMarkdown(th)), "Download the conversation as a .md file, with simple formatting"),
    act("Export as PDF", "board", () => { C.err = ""; C.pdf = th; allText(th, ctx, () => printScript(th, () => { C.pdf = ""; ctx.update(); })); }, "Lay it out like a script and save it as a PDF from the print dialog")) : [];
  const tb = document.querySelector(".cm-head .cm-title-b");   // R7b S6: under the title it opens from, not at the far right
  // A name the head cuts ("Dashboard overnight che…" on a phone) is read in full at the top of the menu that opens from it (design pass 12-15 #11)
  const tt = tb?.querySelector(".cm-title"), cut = !!tt && tt.scrollWidth > tt.clientWidth + 1;
  // a dialog, not a menu: it holds a cost line, the summary and the project picker, which role=menu may not (popup.js gives it a menu's keys)
  return h("div", { class: "cm-menu menu", role: "dialog", "aria-label": "Actions for this conversation", "data-key": "title", "data-side": "bottom-start", style: tb ? `--tx:${tb.offsetLeft}px` : null },
    cut ? h("p", { class: "cm-menu-name" }, tt.textContent.trim()) : null,
    h("p", { class: "meta cm-cost" }, (C.q.trim() ? plural(n, "match", "matches") : plural(n, app() ? "message" : "post")) + (d ? ` \u00b7 since ${stamp(d.first)}` : "") + (full && threadCost(th) != null ? ` \u00b7 ${money(threadCost(th))}` : "")),
    stMenu(th), lead, lead.length ? sep() : null, where, out.length ? sep() : null, out,
    full && th !== threadTitle(th) ? h("p", { class: "meta cm-menu-id" }, "Its id on the board: ", h("code", { title: "Click to select it" }, th), copyButton(th)) : null);   // copy it (the person, 11041333ab1a)
}
// Chat's fixed bar of buttons: New conversation, then the pages Chat brings together, each with a count where there is one, only where this
// connection may open it. A row of its own under the top bar (ui/shell.js TOPX), above the list, not in it, so dragging the list wider or narrower
// leaves it alone (the person, 110819287bb8, 110819316eed "a static button bar", 11081933e722 "dont put it in the sidebar", 11081937e3e8).
function places() {
  const at = location.hash || "#comms";
  const link = (label, ic, to, n, tip, word = "new") => h("a", { class: "cm-place", href: to, title: tip, "data-key": ic, "aria-current": at.split("/")[0] === to.split("/")[0] ? "page" : null }, icon(ic), h("span", { class: "cm-place-l" }, label), n ? h("b", { class: "cm-place-n", "aria-label": n + " " + word }, String(n)) : null);
  return h("div", { class: "cm-places", role: "group", "aria-label": "Chat", "data-key": "places" },
    can("post") ? h("a", { class: "cm-place cm-newbtn", href: href("comms", "~new"), title: "Start a new conversation", "aria-label": "New conversation", "data-key": "new", "aria-current": at === href("comms", "~new") ? "page" : null }, icon("new"), h("span", { class: "cm-place-l" }, "New conversation")) : null,
    h("nav", { class: "subnav", "aria-label": "Chat's pages", "data-keep": "data-l data-end" },   // the same sub-bar as Agents' and Usage's rows (R49)
    // Needs me merged into Yours (Nov 9 handoff §A.2): its count, and its list when something waits
    can("post") && needsN() ? link("Yours", "yours", href("yours", "waits"), needsN(), queueOn() ? "What waits on you, what holds up the most first; every exchange you had is under it" : "What waits on you, newest first; every exchange you had is under it", "waiting on you") : link("Yours", "yours", href("yours"), 0, "Every exchange you had, newest first"),
    can("read") ? link("Inbox", "inbox", href("inbox"), IB.unread || 0, "Every message agents sent you; the count is unread messages, not what waits on you", "unread") : null,
    can("files") ? link("Mail", "mail", href("mail"), MN.n, MN.n ? "Mail since you last opened it" : "Your mail") : null,
    link("Files", "file", href("made"), 0, "Files and links from your conversations"),
    can("files") ? link("Documents", "doc", href("docs"), 0, "The library's PDFs: comment on one and an agent revises it") : null,
    null));
}
TOPX.chat = () => app() && !lookA() ? places() : null;   // look A: New chat and Waiting on you head the sidebar, the rest is in its menu
// The choices about the list, always open over it (the person, 110819287bb8, after 11071400de5b had put them behind one button):
// what shows, how it is grouped, whether the not-needed ones are listed, fold and reach.
function showMenu(ctx) {
  const searching = words(C.tq).length > 0;
  return h("div", { class: "cm-menu cm-show-m", role: "menu", "data-key": "showmenu", "aria-label": "Show and group" },
    showChips(ctx),   // three rows, no kickers (Nov 9 handoff §B)
    app() && !searching && C.conv !== "~list" ? viewBar(ctx) : null,   // the phone's list page has the toggle in sight
    searching || lookA() ? null : h("div", { class: "cm-scope" }, h("span", null, app() ? "Conversations" : "Threads"), scopeBtns(ctx)));
}
// Fold every section, and All / Recent. Look A puts them on its View line, so they stay in reach with the filters folded and take no row of their own.
const scopeBtns = ctx => [
  h("button", { type: "button", class: "cm-foldall", hidden: foldNone(), title: foldWord(), "aria-label": "Fold or open every section", onclick: () => foldAll(ctx) }, icon("expand")),
  h("button", { type: "button", class: "cm-scope-b", title: C.scope === "recent" ? (app() ? "Only the last 7 days are listed. Show every conversation." : "Only the last 24 hours are listed. Show every thread.") : "List only the recent ones",
    onclick: () => { C.scope = C.scope === "recent" ? "all" : "recent"; ctx.update(); } }, C.scope === "recent" ? "All" : "Recent")];
// What shows: For you, Updates, Agent comms, each on or off: three toggles, in the Show menu since 2026-11-07 (first over the list: the person, 11040113eacf).
const tmetaSig = () => Object.entries(S.threadMeta || {}).map(([k, v]) => k + (v.important || 0) + (v.pin || 0) + (v.faded || 0) + (v.archived ? "a" : "")).join();
function showChips(ctx) {
  const mask = showMask();
  const group = h("div", { class: "tm-show", role: "group", "aria-label": "Show", title: showSays(mask) },
    // All three, always. E10 (1110232186c2) once left Agent comms out until it had been on in this browser; the person then found it missing on every new address
    // (a fresh Hive, 1116002301a8), and simple mode offers no Show N hidden to bring it back, so the chip is drawn from the start (it stays off by default).
    SHOW_PARTS.map(([b, l, t]) => h("button", { type: "button", class: "tm-chip", "data-show": KIND_NAME[b], "aria-pressed": String(!!(mask & b)), title: (mask & b ? "Hide " : "Show ") + t,
      onclick: () => setShow(showMask() ^ b, ctx) }, h("i", { "aria-hidden": "true" }), l)),
    mask ? null : h("p", { class: "meta tm-show-says" }, showSays(mask)));
  return app() ? h("div", { class: "tm-showwrap" }, group) : group;
}
// Important only: beside the search, so the three toggles keep one row in a 280 px rail. It stays while searching.
const importantStar = ctx => h("button", { type: "button", class: "tm-chip tm-chip-imp", "aria-pressed": String(!!C.imp), title: C.imp ? "Show every conversation again" : "Only conversations marked important", "aria-label": "Important only",
  onclick: () => { C.imp = !C.imp; ctx.update(); } }, icon("star"));
// In the Show menu: By focus or By recency, and whether the conversations marked Likely not needed are listed at all.
function viewBar(ctx) {
  const nFaded = [...S.threads.keys()].filter(th => faded(th) && !archived(th) && !workingIn(th)).length;
  return h("div", { class: "cm-views", "data-key": "views" },
    seg([["focus", (lookA() ? "Project" : "Focus"), (lookA() ? "Each conversation under its project, in the order of the home cards, the rest under Chats last; side conversations folded under the one they came from" : "Each conversation under its focus, in the order of the home cards, the rest under Other last; side conversations folded under the one they came from")],
      ["recent", "Recent", "Every conversation in one list, newest activity first, side conversations included, each naming the one it came from"]], C.view,
      v => { C.view = v; store(VIEW_KEY, v); ctx.update(); }, { label: "How the list is arranged" }),
    h("button", { type: "button", class: "tm-chip cm-hidefaded", "aria-pressed": String(C.hideFaded),
      title: C.hideFaded ? `Show the ${nFaded} marked Likely not needed again` : `Hide the ${nFaded} conversations marked Likely not needed`,
      onclick: () => { C.hideFaded = !C.hideFaded; store(HIDE_KEY, C.hideFaded ? "1" : "0"); ctx.update(); } }, h("i", { "aria-hidden": "true" }), "Hide not needed"));
}
// The phone's line under the title: the state, why the count doesn't have it when it is on the list but out of it ("You put this off": the bar says that as its second fact, and this line has no room for one), then the one line.
// The newest plan fence in the conversation with stages left (the newest version of each titled plan) (rich/plan.js; post 120201188aec, the ideas list item 2): the head
// reads "Stage 2 of 4 · Schematic + ERC". Kept by the conversation's last post, so a poll that brings nothing new doesn't scan it again.
const planMemo = new Map();
function planHead(th) {
  const t = S.threads.get(th), last = t && t.posts.length ? t.posts[t.posts.length - 1].id + textVer() : "";
  let m = planMemo.get(th);
  if (!m || m.last !== last) { const L = t ? currentPlan(t.posts.map(p => p.text)) : null; m = { last, a: L ? planAt(L.d) : null }; planMemo.set(th, m); }
  const a = m.a; if (!a || a.finished) return null;
  return h("span", { class: "cm-st-t cm-st-plan", "data-key": "plan", title: a.stage ? a.stage.name : null }, " · ", h("span", { class: "num" }, stageWords(a)), a.stage ? " · " + a.stage.name : null, a.stage && a.stage.state === "stuck" ? h("b", { class: "cm-st-stuck" }, " · " + tr("stuck")) : null);
}
// On a phone the title's line is the state word and where it stands; the run's steps and helpers are in the title's menu (review-1204 item 9:
// "Waiting its turn · 98 steps · 7 he…" was cut on a 390 px screen). They rode here first for the ideas list item 6 (post 120201188aec).
export const pausedHere = th => { const p = th && can("tier") && !simpleOn() ? pauseOf("thread", th, focusOf(th)) : null; return p && p.held ? p : null; };
const titleSub = th => { const s = th && topStand(th), p = s && pausedHere(th);
  // Paused while its run ends: the row under this (pausedRow) says Paused and until when, so the line keeps the state its row in the list says, and that the run finishes first.
  if (p && s.running && s.key === "working") return h("span", { class: "cm-title-sub", "data-state": s.key, "data-tone": status(s.key).tone }, statusDot(s.key, { live: true }), h("b", null, s.word), h("span", { class: "cm-st-t" }, " · ", tr("finishing up")));
  return s ? h("span", { class: "cm-title-sub", "data-state": s.key, "data-tone": status(s.key).tone }, statusDot(s.key, { live: s.running }), h("b", null, s.word), planHead(th), onCard(th, s) ? null : standTail(s)) : null; };
/** Resume on a phone, where the strip that carries it is hidden (chat.css shows this row under 700 px only). */
function pausedRow(th) {
  const s = pausedHere(th) ? pausedStrip("thread", th, focusOf(th), L.ctx && L.ctx.update) : null;
  return s ? h("div", { class: "cm-paused", "data-key": "paused" }, s) : null;
}
function head(c, ctx) {
  if (c.thread && app()) import("../ui/preview.js").then(m => m.autoFiles(c.thread));
  const d = c.thread && S.threads.get(c.thread), n = L.matched.length, off = maskFor(c) !== SHOW.ALL && !C.q.trim() ? L.src.length - n : 0;
  const title = c.thread ? threadTitle(c.thread) : c.agent ? (c.agent === "person" ? "Everything you sent" : "Everything by or to " + c.agent) : c.pair ? `${c.pair[0]} and ${c.pair[1]}` : app() ? "All messages" : "Everything";
  const people = simpleOn() || !c.thread ? [] : threadPeople(c.thread).filter(m => m !== "person");
  const who = simpleOn() || c.thread ? [] : c.agent ? [...new Set(S.posts.filter(p => p.from === c.agent).map(p => p.th))].slice(-14).map(t => threadRef(t)) : [];
  const find = C.find || !!C.q.trim();
  const more = !!c.thread && C.more === c.thread;   // the folded tools are open (chat.css shows the More button under 600 px only)
  requestAnimationFrame(watchHead);
  return h("header", { class: "cm-head", "data-key": "head", "data-find": find ? "" : null, "data-tight": headTight ? "" : null, "data-more": more ? "" : null },
    h("div", { class: "cm-tt", "data-dev": app() ? null : "" },
      sideBtn(),
      h("a", { class: "btn cm-back", href: href("comms"), "data-kind": "icon", "aria-label": app() ? "Chats" : "Threads", title: app() ? "Chats" : "Threads" }, icon("chevron-left")),
      c.thread && app() && !simpleOn() ? threadCrumb(c.thread) : null,
      h("button", { type: "button", class: "cm-title-b", "data-hid": off > 0 && !simpleOn() ? "" : null, title: off > 0 && !simpleOn() ? `${off} hidden: open for the way to show them` : null, "aria-haspopup": "dialog", "aria-expanded": String(C.menu === "title"), onclick: e => { e.stopPropagation(); C.menu = C.menu === "title" ? null : "title"; ctx.update(); } },
        h("h1", { class: "cm-title", dir: "auto" }, c.thread ? titled(title) : title), icon("chevron-down"),
        // the orange dot (data-hid) said its count only on hover (design pass 2026-12-04 #15): a screen reader hears it with the title
        off > 0 && !simpleOn() ? h("span", { class: "vh" }, `${off} hidden: open for the way to show them`) : null,
        titleSub(c.thread)),   // §8.4 phone: where it stands, under the title
      h("span", { class: "meta cm-count" }, (C.q.trim() ? plural(n, "match", "matches") : plural(n, app() ? "message" : "post")) + (d ? ` · since ${stamp(d.first)}` : "")),
      c.thread && !app() && title !== c.thread ? h("span", { class: "cm-id" }, h("code", { class: "meta", title: "Its id on the board" }, c.thread), copyButton(c.thread)) : null),
    h("div", { class: "cm-tools" },
      people.length ? inConversation(c.thread, () => avatars(people)) : null,
      d?.posts.some(p => p.text.length > 2400) ? button("Contents", () => import("../rich/rail.js").then(m => m.openRail()), { kind: "icon", icon: "bands", cls: "rc-railbtn", title: "Contents: what's in this thread" }) : null,
      input({ type: "search", class: "input cm-find", "data-finding": C.find ? "" : null, placeholder: c.thread ? "Search here" : "Search messages", "aria-label": "Search these messages", value: C.q, oninput: e => { C.q = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(ctx.update, 120); }, onkeydown: e => { if (e.key === "Escape") { e.stopPropagation(); C.q = ""; C.find = false; e.target.blur(); ctx.update(); } } }),
      h("button", { type: "button", class: "btn", "data-kind": "icon", "aria-label": "Search here", title: "Search here", "aria-pressed": String(find),
        onclick: () => { C.find = !find; if (!C.find) C.q = ""; ctx.update(); if (C.find) queueMicrotask(() => document.querySelector(".cm-find")?.focus()); } }, icon("search")),
      // (rule off): SH holds no map while SHOWN_RULE_OFF, so this switch never shows
      c.thread && SH.get(c.thread)?.map && Object.values(SH.get(c.thread).map).some(x => x.show !== "full") ? h("button", { type: "button", class: "btn cm-showall", "data-size": "s", "aria-pressed": String(showAll(c.thread)), title: "Show every message in full, not shortened to one line", "aria-label": "All: show every message", onclick: () => { setShowAll(c.thread, !showAll(c.thread)); L.rebuild = true; L.keep = true; ctx.update(); } }, h("span", { class: "cm-sa-l" }, "Show every message"), h("span", { class: "cm-sa-s", "aria-hidden": "true" }, "All")) : null,
      c.thread && app() && can("post") ? penButton() : null,   // ink: draw on the messages (ink/toolbar.js)
      c.thread && app() ? inkEyeButton(c.thread) : null,   // and hide what is drawn there (shows only when something is)
      c.thread ? filesBtn() : null,
      c.thread ? asideBtn(c.thread) : null,
      c.thread ? topBtn() : null,
      c.thread ? h("button", { type: "button", class: "btn cm-more-b", "data-kind": "icon", "aria-label": "More tools", title: "More tools", "aria-expanded": String(more),
        onclick: e => { e.stopPropagation(); C.more = more ? null : c.thread; ctx.update(); } }, icon("more")) : null),
    statusBar(c.thread),   // where it stands: its own row under the title and the tools (hidden on a phone, where the title's sub line says it)
    c.thread ? pausedRow(c.thread) : null,   // on a phone: Paused, and Resume in one press
    c.thread ? jobRows(c.thread) : null,   // HA-24: the jobs running for it, each with its newest line
    C.menu === "title" ? scrim(() => { C.menu = null; ctx.update(); }) : null,
    C.menu === "title" ? titleMenu(c, n, d, off, ctx) : null,
    who.length ? h("div", { class: "cm-people" }, who) : null);
}
// Side chats (ui/sidechat.js; /btw side threads): a button in the head's tools opens the list of this conversation's side chats in
// the side panel, with New side chat and Draw a box. From a side chat opened as its own conversation, it goes back.
function asideBtn(th) {
  const up = btwParent(th);
  if (up) return button("Back to " + short(threadTitle(up), 28), null, { href: threadHref(up), size: "s", kind: "quiet", icon: "chevron-left", cls: "cm-aside-b", title: "This is a side chat about " + threadTitle(up) });
  if (!app() || !can("post")) return null;
  const n = sideChats(th).length;
  return h("button", { type: "button", class: "btn cm-aside-b", "data-kind": "icon", "aria-label": n ? `Side chats (${n})` : "Side chats", title: n ? `Side chats (${n}): ask about part of this conversation on the side` : "Side chats: ask about part of this conversation on the side",
    onclick: () => openSideList(th) }, icon("chat"), n ? h("span", { class: "cm-sc-n", "aria-hidden": "true" }, String(n)) : null);
}

// ---- home: start something, one line on what waits, then one card per focus ----
// The home is the top of four depths (the person, 1107151649a6): home card (high level) > focus page > a conversation's status bar > the conversation.
// A card shows only what agents put in the focus's summary (the focus command sets it) and the live state; nothing here is generated from the raw threads.
/** Run a re-render without the page moving: every scroller around the row (and the window) goes back to where it was. */
function holdScroll(from, fn) {
  const at = scrollersOf(from);
  fn(); keepScroll(at);
}
/** Every scroller around a node (and the window) with where it is now, to put back after a re-render. */
function scrollersOf(from) {
  const at = [document.scrollingElement]; for (let n = from && from.parentElement; n; n = n.parentElement) if (n.scrollTop) at.push(n);
  return at.map(el => [el, el.scrollTop]);
}
function keepScroll(at) {
  const put = () => at.forEach(([el, y]) => { if (el.isConnected && el.scrollTop !== y) el.scrollTop = y; });
  put(); queueMicrotask(put); requestAnimationFrame(put);
}
const HOME_NOW = 3, HOME_NEEDS = 2, HOME_LATELY = 2, HOME_THREADS = 4, MISC_THREADS = 6, HOME_AGENTS = 4;   // two asks on a card, the rest behind All (R6 review)
// The card and the page, v3 (designs/ui-redesign-v3/V3-HANDOFF.md 3a, 3b): what needs the person first, then a time-first timeline, compact rows.
/** A summary line as {text, at (ms)}: a line is a string (its time is the summary's) or {text, at} once the summary keeps a time per line. */
export const sumLine = (x, sum, at) => typeof x === "string" ? { text: x, at: ((at || (sum && sum.at) || 0) * 1e3) || null } : { text: (x && x.text) || "", at: ((x && x.at) || at || (sum && sum.at) || 0) * 1e3 || null };
// The head's button for the panel beside the chat (its bullets and files), open or shut as the panel is (ui/preview.js mark() keeps it so while the list opens and shuts; design pass 12-18 item 11)
function filesBtn() {
  const b = button(!sideOn() ? "Files" : "This chat", () => import("../ui/preview.js").then(m => m.toggleFiles()), { kind: "icon", icon: !sideOn() ? "folder" : "sidebar", cls: "cm-files", title: !sideOn() ? "Files: this conversation's and the projects'" : "This chat: where it stands, what is new and its files" });
  b.setAttribute("aria-expanded", String(!!document.querySelector("aside.pv[data-kind=files]")));
  return b;
}
/** The lines of part k ("now", "lately"), each with its own time (focus.py now_at: when the line was first written, not when the summary was
 *  last rewritten) and its place i in the summary (the server's `hidden` indexes count every line, so the empty ones are dropped after). */
export const sumLines = (sum, k) => ((sum && sum[k]) || []).map((x, i) => ({ ...sumLine(x, sum, sum[k + "_at"] && sum[k + "_at"][i]), i })).filter(l => l.text);
// "Box logins: all four are dead" opens with what it is about. That topic in bold lets ten lines be scanned for the one that matters
// (the person, 11160014bf8b: too much to read without the context). Only a short label counts: up to six words before the colon, a bracket
// of refs aside; a date ("11-16:") or a sentence that happens to hold a colon stays plain.
const TOPIC = /^([A-Z0-9][^:\n]{1,70}?)(\s*\([^()\n]{0,60}\))?:\s+(?=\S)/;
/** {key, rest} when a line opens with a short topic and a colon ("Topic: ..." or "Topic (#thread): ..."), else null. */
export function topicOf(text) {
  const t = String(text || "").replace(/^\*\*([^*\n]+?):?\*\*:?(?=\s)/, "$1:"), m = TOPIC.exec(t); if (!m) return null;
  const key = m[1].trim();
  if (!/[A-Za-z]/.test(key) || key.length > 48 || key.split(/\s+/).length > 6 || /[.!?;]\s|https?$|[@#`]/.test(key)) return null;
  return { key, rest: t.slice(key.length) };
}
// The markdown an agent writes in a line (**bold**, `code`, [a link](https://...)) is drawn, never shown as its marks. It runs after pills, so
// an agent's pill can sit inside bold. A ** with no partner (a line cut short) is dropped.
function mdRuns(xs) {
  const toks = xs.flatMap(x => (typeof x === "string" ? x.split(/(`[^`\n]+`|\[[^\]\n]+\]\((?:https?:\/\/|#)[^\s)]+\)|(?<![\w/*])\*\*(?![\s*/])|(?<![\s*/])\*\*(?![\w/*]))/).filter(Boolean) : [x]));
  const out = []; let bold = null, left = toks.filter(t => t === "**").length;
  for (const t of toks) {
    if (t === "**") { left--; if (bold) { out.push(h("b", null, ...bold)); bold = null; } else if (left) bold = []; continue; }
    const code = typeof t === "string" && /^`([^`]+)`$/.exec(t), link = typeof t === "string" && /^\[([^\]]+)\]\(((?:https?:|#)[^)]+)\)$/.exec(t), chat = link && chatAddress(link[2]);
    (bold || out).push(code ? h("code", null, code[1]) : chat ? h("a", { class: "th", href: postHref(chat.th, chat.post) }, link[1]) : link && link[2][0] === "#" ? link[1] : link ? h("a", { href: link[2], target: "_blank", rel: "noopener noreferrer" }, link[1]) : t);
  }
  return bold ? out.concat(bold) : out;
}
/** A line in running text: agents as the app's agent pill (V3 rule: no agent code outside a pill), a #thread as a quiet link (no square), so a sentence doesn't fill with chips. */
export function lineText(text, { pill = true, topic = true } = {}) {   // pill: false draws an agent code as bold mono in the sentence (the Nov 8 handoff §1.5)
  if (topic) text = scrub(plainFact(text));   // ids out first: a step id ("IM-3: …") or a post id is not what the line is about
  const tp = topic ? topicOf(text) : null;
  if (tp) return [h("b", { class: "ln-k" }, tp.key), ...(/^\s/.test(tp.rest) ? [" "] : []), ...lineText(tp.rest.trimStart(), { pill, topic: false })];   // the rest's own space was lost: "Ultra(Jlc quote hifi lite)" (a0ad9)
  if (simpleOn()) return mdRuns([].concat(plainPills(text)));
  return mdRuns(pills(text)).map(x => x && x.nodeType === 1 && x.dataset.kind === "thread" ? h("a", { class: "th", href: x.getAttribute("href"), title: x.title }, x.textContent)
    : x && x.nodeType === 1 && x.dataset.kind === "agent" ? (pill && x.classList.add("pill"), x) : x);
}
/** The same, inside a button: no link inside a button, so refs become spans. */
export const flat = xs => [].concat(xs).map(x => x && x.nodeType === 1 && x.tagName === "A" ? h("span", { class: x.className, "data-kind": x.dataset.kind || null }, ...x.childNodes) : x);
/** A needs line's trailing ", in #thread." lifted out: {text, th} (th null when there's none). */
export function liftIn(text) {
  const m = /,?\s+in\s+#([\w.-]+?)\.?\s*$/.exec(String(text || ""));
  return m && S.threads.has(m[1]) ? { text: text.slice(0, m.index), th: m[1] } : { text, th: null };
}
/** A waiting row as it is drawn: its plain sentence when it has one (core/needs.js rowWords), and the conversation its own line names. */
export const rowLift = w => { const lf = liftIn((w && w.text) || ""); return w && w.say ? { text: w.say, th: lf.th } : lf; };
/** When a focus last changed: the newest of its summary and its conversations. */
export function updatedAt(f, rows) {
  let t = ((f.summary && f.summary.at) || 0) * 1e3;
  for (const r of rows) { const d = S.threads.get(r.th); if (d && d.last > t) t = d.last; }
  return t || null;
}
// "Finished since you last looked" (SU-3): most bars end in Done, so an old Done says nothing; only work that finished after this browser's previous visit is marked.
const SEEN_BEFORE = (() => { try { const k = "h2.lastSeen", prev = Number(localStorage.getItem(k)) || 0, mark = () => localStorage.setItem(k, String(now())); mark(); setInterval(mark, 60000); addEventListener("pagehide", mark); return prev || now() - DAY; } catch { return now() - DAY; } })();
/** Standing threads (keeper, improve, alarms) say Done after every run and are never the person's own work: only a conversation the person started counts as finished for them. */
const startedByPerson = th => { const d = S.threads.get(th); return !!(d && d.posts.length && d.posts[0].from === "person"); };
/** Finished since the last visit (SU-3): asks of the person's that closed first (the ask register, /api/progress), then conversations they started that went Done. Ten shown, the rest behind one click. */
const FIN = { asks: null, at: 0, open: true };   // open: shut, the reader saw "11 conversations" and no titles (reading 1812)
function loadFinished(ctx) { if (now() - FIN.at < 5 * MIN) return; FIN.at = now(); jget("/api/progress").then(v => { FIN.asks = (v && v.asks) || []; ctx.update(); }).catch(() => { FIN.at = 0; }); }
/** What came of a closed ask: the first line of its evidence post, one line; the ask's own words read as an order under a "Finished" heading (reading 20261110-2009). No post found: no words.
 *  Post ids are hex: "\d{12}" missed "112415478b8d", and that row said nothing (friction-dash, 2026-11-25). */
function outcome(ev) { const ids = String(ev || "").match(/\b[0-9a-f]{12}\b/g) || [], p = ids.map(id => S.byId[id]).find(Boolean); return p ? finishWords(displayText(p)) : ""; }
/**
 * What a finished conversation came to, in one line a person reads (a0ad9's re-check, friction-dash-review2): the closing post's opening words without
 * footnote marks ("[^1]"), list dashes, commit hashes or file paths (a path reads as its file's name). A post that opens on housekeeping ("False start:
 * the first launch ran without my H2_NAME …") says nothing of what was done, so the row shows no line for it rather than that one.
 */
// Housekeeping is the agent's note about its own run: "False start: …", "Restarted after the crash", "Retrying.", "Heartbeat". A restart or retry with an
// object or an outcome is work and shows ("Restarted the timer and fixed the plate check", "Retrying didn't help: the cart is still empty", a0ad9 #3).
const HOUSE = /^(?:false start|note to self|heartbeat|ignore (?:this|that))/i, REDO = /^(?:restart(?:ed|ing)?|relaunch(?:ed|ing)?|retry(?:ing)?|re-?ran|re-?running|resum(?:ed|ing))\b/i;
// "Restarted: the dash crashed, fixed the leak" and "Relaunched — the dash is back with the fix" go on to the work, so they show; "Retrying: rate limit." doesn't (a0ad9 #3)
const house = l => { if (HOUSE.test(l)) return true; const r = REDO.exec(l); if (!r) return false; const rest = l.slice(r[0].length), p = /^\s*[:\u2014\u2013-]\s*/.exec(rest);
  return /^\s+(?:after|since|because|now|here|myself|this run|the run|the session|from scratch|in a fresh session)\b|^\s*(?:[.!]|\(|$)/i.test(rest) || !!p && rest.slice(p[0].length).split(/\s+/).filter(Boolean).length < 4; };
export function finishWords(t) {
  let coded = false;
  const ls = bareLinks(mdPlain(String(t || ""))).split("\n").filter(l => !/^\s*\[\^[^\]]+\]:/.test(l)).map(l => l
    .replace(/\[\^[^\]]+\]/g, "").replace(/^\s*(?:[-*+\u2022]|\d+[.)])\s+/, "").replace(/^(?:@\S+\s+)+/, "")
    .replace(/^([0-9a-f]{5})(\s*\([^)]*\))?:\s+/, (all, c, paren) => /\d/.test(c) || paren || isAgent(c) ? (coded = true, "") : all)   // a leading agent code, "a5db4 (keeper): " (friction re-check 2026-11-25)
    // a hash goes with the words that only pointed at it: "see core 0b3a004" and "in core 0b3a004, e837fd5" leave nothing behind (a0ad9 #3)
    .replace(/\b(?:commits?\s+)?(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\s+and\s+(?!(?:commits?\s+)?(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b)/g, "")
    .replace(/(?:,?\s*\b(?:see|in|at|as|to|on)(?:\s+(?:core|the repo|repo|git|branch\s+[\w./-]+))?)?(?:,?\s*(?:and\s+)?\b(?:commits?\s+)?(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b)+(?=\s*(?:[.,;:!?()]|$))/g, "")
    .replace(/(?:~\/|\.{1,2}\/|\/)?(?:[\w.@-]+\/)+([\w@-]+(?:\.\w+)*)(?::\d+(?:-\d+)?)?(?=[\s,.;:)]|$)/g, "$1")
    .replace(/\(\s*[,;]?\s*\)/g, "").replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").trim()).filter(l => l && !/^[\s\W]*$/.test(l));
  if (!ls.length || house(ls[0])) return "";
  const x = ls.join(" "), m = x.match(/^.{20,200}?[.!?](\s|$)/);
  let one = (m ? m[0] : x).trim();
  if (coded && /^[a-z]+\b/.test(one)) one = one[0].toUpperCase() + one.slice(1);   // "a5db4: built the deck." reads "Built the deck.", not "built …"; "ipv6's route" keeps its case
  return one.length > 140 ? one.slice(0, 139) + "\u2026" : one;
}
/** The ask whose closing post a finished conversation's row shows: its own ask (the one its first post made) when it was done since the last visit, else
 *  the newest done one. A later side ask's answer ("the answer to your warden question", a quiz workbook) read as what the conversation finished (ad748,
 *  2026-11-25); an own ask done days before would put an old answer under a new date (a54ea's review). A slug-named thread's first post is its own ask. */
const ownAsk = b => { const d = S.threads.get(b.thread); return b.post === b.thread || !!(d && d.posts.length && b.post === d.posts[0].id); };
const closer = (a, done, since = SEEN_BEFORE) => done.find(b => b.thread === a.thread && ownAsk(b) && b.done_at && Date.parse(b.done_at) > since) || a;
/** Another ask still open in a finished thread: say whose move it is. "Still open" alone read as a wait on the person (reading 20261113-1736: three of four readers of an all-answered copy listed two such threads as waiting). */
const moreAsk = a => { const o = (FIN.asks || []).filter(b => b.thread === a.thread && b.id !== a.id); return o.some(b => b.status === "person") ? "person" : o.some(b => b.status === "open" || b.status === "owned") ? "hive" : null; };
/** since and asks default to the last visit and /api/progress's asks; look A's 7- and 30-day views pass their window and /api/recap's closed asks. */
function finishedItems(since = SEEN_BEFORE, asks = FIN.asks) {
  const out = [], seenTh = new Set(), waits = new Set(waitingOn().flatMap(w => [...standsIn(w)])), live = th => !waits.has(th) && S.threads.has(th) && !isSystemThread(S.threads.get(th)) && !btwParent(th);
  const done = (asks || []).filter(a => a.status === "done");
  for (const a of done.filter(a => a.done_at && Date.parse(a.done_at) > since && live(a.thread)).sort((a, b) => (a.done_at < b.done_at ? 1 : -1))) {
    if (seenTh.has(a.thread)) continue; seenTh.add(a.thread); out.push({ th: a.thread, t: Date.parse(a.done_at), what: outcome(closer(a, done, since).evidence) || outcome(a.evidence), more: moreAsk(a) });
  }
  const rest = [...S.threads.values()].filter(d => !seenTh.has(d.name) && live(d.name) && d.last > since && startedByPerson(d.name) && /(^|\n)Done:/.test(String((S.threadStatus && S.threadStatus[d.name] || {}).text || "").trim().split("\n").pop() || ""))
    .sort((a, b) => b.last - a.last);
  for (const d of rest) out.push({ th: d.name, t: d.last, what: "" });
  return out;
}
const TIP = { v: null, asked: false };   // a change here redraws by emit, not poll(): a poll with nothing new skips the redraw (k3946), and Got it stayed up to 15 s; the day-2 / day-5 tip from /api/tip, fetched once per page load, shown until closed
function homeTip() {
  if (!TIP.asked) { TIP.asked = true; jget("/api/tip").then(v => { TIP.v = v; emit({ home: true }); }).catch(() => {}); }
  const t = TIP.v; if (!t || !t.tip || !t.text) return null;
  return h("section", { class: "cm-tip", "data-key": "tip", "aria-label": "A tip" },
    h("span", null, t.text, " "),
    button("Got it", () => { const k = t.tip; TIP.v = null; apiPost("/api/tip-dismiss", { tip: k }).catch(() => {}); emit({ home: true }); }, { size: "s", cls: "cm-tip-x" }));
}
const AWAY = { v: null, asked: false, shut: false };   // /api/away-banner: the gap and job counts after a visit that follows 3+ quiet days, fetched once per page load
function awayLine() {
  if (!AWAY.asked) { AWAY.asked = true; jget("/api/away-banner").then(v => { AWAY.v = v; emit({ home: true }); }).catch(() => {}); }
  const a = AWAY.v; if (AWAY.shut || !a || !a.jobs) return null;
  const w = waitingOn().length, n = k => `${k} job${k === 1 ? "" : "s"}`;
  return h("section", { class: "cm-away", "data-key": "away", "aria-label": "While you were away" },
    h("span", null, `While you were away (${plural(a.days, "day")}): ${n(a.jobs)} finished, ${a.ok} without a problem.`, " ",
      w ? (w === 1 ? "One question is waiting for you, above." : `${w} questions are waiting for you, above.`) : "Nothing is waiting for you."),
    button("Got it", () => { AWAY.shut = true; apiPost("/api/away-dismiss", {}).catch(() => {}); emit({ home: true }); }, { size: "s", cls: "cm-tip-x" }));
}
const finRow = x => h("li", { class: "cm-fin-r", "data-key": "fin:" + x.th }, h("a", { href: threadHref(x.th) }, threadTitle(x.th).replace(/\s*\((?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\)/g, "")), x.what ? h("span", { class: "cm-old-q" }, " \u2014 ", x.what) : null, h("span", { class: "meta" }, " \u00b7 ", when(x.t)), x.more ? h("span", { class: "meta cm-fin-more" }, x.more === "person" ? " \u00b7 another ask here waits on you" : " \u00b7 the Hive is still on another ask here") : null);
function homeFinished() {
  const it = finishedItems(); if (!it.length) return null;
  const row = finRow;
  return h("section", { class: "cm-older cm-fin", "data-key": "fin", "aria-label": "Finished since your last visit" },
    h("details", { class: "cm-older-d", open: FIN.open ? "" : null, ontoggle: (e, d) => { if (e.target === d) FIN.open = d.open; } },
      h("summary", null, h("b", null, "Finished since your last visit"), h("span", { class: "meta" }, ` \u00b7 ${plural(it.length, "conversation")}`)),
      h("ul", { class: "cm-old-l" }, it.slice(0, 80).map(row), it.length > 80 ? h("li", { class: "meta" }, `${it.length - 80} older ones not listed`) : null)));
}
/** The catch-up's window (k3341): since the last visit, 7 days or 30. The longer windows read /api/recap for closed asks (/api/progress keeps two days). Kept per browser. */
// A window click or the /api/recap answer redraws with emit, not poll(): poll skips the redraw when nothing new came in (k3946), so the click showed nothing for up to 15 s.
const RECAP = { win: (() => { try { return localStorage.getItem("h2.recapWin") || "visit"; } catch { return "visit"; } })(), v: {}, at: {} };
function loadRecap(days) {
  if (now() - (RECAP.at[days] || 0) < 5 * MIN) return; RECAP.at[days] = now();
  jget(`/api/recap?days=${days}`).then(v => { RECAP.v[days] = v; emit({ home: true }); }).catch(() => { RECAP.at[days] = 0; });
}
/**
 * Look A's catch-up (dash-rethink rung 9), as a list to scan (the person, 1129140217fa: "so many words in a block it's impossible to read not at all
 * a summary view"). One row per project that waits on the person, has agents on it now, or moved in the window: a mark, its name, a few words on where
 * it stands, its to-dos as a small bar, and the time. Each row opens the project's page, where the arc and the conversations are. The rest fold
 * into Quiet. Rows go waiting first, then working, then the newest moved. The window is Finished's: since the last visit, 7 or 30 days, kept per browser.
 */
const CU = { quiet: false };
const statusWords = th => { const s = (S.threadStatus || {})[th]; if (!s || !s.text) return null;
  const ls = String(s.text).split("\n").map(l => l.trim()).filter(Boolean), last = ls.length > 1 ? ls.at(-1) : "";
  return last ? { t: (Number(s.at) || 0) * 1e3, words: finishWords(last) } : null; };
const arcOf = f => { const a = f && f.arc && String(f.arc.text || "").trim(); if (a) return a; const l = leadOf(f); return l ? l.body : ""; };
const bareTitle = th => threadTitle(th).replace(/\s*\((?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\)/g, "");
const checkDone = c => c.done && (c.ok || c.ok === undefined);
/** A project's row: what to say about it, in order of what the person most needs to know. */
function cuRow(f, xs) {
  const id = f ? f.id : null, nd = f ? needsOf(id) : [], working = f ? agentsOf(id).now.length : xs.some(x => (stand(x.th) || {}).running);
  const run = xs.find(x => (stand(x.th) || {}).running), top = xs[0], lead = f ? leadOf(f) : null;
  const say = nd.length ? (nd.length > 1 ? `${nd.length} wait on you: ` : "Waits on you: ") + firstLine(nd[0].text)
    : run ? bareTitle(run.th) + (run.what ? ": " + run.what : "")
    : top ? bareTitle(top.th) + (top.what ? ": " + top.what : "")
    : lead && lead.state ? capFirst(lead.state) : "";
  const key = nd.length ? "asks" : working ? "working" : "done", t = Math.max(top ? top.t : 0, ...nd.map(w => w.t || 0));
  const cs = (f && f.checks) || [], done = cs.filter(checkDone).length;
  return { id, f, xs, nd: nd.length, working: !!working, say, key, t, cs: cs.length, done, rank: nd.length ? 0 : working ? 1 : 2 };
}
/** The home's projects as blocks, as a project page's tracks one level up (ui/tracks.js projectBlocks; on in look A unless the tracks switch is off). */
function homeBlocks(fs) {
  const ps = fs.map(f => { const nd = needsOf(f.id), cs = f.checks || [], lead = leadOf(f);
    return { id: f.id, name: focusName(f), href: href("focus", f.id), arc: arcOf(f), arcAt: f.arc && f.arc.at ? f.arc.at * 1e3 : (lead && lead.at) || null,
      rows: threadsOf(f.id).filter(r => !archived(r.th)), waitTh: new Set(nd.flatMap(w => [...standsIn(w)])),
      nd: nd.length, working: agentsOf(f.id).now.length > 0, t: Math.max(0, ...nd.map(w => w.t || 0)), cs: cs.length, done: cs.filter(checkDone).length, since: cardSince(f),
      paused: can("tier") && !simpleOn() ? pausedWords(pauseOf("focus", f.id)) : "" }; });
  return projectBlocks(ps, { update: () => L.ctx && L.ctx.update(), parentOf: threadParent, personTimes: personTimes() });
}
const DAYS_SAID = new Set();   // the chats Today and Yesterday name, so the phone's list under them doesn't say them again
/** Today and Yesterday by project (ui/homedays.js). Grey until the older posts are in: before that a line's own day can't be told. */
function homeDaysHere() {
  if (!S.history && !S.offline) return catchUpHeld("days-held");
  const ok = S.foci && !S.foci.failed, fs = ok ? fociOrder() : []; if (ok && !fs.some(f => f.misc) && agedThreads(null).length) fs.push(MISC);
  const ps = fs.map(f => ({ id: f.id || "misc", loose: !!f.misc, name: focusName(f), href: href("focus", f.id || "misc"),
    rows: [...threadsOf(f.id).filter(r => !archived(r.th)), ...agedThreads(f.id)], done: sumLines(f.summary, "lately"), waits: new Set(needsOf(f.id).flatMap(w => [...standsIn(w)])) }));
  const sec = homeDaysSec(ps, { update: () => L.ctx && L.ctx.update(), parentOf: threadParent, said: DAYS_SAID }); if (!sec) DAYS_SAID.clear(); return sec;
}
/** The projects' blocks, folded under Today and Yesterday, which say what moved; open by itself when neither day has anything. */
/** The project list couldn't be read again, so the cards are from the last good read: say from when (R9-7). */
const oldCards = ctx => !fociOld() ? null : h("p", { class: "fmsg", "data-key": "foci-old", "data-tone": "warn", role: "status" },
  (fociAt() ? (lookA() ? `Couldn't refresh the projects. What you see is from ${stamp(fociAt())}.` : `Couldn't refresh the focuses. What you see is from ${stamp(fociAt())}.`) : lookA() ? "Couldn't refresh the projects." : "Couldn't refresh the focuses."), " ",
  button("Try now", () => loadFoci(true).then(() => ctx.update()), { kind: "quiet", size: "s" }));
function homeProjects(days) {
  const open = C.pjsOpen === undefined ? !days : C.pjsOpen, tk = tracksOn();
  // Shut, its blocks aren't worked out: they were two thirds of every draw of this page, behind a fold (2027-01-02). Opening it draws them.
  const cu = tk && !open ? h("p", { class: "meta" }, "Reading\u2026") : homeCatchUp(); if (!cu || !tk) return cu;
  return h("details", { class: "cm-older-d cm-pjs", "data-key": "projects", open: open ? "" : null, ontoggle: (e, d) => { if (e.target === d && d.open !== (C.pjsOpen === undefined ? !days : C.pjsOpen)) { C.pjsOpen = d.open; if (d.open && L.ctx) L.ctx.update(); } } },
    h("summary", null, h("b", null, "All projects")), cu);
}
function homeCatchUp() {
  // with the track blocks on, each block says what moved and when, so the window (Since last visit, 7 or 30 days) and its count have nothing to apply to
  const tk = tracksOn(), win = tk ? "visit" : RECAP.win, days = win === "visit" ? 0 : Number(win), since = days ? now() - days * DAY : SEEN_BEFORE;
  if (days) loadRecap(days);
  if (S.foci === undefined && !fociFailed()) return null;
  const data = days ? RECAP.v[days] : null, asks = days ? data && data.done.map(a => ({ ...a, status: "done" })) : FIN.asks;
  const fin = new Map((asks ? finishedItems(since, asks) : []).map(x => [x.th, x]));
  const moved = [...S.threads.values()].filter(d => d.last > since && d.posts.length && !isSystemThread(d) && !btwParent(d.name)).sort((a, b) => b.last - a.last);
  const by = new Map();
  for (const d of moved) { const f = focusOf(d.name) || null; if (!by.has(f)) by.set(f, []);
    const st = statusWords(d.name), x = fin.get(d.name);
    by.get(f).push({ th: d.name, t: d.last, what: (x && x.what) || (st && st.t > since ? st.words : "") }); }
  const fs = (S.foci && !S.foci.failed ? fociOrder() : []).filter(f => !f.misc);
  const all = tk ? [] : fs.map(f => cuRow(f, by.get(f.id) || [])), live = all.filter(r => r.nd || r.working || r.xs.length).sort((a, b) => a.rank - b.rank || b.t - a.t);
  const quiet = all.filter(r => !live.includes(r)), other = by.has(null) ? cuRow(null, by.get(null)) : null;
  const sum = !moved.length ? (days ? `Nothing moved in the last ${days} days.` : "Nothing moved since your last visit.")
    : `${plural(moved.length, "conversation")} moved` + (days ? ` in the last ${days} days` : " since your last visit");
  const bar = r => r.cs ? h("span", { class: "cm-cu-bar", role: "img", "aria-label": `${r.done} of ${r.cs} to-dos done`, title: `${r.done} of ${r.cs} to-dos done` },
    h("i", { style: `width:${Math.round(100 * r.done / r.cs)}%` })) : h("span", { class: "cm-cu-bar", "data-none": "", "aria-hidden": "true" });
  const row = r => { const to = r.id ? href("focus", r.id) : href("focus", "misc"), name = r.f ? focusName(r.f) : "Other conversations", arc = r.f ? arcOf(r.f) : "";
    return h("li", { class: "cm-cu-g", "data-key": "cu-g:" + String(r.id), "data-state": r.key, "data-moved": r.xs.map(x => x.th).join(" ") },
      h("span", { class: "cm-cu-dot", title: r.nd ? "Waits on you" : r.working ? "Agents are on it now" : "Nobody is on it now" }, statusDot(r.key, { live: r.working && !r.nd })),
      h("h3", { class: "cm-cu-n" }, h("a", { href: to, title: arc || null }, name)),   // its ::after covers the row, so the whole row opens the page
      bar(r),
      h("span", { class: "cm-cu-t meta" }, r.t ? when(r.t, "t") : null),
      h("span", { class: "cm-cu-say" }, r.f ? r.say : `${plural(r.xs.length, "conversation")} moved`)); };
  return h("section", { class: "cm-rc cm-cu", "data-key": "catchup", "aria-label": "Your projects" },
    h("div", { class: "cm-rc-h" }, h("h2", null, "Projects"),
      tk ? null : seg([["visit", "Since last visit"], ["7", "7 days"], ["30", "30 days"]], win, k => { RECAP.win = k; try { localStorage.setItem("h2.recapWin", k); } catch {} emit({ home: true }); }, { label: "How far back" })),
    tk ? null : h("p", { class: "cm-rc-sum meta" }, sum),
    tk ? homeBlocks(fs) : null,
    tk && other ? h("ul", { class: "cm-cu-l", "data-other": "" }, row(other)) : null,   // conversations in no project that moved since the last visit
    !tk && (live.length || other) ? h("ul", { class: "cm-cu-l" }, live.map(row), other ? row(other) : null) : null,
    !tk && quiet.length ? h("details", { class: "cm-cu-quiet", "data-key": "cu-quiet", open: CU.quiet || !live.length ? "" : null, ontoggle: (e, d) => { if (e.target === d) CU.quiet = d.open; } },
      h("summary", { class: "meta" }, `Quiet · ${quiet.length}`),
      h("ul", { class: "cm-cu-ql" }, quiet.map(r => h("li", { "data-key": "q:" + r.id }, h("a", { href: href("focus", r.id), title: arcOf(r.f) || null }, lit(focusName(r.f))),
        r.cs ? h("span", { class: "meta" }, ` · ${r.done} of ${r.cs}`) : null)))) : null);
}
/**
 * A conversation's row outside the lists here (a focus card, the focus page): the mark and the word the conversation list and the top of the chat say
 * (stand(), model.js threadStand), so a card can't word a state its own way. It did (HA-11 review): "paused" where the chat said Stopped, "waiting"
 * for Waiting on others, "failed, not fixed" for Blocked, "needs you" on an ask the person had put off, and nothing at all on a Done or a Paused one.
 * fresh is the one thing a stand doesn't say: work the person started that went Done since this browser's last visit (SU-3).
 */
export function rowStand(th) {
  const s = stand(th), d = S.threads.get(th), line = standLine(s);
  return { s, line, mark: s ? standMark(s) : null, word: standWord(s, line),
    fresh: !!(s && s.word === "Done" && d && d.last > SEEN_BEFORE && startedByPerson(th)) ? h("span", { class: "rmk", "data-tone": "good", title: "Finished since your last visit" }, "new") : null };
}
function cardRow(r) {
  const d = S.threads.get(r.th), title = threadTitle(r.th), x = rowStand(r.th);
  // four cells always (the mark's and the word's are empty when the conversation stands on nothing), so the titles and the times line up down the card
  return h("li", { "data-key": r.th }, h("a", { class: "fc-row", href: threadHref(r.th), title },
    x.mark || h("span", { "aria-hidden": "true" }), h("b", null, title), h("span", { class: "fc-rw" }, x.word, x.fresh), d ? when(d.last, "t") : h("span", { "aria-hidden": "true" })));
}
// A card line names a file, not its path: "`projects/x/build/cut.mp4`" reads "cut.mp4" (home_plain: the cards show no file path). The title keeps the whole line.
const fileNames = t => t.replace(/`?(?:~\/|\/home\/[^\s`/]+\/)?(?:projects|kb|modules|core)\/(?:[^\s`]*\/)?([^\s`/]+)`?/g, "$1");
/** The mark on what is new to the person since they last looked (core/foci.js cardSince, pageSince): read out as "New:", drawn as a bar by the row's data-new. */
export const newMark = () => h("span", { class: "vh" }, "New: ");
const cardEv = (kind, since) => l => { const nw = newSince(l.at, since);
  return h("li", { class: "fc-ev", "data-kind": kind, "data-new": nw ? "" : null, "data-key": kind + ":" + l.text.slice(0, 80) }, when(l.at, "t"), h("span", { class: "fc-ev-x", title: l.text }, nw ? newMark() : null, lineText(labelCodes(fileNames(l.text)), { pill: false }))); };
// With an In short the card leads with it and gives the lines less room: two of Now and one of Lately, the ones new to the person first in line for
// the room (their order kept). The page has every line.
const LEAD_NOW = 2, LEAD_LATELY = 1, LEAD_OLD = 36 * 3600e3;
/** n lines for a card: in their own order, but when not all fit, the ones new to the person take the room first. */
function pickLines(lines, n, since) {
  if (lines.length <= n) return lines;
  const fresh = lines.filter(l => newSince(l.at, since)).slice(0, n), keep = new Set(fresh);
  for (const l of lines) { if (keep.size >= n) break; keep.add(l); }
  return lines.filter(l => keep.has(l));
}
/** A focus's state word in the interface language. A language that says a focus's state differently from a conversation's (Spanish: "bloqueado",
 *  "bloqueada") keeps the focus's word under "focus: <state>" (core/lang-es-4.js); without one it is the plain word. */
const focusState = s => { const k = "focus: " + s, t = tr(k); return t === k ? s : t; };
/** The state an In short had before it turned, as words: "was at risk", and "no longer needs you" (never 'was needs you'; and not 'needed you',
 *  which readers of a List row, where the tag stands alone under its group's heading, took for a focus that might still need them: the lab's
 *  readings 20261116-0820, -0851 and -0917, 5 of 12 readers of a copy where nothing waited). The two phrases the app never shows are in single
 *  quotes so test/lang_left.mjs, which reads every double-quoted string in js/, does not list them as English left. */
const wasWord = w => (w === "needs you" ? "no longer needs you" : "was " + w);
/** An In short's state as the card's and the page's word. Two things keep it honest (review C1, C2): a word said more than LEAD_OLD ago is drawn
 *  muted with its age beside it, since "on track" from two days back is a memory, not a reading; and while the change is new to the person
 *  (`since`: their last look), the state it had before is said after it ("was on track"). moving: agents are on the focus now. */
export function leadWord(lead, since, moving) {
  const old = !!lead.at && Date.now() - lead.at > LEAD_OLD, turned = !!lead.was && newSince(lead.turned, since);
  const title = (old ? `In short, said ${ago(lead.at)} and not since: ${lead.state}` : `In short: ${lead.state}`) + (turned ? ", " + wasWord(lead.was) : "") + (moving ? ", and agents are on it now" : "");
  return [statusWord(old ? "quiet" : lead.tone, focusState(lead.state), title, old ? "fc-st fc-st-old" : "fc-st"),
    turned ? h("span", { class: "fc-was", "data-key": "fc-was" }, wasWord(lead.was)) : null,
    old ? h("span", { class: "fc-short-t", "data-key": "fc-said" }, "said ", when(lead.at, "t")) : null];
}
/** How many things on a focus's card are new to the person (core/foci.js cardSince): its In short, and every Now and Lately line, drawn on the card or not. */
export const cardNews = f => { const since = f && !f.misc ? cardSince(f) : null, lead = since ? leadOf(f) : null;
  return since ? (lead && newSince(lead.since, since) ? 1 : 0) + [...sumLines(f.summary, "now"), ...sumLines(f.summary, "lately")].filter(l => newSince(l.at, since)).length : 0; };
const cardRows = (rows, n) => rows.length ? h("div", { class: "fc-cv" }, h("ul", { class: "fc-rows", "aria-label": "Conversations" }, rows.slice(0, n).map(cardRow))) : null;
/** The card's … menu: move it earlier or later (the keyboard's drag), and a new conversation. */
function cardMenu(f, id, ctx) {
  const all = foci().map(x => x.id), at = all.indexOf(id), mv = all.length > 1, open = C.menu === "fc:" + id, name = focusName(f);
  const close = () => { C.menu = null; ctx.update(); };
  const pz = !simpleOn() && can("tier") ? pauseOf("focus", id) : null;
  const item = (label, fn, off, key) => h("button", { type: "button", class: "menu-i", role: "menuitem", "data-key": key || null, disabled: off ? "" : null, onclick: () => { C.menu = null; fn(); ctx.update(); } }, label);
  return h("span", { class: "fc-more pop" },
    h("button", { type: "button", class: "btn fc-moreb", "data-kind": "icon", "data-size": "s", "aria-haspopup": "menu", "aria-expanded": String(open), "aria-label": `More for ${name}: ${mv ? "move earlier or later, " : ""}new conversation${can("config") ? ", rename" + (f.own ? "" : ", retire") : ""}`, title: "More",
      onclick: () => { C.menu = open ? null : "fc:" + id; ctx.update(); } }, icon("more")),
    open ? [scrim(close), h("div", { class: "cm-menu menu fc-menu", role: "menu", "data-side": "bottom-end", "data-key": "fcm" },
      mv ? item("Move earlier", () => moveFocus(id, { step: -1 }).then(err => moved(err, ctx)), at <= 0) : null,
      mv ? item("Move later", () => moveFocus(id, { step: 1 }).then(err => moved(err, ctx)), at >= all.length - 1) : null,
      item("New conversation", () => newIn(id)),
      can("config") ? item("Rename…", () => renameFocusDialog(f, ctx), false, "rename") : null,
      can("config") && !f.own ? item("Retire focus…", () => retireFocusDialog(f, [...S.threads.keys()].filter(th => focusOf(th) === id).length, ctx), false, "retire") : null,
      pz ? item(pz.held ? "Resume" : "Pause…", () => askPause("focus", id, null, ctx.update)) : null)] : null);
}
function focusCard(f, ctx, onlyNew) {
  const id = f.id || null, page = href("focus", id || "misc"), rows = activeThreads(id).filter(r => !archived(r.th)), up = updatedAt(f, rows);
  if (f.misc) return h("article", { class: "fc", "data-key": "fc:misc", "data-misc": "", "data-state": "misc" },
    h("header", { class: "fc-hd" }, h("a", { class: "fc-name", href: page, title: rows.length > MISC_THREADS ? `Other: all ${rows.length} conversations` : "Other" }, "Other"), h("span", { class: "fc-tools" }),
      h("div", { class: "fc-lead" }, h("span", { class: "meta" }, "Not filed under a focus"), when(up, "t", "updated"))),
    cardRows(rows, MISC_THREADS));
  const st = stateOf(id), sum = f.summary, ag = agentsOf(id), asked = askedOf(id, { all: true }), nd = needsOf(id), n = Math.max(nd.length, asked.length);
  const dnd = focusDnd(id, ctx), since0 = onlyNew ? cardSince(f) : null, keepNew = l => !onlyNew || newSince(l.at, since0);   // New only (HA-8): the lines the person has seen are not drawn
  const now = sumLines(sum, "now").filter(keepNew), lately = sumLines(sum, "lately").filter(keepNew);
  const pillsOf = ag.now.length ? ag.now : [];
  // The In short (core/foci.js leadOf): its state is the card's word, and the live one ("moving", "needs you") is said by the agent pills beside it
  // and the Needs you block under it. What is new to the person since they last looked at the home or this focus's page is marked.
  const lead = leadOf(f), since = cardSince(f), leadNew = !!lead && newSince(lead.since, since), hid = hiddenAsks(f);
  const nNow = lead ? LEAD_NOW : HOME_NOW, nLately = lead ? (now.length ? LEAD_LATELY : HOME_LATELY) : HOME_LATELY;
  const more = Math.max(0, now.length - nNow) + Math.max(0, lately.length - nLately);   // with or without an In short: a card never drops lines without saying so
  const shown = [...pickLines(now, nNow, since), ...pickLines(lately, nLately, since)], moreNew = more ? [...now, ...lately].filter(l => newSince(l.at, since) && !shown.includes(l)).length : 0;
  const word = lead && lead.state ? leadWord(lead, since, st.key === "moving" || st.moving) : statusWord(st.tone, st.word);
  return h("article", { class: "fc", "data-key": "fc:" + id, "data-state": st.key, "data-lead": lead ? lead.key || "" : null, "data-needs": asked.length ? "" : null, ...dnd.drop },
    h("header", { class: "fc-hd", ...dnd.grab },
      h("a", { class: "fc-name", href: page, title: focusName(f) + (f.aim ? ": " + f.aim : ""), draggable: dnd.grab.draggable ? "false" : null }, lit(focusName(f))),
      // + and … sit where the time was and show on hover or focus (the Nov 8 handoff §1.4); the time ends the lead line.
      h("span", { class: "fc-tools" }, can("post") ? button("New conversation in " + focusName(f), () => newIn(id), { kind: "icon", size: "s", icon: "plus", cls: "fc-new" }) : null,
        can("post") ? cardMenu(f, id, ctx) : null),
      h("div", { class: "fc-lead" }, word, simpleOn() || !can("tier") ? null : pausedStrip("focus", id, null, ctx.update) || focusTierChip(id),
        pillsOf.length ? h("span", { class: "fc-ag" }, pillsOf.slice(0, HOME_AGENTS).map(a => simpleOn() ? null : agentRef(a, { pill: true })),
          !simpleOn() && pillsOf.length > HOME_AGENTS ? h("span", { class: "pill pill-more", title: pillsOf.slice(HOME_AGENTS).join(", ") }, "+" + (pillsOf.length - HOME_AGENTS)) : null) : null,
        when(up, "t", "updated"))),
    lead && (!onlyNew || leadNew) ? h("p", { class: "fc-short", "data-new": leadNew ? "" : null, "data-key": "fc-short", title: lead.body }, leadNew ? newMark() : null, lineText(labelCodes(fileNames(lead.body)), { pill: false, topic: false })) : null,
    // Needs you: the summary's own asks (the person's rule), at most two; the count and All N from the one list.
    asked.length ? h("section", { class: "fc-ask", "aria-label": "Needs you" },
      h("h3", { class: "fc-ask-h" }, h("span", { class: "st", "data-tone": "info", "aria-hidden": "true" }), `Needs you · ${n}`, n > HOME_NEEDS ? h("a", { href: page }, `All ${n}`) : null),
      h("ul", null, asked.slice(0, HOME_NEEDS).map((t, i) => askItem(f, i, t)))) : null,
    !asked.length && nd.length ? h("p", { class: "fc-ask fc-ask-n" }, h("span", { class: "st", "data-tone": "info", "aria-hidden": "true" }), h("a", { href: page }, `${nd.length} wait${nd.length === 1 ? "s" : ""} on you in its conversations`)) : null,
    // A Now line that reads as the person's to do though no ask is listed (focus.py `hidden`): the card points at it, the page lists it under Needs you.
    // Beside listed asks too ("2 more…"), so the card never counts fewer things than the page lists under Needs you (review C6).
    hid.length ? h("p", { class: "fc-ask fc-ask-n fc-ask-h2", "data-key": "fc-hid" }, h("span", { class: "st", "data-tone": "info", "aria-hidden": "true" }),
      h("a", { href: page }, asked.length || nd.length ? `${hid.length} more line${hid.length === 1 ? "" : "s"} here may be yours` : hid.length === 1 ? "1 line here may be yours to act on" : `${hid.length} lines here may be yours to act on`)) : null,
    now.length || lately.length ? h("div", { class: "fc-tl" },
      now.length ? h("ol", { "aria-label": "Now" }, pickLines(now, nNow, since).map(cardEv("now", since))) : null,
      lately.length ? h("ol", { class: "fc-lately", "aria-label": "Lately" }, pickLines(lately, nLately, since).map(cardEv("lately", since))) : null,
      more ? h("a", { class: "fc-more-l", href: page, "data-key": "fc-more-l" }, `${more} more line${more === 1 ? "" : "s"}`, moreNew ? `, ${moreNew} new` : null) : null)
      : lead || onlyNew ? null : h("p", { class: "fc-none" }, sum ? "Nothing listed as moving." : "No summary yet. The agents on it write one as they work."),
    onlyNew ? null : cardRows(rows, HOME_THREADS));
}
/** Needs you on the home (the hand-off's Home, R7b S5): each thing that waits, from the same list as the count above it and the Chat badge,
 *  with the ask in full, its conversation, who asked and when, and Answer to the place to answer it. The rest behind All N. */
// At most three rows, the rest behind All N, so the first focus card is within one screen of the top on a phone (R17).
const HOME_WAITS = 3;
/** Opens the quick-answer panel (ui/quick.js) for w, or null where this address can't post: then the row links to the conversation. */
export const answerer = w => (can("post") ? (e, n) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return; e.preventDefault(); const el = n || e.target, r = el.closest("li"), b = el.closest(".fc-ask-i, .fp-ask") || (r && r.querySelector(".cm-need-a, .fc-ask-a")); openQuick(w, b || el); } : null);
/** The summary's i-th ask for focus f as a waiting item: the one list's own row for it, also where that is a chat's row it folded into (needs.js rowForLine), so it opens the panel with that row's buttons. */
export function summaryWait(f, i, text) {
  const key = `sum:${f.id}:${i}`, s = f.summary, j = s && s.needs ? s.needs.indexOf(text) : -1;
  return rowForLine(f.id, text) || { th: f.thread || f.id, text, t: needAt(s, j >= 0 ? j : i), src: "summary", focus: f.id, key };
}
/** One ask on a card: the whole item is a button that opens the quick-answer panel. Plain line where this address can't post. */
export function askItem(f, i, text) {
  const w = summaryWait(f, i, text), open = answerer(w), lf = liftIn(text), at = opensIn(w), th = S.threads.has(at) ? at : null;
  const body = [h("span", { class: "fc-ask-x" }, flat(lineText(lf.text))), when(askedAt(w), "t"), th ? h("span", { class: "fc-ask-in" }, titled(threadTitle(th))) : null];
  const key = (w.key || w.th + ":" + (w.post || w.src)) + (w.nth || "");   // a chat's row has no key of its own
  if (!open) return h("li", { "data-key": key }, h("div", { class: "fc-ask-i" }, body));
  return h("li", { "data-key": key }, h("button", { type: "button", class: "fc-ask-i", "aria-haspopup": popup(), title: "Answer: " + text, onclick: open }, body));
}
/** The phone's one button on a waiting row: a two-item menu with Later and Not needed (the three buttons don't fit at 390). */
function needMore(w) {
  const k = "nd:" + (w.key || w.th + ":" + (w.post || w.src)) + (w.nth || ""), open = C.menu === k, upd = () => L.ctx && L.ctx.update();
  const [later, moot] = laterButtons(w), item = b => { b.classList.add("menu-i"); b.setAttribute("role", "menuitem"); b.removeAttribute("data-kind"); b.removeAttribute("data-size"); const go = b._on && b._on.click; (b._on ||= {}).click = e => { C.menu = null; go && go(e); upd(); }; return b; };
  return h("span", { class: "pop cm-need-mp" },
    h("button", { type: "button", class: "btn cm-need-more", "data-kind": "icon", "aria-haspopup": "menu", "aria-expanded": String(open), "aria-label": "Later or not needed", title: "Later or not needed",
      onclick: e => { e.stopPropagation(); C.menu = open ? null : k; upd(); } }, icon("more")),
    open ? [scrim(() => { C.menu = null; upd(); }), h("div", { class: "cm-menu menu", role: "menu", "data-side": "bottom-end", "data-key": "ndm" }, item(later), item(moot))] : null);
}
/** Goals the person approved (projects/word-shell/GOALS.md): each one lets work inside it go ahead without asking again, until it ends or is withdrawn.
 *  From root's published list (/api/goals); nothing shows until it has one. Withdraw opens the same approval card as any approval, with the goal's file named. */
const GOALS = { list: null, err: false, at: 0, open: !matchMedia("(max-width:700px)").matches };   // a phone starts them shut: their words filled a screen (12241112204d)
function loadGoals(ctx) { if (now() - GOALS.at < MIN) return; GOALS.at = now(); jget("/api/goals").then(v => { const l = (v && v.present && Array.isArray(v.goals)) ? v.goals : [], err = !!(v && v.present && v.error); if (err !== GOALS.err || JSON.stringify(l) !== JSON.stringify(GOALS.list)) { GOALS.list = l; GOALS.err = err; ctx.update(); } }).catch(() => { GOALS.at = 0; }); }
const goalEnds = e => { const d = new Date(e); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); };
/** The end a goal's own words give ("until the end of 2026-12-19, ..."), when it comes before the end on root's list; null otherwise. */
const saidEnd = g => {
  const m = /\buntil (?:the end of )?(\d{4})-(\d\d)-(\d\d)\b/i.exec(g.goal || ""); if (!m) return null;
  const d = new Date(+m[1], m[2] - 1, +m[3], 23, 59, 59); return isNaN(d) || d >= new Date(g.ends) ? null : d;
};
const goalOver = g => { const d = saidEnd(g); return !!d && d < now(); };
/** The card's withdrawal line for a goal: its file, then a short reminder of its words. The reminder keeps to plain letters (the card refuses others) and
 *  drops anything shaped like a goal's file name: root withdraws every file the line names, so a goal quoting another's would withdraw both. */
const WORD_FILE = /\d{8}T\d{6}Z-[A-Za-z0-9-]{1,60}\.txt/g;
export const withdrawWords = g => {
  let t = String(g.goal || "").replace(/[^\x20-\x7e]/g, " "), was;
  do { was = t; t = t.replace(WORD_FILE, " "); } while (t !== was);
  t = t.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  return `withdraw standing: ${g.file}` + (t ? ` (${t.length > 60 ? t.slice(0, 59).trim() + "\u2026" : t})` : "");
};
function homeGoals() {
  const gs = GOALS.list || []; if (!gs.length && !GOALS.err) return null;
  const live = gs.filter(g => !goalOver(g)).length;
  const at = g => g.thread && S.threads.has(g.thread) ? g.thread : "goals";   // withdrawn in the thread it was given in, else a thread of its own
  const row = g => h("li", { class: "cm-goal", "data-key": "goal:" + g.file },
    h("p", { class: "cm-goal-t", dir: "auto" }, lit(g.goal)),
    h("p", { class: "cm-goal-m meta" }, goalOver(g) ? `Its own words ended ${goalEnds(saidEnd(g))}. It stays on this list until ${goalEnds(g.ends)}, or until you withdraw it` : `Until ${goalEnds(saidEnd(g) || g.ends)}`, typeof g.uses === "number" ? ` \u00b7 ${g.uses ? "used " + plural(g.uses, "time") : "not used yet"}` : null,
      g.thread && S.threads.has(g.thread) ? [" \u00b7 from ", h("a", { href: threadHref(g.thread) }, titled(threadTitle(g.thread)))] : null),
    can("post") && forCard(at(g), withdrawWords(g)) && !cardWhy(withdrawWords(g)) ? button("Withdraw", () => openApproval(at(g), withdrawWords(g)), { kind: "quiet", size: "s", cls: "cm-goal-w", title: "Opens a card to withdraw this goal. After that, work it covered asks you again." }) : null);
  return h("section", { class: "cm-older cm-goals", "data-key": "goals", "aria-label": "Your goals" },
    h("details", { class: "cm-older-d", open: GOALS.open ? "" : null, ontoggle: (e, d) => { if (e.target === d) GOALS.open = d.open; } },
      h("summary", null, h("b", null, "Your goals"), live ? h("span", { class: "meta" }, ` \u00b7 ${plural(live, "goal")} in force`) : null),
      h("p", { class: "cm-goal-say meta" }, GOALS.err ? "Your goals can't be read right now. They still count; this list will be back shortly." : "Work inside these goes ahead without asking you again. Anything else still asks."),
      gs.length ? h("ul", { class: "cm-old-l" }, gs.map(row)) : null));
}
/** The day an ask is wanted by, as the end of its line says it: "by today", "by Wed", "by Jan 6". */
function dueWord(t) {
  if (t == null) return "";
  const n = Math.round((t - new Date(now()).setHours(0, 0, 0, 0)) / DAY);
  return n === 0 ? "by today" : n === 1 ? "by tomorrow" : "by " + (n > 1 && n < 7 ? weekday(t) : monthDay(t));
}
function homeNeeds(ws) {
  if (!ws.length) return null;
  const flip = k => () => { C.needOpen = C.needOpen === k ? null : k; L.ctx && L.ctx.update(); };
  const row = w => {
    const d = S.threads.get(w.th), p = w.post && d ? d.posts.find(x => x.id === w.post) : null, who = (w.st && w.st.who) || (p && p.from) || null;
    const p0 = p || (w.post && S.byId[w.post]) || null;   // the question itself, for its one-tap choices (ui/pick.js)
    const to = w.src === "summary" && w.focus ? href("focus", w.focus) : waitHref(w), open = answerer(w), lf = rowLift(w), at = opensIn(w), asked = askedAt(w);
    // The whole row opens the panel (the question holds agent and thread links, so it can't be a button itself); Answer is the keyboard's way.
    // Look A: the project it belongs to leads the meta line, and Approve, Deny and Comment stay in view under the question (the person, 112915202c52:
    // "the needs me are tagged with the project on the main page"), as on the project page (views/focus.js).
    const la = lookA(), pf = la ? (w.focus ? focusById(w.focus) : focusById(focusOf(w.th))) : null, ptag = pf && !pf.misc ? h("a", { class: "cm-need-pj", href: href("focus", pf.id) }, lit(focusName(pf))) : null;
    // The chat beside the name: the one a project's own line opens in; for any other row, whose name is that chat's already, one its words end on.
    const dup = !!(ptag && needSource(w) === focusName(pf)), inTh = w.src === "summary" ? (at !== w.th ? at : null) : lf.th && lf.th !== at ? lf.th : null, wh = whatWaits(w);
    // The name of who asks, which a phone leaves out (phone.css). First on the line it has no dot before it, and an empty one marks its place for that rule.
    const whoBit = lead => who ? [h("span", { class: "cm-need-wsep" }, lead ? null : " \u00b7 "), simpleOn() || !isCode(who) ? h("span", { class: "cm-need-who" }, plainName(who)) : agentRef(who, { dot: false, pill: true })] : null;
    // The dot is inside, so a line with no room for these words loses the dot with them.
    const whatBit = lead => wh ? h("span", { class: "cm-need-what" }, lead ? wh : " \u00b7 " + wh) : null, bare = dup && !inTh;
    const key = (w.key || w.th + ":" + (w.post || w.src)) + (w.nth || ""), folds = la && open, shown = C.needOpen === key;
    const said = folds ? dueDay(lf.text, asked || now()) ?? dueDay(p0 && (/For you:[^]*$/.exec(p0.text || "") || [""])[0], asked || now()) : null, soon = folds ? soonestDay(w) : null;
    const due = dueWord(soon != null && soon >= new Date(now()).setHours(0, 0, 0, 0) && (said == null || soon < said) ? soon : said);
    return h("li", { class: "cm-need", "data-hover-acts": open && !la ? "" : null, "data-key": key, "data-shown": folds && shown ? "" : null, "data-open": open ? "" : null, "data-dec": la && open ? "" : null,
      // A press that began on its link or a button and was let go on the row is called off, not an Answer (WCAG 2.5.2: the click lands on the row they share; drive_app_cancel, 2026-11-26).
      onpointerdown: open ? (e, n) => { n._from = e.target; } : null,
      onclick: open ? (e, n) => { const from = n._from; n._from = null; if (!e.target.closest("a,button") && !(from && from.closest && from.closest("a,button"))) open(e, n); } : null },
      // A trailing ", in #thread" goes to the meta line, as on the card (V3 handoff point 9), so no pill sits mid-sentence.
      ptag ? h("p", { class: "cm-need-pjl" }, ptag) : null,
      h("p", { class: "cm-need-q" }, lineText(folds && !shown ? askShort(lf.text, !!due) : lf.text, { pill: false })),   // closed, it starts at what happens (k5615)
      folds ? h("span", { class: "cm-need-due meta", "data-key": "due", "data-asked": due ? null : "" }, due || (asked ? when(asked) : null)) : null,
      // (a line from the project's own summary says its name once, on the tag)
      h("p", { class: "cm-need-m meta" }, dup ? null : h("a", { href: to }, needSource(w)),
        inTh ? [dup ? null : h("span", { class: "cm-need-in" }, " \u00b7 in "), h("a", { class: "th", href: waitHref(w, inTh) }, titled(threadTitle(inTh)))] : null,
        bare ? [whatBit(true), whoBit(!wh)] : [whoBit(), whatBit()], asked ? [bare && !wh && !who ? null : h("span", { class: "cm-need-tsep", "aria-hidden": "true" }, " \u00b7 "), when(asked)] : null),
      open && w.src === "live" && p0 && (!la || picksToo(w, p0)) ? pickBar({ ...p0, disp: displayText(p0) }, { cls: "cm-need-pk" }) : null,
      // Its time rests at the right; on hover or focus the actions take its place (data-hover-acts, css §0). On a phone one … holds Later and Not needed and the row tap is Answer.
      la && open ? h("div", { class: "cm-need-b cm-need-dec" }, decideBar(w, open)) :
      open ? h("div", { class: "cm-need-b" }, asked ? h("span", { class: "row-t meta" }, when(asked, "t")) : null,
        h("span", { class: "row-acts" }, laterButtons(w), h("button", { type: "button", class: "btn cm-need-a", "data-size": "s", onclick: open }, "Answer")), needMore(w))
        : h("div", { class: "cm-need-b" }, h("a", { class: "btn cm-need-a", "data-size": "s", href: to }, "Answer")),
      // On a phone a row is two lines until it is tapped, then the whole question with its buttons (the person, 12241112204d: "too much information
      // shown and everything's just too big"). This button lies over the row. A wide window has the same rows at one line each (12281226fd61, frame-a.css).
      folds ? h("button", { type: "button", class: "cm-need-tap", "data-key": "tap", "aria-expanded": String(shown), "aria-label": mdPlain(lf.text), onclick: e => { e.stopPropagation(); flip(key)(); } }) : null,
      open && !la ? moveErr(w) : null);
  };
  return h("ul", { class: "cm-needs", "data-key": "needs", "aria-label": "Needs you" }, ws.slice(0, HOME_WAITS).map(row),
    ws.length > HOME_WAITS ? h("li", { class: "cm-need-all" }, h("a", { href: needsHref() }, `All ${ws.length}`)) : null);
}
/** Stuff to address (the person, 11081245f002, 110813526b10): what waited on them past its time (core/needs.js olderWhy: a day if its work moved on, two if quiet), folded into one group instead of the
 * needs-you list, to go through with an agent when they have time. Shut by default; the button puts the ask in the home box for them to send. */
const OLDER_ASK = "Go through the older things in Stuff to address with me: clear the ones that are done, obsolete or no longer the focus, decide what an agent can, and bring me only what really needs me, one at a time.";
function homeOlder(ws) {
  if (!ws.length) return null;
  const row = w => h("li", { class: "cm-old", "data-key": (w.key || w.th + ":" + (w.post || w.src)) + (w.nth || "") },
    h("a", { href: w.src === "summary" && w.focus ? href("focus", w.focus) : waitHref(w) }, needSource(w)),
    h("span", { class: "cm-old-q" }, " \u2014 ", firstLine(rowWords(w))), whatWaits(w) ? h("span", { class: "meta" }, " \u00b7 ", whatWaits(w)) : null, askedAt(w) ? h("span", { class: "meta" }, " \u00b7 ", when(askedAt(w))) : null);
  return h("section", { class: "cm-older", "data-key": "older", "aria-label": "Stuff to address" },
    h("details", { class: "cm-older-d", open: C.olderOpen ? "" : null, ontoggle: (e, d) => { if (e.target === d) C.olderOpen = d.open; } },   // kept in view state: a live re-render shut it (the person, 110903147963)
      h("summary", null, h("b", null, "Stuff to address"), h("span", { class: "meta" }, queueOn() ? ` \u00b7 ${ws.length} more, in the same order` : ` \u00b7 ${plural(ws.length, "older thing")}, likely moved past or not urgent`)),
      h("ul", { class: "cm-old-l" }, ws.slice(0, 12).map(row),
        ws.length > 12 && needsHref() ? h("li", { class: "cm-need-all" }, h("a", { href: needsHref(), onclick: () => openFold("yr-older") }, `All ${ws.length}`)) : null)),
    can("post") ? button("Go through them with an agent", () => prefill(null, OLDER_ASK), { kind: "quiet", size: "s" }) : null);
}
const firstLine = t => { const s = mdPlain(fenceWords(t)).replace(/\s+/g, " ").trim(); return s.length > 140 ? s.slice(0, 139) + "\u2026" : s; };
/** Recently moved (the person, 110901466282): which conversations moved between focuses in the last three days, so one that left the
 * place you knew it in can be found. From focus.py's moved list (the focus CLI's moved command); shut by default, like Stuff to address. */
const MOVED_FOR = 3 * DAY;
function homeMoved() {
  const ms = ((S.foci && S.foci.moved) || []).filter(m => m && m.at * 1e3 > now() - MOVED_FOR && S.threads.has(m.thread) && !isSystemThread(S.threads.get(m.thread)) && !btwParent(m.thread));
  if (!ms.length) return null;
  const place = id => id ? h("a", { href: href("focus", id) }, (focusById(id) || {}).name || id) : h("span", null, (lookA() ? "Chats" : "Other"));
  const row = m => h("li", { class: "cm-old cm-mv", "data-key": m.thread + ":" + m.at },
    h("a", { href: threadHref(m.thread) }, titled(threadTitle(m.thread))),
    h("span", { class: "cm-old-q" }, m.was ? [place(m.was), " \u2192 "] : "into ", place(m.to)),
    h("span", { class: "meta" }, ago(m.at * 1e3), m.by === "person" ? " \u00b7 by you" : m.by && m.by !== "anon" ? [" \u00b7 by ", agentRef(m.by, { dot: false })] : null));
  return h("section", { class: "cm-older cm-moved", "data-key": "moved", "aria-label": "Recently moved" },
    h("details", { class: "cm-older-d", open: C.movedOpen ? "" : null, ontoggle: (e, d) => { if (e.target === d) C.movedOpen = d.open; } },   // kept in view state: a live re-render shut it and its threads vanished (the person, 110903147963)
      h("summary", { title: (lookA() ? `${plural(ms.length, "conversation")} put in a project or moved in the last 3 days` : `${plural(ms.length, "conversation")} put in a focus or moved in the last 3 days`) }, h("b", null, "Recently moved"), h("span", { class: "cm-mv-n" }, String(ms.length))),   // the sentence in the title (Nov 9 handoff §C.1)
      h("ul", { class: "cm-old-l" }, ms.slice(0, 40).map(row))));
}
// While the home's reads are out: grey in the places the line, its rows and the cards land, so they arrive where these stood (R65).
const WAIT_W = ["72%", "54%", "64%", "46%"];
// R67: at the height the line and rows took last time, or Focuses is pushed down when they land (384 px on a phone).
const waitsRoom = () => { const home = document.querySelector(".cm-home"), foci = home && home.querySelector(".wkb:not(.wkb-held),.cm-foci-h:not([data-wait])"), first = home && home.querySelector(".cm-hline,.cm-needs,.cm-older:not(.cm-moved)"); return foci && first ? foci.getBoundingClientRect().top - first.getBoundingClientRect().top - parseFloat(getComputedStyle(home).rowGap || 0) : 0; };
const waitsHeld = px => h("div", { class: "cm-hwait", "data-key": "waits-held", role: "status", style: px ? `height:${px}px;flex:none;overflow:hidden` : null }, h("span", { class: "vh" }, "Reading\u2026"),
  h("div", { class: "cm-hwait-l" }, skBar("18%", 11)),
  h("div", { class: "cm-hwait-b" }, [0, 1, 2].map(i => h("div", { class: "cm-hwait-r", "data-key": "r" + i }, skBar(WAIT_W[i], 12), skBar("34%")))));
/** Look A's catch-up while the focuses are read: grey where its head and first groups (or project blocks) land (drive_skeleton_shapes). */
const catchUpHeld = (key = "catchup-held") => h("div", { class: "cm-rc cm-cu-held", "data-key": key, role: "status" }, h("span", { class: "vh" }, "Reading\u2026"),
  h("div", { class: "cm-rc-h" }, skBar("90px", 12)), tracksOn() ? h("ul", { class: "trk-ul" }, [0, 1, 2].map(i => h("li", { class: "trk", "data-key": "w" + i },
    h("div", { class: "trk-hd" }, h("span", { class: "trk-dot", "aria-hidden": "true" }), skBar("40%", 12)), skBar(WAIT_W[i], 11)))) : h("div", { class: "cm-cu-l" }, [0, 1, 2].map(i => h("div", { class: "cm-cu-g", "data-key": "w" + i }, h("span", { class: "cm-cu-dot" }), h("span", { class: "cm-cu-n" }, skBar("40%", 12)),
    h("span", { class: "cm-cu-say" }, skBar(WAIT_W[i], 11))))));
const fociHeld = (room, barPx, list) => [workBarHeld(barPx), h("div", { class: "sec-h cm-foci-h", "data-key": "foci-h", "data-wait": "" }, skBar("84px", 11)),
  list ? h("div", { class: "cm-foci", "data-key": "foci", "data-view": "list", style: room }, h("div", { class: "fo-g" }, WAIT_W.map((w, i) => h("div", { class: "fo-r cm-fwait", "data-key": "w" + i }, skBar("34%", 12), skBar(w, 11)))))
    : h("div", { class: "cm-foci", "data-key": "foci", style: room }, WAIT_W.map((w, i) => h("div", { class: "skel-card cm-fwait", "data-key": "w" + i }, skBar("40%", 12), skBar(w, 11), skBar("84%"), skBar("62%"))))];
/** Beside "Focuses": how many of them say something new since the person last looked at the home, with the bar that marks the new lines on
 *  their cards (so the bar is explained where it is first met). Nothing before their second visit: there is no look to count from. */
function fociNews(fs) {
  const hs = S.foci && S.foci.home_seen; if (!hs || !hs.since) return null;
  const n = fs.filter(f => cardNews(f)).length;
  return h("span", { class: "cm-foci-new", "data-key": "foci-new", "data-new": n ? "" : null }, n ? h("i", { "aria-hidden": "true" }) : null,
    n ? `${n} with news` : "Nothing new", h("span", { class: "cm-foci-new-t" }, " since you last looked"), h("span", { class: "sec-n" }, " \u00b7 ", when(hs.since * 1e3, "t")));   // a phone drops the tail (phone.css)
}
// The home's Focuses as a list (the person, 11160014bf8b: "I really can't get a good sense of what's going on"; nineteen cards were five screens
// of equal weight). One row a focus, under what its In short says, the ones that wait on the person first: the In short in full, and beside the
// name what is new to them since they looked, what waits on them and how many agents are on it. The cards are one click away and the choice is
// kept in this browser; with fewer than LIST_FROM focuses the cards fit a screen and stay the default. Suite: drive_home_list.
const FOCI_VIEW_KEY = "hive.home.foci", FOCI_DRAWN_KEY = "hive.home.foci.drawn", LIST_FROM = 7;
const viewRead = k => { try { const v = localStorage.getItem(k); return v === "list" || v === "cards" ? v : null; } catch (e) { return null; } };
const FV = { pick: viewRead(FOCI_VIEW_KEY), drawn: viewRead(FOCI_DRAWN_KEY) };
/** "list" or "cards": the person's pick, else by how many focuses there are; while they are still being read, as it was last drawn. */
const fociView = () => FV.pick || (S.foci === undefined ? FV.drawn || "cards" : foci().length >= LIST_FROM ? "list" : "cards");
// The groups in the order the person reads them: what is theirs, what is in trouble, what is fine, what is set down. "" holds a focus with no In
// short and one whose In short opens with no state.
const FO_GROUPS = [["needs you", "Needs you", "info"], ["blocked", "Blocked", "bad"], ["at risk", "At risk", "warn"], ["on track", "On track", "good"], ["waiting", "Waiting on others", "quiet"], ["paused", "Paused", "ended"], ["done", "Done", "ended"], ["", "No state yet", "quiet"]];
/** How many asks of this focus are listed as the person's (the card's "Needs you" count; the ones that only may be theirs are not in it). */
const yoursOf = f => yoursN(f.id || null);
/** The state a focus's own In short opens with, "" when it has none or one this list has no group for (so no row is ever dropped). */
const leadKey = f => { const k = (leadOf(f) || {}).key || ""; return FO_GROUPS.some(g => g[0] === k) ? k : ""; };
/** The group a focus is listed under: Needs you as soon as an ask of it waits on the person, whatever its In short says; else its own state. */
const groupOf = f => (f.misc ? null : yoursOf(f) ? "needs you" : leadKey(f));
/** The group a focus is listed in, its heading and tone, and its place in the order: the one answer the home List and the rail's Focus view both read (HA-7). */
function groupStand(f) { const key = groupOf(f), i = FO_GROUPS.findIndex(g => g[0] === (key || "")), g = FO_GROUPS[i < 0 ? FO_GROUPS.length - 1 : i]; return { key: g[0], head: g[1], tone: g[2], at: i < 0 ? FO_GROUPS.length - 1 : i }; }
function focusRow(f, onlyNew) {
  const id = f.id || null, page = href("focus", id || "misc"), rows = activeThreads(id).filter(r => !archived(r.th)), up = updatedAt(f, rows);
  if (f.misc) return h("li", { class: "fo-r", "data-key": "fo:misc", "data-misc": "" },
    h("div", { class: "fo-top" }, h("a", { class: "fo-name", href: page, title: "Other: conversations not filed under a focus" }, "Other"), h("div", { class: "fo-m" }, when(up, "t", "updated"))),
    h("p", { class: "fo-short fo-none" }, `${plural(rows.length, "conversation")} not filed under a focus.`));
  const lead = leadOf(f), since = cardSince(f), news = cardNews(f), working = agentsOf(id).now.length, asked = askedOf(id, { all: true }), nd = needsOf(id), hid = hiddenAsks(f);
  const listed = Math.max(nd.length, asked.length), mine = listed + hid.length, now = sumLines(f.summary, "now"), name = focusName(f);
  // Its state is the group's heading; the row says only what the heading can't: its own state word when an ask put it under Needs you, that the
  // word is old, or what it was before it turned.
  const own = leadKey(f), moved = groupOf(f) !== own && own ? FO_GROUPS.find(g => g[0] === own) : null;
  const old = !!lead && !!lead.state && !!lead.at && Date.now() - lead.at > LEAD_OLD, turned = !!lead && !!lead.was && newSince(lead.turned, since);
  const say = t => lineText(labelCodes(fileNames(t)), { pill: false, topic: false });
  const seenNew = onlyNew ? [...sumLines(f.summary, "now"), ...sumLines(f.summary, "lately")].filter(l => newSince(l.at, since)) : null;   // New only (HA-8): the In short only if it is new, else the newest new line
  const body = onlyNew ? (lead && newSince(lead.since, since) ? h("p", { class: "fo-short", "data-key": "fo-short" }, say(lead.body)) : seenNew.length ? h("p", { class: "fo-short fo-none", "data-key": "fo-short" }, say(seenNew[0].text)) : null)
    : lead ? h("p", { class: "fo-short", "data-key": "fo-short" }, say(lead.key && !own ? f.lead.text : lead.body))   // a state this list has no group for stays in its sentence
    : now.length ? h("p", { class: "fo-short fo-none", "data-key": "fo-short" }, say(now[0].text))
    : h("p", { class: "fo-short fo-none", "data-key": "fo-short" }, f.summary ? "Nothing listed as moving." : "No summary yet. The agents on it write one as they work.");
  // One link a row for the focus itself, stretched over it (the name); a link inside the In short keeps its own stop and sits above it.
  return h("li", { class: "fo-r", "data-key": "fo:" + id, "data-new": news ? "" : null, "data-lead": lead ? lead.key || "" : null, "data-you": mine ? "" : null },
    h("div", { class: "fo-top" },
      h("a", { class: "fo-name", href: page, title: name + (f.aim ? ": " + f.aim : "") }, name),
      h("div", { class: "fo-m" },
        moved ? h("span", { class: "fo-st sw", "data-key": "fo-st", "data-tone": moved[2] }, h("span", { class: "st", "data-tone": moved[2], "aria-hidden": "true" }), h("span", null, moved[1])) : null,
        turned ? h("span", { class: "fo-was", "data-key": "fo-was" }, wasWord(lead.was)) : null,
        old ? h("span", { class: "fo-was", "data-key": "fo-said" }, "said ", when(lead.at, "t")) : null,
        news ? h("span", { class: "fo-new", "data-key": "fo-new" }, `${news} new`) : null,
        listed ? h("span", { class: "fo-you", "data-key": "fo-you" }, h("span", { class: "st", "data-tone": "info", "aria-hidden": "true" }), `${listed} for you`) : null,
        hid.length ? h("span", { class: "fo-maybe", "data-key": "fo-maybe" }, `${hid.length} may be yours`) : null,
        working ? h("span", { class: "fo-ag", "data-key": "fo-ag" }, h("span", { class: "st", "data-tone": "good", "data-live": "", "aria-hidden": "true" }), `${working} working`) : null,
        when(up, "t", "updated"))),
    body);
}
/** HA-13: what waits on the person in a conversation no listed focus holds (in no focus, or in one that is gone), by conversation: [th, [waits]].
 *  The badge counts these too, and the List home had no row for them (2 of the 9 counted on 2026-11-16), so its Needs you group said less than the badge. */
const looseWaits = () => { const ids = new Set(foci().map(f => f.id)), m = new Map();
  for (const w of waitingNow()) { const th = opensIn(w); if (!th || ids.has(w.focus || focusOf(w.th))) continue; if (!m.has(th)) m.set(th, []); m.get(th).push(w); }
  return [...m].sort((a, b) => Math.max(...b[1].map(w => w.t || 0)) - Math.max(...a[1].map(w => w.t || 0))); };
/** Such a conversation's row in Needs you: its title, one tap from its chat, with the line its top says (what it asks), as a focus row has its In short. */
function looseRow([th, ws]) {
  const s = stand(th), t = Math.max(0, ...ws.map(askedAt)), line = (s && [s.why, s.text].filter(Boolean).map(tr).join(" \u00b7 ")) || firstLine(ws[0].text);
  return h("li", { class: "fo-r fo-th", "data-key": "fo-th:" + th, "data-th": th, "data-you": "" },
    h("div", { class: "fo-top" },
      h("a", { class: "fo-name", href: threadHref(th), title: threadTitle(th) }, titled(railTitle(th))),
      h("div", { class: "fo-m" }, h("span", { class: "fo-was", "data-key": "fo-nofocus" }, "in no focus"),
        h("span", { class: "fo-you", "data-key": "fo-you" }, h("span", { class: "st", "data-tone": "info", "aria-hidden": "true" }), `${ws.length} for you`), t ? when(t, "t") : null)),
    line ? h("p", { class: "fo-short", "data-key": "fo-short" }, line) : null);
}
/** The loose conversations to draw: under New only (HA-8), only those with a wait newer than the person's last look (k2408: drive_new_only). */
const looseShown = onlyNew => { const hs = S.foci && S.foci.home_seen, since = hs && hs.since ? hs.since * 1e3 : null;
  return onlyNew ? looseWaits().filter(([, ws]) => ws.some(w => newSince(w.t, since))) : looseWaits(); };
function fociList(fs, onlyNew) {
  const loose = looseShown(onlyNew);
  const group = ([key, head, tone]) => { const g = fs.filter(f => groupOf(f) === key), more = key === "needs you" ? loose : []; if (!g.length && !more.length) return null;
    const n = g.length + more.length, what = !more.length ? (n === 1 ? " focus" : " focuses") : !g.length ? (n === 1 ? " conversation" : " conversations") : " focuses and conversations";
    return h("section", { class: "fo-g", "data-key": "fog:" + key, "data-state": key || "none" },
      h("h3", { class: "fo-gh" }, h("span", { class: "sw", "data-tone": tone }, h("span", { class: "st", "data-tone": tone, "aria-hidden": "true" }), h("span", null, head)), h("span", { class: "fo-gn" }, h("span", { class: "vh" }, ", "), String(n), h("span", { class: "vh" }, what))),
      h("ul", { class: "fo-rows" }, g.map(f => focusRow(f, onlyNew)), more.map(looseRow))); };
  const misc = fs.filter(f => f.misc);
  return [FO_GROUPS.map(group), misc.length ? h("section", { class: "fo-g", "data-key": "fog:misc", "data-state": "misc" }, h("h3", { class: "fo-gh" }, h("span", { class: "sw", "data-tone": "quiet" }, h("span", null, "Not in a focus"))), h("ul", { class: "fo-rows" }, misc.map(focusRow))) : null];
}
// Said in words the first times the list is drawn unasked, since the cards turned into rows by themselves: why, and where the cards are. It goes
// with Got it or a pick, and after TOLD_LOADS page loads on its own, so a line nobody reads does not stay.
const FOCI_TOLD_KEY = "hive.home.foci.told", TOLD_LOADS = 3;
const TOLD = { n: (() => { try { return +localStorage.getItem(FOCI_TOLD_KEY) || 0; } catch (e) { return TOLD_LOADS; } })(), counted: false };
const toldOver = () => { TOLD.n = TOLD_LOADS; store(FOCI_TOLD_KEY, String(TOLD_LOADS)); };
function fociTold(ctx) {
  if (FV.pick || TOLD.n >= TOLD_LOADS) return null;
  if (!TOLD.counted) { TOLD.counted = true; store(FOCI_TOLD_KEY, String(TOLD.n + 1)); }
  return h("p", { class: "cm-foci-told", "data-key": "foci-told", role: "note" },
    h("span", null, "With this many focuses, the home lists them: the ones that wait on you come first. Cards, beside the heading, shows every focus with its lines."),
    button("Got it", () => { toldOver(); ctx.update(); }, { kind: "quiet", size: "s", title: "Hide this line" }));
}
/** List or Cards, beside the Focuses heading: the person's pick, kept in this browser. */
const fociPick = (view, ctx) => seg([["list", "List", "One row a focus, under what its In short says"], ["cards", "Cards", "A card a focus, with its lines and conversations"]], view,
  v => { FV.pick = v; store(FOCI_VIEW_KEY, v); toldOver(); ctx.update(); }, { label: "Show the focuses as" });
// "New only" (HA-8): one switch beside the pick; it hides every focus, row and card line the person has seen, so a return shows what changed since. Kept in this browser.
const NEWONLY_KEY = "hive.home.newonly", NEWONLY = { on: (() => { try { return localStorage.getItem(NEWONLY_KEY) === "1"; } catch (e) { return false; } })() };
const newOnlyPick = ctx => h("button", { type: "button", class: "btn cm-newonly", "data-kind": "quiet", "data-size": "s", "data-key": "newonly", "aria-pressed": String(NEWONLY.on), title: "Hide what you have already seen",
  onclick: () => { NEWONLY.on = !NEWONLY.on; store(NEWONLY_KEY, NEWONLY.on ? "1" : "0"); ctx.update(); } }, "New only");
function fociGrid(ctx, settled) {
  const view = fociView(), list = view === "list";
  const px = heldRoom(list ? "home-foci-list" : "home-foci", ".cm-foci", { settled }), room = px ? `min-height:${px}px` : null;   // the cards gain lines as the waits arrive
  // A failed first read leaves an empty stand-in (core/foci.js): say so, not "no focus" (the person, 110901516bcd: cards gone after a dash restart).
  const barPx = heldRoom("home-workbar", ".wkb:not(.wkb-held)", { settled });
  if (S.foci === undefined && !fociFailed()) return fociHeld(room, barPx, list);
  if (S.foci === undefined || S.foci.failed && fociFailed()) return h("p", { class: "meta cm-foci-msg" }, "Couldn't read the focuses. It keeps trying.");
  const fs = fociOrder();
  const hs = S.foci.home_seen, canNew = !!(hs && hs.since), onlyNew = canNew && NEWONLY.on, shown = onlyNew ? fs.filter(f => !f.misc && cardNews(f)) : fs;
  if (!fs.length) return h("p", { class: "meta cm-foci-msg" }, "No focus yet. Agents make one when work has a goal; every conversation is in the list on the left.");
  if (FV.drawn !== view) { FV.drawn = view; store(FOCI_DRAWN_KEY, view); }   // so the next visit's grey stand-in has the same shape
  return [workBar(S.foci.activity), oldCards(ctx), h("div", { class: "sec-h cm-foci-h", "data-key": "foci-h" }, h("h2", { class: "sec-t" }, "Focuses"), h("span", { class: "sec-n" }, String(fs.filter(f => !f.misc).length)), fociNews(fs), canNew ? newOnlyPick(ctx) : null, fociPick(view, ctx)),
    onlyNew && !shown.length && !looseShown(true).length ? h("p", { class: "cm-foci-none", "data-key": "foci-none", role: "status" }, "Nothing new since you last looked, ", when(hs.since * 1e3, "t"), ".")
    : list ? h("div", { class: "cm-foci", "data-key": "foci", "data-view": "list", "data-new-only": onlyNew ? "" : null, style: room }, fociTold(ctx), fociList(shown, onlyNew))
      : h("div", { class: "cm-foci", "data-key": "foci", "data-new-only": onlyNew ? "" : null, style: room }, shown.map(f => focusCard(f, ctx, onlyNew)))];
}
/** #comms/~archived: every archived conversation, newest first, each with Bring back (the person, 11081454b6bd). Archived by hand or by age (ui/threadmeta.js). */
function archivedPane(c, ctx) {
  const mask = showMask(), back = th => tryMeta(th, { archived: false }, ctx);
  const ds = [...S.threads.values()].filter(d => archived(d.name) && (threadKinds(d) & mask) && theirs(d)).sort((a, b) => b.last - a.last);
  // a row here says where its conversation stands as the top of its chat does, like every other list of conversations (HA-11)
  const rows = ds.map(d => { const lp = shownAs(d.posts.at(-1)), s = stand(d.name), tag = standWord(s, standLine(s)), say = inConversation(d.name, () => railSay(rowSays(lp)));
    return { key: d.name, href: threadHref(d.name), title: railTitle(d.name), own: true, meta: railAge(d), lead: standMark(s), text: [tag, tag ? " · " : null, lp.from === "person" ? ["You: ", ...lit(say)] : SYS.has(lp.from) ? say : lit(say)],
      acts: can("post") ? button("Bring back", () => back(d.name), { size: "s", kind: "quiet", icon: "archive", title: "Back in the list", cls: "cm-arch-back" }) : null }; });
  return h("div", { class: "cm-home cm-arch", "data-key": "archived" },
    h("a", { class: "cm-arch-up only-phone", href: href("comms", "~list") }, icon("chevron-left"), "Conversations"),
    h("h1", { class: "cm-home-t" }, "Archived"),
    h("p", { class: "meta" }, "Out of the list: archived by hand, or quiet for a day (a week when it ran longer). Something new for you brings one back by itself."),
    list(rows, { empty: "Nothing archived." }));
}
// E56h: on a phone the home's composer is docked at the foot of the pane (css/phone.css) and the list ends --cm-dock above it. A fixed
// reserve let a long draft (the box grows to 120 px) cover the last rows, so the reserve follows the composer's real height. It is set on
// <html> (morph() would drop a style it didn't render) as --cm-dock-live, only while the composer is docked (position:absolute: phone width).
let dockSeen = null;
const dockSet = () => { const n = dockSeen, de = document.documentElement;
  const px = n && n.isConnected && getComputedStyle(n).position === "absolute" ? Math.ceil(n.getBoundingClientRect().height) : 0;
  if (px) de.style.setProperty("--cm-dock-live", px + "px"); else de.style.removeProperty("--cm-dock-live"); };
const dockRO = typeof ResizeObserver === "function" ? new ResizeObserver(dockSet) : null;
const watchDock = () => { const n = document.querySelector(".cm-home>.cm-new"); if (dockRO && n !== dockSeen) { if (dockSeen) dockRO.unobserve(dockSeen); dockSeen = n; if (n) dockRO.observe(n); } dockSet(); };
if (typeof window !== "undefined") window.addEventListener("resize", () => requestAnimationFrame(dockSet));
const tookArrival = () => { const a = C.arrived; C.arrived = null; return a; };   // once per arrival, as on the home
const homeKind = () => `${simpleOn() ? "simple" : "full"} ${document.documentElement.lang}`;
function homePane(ctx) {
  requestAnimationFrame(watchDock);
  const w = can("post"), n = needsN(), local = outFor(null), room = hasRoom(), digest = app();   // n: the one count (core/needs.js), the same as the Chat badge
  if (digest) { loadFoci(); loadNeedsYou(); loadOrdersWait(); loadFinished(ctx); loadGoals(ctx); if (can("tier")) loadTiers(ctx.update); }   // work tiers: the chip on each focus card   // the one needs-you load (core/needs.js): the line, the badge and the cards read S.needsYou
  // Only on arriving: taking focus on every render pulled the page back to the box after any real click elsewhere on it.
  const arrived = C.arrived, cv = conversation(ctx.arg); C.arrived = null;
  // The line counts the last three days and names the rest as older, so new things don't hide behind stale ones (the person, 110812234faa); the Chat badge and Yours keep the whole count.
  // Older ones (olderWhy: a day on work that moved on, two on quiet work) are out of the count and folded into Stuff to address below (the person, 11081245f002).
  const sp = needsSplit();
  // The list is built from the foci and the needs file, and each arrives on its own: until both are read its count is partial (it read 8, then 13, then 10 while loading, and "Nothing needs you" before that), so the line and rows wait.
  const settled = !digest || (needsKnown() && S.foci !== undefined && S.needsYou !== undefined);
  const waitsPx = heldRoom("home-waits", waitsRoom, { settled, usual: !C.olderOpen });
  // The waits head (the Nov 8 handoff §1.2): the count as plain words, and All to the full list on the right when there is more than the rows show.
  const waits = n ? `${n} ${n === 1 ? "waits" : "wait"} on you` : "Nothing new waits on you";
  const all = (n > HOME_WAITS || sp.older) && needsHref() ? h("a", { class: "cm-hline-all", href: needsHref(), title: queueOn() ? "What waits on you, what holds up the most first, each in its conversation" : sp.older ? `${plural(sp.older, "older one")} in Stuff to address` : "What waits on you, newest first, each in its conversation" }, lookA() && n > HOME_WAITS ? `All ${n}` : "All") : null;
  // One count on the line (friction-dash 5): "19 wait on you · 42 older ones below · Inbox: 29 unread" put three numbers where the person wanted one.
  // The older ones have their own count on Stuff to address just below, and the Inbox count is unread messages, said where it shows (the rail's "N unread").
  // Look A gives the line the two lists' own names, each a link to its list, so the same asks have one name everywhere (the menu's rows, the lists, a project's page).
  const kn = lookA() ? needsKinds() : null;
  const heads = kn && (n ? [kn.blocked ? h("a", { href: "#yours/waits" }, `${kn.blocked} blocked on you`) : null, kn.blocked && kn.thoughts ? h("span", { "aria-hidden": "true" }, "\u00b7") : null,
    kn.thoughts ? h("a", { href: "#yours/thoughts" }, kn.thoughts === 1 ? "1 wants your thoughts" : `${kn.thoughts} want your thoughts`) : null] : h("span", null, "Nothing new is blocked on you"));
  // The order cards that wait for a press, counted from the cards themselves: an agent's ask named one wish's cards and another wish's stood nowhere on this page (test run 13).
  const ow = ordersWait(), orders = ow ? h("a", { href: href("orders"), "data-key": "hline-orders" }, ow === 1 ? "1 order is your turn" : `${ow} orders are your turn`) : null;
  const dot = () => h("span", { "aria-hidden": "true" }, "\u00b7");
  const line = n || sp.older ? [heads || h("span", null, waits), orders ? [dot(), orders] : null, all] : orders ? [orders] : simpleOn() || S.live.signin?.length || postsMissing() ? null : IB.unread ? "No agent is waiting on you" : "Nothing needs you";   // with a part of the messages missing it can't tell
  const la = digest && lookA(), days = la && settled && S.foci !== undefined ? homeDaysHere() : null;
  // Until the history is in: the lists as they stood on the last visit, marked with when that was (core/lasthome.js).
  const old = la && !settled ? lastHome(homeKind(), mayKeep, ctx.update) : null;
  if (la && settled && !S.offline) keepHome(homeKind(), mayKeep, () => !S.offline && !S.signedOut && !olderMissing() && lookA());
  return h("div", { class: "cm-home", "data-key": "home" },
    w ? h("div", { class: "cm-new", "data-key": "new" },
      h("h1", { class: "cm-home-t" }, "What do you want done?"),
      !room && !hiveStopped() ? h("p", { class: "cm-home-warn", "data-tone": "limited", role: "status" }, statusDot("limited"), simpleOn() ? "Your Hive has used up its allowance for now, so new work waits until it comes back." : (((S.app && S.app.setup && S.app.setup.logins) || []).some(l => l.signed_in) ? "Every Claude account is past its usage line, so new work waits until there's room. See Usage." : "No Claude account is signed in yet. Sign in under Settings > Accounts so new work can start.")) : null,
      composer({ thread: null, update: ctx.update, place: "home", autofocus: arrived && (cv.open || (cv.list ? false : arrived)) }),   // true takes the focus whatever holds it (New chat); arrived only from a page nobody has touched since (composer.js arriveIn)
      !n && !local.length && allPosts() && ![...S.threads.values()].some(d => d.posts.some(p => p.from === "person")) ? firstJobs() : null,
      local.some(it => it.state !== "failed") ? closeLine() : null,
      local.length ? h("div", { class: "cm-out", "data-key": "out" }, local.map(it => localMessage(it, outActions))) : null) : null,
    settled ? null : old ? [h("p", { class: "fmsg", "data-key": "old-from", role: "status" }, "These lists are from your last visit. Reading what's new\u2026", " ", h("span", { class: "meta" }, ago(old.at))), old.nodes] : waitsHeld(waitsPx),
    settled && line ? h("p", { class: "cm-hline", "data-key": "line", "data-needs": n || ow ? "" : null }, line) : null,
    settled && n ? homeNeeds(waitingNow()) : null,
    settled && app() && lookA() ? (b => b && h("div", { class: "only-phone cm-hbrought", "data-key": "hbrought" }, b))(brought()) : null,   // look A's phone hides the side list, the only place it was: Home said nothing waits while an agent had brought something up (2026-11-30)
    days,
    settled && sp.older ? homeOlder(waitingOlder()) : null,
    digest && settled ? homeGoals() : null,
    settled ? homeTip() : null,
    digest && settled ? awayLine() : null,
    digest && settled && !lookA() ? homeFinished() : null,
    digest && lookA() ? [settled && S.foci && !S.foci.failed ? workBar(S.foci.activity) : null, settled ? oldCards(ctx) : null, settled && S.foci !== undefined ? homeProjects(days) : old ? null : catchUpHeld()] : fociGrid(ctx, settled),
    digest && settled ? homeMoved() : null,   // with the rest: drawn before them, the catch-up pushed it (and the phone list) down when it landed
    settled ? phoneList(days ? DAYS_SAID : new Set()) : null);   // the phone's first load drew the list at once, then moved it a screen down under what waits and the catch-up (2026-11-30)
}
/** On a phone the rail is a page of its own; home lists the latest conversations instead (css/phone.css shows it only there). */
function phoneList(said) {
  const ds = [...S.threads.values()].filter(d => !isSystemThread(d) && !archived(d.name) && !faded(d.name) && !said.has(d.name)).sort((a, b) => (pinned(b.name) - pinned(a.name)) || (b.last - a.last)).slice(0, 20);
  if (!ds.length) return null;
  return h("section", { class: "sec only-phone cm-plist", "data-key": "plist", "aria-label": "Conversations" },
    h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, said.size ? "Other conversations" : "Conversations")),
    // each row says where its conversation stands as the top of its chat does (HA-11): the mark, the word, then the one line under the title
    h("ul", { class: "list" }, ds.map(d => { const s = stand(d.name);
      return h("li", { class: "lr", "data-key": d.name }, h("a", { class: "lr-in", href: threadHref(d.name) },
        h("span", { class: "lr-t" }, standMark(s), h("b", null, titled(threadTitle(d.name))), h("span", { class: "meta" }, d.last ? ago(d.last) : "")),
        s ? h("span", { class: "lr-x" }, standWord(s), standTail(s)) : null)); })));
}

// Over the whole page, not in the list: it sets what you see of the hive's talk, both in a conversation and in which ones are listed. Each one turns on and off by itself.
const SHOW_PARTS = [[SHOW.you, "For you", "your messages, what agents ask or tell you, and each job's result"],
  [SHOW.updates, "Updates", "agents' progress updates"],
  [SHOW.comms, app() ? "Behind the scenes" : "Agent comms", "agent comms: agents talking to each other and the hive's own notices"]];
function showSays(mask) {
  if (words(C.tq).length || words(C.q).length) return "Search looks through everything, whatever is on here.";
  if (!mask) return "Nothing is on, so no messages show. Turn one on.";
  const on = SHOW_PARTS.filter(([b]) => mask & b).map(x => x[2]), last = on.pop();
  return (on.length ? on.join(", ") + " and " + last : last).replace(/^./, c => c.toUpperCase()) + (mask === SHOW.ALL ? "." : ". The rest runs in the background.");
}

let opened = "";   // the thread the beacon last went out for; leaving the page forgets it
document.addEventListener("visibilitychange", () => { if (opened) sawChat(opened); });   // back to the tab: what came in this chat meanwhile is on the screen now
export default {
  id: "comms", label: () => (app() ? "Chat" : "Comms"),
  title: a => (a === "~list" ? (app() ? "Conversations" : "Threads") : a === "~new" ? (app() ? "New conversation" : "New thread") : null),   // the tab's title (app.js where): a thread is named by its h1
  tab: true,
  badge: () => { if (!app() || !S.live) return null; if (!simpleOn()) { loadFoci(); loadNeedsYou(); } if (!needsKnown()) return null; const n = needsN(); return n ? String(n) : null; },
  poll: { every: 3000, run: async ctx => { const [a, b] = await Promise.all([pollDelivered(), pollCard()]); if (a || b) ctx.update(); } },
  escape: () => { if (closeQuick()) return; const bare = C.find && !C.q.trim(); if (C.menu || bare) { C.menu = null; if (bare) C.find = false; L.ctx && L.ctx.update(); return; } if (C.more) { C.more = null; L.ctx && L.ctx.update(); return; } cancelReply(); },
  // The home is where the focus cards are: arriving on it is the person's look at them (core/foci.js markSeen; never from a driven browser).
  enter: ctx => { C.arrived = { from: document.activeElement }; const c = conversation(ctx && ctx.arg); if (app() && c.home && !c.list && !c.archived) lookAt(null, true); },
  leave: () => { clearTimeout(qTimer); C.menu = null; C.more = null; C.find = false; L.newTh = undefined; opened = ""; seenLeave(); },
  render(ctx) {
    if (!S.live) return h("div", { class: "page" }, S.failed ? empty("Couldn't read the conversations. It keeps trying.", { kind: "error" }) : empty("Reading…", { kind: "loading" }));
    const cv = conversation(ctx.arg);
    for (const th of new Set([cv.thread, sideChat()])) if (th) sawChat(th, th === cv.thread && th !== opened);   // before the list is drawn: the chat being opened has no mark any more
    if (cv.thread && cv.thread !== opened) { opened = cv.thread; apiPost("/api/opened", { thread: cv.thread }).catch(() => {}); }   // R107: the open beacon, once per thread open, no UI, no retry
    if (cv.thread && !S.offline) keepForOffline(cv.thread, S.threads.get(cv.thread), { name: S.threadNames[cv.thread], meta: S.threadMeta[cv.thread], status: S.threadStatus[cv.thread] });   // E207: what this device read, for opening it with no connection
    if (cv.thread) keepNames(cv.thread);
    return frame(ctx, cv);
  },
};

/** A focus page in the chat's own layout (views/focus.js): the rail as in a conversation, the page in the conversation's place, its section marked in the rail. */
export function inChat(ctx, id, page) {
  const pane = h("div", { class: "cm-fpane", "data-key": "focus" },
    h("a", { class: "btn cm-back", href: href("comms"), "data-kind": "icon", "aria-label": "Chats", title: "Chats" }, icon("chevron-left")),
    page);
  return frame(ctx, { arg: "focus:" + (id || ""), focus: id || "" }, pane);
}
/** One of Chat's own pages (Files and links, made.js) the same way: the rail beside it, its link in the rail's foot lit (review M2: the design's Files has the rail). */
export function inChatPlace(ctx, place, page) {
  const pane = h("div", { class: "cm-fpane", "data-key": "place:" + place },
    h("a", { class: "btn cm-back", href: href("comms"), "data-kind": "icon", "aria-label": "Chats", title: "Chats" }, icon("chevron-left")),
    page);
  return frame(ctx, { arg: "place:" + place, place }, pane);
}
/** A page that belongs to Chat (Yours, Inbox, Mail, Needs you) keeps the rail beside it, as Files does, so the content doesn't jump and no blank column is left under New conversation. A function so a view can use it while this module is still loading. */
export function chatPlace(place, view) {
  const { render, leave, escape } = view;
  return { ...view,
    render: ctx => { const p = render(ctx); if (S.live) return S.app.app ? inChatPlace(ctx, place, p) : p;
      // Before the data lands: S.app.app is already the look this browser last saw (store.js), so draw the frame's empty rail and the page doesn't start in the wide column and slide right when the rail arrives.
      return S.app.app ? h("div", { class: "cm", "data-key": "comms", "data-in": "", "data-side": lookA() && !laPinned() ? "float" : null, style: `--cm-w:${sideW}px` }, h("nav", { class: "cm-side", "aria-hidden": "true" }), h("section", { class: "cm-convo", "aria-label": "Conversation" }, h("div", { class: "cm-fpane", "data-key": "place:" + place }, p))) : p; },
    leave: ctx => { chatLeave(); return leave && leave(ctx); },
    escape: e => { chatEscape(); return escape && escape(e); } };
}
/** Look A: any other page in the same frame (app.js), so the sidebar is the same on every page (the person, 11290352d7a2). The pane keeps the page's own width (data-wide). */
export function laFramed(ctx, place, page) {
  if (!S.live) return h("div", { class: "cm", "data-key": "comms", "data-in": "", "data-side": lookA() && !laPinned() ? "float" : null, style: `--cm-w:${sideW}px` }, h("nav", { class: "cm-side", "aria-hidden": "true" }), h("section", { class: "cm-convo", "aria-label": "Conversation" }, h("div", { class: "cm-fpane", "data-key": "place:" + place, "data-wide": "" }, page)));
  const f = inChatPlace(ctx, place, page);
  f.querySelector(".cm-fpane")?.setAttribute("data-wide", "");
  return f;
}
// Functions, not consts: focus.js reads them while this module, which imports it, is still loading.
addEventListener("ink:change", e => { if (e.detail && e.detail.pendOnly && L.rebuild && L.ctx && L.ctx.update && !inkPage()) L.ctx.update(); });   // the redraw that waited under the Write page
export function chatEscape() { if (closeQuick()) return; if (C.menu || C.more) { C.menu = null; C.more = null; L.ctx && L.ctx.update(); } }
export function chatLeave() { clearTimeout(qTimer); C.menu = null; C.more = null; C.find = false; L.newTh = undefined; seenLeave(); }

/** The layout: the rail, and in the other pane the home, a conversation, or what pane brings (a focus). */
function frame(ctx, c, pane) {
    L.ctx = ctx;
    if (C.conv !== c.arg) { Object.assign(C, { conv: c.arg, q: C.next || "", next: null, limit: FIRST, menu: null, find: false }); }
    const here = c.focus != null ? "f:" + c.focus : null;
    if (here && here !== L.here && FOLD.delete(here)) saveFold();   // opening a focus page opens its section in the rail; its heading folds it again
    L.here = here; L.place = c.place || null;
    L.opts = { showThread: !c.thread, mark: words(C.q) };
    searchPlace(c);
    // The pen went on or off: its strip moves the list. A scroll made in the same instant has sent no event yet, and the list was put back to
    // before it. So the place is taken here, before refresh() asks whether the reader is at the end, and put
    // right as soon as the strip is drawn: a scroll that lands after that counts too
    const pen = L.penWas !== INK.pen, on = !!L.penWas; L.penWas = INK.pen;
    if (pen && L.box && L.box.isConnected && L.box.scrollTop !== L.st) L.onScroll(on);
    refresh(c);
    const was = c.thread && app() ? glideFrom() : null;
    queueMicrotask(() => { const box = L.box; sync(c, ctx); glide(was); scSync(); inkSync(); if (box && box === L.box && inkHand()) penHeld(box); cvSync(); if (pen && box && box === L.box && box.isConnected) L.resized(); });
    if (c.thread && app()) { const un = unreadIn(c.thread), sig = c.thread + un.map(x => x.id).join(); if (un.length && sig !== L.marked && !document.hidden) { L.marked = sig; markRead({ ids: un.map(x => x.id) }); } }
    const post = S.app.app && can("post"), waits = c.thread && app() ? chatAsks(c.thread) : [], dk = c.thread && app() ? docked(c.thread, new Set(waits.flatMap(a => [a.id, a.x.w.post]))) : null;
    // a post whose own question or approval is on the panel gets no second card; folded, the panel makes way for another post's question
    const own = dk ? new Set(openItems(c.thread).map(x => x.p.id)) : null, asks = own ? waits.filter(a => !own.has(a.id) && !own.has(a.x.w.post)) : waits;
    const answerTo = (p, yn) => { replyTo(p); if (yn) yesNoFor(p.th, p.id, yn === "no"); };
    const up = dk && !(asks.length && isDown(dk)) && dock(dk);   // an agent's questions or an approval, one panel on the message box (ui/dock.js): the cards below wait behind it
    const convo = pane || (c.archived ? archivedPane(c, ctx) : c.home ? homePane(ctx)
      : [head(c, ctx),
        // Keyed by conversation: another one is a new element, so it opens at its end. Wrapped so that swap doesn't move the composer, which would drop focus.
        h("div", { class: "cm-mw", "data-key": "mw" },
          h("div", { class: "cm-msgs", "data-key": "m:" + (c.arg || ""), "data-own": "", "data-sig": "own", role: "log", "aria-live": "off", "aria-label": "Messages", tabindex: "0" }),
          h("div", { class: "ink-over", "data-key": "ink", "data-own": "", "data-sig": "ink", "aria-hidden": "true" }),   // ink on the messages (ink/over.js)
          c.thread && INK.pen && can("post") ? penStrip(c.thread) : null),
        c.thread && app() && !(post && c.thread) ? strip(c.thread) : null,
        c.thread && app() && !up ? askCard(c.thread, asks, { jump: jumpTo }) : null,   // the question, with its answer buttons, once (ui/askcard.js)
        c.thread && app() && !up ? openCard(c.thread, { jump: jumpTo, answer: answerTo, update: ctx.update, atEnd: !L.box || L.box.dataset.key !== "m:" + (c.arg || "") || L.stuck, shown: p => cardHas(asks, p) || (lookA() && (putAwayIn(c.thread, p) || stepAnswered(p))) }) : null,   // what's open for the person, so they needn't read back (110401090fd2)
        up || null,
        c.thread && !can("post") ? readOnly(c.thread) : null,   // §5b: where this address can't post, say so in the composer's place
        post && c.thread ? composer({ thread: c.thread, update: ctx.update, autofocus: tookArrival(), top: app() ? strip(c.thread) : null }) : null,
        post && c.all ? h("p", { class: "cm-hint meta", "data-key": "hint" }, "To start something new, use New conversation.") : null]);
    const noTop = topHid && !pane && !c.archived && !c.home && !!c.thread;   // the top area is put away (chrome css: .cm[data-top])
    return h("div", { class: "cm", "data-key": "comms", "data-top": noTop ? "hidden" : null, "data-in": c.arg ? "" : null, "data-home": c.home && !c.list ? "" : null, "data-list": c.list ? "" : null, "data-side": lookA() ? (laPinned() ? null : "float") : sideHid && c.arg ? "hidden" : null, style: `--cm-w:${sideW}px` },
      lookA() && !laPinned() ? h("div", { class: "la-edge", "data-key": "la-edge", "aria-hidden": "true", onclick: () => laDrawerOpen() && laDrawer(false) }) : null,   // on the phone, the dim behind the open drawer   // look A: the pointer at the left edge brings the sidebar out
      lookA() && !laPinned() ? sideBtn(" la-peekb") : null,
      lookA() && laPhone() && c.home && c.arg !== "~new" && !c.list && post ? h("a", { class: "btn la-newb", href: href("comms", "~new"), "data-kind": "icon", "data-key": "la-newb", "aria-label": "New chat", title: "New chat" }, icon("new")) : null,   // the phone's home: New chat at the top right (design p01f); not on the new chat itself, where it led nowhere
      h("nav", { class: "cm-side", "aria-label": app() ? "Conversations" : "Threads" },
        h("div", { class: "cm-filters" },
          lookA() ? sideTop(ctx, sideBtn(" la-pinb")) : null,
          // R14: the phone's way to the rail. Home has one row that opens it as a page; that page has a way back (css/phone.css shows these only there).
          app() && c.home && !c.list ? h("a", { class: "cm-listbtn only-phone", href: href("comms", "~list"), "data-key": "listbtn" }, icon("search"), h("span", null, "Conversations"), h("span", { class: "meta" }, (lookA() ? "search, filter, by project" : "search, filter, by focus")), icon("chevron-right")) : null,
          app() && c.list ? h("div", { class: "cm-lhead only-phone", "data-key": "lhead" }, h("a", { class: "btn cm-back", href: href("comms"), "data-kind": "icon", "aria-label": "Chats", title: "Chats" }, icon("chevron-left")), h("h1", null, "Conversations")) : null,
          // New conversation: in the top bar's Chat buttons on a computer (places, above); here in simple view, and on the phone's list page, where the top bar has no room
          post ? button("New conversation", null, { href: href("comms", "~new"), kind: "quiet", icon: "new", cls: "cm-newbtn" + (app() && !simpleOn() ? " only-phone" : "") }) : null,
          h("div", { class: "cm-srow" },
            h("div", { class: "cm-search" }, icon("search"),
              input({ type: "search", placeholder: app() ? "Search, or @ to ask" : "Search threads", "aria-label": "Search all conversations by name or content. Start with @ to ask an agent, which answers here and brings up the conversations that help", value: C.tqBox ?? C.tq, oninput: e => typed(e.target.value, ctx), onkeydown: e => { if (e.key === "Enter" && aiQ()) { e.preventDefault(); aiAsk(ctx); return; } if (e.key === "Escape") { e.stopPropagation(); clearTimeout(C.tqT); C.tq = C.tqBox = ""; e.target.value = ""; e.target.blur(); ctx.update(); } } })),
            app() && !simpleOn() && !lookA() ? importantStar(ctx) : null,
),
          app() && c.list && !simpleOn() && !words(C.tq).length ? viewBar(ctx) : null,   // a search looks through every conversation, in one list by time: Project, Recent and Hide not needed change nothing there
          simpleOn() ? null : lookA() ? (laCalm() || words(C.tq).length ? null : laView(ctx, () => showMenu(ctx), h("span", { class: "cm-scope la-scope" }, app() && !C.imp ? h("button", { type: "button", class: "la-back", "data-key": "la-back", title: "Back to projects and recent", onclick: () => laFull(false) }, icon("chevron-left"), h("span", null, "Back")) : null, scopeBtns(ctx)))) : showMenu(ctx),   // always open (the person, 110819287bb8: "always show the filters"), no button to open it
          app() ? brought() : null,
          errOver(c) ? null : errLine(ctx)),
        h("div", { class: "cm-tl", "data-own": "", "data-sig": "own", tabindex: "-1" }),
        lookA() ? sideFoot(ctx) : null,
        grip()),   // last, so Tab reaches it after the list it sits on the right edge of (WCAG 2.4.3)
      h("section", { class: "cm-convo", "aria-label": "Conversation", ...(post && c.thread ? dropZone(c.thread) : {}) },
        convo,
        noTop ? topShow() : null,
        !c.thread ? quickPanel(ctx.update) : null,
        errOver(c) ? errLine(ctx) : null, pdfLine(c.thread, ctx),
        post && c.thread ? h("div", { class: "cm-drop", "aria-hidden": "true", "data-key": "drop" }, "Drop files to attach them") : null));
}

/** The read-only footer: a lock, one sentence, and (in the developer look, which has no strip) the thread's live agents inline, no actions. */
function readOnly(th) {
  const run = app() ? [] : (S.live ? S.live.agents : []).filter(a => a.thread === th && a.alive);
  if (S.offline) return h("div", { class: "cm-ro", "data-key": "ro-off", role: "status" }, icon("lock"), h("span", null, "Offline. This is the copy kept on this device, read only; replies need a connection."));   // E207
  return h("div", { class: "cm-ro", "data-key": "ro" }, icon("lock"), h("span", null, "Read-only here. This address can't post."),
    run.length ? h("span", { class: "cm-ro-a" }, run.map(a => { const d = a.doing && app() ? (ownStep(a.doing) ? "" : plainStep(a.doing)) : a.doing; return h("span", { class: "cm-ro-l", "data-key": a.name, title: d || null }, statusDot(agentState(a).key), agentRef(a.name), d ? h("span", { class: "meta" }, short(d, 48)) : null); })) : null);
}

// A header menu (title, More) closes on a press anywhere outside it and its button (the person, 2026-11-04, post 11040100216b).
// So does an empty "Search here" box (11040131d9c5); with words in it, it stays, since it's what the messages are filtered by.
if (typeof document !== "undefined") document.addEventListener("pointerdown", e => {
  const menu = C.menu && !e.target.closest?.(".cm-menu, .cm-head [aria-haspopup], .fc-moreb, .cm-showbtn, .scrim");
  const find = C.find && !C.q.trim() && !e.target.closest?.(".cm-find, .cm-tools [aria-label=\"Search here\"]");
  if (!menu && !find) return;
  if (menu) C.menu = null; if (find) C.find = false;
  L.ctx && L.ctx.update();
}, true);
