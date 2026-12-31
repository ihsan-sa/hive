// Look A (dash rethink, thread 11281131e5a7; the person's pick 11281235e8ef: "3A with the floating thing like 3D").
// A lighter shell for Chat: no top bar, one floating sidebar that carries what the bar did, a floating header and composer.
// Everything for it is here and in css/look-a.css, behind html[data-look=a], so it can be kept, changed or pulled out in one place:
//   on:  ?look=a once (it stays in this browser), or localStorage hive.look = "a", or for every browser "look": "a" in ~/core/config.json
//   off: ?look=off (it stays too: "off" stored wins over the Hive's default)
// The reel pins hive.look = "off" in storage (reel/render.mjs): once look A is the default, "off" stored must still mean the classic look.
// views/comms.js asks lookA() in two places (the sidebar's top and its foot); css/look-a.css does the rest.
import { h } from "../core/dom.js";
import { S, can, post, loadApp } from "../core/store.js";
import { needsKinds, needsKnown } from "../core/needs.js";
import { href } from "../core/router.js";
import { icon, statusDot } from "./kit.js";
import { brandMark } from "../core/brand.js";
import { hiveStopped, usageLeft, usageRing, usageUnread, modeBadge } from "./shell.js";
import { liveHelpers } from "../core/model.js";
import { simpleOn } from "../core/simple.js";
import { HELP, startTour } from "./tour.js";
import { openShortcuts } from "./switcher.js";
import { canFeedback, openFeedback, FEEDBACK_KEY } from "./feedback.js";
import { MN, onMail } from "../core/mailnew.js";
import { loadTiers, allPaused, pauseAll, resumeAll, PAUSE_SAYS } from "./worktiers.js";
import { startCall, phoneReady, inCall } from "./phone.js";
import { newChatIn } from "./composer.js";   // circular, used only on a press

const KEY = "hive.look";
// Look A's sub-looks (the person, 112814589459: "you can make several sub looks live and i can test them"); css/look-a-sub.css.
// ?sub=compact once, or Settings › This device › Look. Kept in this browser.
const SUB = "hive.look.sub";
export const SUBS = [["", "Standard", "As designed"], ["compact", "Compact", "More rows on a screen"], ["mono", "Mono", "Figures and times in a fixed-width font"],
  ["flat", "Flat", "No shadows or animation; lines mark the edges"]];
export const getSub = () => (typeof document !== "undefined" && document.documentElement.dataset.sub) || "";
export function setSub(v) {
  if (!SUBS.some(x => x[0] === v)) v = "";
  if (v) document.documentElement.dataset.sub = v; else delete document.documentElement.dataset.sub;
  try { if (v) localStorage.setItem(SUB, v); else localStorage.removeItem(SUB); } catch (e) { /* this page only */ }
}
(() => {
  if (typeof document === "undefined") return;
  let v = null;
  try { v = new URLSearchParams(location.search).get("look"); } catch (e) { /* no address */ }
  try { if (v === "a" || v === "off") localStorage.setItem(KEY, v); if (v == null) v = localStorage.getItem(KEY); } catch (e) { /* this page only */ }
  if (v == null) v = document.documentElement.dataset.lookDefault || null;   // this Hive's default: config.json "look": "a" (dash.py index_html)
  if (v === "a") document.documentElement.dataset.look = "a";
  let sub = null;
  try { sub = new URLSearchParams(location.search).get("sub"); } catch (e) { /* no address */ }
  if (sub != null) setSub(sub); else try { sub = localStorage.getItem(SUB); if (SUBS.some(x => x[0] === sub)) document.documentElement.dataset.sub = sub; } catch (e) { /* this page only */ }
})();
export const lookA = () => typeof document !== "undefined" && document.documentElement.dataset.look === "a";

// The sidebar is hidden by default and slides out when the pointer reaches the left edge (the person, 11281238a472);
// its button keeps it open. Kept in this browser.
const PIN = "hive.look.pin";
let pinned = (() => { try { return localStorage.getItem(PIN) === "1"; } catch (e) { return false; } })();
export const laPinned = () => pinned && !laPhone();
export function laPin() { pinned = !pinned; try { localStorage.setItem(PIN, pinned ? "1" : "0"); } catch (e) { /* this page only */ } }

