// The app's guided tour: a floating window that says what to click, rings it and waits. Offered once after sign-in, restarted from More.
// It only watches the page. It sends nothing, presses nothing and never asks for a click that changes the hive, except sending a first job, which the user types and can skip.
// A view's tree is morphed, so the window and the ring live on <body>. The deck's own tour is js/deck/tour.js.
import { S, can, subscribe, allPosts } from "../core/store.js";
import { simpleOn } from "../core/simple.js";
import { tr } from "../core/dom.js";
import { go, parse } from "../core/router.js";
import { OUT } from "./composer.js";

export const HELP = "https://hivelab.ca/guide/";   // export.sh swaps the site name for its placeholder, then fills that in
// The list starts with its sections folded on a first visit (comms.js foldFresh), so the conversation step opens the first one with rows
// for the tour to point at; the person's own folds after that are theirs. Retried briefly while the list renders.
const openList = (n = 0) => { if (q(".cm-tl a.lr-in") || q(".cm-plist a.lr-in")) return; const b = q('.cm-tl button.tm-sec-ch[aria-expanded="false"], .cm-tl button.tm-fold[aria-expanded="false"]'); if (b) b.click(); else if (n < 10) setTimeout(() => openList(n + 1), 150); };
const SEEN = "hive.tour.seen", SEEN_SIMPLE = "hive.tour.seen.simple";

const here = () => parse().id;
const q = s => [...document.querySelectorAll(s)].find(e => e.getClientRects().length) || null;   // the first one on screen: on a phone the top tabs are hidden and the bottom bar's are the ones to ring
const lastMsg = () => { const a = [...document.querySelectorAll("#main .cm-msgs .msg")].filter(e => e.getClientRects().length); return a.reverse().find(e => e.dataset.who !== "me") || a[0] || q("#main .cm-msgs"); };   // the newest agent message, not the whole column, so the window has room beside it
const heading = text => [...document.querySelectorAll("#main .sec-t")].find(e => e.textContent.trim() === tr(text)) || null;
const HOME = '.cp[data-place="home"] .cp-box';   // on a phone it's docked at the bottom of home (css/phone.css)
// R7 targets (HANDOFF "The tour"): the final selector first, today's element after it until the step that builds the new one lands.
const homeBox = () => q(".cm-home .cp .cp-box") || q(HOME);
const needsLine = () => q("#main .needs") || q(".cm-hline");   // TODO(R7 home): .needs
const fociAsList = () => !!q('#main .cm-foci[data-view="list"]');   // the home's List view (views/comms.js fociList): a row a focus, no card
const focusCard = () => (innerWidth <= PHONE && q("#main .fc .fc-hd")) || q("#main .fc") || q("#main .fo-r .fo-name") || q(".cm-foci");   // a phone's card can fill the screen: ring its head (the name to click); in the list, the first focus's name
const workingPill = () => q(`.top-pill[title="${tr("See who is working")}"]`) || q(".top-pill");
const moreTop = () => q(`.top .btn[aria-label="${tr("More")}"]`) || q(".more > button") || q(".cm-side .la-moreb");   // look A: the ⋯ at the foot of the sidebar   // TODO(R7 step 6): .top .btn[aria-label=More] only
const onFocus = () => here() === "focus";   // a focus page (#focus/<id>), the second depth
const inThread = () => { const r = parse(); return r.id === "comms" && !!r.arg && r.arg[0] !== "~"; };
const tabSel = id => `.tabs a[data-key="${id}"], .top-icons a[data-key="${id}"], .bnav a[data-key="${id}"], .la-row[data-key="t-${id}"], .la-menu .la-mi[data-key="${id}"], .la-menu .la-mi[data-key="now/${id}"], .hv-head nav a[href="#now/${id}"]`;   // look A keeps Usage under Hive: its ⋯ row and the Hive page's own tab   // look A: the sidebar's rows, or its ⋯ menu   // Settings is an icon at the right of the bar; on a phone the tabs are in the bottom bar
const LA_MENU = ["now", "usage", "modules", "settings"];   // look A's Chat sidebar keeps these behind its ⋯ (looka.js PAGES)
const laMore = id => (LA_MENU.includes(id) && (id !== "settings" || can("config") || can("modules") || can("logins")) && q(".cm-side .la-moreb")) || null;
const tab = id => () => q(tabSel(id)) || laMore(id);
const hasTab = id => !!document.querySelector(tabSel(id)) || !!laMore(id);   // there, if not on screen: inside a conversation a phone hides its bottom bar
const toBar = id => () => { if (inThread() && !q(tabSel(id)) && !laMore(id)) go("comms"); };   // a step that says to click a tab: a phone hides its bottom bar inside a conversation, so step back out to the list
const tabWhere = id => (q(".bnav") ? "at the bottom" : id && !q(tabSel(id)) && laMore(id) ? "in the ⋯ menu at the foot of the sidebar"
  : document.documentElement.dataset.look === "a" ? "in the sidebar" : "at the top");   // on a phone the tabs are in the bottom bar
