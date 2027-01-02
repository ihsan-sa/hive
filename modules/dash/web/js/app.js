// App: mounts the shell, routes, and re-renders the current view when data or the route changes.
// Rendering is a morph of a freshly built tree onto the live one: only changed nodes are touched.
import "./core/zone.js";   // before anything makes a formatter: the zone this page shows
import "./core/lang.js";   // first: the interface language has to be set before anything is built
import { brandIcon, brandName } from "./core/brand.js";
import { dropFiles } from "./ui/dropfiles.js";
import { S, beforeWhole, can, heldStill, needsAccount, onOwnFail, setupDone, sorting, start, subscribe } from "./core/store.js";
import { agentsOf, fociOrder, loadFoci } from "./core/foci.js";
import { closingPosts, threadKinds } from "./core/model.js";
import { loadNeedsYou, needsN } from "./core/needs.js";
import { h, mount, delegate, selecting, copyText, tr } from "./core/dom.js";
import { button } from "./ui/kit.js";
import { go, parse, href } from "./core/router.js";
import { jump } from "./ui/message.js";
import { askAt } from "./ui/askcard.js";
import { topBar } from "./ui/shell.js";
import { lookA } from "./ui/looka.js";
import { laFramed, chatLeave, chatEscape } from "./views/comms.js";
import { mobileNav, setView } from "./ui/mobilenav.js";
import views, { APP_NAV, APP_NAV_A, RETIRED_A, SIMPLE_NAV } from "./views/index.js";
import { simpleOn } from "./core/simple.js";
import "./core/still.js";   // sets html[data-still] before the first paint of a view (Settings > This device > Still screen)
import "./core/grow.js";   // write boxes that grow with the text, on phones with iOS before 26.2
import { resume, setViews, watch } from "./deck/control.js";
import { offer as offerDeckTour } from "./deck/tour.js";
import { offerTour } from "./ui/tour.js";
import { initSwitcher } from "./ui/switcher.js";
import { watchVersion } from "./ui/newversion.js";
import { tellShell } from "./ui/rootword.js";
import { inkWait, writePage as inkPage } from "./ink/store.js";

const byId = new Map(views.map(v => [v.id, v]));
const top = document.getElementById("top"), main = document.getElementById("main");
const mnav = document.body.appendChild(Object.assign(document.createElement("div"), { id: "mnav" }));   // phone bottom bar (css/phone.css hides it on wider screens)
new ResizeObserver(() => document.documentElement.style.setProperty("--bar-h", top.offsetHeight + "px")).observe(top, { box: "border-box" });   // the whole box: its padding (a phone's clock strip) counts too; follows the bar down to 0 when a look hides it; phones wrap the bar and a tab's row adds to it; sticky headers and full-height pages follow
const scrolls = {};   // where each page was left
// What scrolls: in Chat's frame the page's pane, in the classic look the window.
const paneOf = () => main.querySelector(".cm-fpane"), scroller = () => paneOf() || document.scrollingElement;
// On Back and Forward the browser moves the window to the next page's place before hashchange, so the place you leave is read on popstate, which comes first.
let leftY = 0;
addEventListener("popstate", () => { leftY = scrollY; }, true);
// Settings opens short and grows when its data lands, so the place you left isn't there yet: for 3 s each draw that changed the page's height puts it back.
// Touching anything ends it, and so does a page that went to a place of its own (it moved while its height stayed).
let owed = null;
function payScroll() {
  if (!owed) return;
  const box = scroller(), tall = box.scrollHeight;
  if (performance.now() > owed.till || (tall === owed.tall && Math.abs(box.scrollTop - owed.got) > 1)) { owed = null; return; }
  if (tall === owed.tall) return;
  box.scrollTop = owed.y; owed.tall = tall; owed.got = box.scrollTop;
}
for (const e of ["wheel", "touchstart", "pointerdown", "keydown"]) addEventListener(e, () => { owed = null; }, { capture: true, passive: true });
// Where an empty address lands: the chat in the app, Now on the developer route.
const home = () => byId.get(S.app.app ? "comms" : "now");
let booted = false;   // true once S.app is in: home() depends on it, so a stale address waits for it before it is corrected
let cur = home(), arg = null, raf = 0, timer = 0, entered = false;
let framed = false;   // the page on screen is in Chat's frame (render): leaving it, or Escape, goes to Chat's own leave and escape too
const OWN = new Set(["comms", "page"]);   // pages with a frame of their own (Setup and Deck sit in the frame too: the person, 1130131928c5, no old bar on any page)   // entered: the first route() enters the page even when it is home, so a fresh load draws it before the data comes