// The phone (designs p01e, p01f): no bottom bar. The sidebar is a drawer from the left, opened by the ≡ at the top left (.la-peekb) and
// closed by its own button, the dim behind it (.la-edge), Esc, or going to another page. css/look-a.css draws it from html[data-drawer].
const PHONE = typeof matchMedia === "function" ? matchMedia("(max-width:700px)") : null;
export const laPhone = () => !!PHONE && PHONE.matches;
export const laDrawerOpen = () => typeof document !== "undefined" && document.documentElement.hasAttribute("data-drawer");
export function laDrawer(open) {
  const d = document.documentElement;
  if (open === laDrawerOpen()) return;
  if (open) d.setAttribute("data-drawer", ""); else d.removeAttribute("data-drawer");
  upd && upd();
  setTimeout(() => document.querySelector(open ? ".cm-side .la-pinb" : ".la-peekb")?.focus({ preventScroll: true }), 60);   // after the redraw upd asks for
}
if (PHONE) PHONE.addEventListener("change", () => { if (!PHONE.matches && laDrawerOpen()) document.documentElement.removeAttribute("data-drawer"); upd && upd(); });
if (typeof window !== "undefined") addEventListener("hashchange", () => { if (laDrawerOpen()) laDrawer(false); });
if (typeof document !== "undefined") addEventListener("keydown", e => { if (e.key === "Escape" && laDrawerOpen() && !M.open && !e.defaultPrevented) { e.preventDefault(); laDrawer(false); } });

// The list's filters (For you, Updates, the views, the scope) fold behind one quiet "View" line: most visits never need them.
const V = { open: false };
// right: what sits at the end of that line (comms.js: fold every section, All / Recent).
export function laView(ctx, body, right = null) {
  return [h("div", { class: "la-viewl", "data-key": "la-viewl" },
      h("button", { type: "button", class: "la-viewb", "aria-expanded": String(V.open), onclick: () => { V.open = !V.open; ctx.update(); } },
        h("span", null, "View"), icon(V.open ? "chevron-up" : "chevron-down")), right),
    V.open ? body() : null];
}

const M = { open: false };   // the foot's menu is open
let upd = null;
onMail(() => upd && upd());   // new mail shows on the menu button and beside Modules
const mailN = () => can("files") ? MN.n : 0;
if (typeof document !== "undefined") document.addEventListener("pointerdown", e => {
  if (!M.open || e.target.closest?.(".la-menu, .la-moreb")) return;
  M.open = false; upd && upd();
}, true);
if (typeof window !== "undefined") addEventListener("hashchange", () => { if (M.open) { M.open = false; upd && upd(); } });   // a menu doesn't follow you to the next page
addEventListener("keydown", e => { if (e.key !== "Escape" || !M.open || e.defaultPrevented) return;
  M.open = false; upd && upd(); requestAnimationFrame(() => document.querySelector(".la-moreb")?.focus({ preventScroll: true })); });