const laWord = () => q(".cm-side a.la-word");   // look A's sidebar has no Chat row: the wordmark at its top opens Chat's home
const atUsage = () => here() === "usage" || location.hash === "#now/usage";   // look A: Usage is a tab of the Hive page
const laA = () => document.documentElement.dataset.look === "a";
const moreBtn = () => moreTop() || q(".bnav button.bnav-i");   // on a phone More is in the bottom bar
// Look A on a phone (looka.js laDrawer, designs p01e/p01f): the sidebar is a drawer, shut until the ≡ at the top left opens it. A step whose
// target is in the shut drawer rings the ≡ and says to tap it first; it was ringing a spot off the left edge, under "Click … in the sidebar".
const laShut = e => !!e && laA() && matchMedia("(max-width:700px)").matches && !document.documentElement.hasAttribute("data-drawer") && !!e.closest(".cm-side") && !!q(".la-peekb");
const OPEN_IT = "Tap ≡ at the top left to open the sidebar.";
const mine = () => (S.posts || []).filter(p => p.from === "person").length;
const threads = () => (S.threads ? S.threads.size : 0);
let sentFrom = 0, outFrom = 0;

/** A step: title, text, ring() what to mark, done() the page shows they did it (no done: a Next button), skip() not on this install or page. */
const FULL_STEPS = [
  { title: "A quick look around", text: "A few minutes, one step at a time. This window says what to click and waits for you. You can drag it, and leave whenever you like." },
  { title: "This is where you talk to the Hive", text: () => (!q(tabSel("comms")) && laWord() ? "Click the Hive's name at the top of the sidebar." : `Click Chat ${tabWhere("comms")}.`), ring: () => tab("comms")() || laWord(), done: () => here() === "comms", skip: () => here() === "comms" },
  // The four depths (the person, ui-redesign, 2026-11-07): the home says what you want, what needs you and where each focus stands; a focus page is the whole picture; a conversation's two lines say where it stands; then the conversation itself.
  { title: "Say what you want", text: () => [q(HOME) ? "Type what you want done, the way you'd tell a person, and press Start." : "Click New conversation, then type what you want done, the way you'd tell a person, and press Start.", q(".cm-focus-row") && (laA() ? "Project, beside the box, puts it in one of your projects. Without one it goes under Chats." : "Focus, beside the box, files it under one piece of your work; Other is none."), "An agent starts on it and answers here. This is a real job and uses your Claude limits, so skip it if you're not ready."].filter(Boolean).map(tr).join(" "), ring: () => homeBox() || q(".cm-newbtn"), done: () => mine() > sentFrom || OUT.length > outFrom || inThread(), enter: () => { sentFrom = mine(); outFrom = OUT.length; if (parse().arg) go("comms"); }, skip: () => !can("post") },
  { title: "What needs you", text: "This one line is the first thing to read: how many things wait on you, and a link to each. When it says nothing needs you, you can close the app.", ring: needsLine, skip: () => !needsLine() },
  // Look A's home is the catch-up (views/comms.js homeCatchUp), not cards: the step says how to read it and rings its first focus
  { title: "What moved", text: () => (q("#main .hd") ? "What moved today and yesterday, by project. Click a project's name for the whole picture." : q("#main .cm-cu .trk-list, #main details.cm-pjs") ? "Your projects, the ones that need you first. Each says what moved in it and when, and which of its conversations are on now. Click a project's name for the whole picture." : (laA() ? "What moved since your last visit, grouped by project in your order: where each project is heading, then its conversations that moved. 7 days and 30 days, at the top, show a longer stretch. Click a project's name for the whole picture." : "What moved since your last visit, grouped by focus in your order: where each focus is heading, then its conversations that moved. 7 days and 30 days, at the top, show a longer stretch. Click a focus name for the whole picture.")), ring: () => q("#main .hd .hd-n a") || q("#main .cm-cu .trk-hd a.trk-t") || q("#main .cm-cu-g h3 a") || q("#main .cm-cu") || q("#main details.cm-pjs"), done: onFocus, hasNext: true, skip: () => !q("#main .hd") && !q("#main .cm-cu, #main details.cm-pjs"), enter: () => { const d = q("#main details.cm-pjs"); if (d && !d.open && !q("#main .hd")) q("#main details.cm-pjs > summary").click(); } },   // look A with the track blocks on (ui/tracks.js projectBlocks): the home is the projects, with no 7/30 days
  { title: "Where things stand", text: () => (fociAsList() ? "One row per focus, a piece of your work with a goal, under where it stands: the ones that wait on you come first. Each row is the focus in a sentence or two. Click a focus name for the whole picture; Cards, beside the heading, shows every focus with its lines." : "One card per focus, a piece of your work with a goal: what waits on you first, then what moves now and what changed lately, each with its time. Click a waiting line to answer it right here, or a focus name for the whole picture."), ring: focusCard, done: onFocus, hasNext: true, skip: () => document.documentElement.dataset.look === "a" || (!q(".cm-foci") && !onFocus()) },   // look A has What moved in its place
  { title: "The whole picture", text: () => (q(".fp.pj") ? "Everything about this project on one page: what needs you, what's new, its conversations and how it got here. Click a conversation for the detail." : (laA() ? "Everything about this project on one page: what moves, what changed, what needs you, its to-do list, its agents and its conversations. Click a conversation for the detail." : "Everything about this focus on one page: what moves, what changed, what needs you, its to-do list, its agents and its conversations. Click a conversation for the detail.")), ring: () => q(".fp .fp-hd") || q(".fp .pj-hd") || q(".fp"), done: inThread, hasNext: true, skip: () => !onFocus() },   // look A's project page (views/focus.js, .pj): its header is .pj-hd
  { title: "Open a conversation", text: "Each job is one conversation, and they're all listed here. Click one.", ring: () => { const a = q(".cm-side .cm-tl a.lr-in") || q(".cm-tl a.lr-in"); return (laShut(a) && q(".cm-plist a.lr-in")) || a || q(".cm-plist a.lr-in") || q(".cm-tl button.tm-sec-ch, .cm-tl button.tm-fold"); }, done: inThread, enter: () => { if (here() === "comms" && parse().arg) go("comms"); openList(); }, skip: () => inThread() || !threads() },   // look A on a phone: the home's own list, not the shut drawer's
  { title: "Where it stands", text: () => [q(".cm-status[data-fold]") ? "The line under a conversation's title says where it stands: working, waiting, done, or needing you. This chat, the panel beside it, has the whole summary." : q(".cm-status") ? "The line under a conversation's title says where it stands: working, waiting, done, or needing you. Click it for the whole summary." : "The line under a conversation's title says where it stands: working, waiting, done, or needing you. Tap the title for the whole summary.", (laA() ? "The agent on it keeps it current. Home, a project, this line, then the conversation itself: each is one click deeper." : "The agent on it keeps it current. Home, a focus, this line, then the conversation itself: each is one click deeper.")].map(tr).join(" "), ring: () => q(".cm-status") || q(".cm-title-sub"), skip: () => !inThread() || !(q(".cm-status") || q(".cm-title-sub")) },
  { title: "Answers land here", text: "Agents write back in this conversation as they go. You can close the app: the work carries on, and it's all here when you come back.", ring: lastMsg, skip: () => !inThread() },
  { title: "Who's on it", text: "This line says who is working and what they're doing. While an agent runs and the box is empty, the Send button turns into Stop: one click ends the run at once, so press it only when you mean it.", ring: () => q(".cm-strip:not(.cm-status)"), skip: () => !inThread() },
  // The asks line has no Answer button any more (the Nov 8 handoff §8.6): the composer is already addressed to the agent that asks, so the step rings the line and points at the box. Look A shows the question on a card over the box (ui/askcard.js): the step rings that.
  { title: "When an agent asks you something", text: () => (q(".ask-card") ? "An agent here asks you this. Press one of its answers, or press Comment and write your own in the box below." : q('.cm-line[data-key="asks"]') ? "This line says an agent here is waiting for you. The box below is already addressed to it: write your answer there." : "A line appears here saying which agent waits for your answer, and the Chat tab shows a number. The box below is then addressed to that agent, and the Chat page lists everything waiting for you."), ring: () => q(".ask-card") || q('.cm-line[data-key="asks"]') || q(".cm-strip:not(.cm-status)"), hasNext: true, skip: () => !inThread() },
  { title: "Reply any time", text: "Write here to carry on the conversation, even while the agent works. The To button shows who gets it, and you can change that. Attach adds files, or paste or drop them on the conversation. Nothing is sent until you press Send.", ring: () => q('.cp[data-place="thread"] .cp-t'), skip: () => !inThread() },
  { title: "Ask on the side", text: () => "To ask about part of an answer, select the words and press Side chat, or right-click a message to ask about it or draw a box round a passage. A side chat opens beside the conversation and a fresh agent answers there, so this conversation isn't disturbed. " + (q("button.cm-aside-b") ? "This button lists your side chats." : "This chat, the panel this button opens, lists your side chats."), ring: () => q("button.cm-aside-b") || (inThread() && laA() && q("#main .cm-files")), skip: () => !inThread() || !(q("button.cm-aside-b") || (laA() && q("#main .cm-files"))) },   // look A keeps side chats in This chat
  { title: "Look at what it keeps", text: () => `Click Memory ${tabWhere("knowledge")}.`, ring: tab("knowledge"), done: () => here() === "knowledge", enter: toBar("knowledge"), skip: () => !hasTab("knowledge") || (!!q(".bnav") && !q('.bnav a[data-key="knowledge"]')) },   // look A on a phone: Knowledge is in the sidebar, not the bottom bar
  { title: "Memory", text: "Notes, projects and the files agents attach, to browse and search. It only reads. Keys and passwords are blanked out.", ring: () => q(".kb-side") || q('input[type="search"]'), skip: () => here() !== "knowledge" },
  { title: "See every agent", text: () => `Click Agents ${tabWhere("now")}.`, ring: tab("now"), done: () => here() === "now", enter: toBar("now"), skip: () => !hasTab("now") },   // TODO(R7 step 6): ring workingPill() once the pill opens Agents
  { title: "Agents", text: "Everyone working right now and what they're doing. Click a name to see its whole session. The links at the top of the page have the rest: every agent, the timeline, the map and the history.", ring: () => q("#main .nowtbl") || q("#main .hv-groups") || q("#main .hv-body"), skip: () => here() !== "now" || atUsage() },   // look A's Working tab groups the agents by focus
  { title: "Check your limits", text: () => `Click Usage ${tabWhere("usage")}.`, ring: tab("usage"), done: atUsage, enter: toBar("usage"), skip: () => !hasTab("usage") },
  { title: "Usage", text: "How much of your Claude limits is left and when it comes back. New agents stop at a usage line so they don't use it all. You can change that line, or pause an account, under Accounts.", ring: () => heading("Accounts") || heading("Claude accounts") || q('#main [data-key="u:logins"]'), skip: () => !atUsage() },   // look A: the Hive's Usage tab, its accounts
  { title: "Settings", text: () => (document.documentElement.dataset.look === "a" ? `Click Settings ${tabWhere("settings")}.` : "Click Settings at the top right (the sliders)."), ring: tab("settings"), done: () => here() === "settings", skip: () => !hasTab("settings") },
  { title: "How the Hive runs", text: () => tr("Add a second Claude account here. Modules, in the list on the left, turns on optional tools your agents can use.") + (q('.set-n a[data-key="Purchases"]') ? " " + tr("Under Purchases, sign in to Stripe Link if you want agents to buy things. You approve each purchase in the Link app.") : ""), ring: () => heading("Accounts") || heading("Accounts and limits"), enter: () => { if (here() === "settings") go("settings", "accounts"); }, skip: () => here() !== "settings" },
  { title: "One more", text: () => (laA() && q(".la-moreb") ? "Click ⋯ at the foot of the sidebar." : moreTop() ? "Click More at the top right (the three dots)." : "Tap More at the bottom."), ring: moreBtn, done: () => !!moreBtn() && moreBtn().getAttribute("aria-expanded") === "true", skip: () => !moreBtn() },
  { title: "Help is under More", text: "The user guide is here, Keyboard shortcuts lists them (Ctrl+K jumps to any conversation, agent or page), and Take the tour brings this window back. The guide's last tutorial, How it works, shows how to ask the Hive about itself: how it runs, what's wrong, how to improve it. That's it: say what you want done in Chat.", ring: () => q('.more-i[data-key="help"], .bnav-sheet .menu-i[data-key="help"], .la-menu .la-mi[data-key="help"]'), last: true },
];