const ctx = { update: () => schedule(true), get arg() { return arg; } };

function render(force) {
  brandIcon();
  mount(top, topBar({ views, current: cur.id, update: ctx.update, nav: simpleOn() ? SIMPLE_NAV : lookA() && S.app.app ? APP_NAV_A : APP_NAV }));

  setView(cur.id, arg);   // body[data-view]: css/phone.css hides the bars in a conversation or a file
  mount(mnav, mobileNav({ views, current: cur.id, update: ctx.update, nav: simpleOn() ? SIMPLE_NAV : lookA() && S.app.app ? APP_NAV_A : APP_NAV }));
  if (!force && selecting()) {   // hold still while text is being selected, but not for good: words left selected kept the whole page as it was until a reload (goal-to-board G10ee)
    const left = selAt + SEL_HOLD - performance.now();
    if (left > 0) { selT ||= setTimeout(() => { selT = 0; schedule(false); }, left); return; }
  }
  let page;
  try { page = cur.render(ctx); } catch (e) { console.error("view " + cur.id + " failed:", e); page = crashPage(cur, e); }
  // Look A: every page sits in Chat's frame, so the sidebar is the same on every page (the person, 11290352d7a2: "always keep the sidebar the same").
  framed = lookA() && S.app.app && !simpleOn() && !OWN.has(cur.id) && !page?.classList?.contains("cm");
  if (framed) page = laFramed(ctx, cur.id, page);
  mount(main, page);
  tellShell();   // framed by the word shell: where its box goes on this page (nothing otherwise)
  whereSoon(); payScroll();
  // On a phone the page head's row (.subnav) scrolls sideways: bring the page you are on into view once, when you arrive. Sideways only, so it never moves the page.
  const here = main.querySelector(".subnav a[aria-current=page]"), row = here && here.parentNode;
  if (row && (centred !== cur.id || row !== centredRow)) { centred = cur.id; centredRow = row; centreTab(here, row); }
  else if (!row) centred = centredRow = null;
}
// Every screen says where you are (WCAG 2.4.2, 2.4.6, 1.3.1): the tab's title names this screen, then its page, then the brand; a screen with no h1 of its own
// (a chart page, or a phone layout that hides the page head) gets a screen-reader-only one before main, so each screen has exactly one.
const line = e => (e && (e.innerText || e.textContent) || "").split("\n")[0].replace(/\s+/g, " ").trim();
const clip = s => (s.length > 60 ? s.slice(0, 59).trimEnd() + "…" : s);
const shown = e => (e.checkVisibility ? e.checkVisibility() : e.getClientRects().length > 0);   // checkVisibility reads styles only: getClientRects forced a layout on every draw (on Outputs, a big one: 2026-11-30)
// Skip to content (WCAG 2.4.1): the first Tab stop on every page. It doesn't use href="#main": that would be taken as a route.
main.tabIndex = -1;
const skip = h("a", { class: "skip-link", href: "#" }, "Skip to content");   // through h(), so the language setting reaches it
skip.addEventListener("click", e => { e.preventDefault(); main.focus(); });
document.body.prepend(skip);
const h1 = document.body.insertBefore(Object.assign(document.createElement("h1"), { id: "screen-h1", className: "vh" }), main);
function screenName() {
  const page = typeof cur.label === "function" ? cur.label() : cur.label;
  let inner = cur.title ? cur.title(arg) : null;
  if (inner == null) {
    const head = [...main.querySelectorAll("h1")].find(shown), sub = main.querySelector(".subnav a[aria-current=page]") || main.querySelector("nav a[aria-current=page] > span");   // a section menu (Settings) keeps its name in the link's first span, a status note after it
    inner = arg ? [line(head), line(sub)].find(x => x && x !== page) || decodeURIComponent(arg).split("/").pop() : line(sub);
  }
  return [clip(inner || ""), page].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ");
}
function where() {
  const name = screenName(), brand = brandName() || "Hive";
  document.title = `${name} · ${brand}` + (S.live ? ` · ${S.live.agents.length} running` : "");
  const own = [...main.querySelectorAll("h1")].some(shown);
  h1.hidden = own; const shownName = tr(name); if (!own && h1.textContent !== shownName) h1.textContent = shownName;
}
// After a pause in drawing, not on every draw: where() asks whether the page's own h1 is shown, which makes the browser work out
// the whole page's styles there and then. A big chat opening draws dozens of times, and those reads cost 4.5 s of an iPad-speed
// CPU (3 Dec). The tab's title and the hidden h1 now follow 150 ms after the drawing settles, at most 600 ms late.
let whereT = 0, whereAt = 0;
const whereSoon = () => { const t = performance.now(); if (!whereT) whereAt = t; clearTimeout(whereT); whereT = setTimeout(() => { whereT = 0; where(); }, t - whereAt > 450 ? 0 : 150); };
addEventListener("resize", () => where());   // a phone layout can hide or show the page's own head
const centreTab = (here, row) => { const a = here.getBoundingClientRect(), r = row.getBoundingClientRect(); let x = row.scrollLeft + a.left - r.left - (r.width - a.width) / 2;
  // Look A: start the row at a tab's edge, so it never opens on a cut word at the left ("ts Timeline Map History…"); a cut tab at the right reads as "more".
  if (lookA()) { const at = [...row.children].map((t, i) => i ? row.scrollLeft + t.getBoundingClientRect().left - r.left - 4 : 0), end = row.scrollLeft + a.right - r.left;
    const max = row.scrollWidth - row.clientWidth; x = Math.max(0, Math.min(x, max));   // past the row's end the browser clamps, and the clamp lands mid-tab
    const lo = at.filter(v => v <= x).pop(), hi = at.find(v => v >= x && v <= max); x = lo != null && end - lo <= row.clientWidth ? lo : hi != null ? hi : x; }
  row.scrollLeft = x; if (lookA()) tabEdge(row); };