/** New chat pressed on a project's page goes in that project; from any other page, in none (the composer shows which, and can change it). */
const newHere = () => { const at = location.hash, m = /^#focus\/([^/?]+)/.exec(at); if (at !== href("comms", "~new")) newChatIn(m && m[1] !== "misc" ? decodeURIComponent(m[1]) : ""); };
/** Slide a sidebar that is only out because the pointer is on it back in, so it isn't over the message box you pressed New chat for (everyday E522).
 *  Held away until the pointer next moves: the browser counts it as still on the sidebar till then, and would bring it straight back out. */
let tucked = 0;
function tuck() {
  const d = document.documentElement, off = () => { d.removeAttribute("data-la-tuck"); for (const t of ["pointermove", "pointerdown"]) removeEventListener(t, off, true); };
  d.setAttribute("data-la-tuck", ""); clearTimeout(tucked);
  tucked = setTimeout(() => { for (const t of ["pointermove", "pointerdown"]) addEventListener(t, off, true); }, 300);
}
/** A press on something that lay over the list's own button (the whiteboard's Done) leaves the pointer resting on that button, and the list
 *  would slide out over the page. Held in until the pointer has left that corner, or the button itself is clicked. */
const inCorner = e => e.clientX < 64 && e.clientY < 64;   // .la-peekb with room round it (css/look-a.css)
if (typeof window !== "undefined") addEventListener("click", e => {
  if (!e.detail || !inCorner(e) || !lookA() || laPhone() || !e.target.closest || e.target.closest(".cm")) return;   // detail 0: a key or a script, not a pointer. In .cm: the page itself, nothing lay over it
  const d = document.documentElement, on = ["pointermove", "pointerdown", "keydown", "click"];
  const off = m => {   // not on the button's pointerdown: the list would slide in under the pointer and take the click
    if (m.type === "keydown" ? m.key !== "Tab" : m.type === "click" ? !m.target.closest?.(".la-peekb") : inCorner(m)) return;
    d.removeAttribute("data-la-tuck"); for (const t of on) removeEventListener(t, off, true); };
  d.setAttribute("data-la-tuck", ""); for (const t of on) addEventListener(t, off, true);
}, true);

/** The sidebar's top: its toggle and the wordmark, New chat, and the one line on what waits on the person. */
export function sideTop(ctx, sideBtn) {
  upd = ctx.update;
  const k = can("post") && needsKnown() ? needsKinds() : { blocked: 0, thoughts: 0 }, at = location.hash || "#comms";
  return h("div", { class: "la-top", "data-key": "la-top" },
    h("div", { class: "la-brand" }, sideBtn, h("a", { class: "la-word", href: href("comms"), title: "Home" }, brandMark())),
    // the phone has no path above a chat, and nobody guessed that the wordmark goes home (everyday E525)
    laPhone() ? h("a", { class: "la-row", href: href("comms"), "data-key": "t-home", onclick: () => laDrawer(false), "aria-current": at === "#comms" || at === "#" ? "page" : null }, icon("home"), h("span", null, "Home")) : null,
    can("post") ? h("a", { class: "la-row la-new", href: href("comms", "~new"), "aria-current": at === href("comms", "~new") ? "page" : null, onclick: () => { newHere(); tuck(); } }, icon("new"), h("span", null, "New chat")) : null,
    // The places the person keeps things, each saying in its hover what is in it (the person, 11281451c2d4: "What's documents? vs knowledge?
    // Maybe some of these should appear under new chat above waiting on you?"): what you write, what the Hive keeps, what agents made.
    TOP.map(([id, label, ic, tip, show]) => !show || show() ? h("a", { class: "la-row", href: href(id), title: typeof tip === "function" ? tip() : tip, "data-key": "t-" + id,
      "aria-current": at.split("/")[0] === href(id) || UNDER[at.slice(1).split("/")[0]] === id ? "page" : null }, icon(ic), h("span", null, label)) : null),
    // Blocked apart from "would like your thoughts" (the person, 112814511023): the first stops work until they act, the second lets it go on.
    k.blocked ? h("a", { class: "la-row la-wait", href: href("yours", "waits"), "data-key": "w-b", "aria-current": at.startsWith("#yours/waits") ? "page" : null, title: "Work that can't go on until you act" },
      icon("inbox"), h("span", null, "Blocked on you"), h("b", { class: "la-n" }, String(k.blocked))) : null,
    k.thoughts ? h("a", { class: "la-row la-wait", href: href("yours", "thoughts"), "data-key": "w-t", "data-kind": "thoughts", "aria-current": at.startsWith("#yours/thoughts") ? "page" : null, title: "Agents would like your view; the work goes on meanwhile" },
      icon("chat"), h("span", null, "Your thoughts wanted"), h("b", { class: "la-n" }, String(k.thoughts))) : null);
}

/** The sidebar's foot: how many are working with Pause, then the one door to Settings and every other page, and to Help. */
export function sideFoot(ctx) {
  const open = M.open;
  upd = ctx.update;
  // Helpers go under the agents, never added to them: beside them the sidebar cuts both (the person, 12142116b002).
  const hn = liveHelpers().filter(r => r.agent).length;
  const n = S.running.size, stop = hiveStopped(), mayTier = can("tier");
  if (mayTier) loadTiers(ctx.update);
  // Pause here is the work-tier pause for everything (core 5d2fd63): agents at work are asked to stop, not left to finish (k3345).
  const held = mayTier && !stop && allPaused();
  // Simple view never talks of agents (a1ffc, 120109303a8d): the pill says what the classic simple bar says, "Working on it", or is left out.
  const simple = simpleOn();
  const pill = !S.live ? null : held ? h("div", { class: "la-pill", "data-tone": "bad", "data-key": "la-paused" }, statusDot("limited"), h("a", { class: "la-pill-t", href: href("now"), title: simple ? PAUSE_SAYS : PAUSE_SAYS + " Open Agents" }, n && !simple ? `Paused · ${n} still running` : "Paused"),
      h("button", { type: "button", class: "la-pill-b", onclick: () => resumeAll(ctx.update) }, "Resume"))
    : stop ? h("div", { class: "la-pill", "data-tone": "bad" }, statusDot("limited"), h("span", null, stop.why === "off" ? "Paused" : "Stopped at a limit"),
      stop.why === "off" && can("config") ? h("button", { type: "button", class: "la-pill-b", onclick: () => starter("start") }, "Resume") : h("a", { class: "la-pill-b", href: href("now", "usage") }, "Usage"))
    : simple && !n ? null
    : simple ? h("div", { class: "la-pill" }, statusDot("working", { live: true }), h("span", { class: "la-pill-t" }, "Working on it"),
      mayTier ? h("button", { type: "button", class: "la-pill-b", title: PAUSE_SAYS, onclick: () => pauseAll(ctx.update) }, "Pause") : null)
    : h("div", { class: "la-pill" }, statusDot("working", { live: n > 0 }), h("a", { class: "la-pill-t", href: href("now"), title: "Agents: what each is doing" }, n === 0 ? "No agents working" : n === 1 ? "1 agent working" : n + " agents working",
      hn ? h("span", { class: "la-pill-h" }, String(hn), hn === 1 ? " helper" : " helpers") : null),   // a door to Agents (the person, 113014510b3a)
      mayTier ? h("button", { type: "button", class: "la-pill-b", title: PAUSE_SAYS, onclick: () => pauseAll(ctx.update) }, "Pause") : null);
  // What's left on the accounts in use, as the top bar says it (the person, 11281500a4a5: "nice to see the usage pill down here too").
  const u = S.live && !stop ? usageLeft() : null;
  // Signed in from outside: full or limited, as the classic top bar says it. Look A has no top bar, so without this a full mode that ran out left no way back to it (a1ffc, 12010656f217).
  const route = S.app.route === "outside" ? h("div", { class: "la-route", "data-key": "la-route" }, modeBadge(S.app.mode)) : null;
  return h("div", { class: "la-foot", "data-key": "la-foot" },
    route,
    u ? h("a", { class: "la-use", href: href("now", "usage"), title: u.title, "data-tone": u.low ? "bad" : null, "data-key": "la-use" }, usageRing(u.shown),
      h("span", null, u.line))
      : S.live && !stop && usageUnread() ? h("a", { class: "la-use", href: href("now", "usage"), title: "Claude hasn't said yet how much is left. It shows here after the first reading. Open Usage", "data-key": "la-use" }, usageRing(null), h("span", null, "Usage: not known yet")) : null,
    pill,
    h("div", { class: "la-foot-r" },
      // Voice call with the Hive, as the classic top bar has it (the person, 11301633a75a: "add a call button here too").
      phoneReady() && can("post") ? h("button", { type: "button", class: "btn la-ic la-callb", "data-kind": "icon", disabled: inCall() || null, title: "Voice call with the Hive. Ask it anything, or ask to be put through to whoever is working on something.", "aria-label": "Call the Hive",
        onclick: () => { if (inCall()) return; if (laDrawerOpen()) laDrawer(false); startCall({ to: null }); } }, icon("phone")) : null,
      // aria-haspopup marks it a menu, so Back closes it as it closes every other menu (backclose.js; R-1211-i).
      h("button", { type: "button", class: "btn la-ic la-moreb", "data-kind": "icon", "data-new": mailN() ? "" : null, "aria-haspopup": "menu", "aria-expanded": String(open), title: "Settings, every page and help" + (mailN() ? " · new mail" : ""), "aria-label": "Settings, every page and help" + (mailN() ? ", new mail" : ""),
        onclick: () => { M.open = !open; ctx.update(); } }, icon("more"))),
    open ? menu() : null);
}

// Every page, in one short menu (the person, 11281433b5ef: the long list "looks cluttered"). What the sidebar already has is not here:
// Documents, Knowledge and Outputs sit under New chat (TOP), Waiting on you is the sidebar's line, Inbox is Chat's home. Outbox lives in Mail, the theme and the classic look in Settings › This device,
// and every module's page (Mail, Phone, Orders, Boards…) on Modules (views/modules.js; the person, 11281437aa45: "hierarchical").
const TOP = [["docs", "Documents", "doc", () => S.app.writing ? "What you write: Markdown and LaTeX with every version kept, and the library's PDFs" : "The library's PDFs: comment on one and an agent revises it", () => can("files")],
  ["knowledge", "Memory", "folder", "What the Hive keeps: its notes, projects and modules"],
  ["files", "Files", "folder", "Every file the Hive keeps, to read or download: projects, notes, attachments and the system", () => can("files")],
  ["made", "Outputs", "file", "Files agents made and links they gave you"]];
const setOn = () => can("config") || can("modules") || can("logins");   // as views/settings.js tab: a limited sign-in has no Settings
const PAGES = [["now", "Agents"], ["now/usage", "Usage"], null, ["modules", "Modules"], ["settings", "Settings", setOn]];
// Help as the old look's More has it (shell.js): the guide, the tour, the shortcuts and feedback; look A has no top bar to hold them.
function menu() {
  const act = (key, label, fn, kbd) => h("button", { type: "button", class: "la-mi", role: "menuitem", "data-key": key, onclick: () => { M.open = false; upd && upd(); fn(); } },
    h("span", null, label), kbd ? h("kbd", { class: "la-kbd" }, kbd) : null);
  // role=menu, as the button says aria-haspopup=menu: popup.js gives it arrow keys and focus return, and the menu checks find it (R-1211-i made it a menu button; 12-11 nightly).
  return h("div", { class: "la-menu", role: "menu", "aria-label": "Settings, every page and help", "data-key": "la-menu" },
    PAGES.map((p, i) => !p ? h("div", { class: "la-sep", role: "separator", "data-key": "sep" + i }) : !p[2] || p[2]() ? h("a", { class: "la-mi", role: "menuitem", href: href(...p[0].split("/")), "data-key": p[0], onclick: () => { M.open = false; } }, h("span", null, p[1]),
      p[0] === "modules" && mailN() ? h("span", { class: "la-n la-mailn", title: "Mail since you last opened it", "aria-label": `${mailN()} new in Mail` }, String(mailN())) : null) : null),
    h("div", { class: "la-sep", role: "separator", "data-key": "sep-help" }),
    h("a", { class: "la-mi", role: "menuitem", href: HELP, target: "_blank", rel: "noopener", "data-key": "help", onclick: () => { M.open = false; } }, "User guide"),
    S.app && S.app.app ? act("tour", "Take the tour", startTour) : null,
    act("shortcuts", "Keyboard shortcuts", openShortcuts, "?"),
    canFeedback() ? act("feedback", "Send feedback", () => { laDrawer(false); openFeedback(); }, FEEDBACK_KEY) : null);
}

// Which entry a page lights: a tab's own pages and the pages that belong to it (core/nav.js) light that tab.
const UNDER = { agents: "now", timeline: "now", mesh: "now", ledger: "now", progress: "now", flow: "now", agent: "now", jobs: "now", rootwarden: "now", usage: "now", kbtime: "knowledge", secrets: "settings" };

async function starter(what) {
  await post("/api/starter", { do: what });
  await new Promise(r => setTimeout(r, what === "stop" ? 500 : 4000));
  await loadApp(); upd && upd();
}