/** The short walk for simple view: chat and Settings only, in the words that view uses. */
const SIMPLE_STEPS = [
  { title: "A quick look around", text: "Two minutes. This window says what to click and waits for you. You can drag it, and leave whenever you like." },
  { title: "Say what you want", text: () => [q(HOME) ? "Type what you'd like done, the way you'd tell a person, and press Start." : "Click New conversation, then type what you'd like done, the way you'd tell a person, and press Start.", "Your Hive works on it and answers here. This is a real request, so skip it if you're not ready."].map(tr).join(" "), ring: () => homeBox() || q(".cm-newbtn"), done: () => mine() > sentFrom || OUT.length > outFrom || inThread(), enter: () => { sentFrom = mine(); outFrom = OUT.length; if (parse().arg) go("comms"); }, skip: () => !can("post") },
  { title: "Your conversations", text: "Each request is one conversation, listed here. Click one to read it.", ring: () => q(".cm-tl a.lr-in") || q(".cm-plist a.lr-in") || q(".cm-tl button.tm-sec-ch, .cm-tl button.tm-fold"), done: inThread, enter: () => { if (here() === "comms" && parse().arg) go("comms"); openList(); }, skip: () => inThread() || !threads() },
  { title: "Answers appear here", text: "Your Hive writes back as it goes. You can close this page: the work carries on, and it's all here when you come back.", ring: lastMsg, skip: () => !inThread() },
  { title: "Reply any time", text: "Write here to carry on, even while it works. Nothing is sent until you press Send. You can also attach files.", ring: () => q('.cp[data-place="thread"] .cp-t'), skip: () => !inThread() },
  { title: "Settings", text: () => (document.documentElement.dataset.look === "a" ? `Click Settings ${tabWhere("settings")}.` : "Click Settings at the top right."), ring: tab("settings"), done: () => here() === "settings", skip: () => !hasTab("settings") },
  { title: "Settings", text: "How much of your week is used is here, and how to sign in again. That's all: say what you want done in Chat.", ring: () => heading("Usage limit") || q("#main .sec-t"), enter: () => { if (here() === "settings") go("settings", "usage-limit"); }, last: true, skip: () => here() !== "settings" },
];
let STEPS = FULL_STEPS;

