// Look A (dash rethink, thread 11281131e5a7; the person's pick 11281235e8ef: "3A with the floating thing like 3D").
// A lighter shell for Chat: no top bar, one floating sidebar that carries what the bar did, a floating header and composer.
// Everything for it is here and in css/look-a.css, behind html[data-look=a], so it can be kept, changed or pulled out in one place:
//   on:  ?look=a once (it stays in this browser), or localStorage hive.look = "a"
//   off: ?look=off
// views/comms.js asks lookA() in two places (the sidebar's top and its foot); css/look-a.css does the rest.
import { h } from "../core/dom.js";
import { dur } from "../core/format.js";
import { S, can, post, loadApp } from "../core/store.js";
import { needsKinds, needsKnown } from "../core/needs.js";
import { href } from "../core/router.js";
import { icon, statusDot } from "./kit.js";
import { brandMark } from "../core/brand.js";
import { hiveStopped, usageLeft, usageRing } from "./shell.js";
import { HELP, startTour } from "./tour.js";
import { openShortcuts } from "./switcher.js";
import { canFeedback, openFeedback, FEEDBACK_KEY } from "./feedback.js";
import { loadTiers, allPaused, pauseAll, resumeAll, PAUSE_SAYS } from "./worktiers.js";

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
  try { if (v === "a") localStorage.setItem(KEY, "a"); else if (v === "off") localStorage.removeItem(KEY); if (v == null) v = localStorage.getItem(KEY); } catch (e) { /* this page only */ }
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
export const laPinned = () => pinned;
export function laPin() { pinned = !pinned; try { localStorage.setItem(PIN, pinned ? "1" : "0"); } catch (e) { /* this page only */ } }

// The list's filters (For you, Updates, the views, the scope) fold behind one quiet "View" line: most visits never need them.
const V = { open: false };
// right: what sits at the end of that line (comms.js: fold every section, All / Recent).
export function laView(ctx, body, right = null) {
  return [h("div", { class: "la-viewl", "data-key": "la-viewl" },
      h("button", { type: "button", class: "la-viewb", "aria-expanded": String(V.open), onclick: () => { V.open = !V.open; ctx.update(); } },
        h("span", null, "View"), icon(V.open ? "chevron-up" : "chevron-down")), right),
    V.open ? body() : null];
}

const M = { open: false };   // false, or which foot's menu is open: "c" Chat's sidebar, "p" every other page's (#laside, rendered under Chat too)
let upd = null;
if (typeof document !== "undefined") document.addEventListener("pointerdown", e => {
  if (!M.open || e.target.closest?.(".la-menu, .la-moreb")) return;
  M.open = false; upd && upd();
}, true);
if (typeof window !== "undefined") addEventListener("hashchange", () => { if (M.open) { M.open = false; upd && upd(); } });   // a menu doesn't follow you to the next page
addEventListener("keydown", e => { if (e.key !== "Escape" || !M.open || e.defaultPrevented) return;
  M.open = false; upd && upd(); requestAnimationFrame(() => document.querySelector(".la-moreb")?.focus({ preventScroll: true })); });

/** The sidebar's top: its toggle and the wordmark, New chat, and the one line on what waits on the person. */
export function sideTop(ctx, sideBtn) {
  upd = ctx.update;
  const k = can("post") && needsKnown() ? needsKinds() : { blocked: 0, thoughts: 0 }, at = location.hash || "#comms";
  return h("div", { class: "la-top", "data-key": "la-top" },
    h("div", { class: "la-brand" }, sideBtn, h("a", { class: "la-word", href: href("comms"), title: "Home" }, brandMark())),
    can("post") ? h("a", { class: "la-row la-new", href: href("comms", "~new"), "aria-current": at === href("comms", "~new") ? "page" : null }, icon("new"), h("span", null, "New chat")) : null,
    // The places the person keeps things, each saying in its hover what is in it (the person, 11281451c2d4: "What's documents? vs knowledge?
    // Maybe some of these should appear under new chat above waiting on you?"): what you write, what the Hive keeps, what agents made.
    TOP.map(([id, label, ic, tip, show]) => !show || show() ? h("a", { class: "la-row", href: href(id), title: tip, "data-key": "t-" + id,
      "aria-current": at.split("/")[0] === href(id) || UNDER[at.slice(1).split("/")[0]] === id ? "page" : null }, icon(ic), h("span", null, label)) : null),
    // Blocked apart from "would like your thoughts" (the person, 112814511023): the first stops work until they act, the second lets it go on.
    k.blocked ? h("a", { class: "la-row la-wait", href: href("yours", "waits"), "data-key": "w-b", "aria-current": at.startsWith("#yours/waits") ? "page" : null, title: "Work that can't go on until you act" },
      icon("inbox"), h("span", null, "Blocked on you"), h("b", { class: "la-n" }, String(k.blocked))) : null,
    k.thoughts ? h("a", { class: "la-row la-wait", href: href("yours", "thoughts"), "data-key": "w-t", "data-kind": "thoughts", "aria-current": at.startsWith("#yours/thoughts") ? "page" : null, title: "Agents would like your view; the work goes on meanwhile" },
      icon("chat"), h("span", null, "Your thoughts wanted"), h("b", { class: "la-n" }, String(k.thoughts))) : null);
}

