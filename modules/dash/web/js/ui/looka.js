// Look A (dash rethink, thread 11281131e5a7; the person's pick 11281235e8ef: "3A with the floating thing like 3D").
// A lighter shell for Chat: no top bar, one floating sidebar that carries what the bar did, a floating header and composer.
// Everything for it is here and in css/look-a.css, behind html[data-look=a], so it can be kept, changed or pulled out in one place:
//   on:  ?look=a once (it stays in this browser), or localStorage hive.look = "a"
//   off: ?look=off
// views/comms.js asks lookA() in two places (the sidebar's top and its foot); css/look-a.css does the rest.
import { h } from "../core/dom.js";
import { dur } from "../core/format.js";
import { S, can, post, loadApp } from "../core/store.js";
import { needsN, needsKnown } from "../core/needs.js";
import { href } from "../core/router.js";
import { icon, statusDot } from "./kit.js";
import { confirm } from "./dialog.js";
import { brandMark } from "../core/brand.js";
import { hiveStopped, usageLeft, usageRing } from "./shell.js";

const KEY = "hive.look";
(() => {
  if (typeof document === "undefined") return;
  let v = null;
  try { v = new URLSearchParams(location.search).get("look"); } catch (e) { /* no address */ }
  try { if (v === "a") localStorage.setItem(KEY, "a"); else if (v === "off") localStorage.removeItem(KEY); if (v == null) v = localStorage.getItem(KEY); } catch (e) { /* this page only */ }
  if (v === "a") document.documentElement.dataset.look = "a";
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
export function laView(ctx, body) {
  return [h("button", { type: "button", class: "la-viewb", "data-key": "la-viewb", "aria-expanded": String(V.open), onclick: () => { V.open = !V.open; ctx.update(); } },
      h("span", null, "View"), icon(V.open ? "chevron-up" : "chevron-down")),
    V.open ? body() : null];
}

const M = { open: false };
let upd = null;
if (typeof document !== "undefined") document.addEventListener("pointerdown", e => {
  if (!M.open || e.target.closest?.(".la-menu, .la-moreb")) return;
  M.open = false; upd && upd();
}, true);
addEventListener("keydown", e => { if (e.key !== "Escape" || !M.open || e.defaultPrevented) return;
  M.open = false; upd && upd(); requestAnimationFrame(() => document.querySelector(".la-moreb")?.focus({ preventScroll: true })); });

/** The sidebar's top: its toggle and the wordmark, New chat, and the one line on what waits on the person. */
export function sideTop(ctx, sideBtn) {
  upd = ctx.update;
  const n = can("post") && needsKnown() ? needsN() : 0, at = location.hash || "#comms";
  return h("div", { class: "la-top", "data-key": "la-top" },
    h("div", { class: "la-brand" }, sideBtn, h("a", { class: "la-word", href: href("comms"), title: "Home" }, brandMark())),
    can("post") ? h("a", { class: "la-row la-new", href: href("comms", "~new"), "aria-current": at === href("comms", "~new") ? "page" : null }, icon("new"), h("span", null, "New chat")) : null,
    n ? h("a", { class: "la-row la-wait", href: href("yours", "waits"), "aria-current": at.startsWith("#yours") ? "page" : null, title: "What waits on you, newest first" },
      h("span", null, "Waiting on you"), h("b", { class: "la-n" }, String(n))) : null);
}

/** The sidebar's foot: how many are working with Pause, then the one door to Settings and every other page. */
export function sideFoot(ctx) {
  upd = ctx.update;
  const n = S.running.size, stop = hiveStopped();
  const pill = !S.live ? null : stop ? h("div", { class: "la-pill", "data-tone": "bad" }, statusDot("limited"), h("span", null, stop.why === "off" ? "Paused" : "Stopped at a limit"),
      stop.why === "off" && can("config") ? h("button", { type: "button", class: "la-pill-b", onclick: () => starter("start") }, "Resume") : h("a", { class: "la-pill-b", href: href("usage") }, "Usage"))
    : h("div", { class: "la-pill" }, statusDot("working", { live: n > 0 }), h("span", null, n === 0 ? "No agents working" : n === 1 ? "1 agent working" : n + " agents working"),
      can("config") ? h("button", { type: "button", class: "la-pill-b", title: "Stop starting new agents. Running ones finish their turn.", onclick: askPause }, "Pause") : null);
  // What's left on the accounts in use, as the top bar says it (the person, 11281500a4a5: "nice to see the usage pill down here too").
  const u = S.live && !stop ? usageLeft() : null;
  return h("div", { class: "la-foot", "data-key": "la-foot" },
    u ? h("a", { class: "la-use", href: href("usage"), title: u.title, "data-tone": u.low ? "bad" : null, "data-key": "la-use" }, usageRing(u.left),
      h("span", null, u.left + "% left this week" + (u.left5 != null ? ` · 5h ${u.left5}%` : "") + (u.out != null ? ` · out in ${dur(u.out)}` : ""))) : null,
    pill,
    h("div", { class: "la-foot-r" },
      h("button", { type: "button", class: "btn la-ic la-moreb", "data-kind": "icon", "aria-expanded": String(M.open), title: "Settings and every page", "aria-label": "Settings and every page",
        onclick: () => { M.open = !M.open; ctx.update(); } }, icon("more"))),
    M.open ? menu() : null);
}

// Every page, in one short menu (the person, 11281433b5ef: the long list "looks cluttered"). What the sidebar already has is not here:
// Waiting on you is the sidebar's line, Inbox is Chat's home. Outbox lives in Mail, the theme and the classic look in Settings › This device,
// and every module's page (Mail, Phone, Orders, Boards…) on Modules (views/modules.js; the person, 11281437aa45: "hierarchical").
function menu() {
  const go = (label, to, ok = true) => ok ? h("a", { class: "la-mi", href: to, onclick: () => { M.open = false; } }, label) : null;
  return h("div", { class: "la-menu", "data-key": "la-menu" },
    go("Files", href("made")), go("Documents", href("docs"), can("files")), go("Knowledge", href("knowledge")),
    h("div", { class: "la-sep" }),
    go("Agents", href("now")), go("Usage", href("usage")),
    h("div", { class: "la-sep" }),
    go("Modules", href("modules")), go("Settings", href("settings")));
}

function askPause() {
  confirm({ title: "Pause the Hive?", body: ["No new agents start until you resume. The ones running now finish their turn."], ok: "Pause", onOk: () => starter("stop") });
}
async function starter(what) {
  await post("/api/starter", { do: what });
  await new Promise(r => setTimeout(r, what === "stop" ? 500 : 4000));
  await loadApp(); upd && upd();
}