let win = null, ringEl = null, at = 0, timer = 0, raf = 0, dragged = false, moving = 0, placed = "", armed = true;
const step = () => STEPS[at];
const val = x => (typeof x === "function" ? x() : x);
const say = x => tr(val(x));   // E18x: a step's words in the chosen language (a built text is translated piece by piece, then passes through as is)

const words = s => { const e = s.ring && s.ring(); return (laShut(e) ? tr(OPEN_IT) + " " : "") + say(s.text); };
function paint() {
  const s = step();
  win.querySelector(".tw-n").textContent = tr(`${at + 1} of ${STEPS.length}`);
  win.querySelector(".tw-t").textContent = tr(s.title);
  win.querySelector(".tw-p").textContent = words(s);
  const next = win.querySelector(".tw-next"), first = at === 0, waits = s.done && !s.hasNext;
  next.textContent = tr(first ? "Show me around" : s.last ? "Finish" : waits ? "Skip" : "Next");
  next.dataset.kind = waits ? "quiet" : "primary";
  win.querySelector(".tw-back").hidden = first;
  const stop = win.querySelector(".tw-end"); stop.textContent = tr(first ? "Not now" : "End tour"); stop.hidden = !!s.last;   // Finish already ends it
}
function show(i, dir = 1) {
  clearTimeout(moving); moving = 0;
  while (STEPS[i] && STEPS[i].skip && STEPS[i].skip()) i += dir;
  if (!STEPS[i]) { if (dir > 0) return end(); i = 0; }
  at = i; placed = "";   // a new step: place the window afresh
  const s = step(); if (s.enter) s.enter();
  armed = dir > 0 || !s.done || !s.done();   // back on a step already done: wait for it, or it would bounce straight forward again
  paint();
  setTimeout(() => { const e = s.ring && s.ring(); if (e && step() === s) e.scrollIntoView({ block: innerWidth <= PHONE ? "start" : "nearest" }); }, 60);   // a phone: into the top half, clear of the sheet
}
const next = () => (step().last ? end() : show(at + 1));

