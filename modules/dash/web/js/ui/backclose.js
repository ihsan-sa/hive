// The browser's Back closes what is open on top of the page (a menu, a window, the Write page, the reply pane, the agent panel) and stays on the page,
// as Back does on a phone. Every one at once, without each menu knowing: when something opens, a history entry for the same address is
// added; Back takes it away (no hashchange, so the page doesn't route) and the open thing is closed the way a person would close it.
// Closed some other way (a pick, Escape, a press outside), the extra entry is taken back off, so the next Back still goes to the page before.
// A page change under an open menu closes it too: a menu or pane from the page you left is never left over the next one.
// Checked by test/drive_app_back.mjs (part=3).
import { S } from "../core/store.js";
const OVER = "[aria-haspopup]:not([aria-haspopup=false])[aria-expanded=true], dialog[open], .scrim, aside.qa, aside.panel, .ink-focus, .st-view, html[data-drawer] .la-pinb", FIND = ".cm-find[data-finding]", OPEN = `${OVER}, ${FIND}`;   // .la-pinb: the phone's menu (looka.js), shut by its Escape; .cm-find: the chat's search box, opened by its button; .ink-focus: the Write page, shut by its Escape; .st-view: the study call (study.js), shut by its h2back event
const shown = sel => [...document.querySelectorAll(sel)].some(e => e.getClientRects().length), isOpen = () => shown(OPEN);
const MARK = "h2back";
let pushed = false, queued = false, closing = false;
// taking: the Back that takes the extra entry off is on its way (history.back() lands later). A page change before it lands (a link, or a test's
// next address, under load) would be undone by it: over keeps that address, and the Back's landing goes there again (drive_subagents, 2026-11-22).
let taking = null;
// The Back that takes the side panel's entry off is on its way (panelBack below). A thing opened from the panel as it closes (an agent's page from a
// phone's sheet) gets its entry only once that Back has landed: added sooner, the Back took it, and the page just opened was shut as if by the person.
let sheetBack = 0;
const sheetLanded = () => { sheetBack = 0; if (!queued) { queued = true; requestAnimationFrame(check); } };
// Called on each popstate and hashchange while the Back is on its way. Another address is the page moving on (it comes as a popstate or a
// hashchange, in either order); the address the Back left from is the Back landing, which then goes on to where the page moved, if it did.
function landed() {
  if (Date.now() - taking.t > 10e3) { taking = null; runAfter(); return false; }   // a Back the browser dropped must not catch a later one of the person's
  if (location.href !== taking.from) { taking.over = location.href; return false; }
  const over = taking.over; taking = null;
  // what afterClose held for this Back runs once the page is where it goes: after the address put back below has routed, or now
  if (over) { const t = setTimeout(go, 400); function go() { clearTimeout(t); removeEventListener("hashchange", go); runAfter(); } addEventListener("hashchange", go); location.replace(over); return true; }
  runAfter();
  return false;
}

// The way a person closes it, in order: a window's own close, Escape, a press outside, the menu's button again. Views redraw on a later
// frame, so each way gets a moment to work before the next is tried (clicking the button of a menu already closing would open it again).
// A screen that takes Back as its own (the study call: one layer per Back, then End) gets an h2back event first, and the other ways are not
// tried: Escape would close a second layer in the same Back. Its default prevented says it took it.
const STEPS = [
  () => { const v = [...document.querySelectorAll(".st-view")].filter(e => e.getClientRects().length).pop(); return !!v && !v.dispatchEvent(new Event("h2back", { cancelable: true })); },
  () => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); },
  () => ((!shown(OVER) && document.querySelector(FIND)) || document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),   // the search box gets its own: with words in it, no other Escape shuts it
  () => [...document.querySelectorAll(".scrim")].filter(e => e.getClientRects().length).pop()?.click(),
  () => [...document.querySelectorAll("[aria-haspopup]:not([aria-haspopup=false])[aria-expanded=true]")].filter(e => e.getClientRects().length).pop()?.click(),
];
let after = [];
const runAfter = () => { const fs = after; after = []; for (const f of fs) f(); };
function shut(i = 0) {
  closing = i < STEPS.length && isOpen();   // no new entry for a menu that is on its way out
  if (!closing) { if (isOpen() && !queued) { queued = true; requestAnimationFrame(check); } if (!taking) runAfter(); return; }   // still open (a layer of the study call closed): its entry again, so the next Back reaches it
  if (STEPS[i]() === true) i = STEPS.length - 1;
  setTimeout(() => shut(i + 1), 60);
}
/** Runs f once what a page change closes is closed and the Back that takes a menu's entry off (taking) has landed: a thing f opens for
 * the new page then stays open (composer.js newBoard opens a Write page on the chat it has just gone to; opened sooner, the next step's
 * Escape, or the landing's address put back, shut it). Call it from a hashchange listener. A Back the browser dropped holds it 1.5 s at most. */