// Look A: a row scrolled away from its start fades at the left too (css/look-a.css), so a cut word there reads as "more", like the right edge.
const tabEdge = row => { row.toggleAttribute("data-l", row.scrollLeft > 2); row.toggleAttribute("data-end", row.scrollLeft + row.clientWidth >= row.scrollWidth - 2); };
addEventListener("scroll", e => { const t = e.target; if (lookA() && t.classList && t.classList.contains("subnav")) tabEdge(t); }, { capture: true, passive: true });
// Turning a phone or narrowing the window makes the row scroll where it fitted before, so the page you are on is brought into view again. Width only: a phone's keyboard changes the height.
let tabW = innerWidth, tabT = 0;
addEventListener("resize", () => { if (innerWidth === tabW) return; tabW = innerWidth; clearTimeout(tabT); tabT = setTimeout(() => { const here = main.querySelector(".subnav a[aria-current=page]"); if (here) centreTab(here, here.parentNode); }, 120); });
let centred = null, centredRow = null;   // the page whose row was last brought into view, and that row: a page that draws its head again (Progress, Flow once their data lands) gets a new row at scrollLeft 0, so it is centred again (R7b)
// A view that throws shows this instead of leaving the page before it on screen.
function crashPage(v, e) {
  const detail = `${v.id}: ${e && e.stack || e}`;
  return h("div", { class: "view-crash", role: "alert", "data-key": "crash-" + v.id },
    h("h2", null, "This page hit a problem"),
    h("p", null, "The rest of the app still works. Reloading usually clears it."),
    h("div", { class: "row" }, button("Reload", () => location.reload()), button("Copy details", (ev, b) => { copyText(detail).then(() => { b.textContent = tr("Copied"); }, () => { b.textContent = tr("Couldn't copy"); }); }, { kind: "quiet" })));
}
// While the person types, a redraw from a poll waits until they pause (TYPE_HOLD), at most TYPE_MAX: a keystroke that landed inside a whole-page
// redraw waited for it, and typing in a prompt box lagged (the person, 11231146bc6e). Their own actions (ctx.update) still draw at once.
// TYPE_MAX was 3 s: steady typing (a key every 180 ms) then got a forced 200-400 ms redraw under the fingers every 3 s. 10 s keeps the page at most that stale.
const TYPE_HOLD = 600, TYPE_MAX = 10000;
let typedAt = 0, heldSince = 0, heldT = 0, penT = 0;
// SEL_HOLD: how long the page stays still after the selection last moved. A draw after that keeps words selected in a message that didn't change (mount).
const SEL_HOLD = 20000;
let selAt = 0, selT = 0;
document.addEventListener("selectionchange", () => { selAt = performance.now(); if (selT && !selecting()) { clearTimeout(selT); selT = 0; schedule(false); } });
// Safari ends the composition before the Enter that picked the word (Japanese, Chinese, Korean): that Enter says isComposing false and only its
// keyCode, 229, tells it from a real one. Every box that sends or adds on Enter asks isComposing, so it is set right here, ahead of them all.
addEventListener("keydown", e => { if (e.key === "Enter" && e.keyCode === 229 && !e.isComposing) Object.defineProperty(e, "isComposing", { value: true }); }, true);
addEventListener("keydown", e => { if (e.target && e.target.closest && e.target.closest("textarea, input, [contenteditable]")) typedAt = performance.now(); }, { capture: true, passive: true });
let penForce = false, stillForce = null;
function schedule(force) {
  if (stillForce !== null) { stillForce ||= force; return; }   // one redraw waits for the feedback screen to close, however many were asked for
  if (heldStill(() => { const f = stillForce; stillForce = null; schedule(f); })) { stillForce = !!force; return; }
  // Under the whiteboard the app is not shown: even a forced redraw (a Send refreshes the box and the chat) waits until it closes.
  // A Send from the board redrew the hidden chat, 173 changes, and froze the pen for 2.2 s (the person's live log, 22:46:29).
  if (inkPage()) { penForce ||= force; if (!penT) penT = setTimeout(() => { penT = 0; const f = penForce; penForce = false; schedule(f); }, 1000); return; }
  if (penForce) { force = true; penForce = false; }
  if (!force) {
    const pen = inkWait();   // nor while the pen writes: a redraw under it stalled the stroke (the person, 112720500c2d)
    if (pen > 0) { if (!penT) penT = setTimeout(() => { penT = 0; schedule(false); }, pen); return; }
    const t = performance.now(), wait = typedAt + TYPE_HOLD - t;
    if (wait > 0 && (!heldSince || t - heldSince < TYPE_MAX)) { heldSince ||= t; if (!heldT) heldT = setTimeout(() => { heldT = 0; schedule(false); }, wait); return; }
  }
  heldSince = 0;
  if (raf) { raf.force ||= force; return; } raf = { force }; queueMicrotask(() => { const f = raf.force; raf = 0; render(f); });
}