// ---- the ring follows its target through morphs and scrolling; the window stays out of its way ----
const M = 16, GAP = 12, PHONE = 640;   // the window's margin from the screen's edges, its gap from the ring; at or under PHONE it docks to an edge
const barH = () => { const b = q(".bnav"); return b ? b.offsetHeight : 0; };   // on a phone the sheet sits above the bottom bar
const topOf = () => (document.getElementById("top") || { offsetHeight: 0 }).offsetHeight + 12;
/** Put the window at left/top (px), or on a phone at the bottom or top edge. */
function moveTo(p) {
  const st = win.style;
  st.left = p.left + "px"; st.right = "auto";
  if (p.dock === "b") { st.top = "auto"; st.bottom = M + barH() + "px"; } else { st.top = p.top + "px"; st.bottom = "auto"; }
}
function home() { moveTo(innerWidth <= PHONE ? { left: M, dock: "b" } : { left: M, top: innerHeight - M - win.offsetHeight }); }
const covered = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
function follow() {
  if (!win) return;
  raf = requestAnimationFrame(follow);
  const s = step(), modal = document.querySelector("dialog[open]"), e0 = !modal && s.ring ? s.ring() : null, e = laShut(e0) ? q(".la-peekb") : e0, r = e && e.getBoundingClientRect();
  ringEl.hidden = !r;
  mark(r ? e : null);
  if (!r) { if (!dragged) { const b = win.getBoundingClientRect(); if (b.width && (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight)) { home(); placed = ""; } } return; }   // nothing ringed: keep it on the screen through a resize
  const st = ringEl.style, p = 4; st.left = r.left - p + "px"; st.top = r.top - p + "px"; st.width = r.width + 2 * p + "px"; st.height = r.height + 2 * p + "px";
  if (!dragged) place(r);
}
/** The ringed element carries [data-tour] (R7): CSS draws the ring and the dim from it and the ring layer, nothing moves. */
let marked = null;
function mark(e) {
  if (marked === e && (!e || e.hasAttribute("data-tour"))) return;   // a re-render (dom.js morph) drops the attribute: put it back, or look A's floating sidebar shuts on the ringed row
  if (marked) marked.removeAttribute("data-tour");
  marked = e; if (e) e.setAttribute("data-tour", "");
}
/** Place the window by the ringed thing: below it if there is room, else above, else beside; on a phone, docked to the bottom or top edge
 *  away from it. A target too big to clear, like a whole conversation, gets the place that covers least of it. The place is kept until the
 *  target, the window or the screen changes size or moves, so the window doesn't hop between places from frame to frame. */