export function afterClose(f) {
  if (!closing && !taking) return f();
  after.push(f);
  setTimeout(() => { if (after.includes(f) && !closing) runAfter(); }, 1500);
}

function check() {
  queued = false;
  const open = isOpen();
  if (open && !pushed && !closing && Date.now() < sheetBack) return;   // sheetLanded checks again
  if (open && !pushed && !closing) { history.pushState({ [MARK]: 1 }, "", location.href); pushed = true; }
  else if (!open && pushed) { pushed = false; if (history.state && history.state[MARK]) { taking = { from: location.href, over: null, t: Date.now() }; history.back(); } }
}

// The side panel (aside.pv, preview.js) is not one of OPEN: it stays open across page changes by design (preview.js's hashchange), and what
// it shows is in the address (?panel=). So Back closes it its own way. When it opens and names itself in the address, the entry it opened
// on is split in two: the page's address without ?panel= under, the one with it on top. Back to the one under closes the panel and stays on
// the page; closed by hand, the top entry is taken back off, so the next Back goes to the page before. A page change while it's open keeps
// it (the new page's address names it too), so Back walks the pages first and then closes it (ui-redesign R-1211-f, design pass finding 1).
// A guest's panel and a Python box write no address, so they get no entry; a waiting item's conversation gets one (below). Checked by test/drive_panel_back.mjs.
const PV = "h2pv";
const pvParam = () => { try { return new URL(location.href).searchParams.get("panel"); } catch (e) { return null; } };
function panelBack() {
  let open = false, byBack = false;
  // undo: the Back that takes the panel's entry off after a close by hand is on its way. A page change before it lands (a click or a script
  // setting the address right after the close) would be undone by it, as with taking above: over keeps that address and the landing goes
  // there again. The landing is the page under (Back ran first) or the panel's own entry (Back ran after the new entry); the latter must
  // not open the panel again (drive_preview's phone check, 2026-12-10).
  let undo = null;
  const undoLanded = () => {
    if (Date.now() - undo.t > 10e3) { undo = null; return false; }
    const here = location.href;
    if (here !== undo.top && here !== undo.under) { undo.over = here; return false; }
    const over = undo.over; undo = null; sheetLanded();
    if (over && over !== here) location.replace(over);
    return true;
  };
  // detail, param: what the open panel shows and its ?panel= value, for split() after a landing that lost it (below).
  // named: whether the address named what the panel showed last. The Files list that opens by itself has no address and no entry; a file opened
  // over it gets one, or Back would leave the page with the file (12241450c1ef).
  let detail = null, param = null, named = false;
  const split = () => {
    if (!open || (history.state && history.state[PV])) return;
    const top = location.href;
    // A waiting item's conversation (look A's Reply and Comment, quick.js openConv) has no address, but it is what the classic look's reply
    // pane was, and Back closed that: its entry is the same address again, and the Back to the one under closes it as for a file. So does This chat,
    // opened by hand over the messages (data-hand).
    if (!pvParam()) { if ((/^chat:/.test(detail || "") || document.querySelector("aside.pv[data-hand]")) && !(S.app && S.app.guest)) history.pushState({ [PV]: 1 }, "", top); return; }
    const u = new URL(top); u.searchParams.delete("panel");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    history.pushState({ [PV]: 1 }, "", top);
  };
  addEventListener("hashchange", () => { if (undo && location.href !== undo.top && location.href !== undo.under) undo.over = location.href; });
  addEventListener("previewchange", e => {
    const now = document.body.hasAttribute("data-pv"), was = open; open = now;
    if (now) { detail = e.detail; if (pvParam()) param = pvParam(); }
    if (now) queueMicrotask(() => { const had = was && named; named = !!pvParam(); if (!was || (named && !had)) split(); });   // after preview.js has written ?panel= (mark, then addr)
    else if (!now && was) {
      if (byBack) { byBack = false; return; }
      if (history.state && history.state[PV]) {   // closed by hand: lands on the page without ?panel=, which closes nothing
        const u = new URL(location.href); u.searchParams.delete("panel");
        undo = { top: location.href, under: u.href, over: null, t: Date.now() };
        sheetBack = Date.now() + 1500; setTimeout(() => { if (sheetBack && Date.now() >= sheetBack) sheetLanded(); }, 1550);   // a Back the browser dropped holds it no longer
        history.back();
      }
    }
  });
  addEventListener("popstate", e => {
    if (undo && undoLanded()) return;
    // A menu's Back is not the panel's: the one that takes a menu's entry off after a pick (taking, above), which can land after the panel
    // that pick opened (the + menu's Your tools: under load 1 in 15 closed it, design pass R-1211-n, finding 1), and the person's Back with a
    // menu open over a panel that has no entry of its own (the Files list that opens by itself: drive_app_back part 3, "Rich test", closed it
    // with the menu). The panel stays; its address is put back and its entry split again.
    if (open && (taking || (pushed && isOpen())) && !(e.state && e.state[PV])) {
      setTimeout(() => {
        if (!open || (history.state && history.state[PV])) return;
        if (!pvParam() && param) { const u = new URL(location.href); u.searchParams.set("panel", param); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
        split();
      });
      return;
    }
    if (open && !pvParam() && !(e.state && (e.state[PV] || e.state.h2at))) {   // h2at: back at the link of a jump in the chat (views/comms.js), which is no Back out of the panel
      byBack = true;
      import("./preview.js").then(m => { m.closePreview(); if (document.body.hasAttribute("data-pv")) byBack = false; });   // unsaved text it asked about and kept
    } else if (!open && pvParam() && e.state && e.state[PV]) import("./preview.js").then(m => m.fromAddress());   // Forward, or Back onto a page whose panel a later page closed: the address and the screen agree
  });
}

export function backCloses() {
  panelBack();
  // Only a mutation that can open or close something wakes the check: the 1.5 s redraw's churn forced a whole-page layout on most frames
  // (measured under a big whiteboard).
  const relevant = m => m.type === "childList"
    ? [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && (n.matches?.(OPEN) || n.querySelector?.(OPEN)))
    : m.attributeName !== "class" || !!m.target.matches?.("[aria-haspopup],dialog,.scrim,aside.qa,aside.panel,.ink-focus,.st-view");
  new MutationObserver(ms => { if (!queued && ms.some(relevant)) { queued = true; requestAnimationFrame(check); } })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-expanded", "open", "class", "data-finding"] });
  addEventListener("popstate", e => {
    const own = taking && Date.now() - taking.t <= 10e3;
    if (taking && landed()) return;
    // Our own Back, for a thing closed a moment ago, landed under one opened since (feedback closed and opened again at once): it took that one's entry, and nobody pressed Back. The entry again, not a close.
    if (own && !taking && pushed && !(e.state && e.state[MARK])) { pushed = false; if (isOpen() && !queued) { queued = true; requestAnimationFrame(check); } return; }
    if (pushed && !(e.state && e.state[MARK])) { pushed = false; if (isOpen()) shut(); return; }
    // Landed on an extra entry whose menu went away with a page change: nothing to close here, so this Back goes on to the page before.
    if (e.state && e.state[MARK] && !isOpen()) history.back();
  });
  addEventListener("hashchange", () => { if (taking && landed()) return; if (pushed && isOpen()) { pushed = false; shut(); } });
}