/** The sidebar's foot: how many are working with Pause, then the one door to Settings and every other page, and to Help. Where the pages are
 *  listed already (laSide: pages = false) the same button holds Help alone. */
export function sideFoot(ctx, pages = true) {
  const key = pages ? "c" : "p", open = M.open === key;
  upd = ctx.update;
  const n = S.running.size, stop = hiveStopped(), mayTier = can("tier");
  if (mayTier) loadTiers(ctx.update);
  // Pause here is the work-tier pause for everything (core 5d2fd63): agents at work are asked to stop, not left to finish (k3345).
  const held = mayTier && !stop && allPaused();
  const pill = !S.live ? null : held ? h("div", { class: "la-pill", "data-tone": "bad", "data-key": "la-paused" }, statusDot("limited"), h("span", { title: PAUSE_SAYS }, n ? `Paused · ${n} still running` : "Paused"),
      h("button", { type: "button", class: "la-pill-b", onclick: () => resumeAll(ctx.update) }, "Resume"))
    : stop ? h("div", { class: "la-pill", "data-tone": "bad" }, statusDot("limited"), h("span", null, stop.why === "off" ? "Paused" : "Stopped at a limit"),
      stop.why === "off" && can("config") ? h("button", { type: "button", class: "la-pill-b", onclick: () => starter("start") }, "Resume") : h("a", { class: "la-pill-b", href: href("usage") }, "Usage"))
    : h("div", { class: "la-pill" }, statusDot("working", { live: n > 0 }), h("span", null, n === 0 ? "No agents working" : n === 1 ? "1 agent working" : n + " agents working"),
      mayTier ? h("button", { type: "button", class: "la-pill-b", title: PAUSE_SAYS, onclick: () => pauseAll(ctx.update) }, "Pause") : null);
  // What's left on the accounts in use, as the top bar says it (the person, 11281500a4a5: "nice to see the usage pill down here too").
  const u = S.live && !stop ? usageLeft() : null;
  return h("div", { class: "la-foot", "data-key": "la-foot" },
    u ? h("a", { class: "la-use", href: href("usage"), title: u.title, "data-tone": u.low ? "bad" : null, "data-key": "la-use" }, usageRing(u.left),
      h("span", null, u.left + "% left this week" + (u.left5 != null ? ` · 5h ${u.left5}%` : "") + (u.out != null ? ` · out in ${dur(u.out)}` : ""))) : null,
    pill,
    h("div", { class: "la-foot-r" },
      h("button", { type: "button", class: "btn la-ic la-moreb", "data-kind": "icon", "aria-expanded": String(open), title: pages ? "Settings, every page and help" : "Help", "aria-label": pages ? "Settings, every page and help" : "Help",
        onclick: () => { M.open = open ? false : key; ctx.update(); } }, icon("more"))),
    open ? menu(pages) : null);
}

// Every page, in one short menu (the person, 11281433b5ef: the long list "looks cluttered"). What the sidebar already has is not here:
// Documents, Knowledge and Made sit under New chat (TOP), Waiting on you is the sidebar's line, Inbox is Chat's home. Outbox lives in Mail, the theme and the classic look in Settings › This device,
// and every module's page (Mail, Phone, Orders, Boards…) on Modules (views/modules.js; the person, 11281437aa45: "hierarchical").
// The same pages, in the same order, for the menu here and the page list on every other page (laSide).
const TOP = [["docs", "Documents", "doc", "What you write: Markdown and LaTeX with every version kept, and the library's PDFs", () => can("files")],
  ["knowledge", "Knowledge", "folder", "What the Hive keeps: its notes, projects and modules"],
  ["made", "Made", "file", "Files and links agents made for you"]];