function place(t) {
  const w = win.offsetWidth, ht = win.offsetHeight, W = innerWidth, H = innerHeight, key = [t.left, t.top, t.width, t.height, w, ht, W, H].join();
  if (key === placed) return;
  placed = key;
  const pad = 6, r = { left: t.left - pad, top: t.top - pad, right: t.right + pad, bottom: t.bottom + pad };   // the ring's own box
  const lo = topOf(), clampX = x => Math.max(M, Math.min(x, W - M - w)), clampY = y => Math.max(lo, Math.min(y, H - M - ht));
  const box = p => { const top = p.dock === "b" ? H - M - barH() - ht : p.top; return { left: p.left, top, right: p.left + w, bottom: top + ht }; };
  const spots = W <= PHONE
    ? [r.top + r.bottom > H ? { left: M, top: lo } : { left: M, dock: "b" }, r.top + r.bottom > H ? { left: M, dock: "b" } : { left: M, top: lo }]   // the edge further from it first
    : [{ left: clampX(r.left), top: r.bottom + GAP }, { left: clampX(r.left), top: r.top - GAP - ht },
      { left: r.right + GAP, top: clampY(r.top) }, { left: r.left - GAP - w, top: clampY(r.top) },
      { left: M, top: H - M - ht }, { left: W - M - w, top: H - M - ht }, { left: W - M - w, top: lo }, { left: M, top: lo }];   // the corners, for a target nothing clears
  const fits = p => { const b = box(p); return (W <= PHONE || (b.left >= M - 0.5 && b.right <= W - M + 0.5)) && b.top >= lo - 0.5 && b.bottom <= H - M + 0.5; };   // a phone sheet spans the width (phone.css): only its height has to fit
  let best = null, least = Infinity;
  for (const p of spots) { if (!fits(p)) continue; const c = covered(r, box(p)); if (c < least) { best = p; least = c; } if (!c) break; }
  const p = best || { left: M, top: lo };
  moveTo(p);
  // Which side of the target it sits on, for the arrow (R7 data-place); a phone's sheet has no arrow but says when it went to the top.
  const i = spots.indexOf(p);
  win.dataset.place = W <= PHONE ? "center" : ["below", "above", "right", "left"][i] || "center";
  if (W <= PHONE && p.dock !== "b") win.dataset.phone = "top"; else delete win.dataset.phone;
  const b = box(p), side = i === 2 || i === 3;
  win.style.setProperty("--arrow", Math.round(side ? Math.max(14, Math.min((t.top + t.bottom) / 2 - b.top - 6, ht - 26)) : Math.max(14, Math.min((t.left + t.right) / 2 - b.left - 6, w - 26))) + "px");
}
/** What runs on its own every moment: a modal window sits above the page, so the tour rides inside it; and a waiting step moves on when it's done. */
function tick() {
  if (!win) return;
  const home = document.querySelector("dialog[open]") || document.body;
  if (win.parentNode !== home) home.append(win);
  const s = step();
  const isDone = !!s.done && s.done();
  if (!isDone) armed = true;
  if (isDone && armed && !moving) moving = setTimeout(() => { moving = 0; if (win && step() === s) next(); }, 500);
  else { const t = words(s), p = win.querySelector(".tw-p"); if (p.textContent !== t) p.textContent = t; }   // a built text, or look A's drawer opening or shutting
}
/** Send the window to the other side of the screen: left and right, or top and bottom when it's nearly as wide as the screen. It then stays where it was put, as after a drag. */
function flip() {
  const b = win.getBoundingClientRect(), st = win.style; dragged = true;
  if (b.width < innerWidth * 0.6) { st.left = innerWidth - b.right + "px"; st.top = b.top + "px"; } else { st.left = b.left + "px"; st.top = innerHeight - b.bottom + "px"; }
  st.right = st.bottom = "auto";
}
function drag(handle) {
  handle.title = tr("Drag to move, or click to send it to the other side of the screen");
  handle.addEventListener("pointerdown", ev => {
    if (ev.target.closest("button")) return;
    const r = win.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    handle.setPointerCapture(ev.pointerId);
    const mv = m => { if (Math.hypot(m.clientX - ev.clientX, m.clientY - ev.clientY) < 4) return; dragged = true; const st = win.style; st.left = m.clientX - dx + "px"; st.top = m.clientY - dy + "px"; st.right = st.bottom = "auto"; };
    // A click that doesn't move is the one-press way (WCAG 2.5.7): the window goes to the other side of the screen.
    const up = u => { handle.removeEventListener("pointermove", mv); handle.removeEventListener("pointerup", up); if (Math.hypot(u.clientX - ev.clientX, u.clientY - ev.clientY) < 4) flip(); };
    handle.addEventListener("pointermove", mv); handle.addEventListener("pointerup", up);
  });
}
const btn = (text, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn " + cls; b.dataset.size = "s"; b.dataset.kind = "quiet"; b.textContent = text; b.addEventListener("click", fn); return b; };

export function startTour() {
  if (win) return;
  STEPS = simpleOn() ? SIMPLE_STEPS : FULL_STEPS;
  try { localStorage.setItem(simpleOn() ? SEEN_SIMPLE : SEEN, "1"); } catch (e) { /* no storage: it may offer itself again */ }
  win = document.createElement("div"); win.className = "tour tour-w"; win.setAttribute("role", "dialog");   // .tour: the R7 name phone.css docks; .tour-w: the tests and components.css
  win.setAttribute("aria-label", tr("Tour of the app"));
  win.innerHTML = `<div class="tw-top"><span class="tw-n meta"></span></div><h3 class="tw-t"></h3><p class="tw-p" aria-live="polite"></p><div class="tw-btns"></div>`;
  win.querySelector(".tw-btns").append(btn("", "tw-end", end), btn(tr("Back"), "tw-back", () => show(Math.max(0, at - 1), -1)), btn("", "tw-next", next));
  ringEl = document.createElement("div"); ringEl.className = "tour-ring"; ringEl.setAttribute("aria-hidden", "true"); ringEl.hidden = true;
  document.body.append(ringEl, win);
  drag(win.querySelector(".tw-top"));
  dragged = false; placed = ""; home(); at = 0; show(0);
  timer = setInterval(tick, 200); raf = requestAnimationFrame(follow);
  addEventListener("keydown", onEsc, true);
}
/** Esc leaves the tour, unless it belongs to something else: a dialog, an open menu or a field being typed in. Capture, to see the menu before its own Esc closes it. */
function onEsc(e) {
  if (e.key !== "Escape" || e.target.closest?.("input, textarea, select") || document.querySelector("dialog[open], .more-m, .bnav-sheet, .cp-menu")) return;
  end();
}
function end() {
  if (!win) return;
  clearInterval(timer); cancelAnimationFrame(raf); clearTimeout(moving); moving = 0;
  removeEventListener("keydown", onEsc, true);
  mark(null);
  win.remove(); ringEl.remove(); win = ringEl = null;
}
// Who the offer is for (friction-dash 6): someone new to this Hive. "Once in this browser" alone opened it over the list for the person on every new
// browser and phone, a year in. A Hive is new to its person while they have written fewer than five messages and none of them over a day ago.
// ?tour=1 offers it whatever the Hive's age (the preview and the tour drives use it). It judges only once the whole board is in (S.history): the first
// read holds just the newest part, where a busy Hive's person may have written nothing yet that day, and that read as a new Hive (a54ea's review, 2026-11-25).
// Once the whole board has judged it not new it stays not new (the person's messages only grow and age), so look() stops filtering all the posts on
// every call: that was 122 ms a time on a 48k-post board (a43dd's profile, 2026-11-30).
// The mark holds while the board only grows: a board that shrank (another Hive's board loaded in its place, or a drive that empties it) is judged again.
let oldHive = 0;
const newHive = () => {
  if (oldHive && S.posts.length >= oldHive) return false;
  oldHive = 0;
  const day = Date.now() - 864e5; let n = 0, old = false;
  for (const p of S.posts) if (p.from === "person") { n++; if (p.t < day) { old = true; break; } }
  const isNew = n < 5 && !old; if (!isNew && allPosts()) oldHive = Math.max(S.posts.length, 1); return isNew;
};
const asked = () => { try { return !!new URLSearchParams(location.search).get("tour"); } catch (e) { return false; } };
/** Offer it once in this browser, on a Hive new to its person, once someone is signed in and setup is finished: not over the walkthrough. */
export function offerTour() {
  const look = () => {
    if (win || !S.app || !S.app.app || !can("post") || document.querySelector("dialog[open]")) return;
    if (!asked() && (!allPosts() || !newHive())) return;   // wait for the whole board before judging the Hive's age, unless ?tour=1 asks
    const s = S.app.setup || {}; if (!(s.signed_in || s.api_key)) return;
    if (S.app.settings && S.app.settings.setup_done === false) return;
    let seen = "1"; try { seen = localStorage.getItem(simpleOn() ? SEEN_SIMPLE : SEEN); } catch (e) { /* no storage: don't nag */ }
    if (!seen) startTour();
  };
  subscribe(look); look();
}