function route() {
  if (parse().id === "needs") { location.replace("#yours/waits"); return; }   // the old Needs you page: one waiting list now (views/yours.js)
  if (parse().id === "plans") { location.replace("#knowledge/projects"); return; }   // the old Plans page lives in Knowledge now
  const r = parse();
  if (lookA() && S.app.app && RETIRED_A[r.id]) { location.replace(href("now", RETIRED_A[r.id])); return; }   // the new look shows these on the Hive page's tabs
  if (booted && r.id && !byId.get(r.id)) { location.replace("#" + home().id); return; }   // a stale or mistyped address lands on the first page and says so in the address bar, so Back and reload agree with what is on screen
  const next = (r.id && byId.get(r.id)) || home();
  if (r.post) { history.replaceState(history.state, "", href(r.id, r.arg)); askAt(r.arg, r.post); jump(r.post, r.arg); }   // a link to one message: the address is the conversation's from here on, and Chat goes to the message once it holds it
  if (!entered || next !== cur || r.arg !== arg) {
    entered = true;
    // The pane stays on screen from one page to the next, so its scroll stayed too: History left at 600 opened Usage at 600 (12251258374e).
    // Up first, so a page that goes to a place of its own while it draws is told apart below, and is left there.
    const left = paneOf(); owed = null; scrolls[cur.id + (arg || "")] = left ? left.scrollTop : leftY; if (left && left.scrollTop) left.scrollTop = 0;
    if (cur.leave) cur.leave();
    if (framed) chatLeave();
    clearInterval(timer);
    cur = next; arg = r.arg;
    if (cur.enter) cur.enter(ctx);
    if (cur.poll) { cur.poll.run(ctx); timer = setInterval(() => { if (!document.hidden) cur.poll.run(ctx); }, cur.poll.every); }
    render(true);
    const y = scrolls[cur.id + (arg || "")] || 0, pane = paneOf();
    scrollTo(0, pane ? 0 : y); if (y && !(pane && pane.scrollTop)) { owed = { y, till: performance.now() + 3000 }; payScroll(); }
  }
}