const PAGES = [["now", "Agents"], ["usage", "Usage"], null, ["modules", "Modules"], ["settings", "Settings"]];
// Help as the old look's More has it (shell.js): the guide, the tour, the shortcuts and feedback; look A has no top bar to hold them.
function menu(pages = true) {
  const act = (key, label, fn, kbd) => h("button", { type: "button", class: "la-mi", "data-key": key, onclick: () => { M.open = false; upd && upd(); fn(); } },
    h("span", null, label), kbd ? h("kbd", { class: "la-kbd" }, kbd) : null);
  return h("div", { class: "la-menu", "data-key": "la-menu" },
    pages ? PAGES.map((p, i) => !p ? h("div", { class: "la-sep", "data-key": "sep" + i }) : !p[2] || p[2]() ? h("a", { class: "la-mi", href: href(p[0]), "data-key": p[0], onclick: () => { M.open = false; } }, p[1]) : null) : null,
    pages ? h("div", { class: "la-sep", "data-key": "sep-help" }) : null,
    h("a", { class: "la-mi", href: HELP, target: "_blank", rel: "noopener", "data-key": "help", onclick: () => { M.open = false; } }, "User guide"),
    S.app && S.app.app ? act("tour", "Take the tour", startTour) : null,
    act("shortcuts", "Keyboard shortcuts", openShortcuts, "?"),
    canFeedback() ? act("feedback", "Send feedback", openFeedback, FEEDBACK_KEY) : null);
}

// Which entry a page lights: a tab's own pages and the pages that belong to it (core/nav.js) light that tab.
const UNDER = { agents: "now", timeline: "now", mesh: "now", ledger: "now", progress: "now", flow: "now", agent: "now", jobs: "usage", rootwarden: "usage", kbtime: "knowledge", secrets: "settings" };

/** Every page that isn't Chat (the person, 11281710c048: "the full UI overhaul… all small subpages"): the same sidebar, with the pages
 * listed where Chat lists its conversations, so leaving Chat doesn't change the frame. app.js mounts it in #laside; css/look-a.css hides it
 * where the page is Chat's own (.cm) and on a phone, where the bottom bar does this. */
export function laSide(ctx, current) {
  upd = ctx.update;
  const on = UNDER[current] || current;
  // Chat's width (its grip sets it), within what leaves a page room, so the frame doesn't move between Chat and the rest.
  let w = 280; try { w = Math.min(400, Math.max(220, +localStorage.getItem("cm.side") || 280)); } catch (e) { /* default */ }
  document.documentElement.style.setProperty("--la-w", w + "px");
  const pin = h("button", { type: "button", class: "btn cm-sidebtn la-pinb", "data-kind": "icon", "aria-pressed": String(pinned), "aria-label": pinned ? "Hide the sidebar" : "Keep the sidebar open",
    title: pinned ? "Hide the sidebar (Ctrl+\\)" : "Keep the sidebar open (Ctrl+\\). It also opens when the pointer reaches the left edge.", onclick: () => { toggle(); } }, icon("sidebar"));
  const row = (id, label) => h("a", { class: "la-row", href: href(id), "data-key": "p-" + id, "aria-current": on === id ? "page" : null }, h("span", null, label));
  return h("div", { class: "la-shell", "data-key": "la-shell", "data-side": pinned ? null : "float" },
    pinned ? null : h("div", { class: "la-edge", "data-key": "la-edge", "aria-hidden": "true" }),
    pinned ? null : h("button", { type: "button", class: "btn cm-sidebtn la-peekb", "data-kind": "icon", "data-key": "la-peekb", "aria-label": "Keep the sidebar open", title: "Keep the sidebar open (Ctrl+\\)", onclick: () => { toggle(); } }, icon("sidebar")),
    h("nav", { class: "la-side", "data-key": "la-side", "aria-label": "Pages" },
      h("div", { class: "la-side-in" },
        sideTop(ctx, pin),
        h("a", { class: "la-row", href: href("comms"), "data-key": "p-comms" }, icon("chat"), h("span", null, "Chats")),
        h("div", { class: "la-pages" }, PAGES.map((p, i) => !p ? h("div", { class: "la-sep", "data-key": "sep" + i }) : !p[2] || p[2]() ? row(p[0], p[1]) : null))),
      sideFoot(ctx, false)));
}
function toggle() {
  laPin(); upd && upd();
  requestAnimationFrame(() => { if (!pinned) document.activeElement?.blur?.(); document.querySelector(pinned ? "#laside .la-pinb" : "#laside .la-peekb")?.focus({ preventScroll: true }); });
}
if (typeof document !== "undefined") document.addEventListener("keydown", e => {
  if (e.key !== "\\" || !(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || !document.querySelector("#laside .la-side") || document.querySelector("#main .cm")) return;
  e.preventDefault(); toggle();
});

async function starter(what) {
  await post("/api/starter", { do: what });
  await new Promise(r => setTimeout(r, what === "stop" ? 500 : 4000));
  await loadApp(); upd && upd();
}