import { initAlias } from "./core/alias.js"; initAlias();
import { initEaster } from "./core/easter.js"; initEaster();
import { phoneInit } from "./ui/phone.js"; phoneInit();
import { agentHoverInit } from "./ui/agentHover.js"; agentHoverInit();
import { popupKeys } from "./ui/popup.js"; popupKeys();
import { backCloses } from "./ui/backclose.js"; backCloses();
delegate(document); dropFiles(document);
setViews(views, id => (lookA() && S.app.app ? RETIRED_A[id] : null)); initSwitcher(views); watch(() => schedule(false)); offerDeckTour(); resume();
// The classic scrollbar's width on this browser and zoom, for the top bar on pages with no window scrollbar (base.css).
const measureBar = () => { const d = document.createElement("div"); d.style.cssText = "position:absolute;top:-200px;width:100px;height:100px;overflow:scroll;visibility:hidden"; document.body.append(d); document.documentElement.style.setProperty("--sbw", d.offsetWidth - d.clientWidth + "px"); d.remove(); };
measureBar(); addEventListener("resize", measureBar);
addEventListener("hashchange", route);
// Chrome sends no hashchange when a Back changes ?panel= as well as the #page (Back from a file that has no entry of its own): the address said
// Knowledge and the chat stayed on screen (12241450c1ef). So after each popstate, a page that isn't the address's gets the event Chrome left out.
addEventListener("popstate", () => setTimeout(() => {
  const r = parse();
  if (booted && (((r.id && byId.get(r.id)) || home()) !== cur || r.arg !== arg)) dispatchEvent(new HashChangeEvent("hashchange"));
}));
addEventListener("keydown", e => { if (e.key !== "Escape") return; if (cur.escape) cur.escape(ctx); if (framed) chatEscape(); });
const markRoute = () => document.documentElement.toggleAttribute("data-dev", !S.app.app);   // the developer route keeps its dense log (components.css)
markRoute();
watchVersion();
let hiveAway = false;
// A page's own read failed while the Hive still answers (core/store.js onOwnFail): run the page again in 4 s, then every 8 s (or its own timer, if sooner) while they keep failing, so its "couldn't refresh" note and stale lines go within about 10 s of the read recovering. A failed local read every 8 s costs little. Quiet for a minute starts the wait over.
let soon = 0, soonWait = 0, lastOwnFail = 0;
onOwnFail(() => {
  const t = Date.now();
  if (t - lastOwnFail > 60e3) soonWait = 0;
  lastOwnFail = t;
  if (soon || hiveAway) return;
  soonWait = Math.min(soonWait ? soonWait * 2 : 4e3, 8e3, cur.poll?.every || 8e3);
  const page = cur;
  soon = setTimeout(() => { soon = 0; if (hiveAway || cur !== page || document.hidden) return; if (cur.poll) cur.poll.run(ctx); if (cur.back) cur.back(ctx); }, soonWait);
});
// What the first draw with every older message in would work out in one go, a step at a time before it (core/store.js beforeWhole). Each is kept where it is made.
beforeWhole(function* () {
  if (cur.id === "comms") {
    for (const d of [...S.threads.values()]) { threadKinds(d); yield; }
    closingPosts(); yield;
    for (const f of fociOrder()) { agentsOf(f.id); yield; }
  }
  needsN();
});
// The start page waits for the whole history with its lists from the last visit. While that is put in order, a poll's draw changes nothing there and holds it up (five draws, 0.8 s, on a slow phone).
let pollT = 0;
const pollLater = w => w && (w.live || w.usage) && !w.failed && !w.offline && !w.dock && sorting && !hiveAway && cur.id === "comms" && !arg;
const afterPoll = w => { if (!pollLater(w)) return schedule(!!w?.dock); pollT ||= setTimeout(() => { pollT = 0; afterPoll(w); }, 400); };
subscribe(w => {
  markRoute(); if (!pollLater(w)) { clearTimeout(pollT); pollT = 0; } afterPoll(w);   // the panel over the box: always the person's own press, so it doesn't wait for the pause in typing (Enter in Other)
  if (w?.failed) hiveAway = true;
  else if (w?.live && hiveAway) { hiveAway = false; if (S.foci !== undefined) loadFoci(true); if (S.needsYou !== undefined) loadNeedsYou(true); if (cur.poll) cur.poll.run(ctx); if (cur.back) cur.back(ctx); }   // the Hive came back: the shared reads and the open page read now, or Needs you would say "couldn't refresh" for up to five more minutes; a page with no poll that reads on enter names its read as back
});
import { reportLoad } from "./core/loadtime.js";
// One address (k2966, thread 11241507a6b2): opened on its own at its public name, the dashboard moves into the word shell, which frames it
// with the box that signs, on the same page. The shell is the word_shell entry from config on this page's own site (same last two name
// labels, another host, no port); none, no move. ?stay keeps it here for this tab: the way back when the shell is down. The shell opens the
// page after its own # in the frame, so the hash goes along as is.
const FORWARD = false;   // off again 11-25 04:40 UTC: the person found the shell broken (1124233388ed); the dashboard stays the page
function shellHome() {
  const site = h => h.split(".").slice(-2).join(".");
  for (const o of [].concat(S.app.word_shell || [])) {   // sent only to a page that can post as the person: the shell frames no other
    try { const u = new URL(o); if (u.protocol === "https:" && !u.port && u.hostname !== location.hostname && site(u.hostname) === site(location.hostname)) return u.origin; } catch (e) {}
  }
  return "";
}
function toShell() {
  if (!FORWARD || window.top !== window || location.protocol !== "https:" || location.port) return false;
  try {
    if (new URLSearchParams(location.search).has("stay")) sessionStorage.setItem("stayHere", "1");
    if (sessionStorage.getItem("stayHere")) return false;
  } catch (e) { return false; }
  const home = shellHome();
  if (!home) return false;
  location.replace(home + "/" + location.hash);
  return true;
}
start().then(() => {
  if (toShell()) return;
  booted = true; reportLoad();
  markRoute();
  offerTour();
  const lapsed = S.app.setup?.has_posts && S.app.settings?.setup_done !== false;   // a Hive already in use whose login has expired isn't a first run: it lands on the chat, with the band saying what to do
  if (S.app.app && !location.hash && !setupDone() && !lapsed && can("post")) return go(simpleOn() && S.app.settings?.setup_done !== false && !needsAccount() ? "comms" : "start");   // first run lands on setup; simple mode's first page is the chat, with its ideas
  route(); render(true);
  import("./ui/preview.js").then(m => m.fromAddress());
  if (/[?&]wb=/.test(location.search) || window.webkit?.messageHandlers?.hiveBoard) import("./ink/sheet.js").then(m => m.hiveBoard()).catch(e => console.warn("hive board", e));   // the iPad app (ink/sheet.js hiveBoard)   // ?panel=: the side panel the address names opens again (a reload, a shared link)
});
route();
