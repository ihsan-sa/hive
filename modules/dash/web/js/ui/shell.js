// The top bar: brand, tabs from the view registry, and the two numbers you check most (running, weekly room).
import { brandMark, brandName, DEFAULT_NAME } from "../core/brand.js";
import { logoClick } from "../core/alias.js";
import { HELP, startTour } from "./tour.js";
import { openShortcuts } from "./switcher.js";
import { canFeedback, openFeedback, FEEDBACK_KEY } from "./feedback.js";
import { h, s, tr } from "../core/dom.js";
import { S, can, needsAccount, poll, olderMissing, olderTry, olderBusy } from "../core/store.js";
import { simpleOn, setSimple } from "../core/simple.js";
import { accountUse, activeUse, endingLogin, fresh7, inUse, ready, runOut, runway, totalUse, limitStop, liveHelpers } from "../core/model.js";
import { helperCount } from "./helpers.js";
import { ago, clock, dayName, dur, lostText, now, plural, stamp, weekday } from "../core/format.js";
import { href, parse } from "../core/router.js";
import { layout, moreGroups, rowItems } from "../core/nav.js";
import { getTheme, cycleTheme, setTheme, THEMES } from "../core/theme.js";
import { statusDot, button, icon, scrim, setPageRow, signInAgain } from "./kit.js";
import { LINK, signingIn } from "./signin.js";
import { banner, forget } from "./banner.js";
import { newVersionNote } from "./newversion.js";
import { oldAppNote } from "./oldapp.js";
import { starNote } from "./starnote.js";
import { demoNote } from "./demonote.js";
import { startCall, phoneReady, inCall } from "./phone.js";
import { D as deck, supported as deckSupported } from "../deck/control.js";
import { oneKey } from "../core/onekey.js";

export function statusBits() {
  const n = S.running.size, all = (S.usage && S.usage.logins) || (S.live && S.live.logins) || [], us = all.filter(l => ready(l, S.usage)), hold = limitStop();
  return [
    S.failed ? h("span", { "data-tone": "bad", style: "color:var(--ci)" }, statusDot("stuck"), lostText(S.fresh)) : null,
    // before the first answer the count is not known: no chip, rather than "0 running"
    !S.live ? null : h("span", { title: "agents running now", "data-tone": n ? "good" : null }, statusDot("working", { live: n > 0 }), h("b", null, String(n)), " running", helperCount(liveHelpers().filter(r => r.agent).length)),   // helpers after the agents, never added to them (designs/subagents-ui)
    us.length ? loginMarks()
      : all.length && hold ? h("span", { "data-tone": "bad", style: "color:var(--ci)" }, "no account has room") : null,
    hold && hold.until ? h("span", { "data-tone": "bad", style: "color:var(--ci)" }, "starts held until " + clock(hold.until)) : null,
    ...us.map(l => { const w = l.limits && l.limits.five_hour; return w && w.r * 1e3 > now() ? h("span", { "data-tone": w.u >= 0.9 ? "bad" : null, style: w.u >= 0.9 ? "color:var(--ci)" : null }, "5-hour " + l.name + " " + Math.round(w.u * 100) + "%") : null; }),
  ];
}

// ---- full screen: a button on every page, and the F key. Absent where the browser can't do it (an iPhone, for one). ----
const fsDoc = (() => { try { return window.top.document; } catch (e) { return document; } })();   // inside the deck's single screen, the dashboard around it is what goes full screen
const fsOn = () => !!fsDoc.fullscreenElement;
const fsToggle = () => (fsOn() ? fsDoc.exitFullscreen() : fsDoc.documentElement.requestFullscreen()).catch(() => {});
const fsSay = () => (fsOn() ? "Leave full screen (F)" : "Full screen (F)");
const fsIcon = () => icon("expand");
/** For the phone's More sheet (mobilenav.js): whether the browser can, whether it's on, and the toggle. */
export const fullscreen = { can: () => !!fsDoc.fullscreenEnabled, on: fsOn, toggle: fsToggle };
export function fullscreenButton() {
  if (!fsDoc.fullscreenEnabled) return null;
  return h("button", { type: "button", class: "btn fs", "data-kind": "icon", title: fsSay(), "aria-label": fsSay(), onclick: fsToggle }, fsIcon());
}
fsDoc.addEventListener("fullscreenchange", () => { for (const b of document.querySelectorAll(".fs")) { b.replaceChildren(fsIcon()); b.title = tr(fsSay()); b.setAttribute("aria-label", b.title); } });
addEventListener("keydown", e => {
  if ((e.key !== "f" && e.key !== "F") || e.ctrlKey || e.metaKey || e.altKey || !fsDoc.fullscreenEnabled) return;
  if (!oneKey(e)) return;   // off in Settings → This device, or typing into a field
  e.preventDefault(); fsToggle();
});

// ---- the app's short version: how many are working, how much of the week is used, and a word when it has stopped ----
const logins = () => (S.usage && S.usage.logins) || (S.live && S.live.logins) || [];
/** Has the hive stopped starting agents, and until when? {why, until} or null. */
/** An expired Claude login, in the words of the starter's post. Null when none. */
export function signInWords() {
  const all = (S.live && S.live.signin) || []; if (!all.length) return null;
  const stuck = all.filter(a => !a.other);
  if (!stuck.length) return `Claude account ${all[0].name} has expired. Its agents moved to your other account. Sign in again to bring it back.`;
  const n = stuck.reduce((sum, a) => sum + a.agents, 0);
  return n ? `Sign in again to Claude: ${n === 1 ? "1 agent is" : n + " agents are"} waiting.` : "Sign in again to Claude. New agents wait until you do.";
}
export function hiveStopped() {
  const lim = limitStop(); if (lim) return lim;
  if (S.app.app && S.app.setup && S.app.setup.starter === false && S.posts.length) return { why: "off" };
  return null;
}
/** The banner when every account in use is at its limit: whose, until when, and what the reader can do. [first sentence, the rest]. A new owner with one account
 *  didn't know "usage line" or "every Claude account" (owner test, run 5). */
function limitWords(st) {
  const on = logins().filter(l => !l.paused), when = st.until ? stamp(st.until) : "there is room again";
  return [on.length === 1 ? `Your Claude account ${on[0].name} has reached its usage limit.` : !on.length ? "Your Claude accounts have reached their usage limit." : `All ${on.length} Claude accounts in use have reached their usage limit.`,
    st.own ? `Agents start nothing new on their own until ${when}. You can still write: your messages get an answer.`
      : `No agent starts until ${when}. What you send is kept and answered then. Agents already working finish what they're doing.${can("logins") ? " To go on sooner, add another Claude account." : ""}`];
}
function simpleBits() {
  const stop = hiveStopped(), use = needsAccount() ? null : accountUse();
  return [
    S.failed ? h("span", { "data-tone": "bad", style: "color:var(--ci)" }, statusDot("stuck"), lostText(S.fresh, "news")) : null,
    stop ? h("span", { "data-tone": "bad", style: "color:var(--ci)" }, statusDot("limited"), "Taking a break") : S.running.size ? h("span", null, statusDot("working", { live: true }), "Working on it") : null,
    use && use.week ? h("span", { title: "How much of your Claude account's weekly limit is left" }, Math.max(0, 100 - use.week.used) + "% left") : null,
  ];
}
/** The week used, as a small ring: two circles, the second dashed to the share used. */
const ring = pct => s("svg", { class: "top-ring", viewBox: "0 0 16 16", "aria-hidden": "true" },
  s("circle", { cx: 8, cy: 8, r: 6, fill: "none", stroke: "var(--line)", "stroke-width": 2.5 }),
  pct == null ? null : s("circle", { cx: 8, cy: 8, r: 6, fill: "none", stroke: pct <= 10 ? "var(--bad)" : pct <= 25 ? "var(--warn)" : "var(--data)", "stroke-width": 2.5, "stroke-linecap": "round",
    "stroke-dasharray": `${(Math.min(100, Math.max(0, pct)) * 0.377).toFixed(1)} 37.7`, transform: "rotate(-90 8 8)" }));
/** A pill that opens a page: the whole pill is the link (a stretched anchor), so the pill keeps the bar's own look. */
const goPill = (to, say, attrs, ...kids) => h("span", { ...attrs, class: "top-pill" }, ...kids, h("a", { class: "top-pill-go", href: to === "usage" && document.documentElement.dataset.look === "a" ? href("now", "usage") : href(to), "aria-label": say, title: attrs.title || say }));
/** Voice call with the Hive from any page: the same call as the composer's phone button, with nobody picked, so the Hive answers and can put you through. */
const callBtn = () => phoneReady() && can("post") ? button("Call the Hive", () => { if (!inCall()) startCall({ to: null }); },
  { kind: "icon", size: "s", icon: "phone", cls: "top-call", title: "Voice call with the Hive. Ask it anything, or ask to be put through to whoever is working on something." }) : null;
/** The usage line in look A's sidebar foot: one figure and when it stops, in one sentence. A newcomer read "84% left this week · out in 9.7h" as two answers
 * that clash (E494). The 5-hour window speaks only when it is the one about to stop the work; every figure stays in the line's title and on Usage.
 * The run-out time is a guess from the pace, so it is a whole hour today and a weekday after that, not minutes that move at each reading. */
function usageLine(left, left5, back5, out, lasts) {
  const HOUR = 36e5, t = now(), at = t + out, day = x => new Date(x).toDateString(), hour = x => clock(Math.ceil(x / HOUR) * HOUR).replace(/^(\d+):00(?=\s)/, "$1");
  if (left5 != null && left5 <= 25 && left5 < left && !(out != null && t + out < back5)) return `Usage: ${left5}% left, more at ${clock(back5)}`;
  if (out == null) return lasts ? `Usage: ${left}% left, enough for this week` : `Usage: ${left}% left this week`;
  if (out < HOUR) return `Usage: ${left}% left, may run out in an hour`;
  if (out < 12 * HOUR || day(at) === day(t)) return `Usage: ${left}% left, may run out by ${hour(at)}`;
  return out < 144 * HOUR ? `Usage: ${left}% left, may run out on ${weekday(at)}` : `Usage: ${left}% left, may run out in 6 days`;
}
/** The usage line keeps its answer until it has been out of date for 30 minutes. The run-out time is a guess that moves with every reading, and near an edge
 * the line said Thu, Fri and Thu again within the hour (E499: 217 changes in a week). A new answer shows at once when either one is within the hour, when the
 * accounts or their lines changed, when the share left jumped, or when nobody has looked for an hour. at: when it runs out (ms), null when it lasts;
 * say(at): the line for it. was: what the last look returned, {at, key, left, seen, since}. */
export function holdOut(was, at, key, left, say, t = now()) {
  const near = x => x != null && x - t < 36e5, fresh = { at, key, left, seen: t };
  if (!was || was.key !== key || !(t - was.seen < 36e5) || Math.abs(was.left - left) > 5 || near(at) || near(was.at) || say(at) === say(was.at)) return fresh;
  const since = was.since ?? t;
  return t - since >= 18e5 ? fresh : { ...was, left, seen: t, since };
}
/** runOut with its answer held, {at (ms from now), how, lasts}. Kept in the tab, so a reload goes on from it. */
function steadyOut(U, all, left) {
  const ro = runOut(U); if (!ro) return null;
  const t = now(), KEY = "usageLine", key = JSON.stringify([U.login_order && U.login_order.mode, U.stop_pct, all.map(l => [l.name, !!l.paused, l.stop])]);
  let was = null; try { was = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { /* no storage: nothing is held */ }
  const v = holdOut(was, ro.at == null ? null : t + ro.at, key, left, at => usageLine(left, null, null, at == null ? null : at - t, true), t);
  try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* as above */ }
  return { at: v.at == null ? null : v.at - t, how: ro.how, lasts: v.at == null };
}
/** What's left on the accounts in use now, for the top bar's pill and look A's sidebar foot; null before usage is known. */
export function usageLeft() {
  const all = logins(), tot = totalUse(all), act = activeUse(S.usage || { logins: all });
  if (!act || !act.parts.length) return null;   // in use but not read yet: no figure, not 100% (nightly, 11302003b04e)
  const left = Math.max(0, 100 - Math.round(act.pct)), left5 = act.five ? Math.max(0, 100 - Math.round(act.five.pct)) : null;
  const names = act.ls.map(l => l.name + (l.plan ? " " + l.plan : "")).join(", ");
  const ro = steadyOut(S.usage || { logins: all }, all, left), out = ro && ro.at != null ? ro.at : null;
  const title = `Left on the accounts in use now (${names}): ${left}% of this week` + (left5 != null ? `, ${left5}% of the 5-hour window` : "") + (out != null ? `. At ${ro.how === "week" ? "this week's average" : "the last 6 hours'"} pace it runs out in about ${dur(out)}, ${clock(now() + out)}` : ro && ro.lasts ? ". At this pace it lasts until the week resets" : "") + (tot ? `. All accounts together: ${Math.max(0, 100 - Math.round(tot.pct))}% left` : "") + ". Open Usage";
  const line = usageLine(left, left5, act.five && act.five.r, out, !!(ro && ro.lasts)), shown = / more at /.test(line) ? left5 : left;
  return { left, left5, out, title, line, shown, low: left <= 10 || (left5 != null && left5 <= 10) };
}
/** Signed in to Claude, but no account in use has a reading yet: look A's foot says so in place of a figure. */
export const usageUnread = () => { const act = activeUse(S.usage || { logins: logins() }); return !!act && !act.parts.length; };
export { ring as usageRing };
function appBits() {
  const n = S.running.size, stop = hiveStopped(), u = usageLeft();
  return [
    callBtn(),
    stop ? goPill(stop.why === "off" ? "settings" : "usage", stop.why === "off" ? "Settings" : "Usage", { "data-tone": "bad", title: stop.why === "off" ? "The Hive isn't running" : stop.why === "paused" ? "Every account is paused" : stop.own ? "Claude's usage limit is reached: agents wait, your own messages still start one" : "Claude's usage limit is reached" }, statusDot("limited"), stop.why === "off" ? "Not running" : "Stopped")
      : S.failed && !S.fresh ? goPill("now", "Agents: what each is doing", { title: "Can't reach the Hive, so this can't say what agents are doing: open Agents" }, statusDot("quiet"), "Not connected")
      : (hn => goPill("now", "Agents: what each is doing", { title: "agents running now" + (hn ? ", and the helpers they started inside their runs" : "") + ": open Agents", "data-tone": n ? "good" : null }, statusDot("working", { live: n > 0 }),
        h("span", null, n ? [h("b", null, String(n)), n === 1 ? " agent" : " agents", h("span", { class: "sa-wk" }, " working")] : "No agents working", helperCount(hn))))(liveHelpers().filter(r => r.agent).length),
    // What's left on the accounts the hive can run on now (the person, 2026-11-04), weighted by plan; and the 5-hour window when one is open.
    u ? goPill("usage", "Usage", { title: u.title, "data-tone": u.low ? "bad" : null },
      ring(u.left), u.left + "% left", u.left5 != null ? h("span", { class: "top-pill-5" }, ` · 5h ${u.left5}%`) : null, u.out != null ? h("span", { class: "top-pill-5" }, ` · out in ${dur(u.out)}`) : null) : null,
  ];
}
/** Developer: one mark per login, height = weekly use, red at or past its stop line. */
function loginMarks() {
  const all = logins(); if (!all.length) return null;
  const full = all.filter(l => !inUse(l, S.usage) && !l.paused).length;
  const say = all.map(l => { const v = fresh7(l); return `${l.name} ${v == null ? "?" : Math.round(v) + "%"}${l.paused ? " (paused)" : inUse(l, S.usage) ? "" : " (full)"}`; }).join(", ");
  return h("span", { title: "weekly use per login: " + say },
    h("span", { class: "top-logins", "aria-hidden": "true" }, all.map(l => { const v = fresh7(l) || 0;
      return h("i", { style: `height:${Math.max(2, Math.round(Math.min(100, v) * 0.14))}px`, "data-tone": l.paused ? "quiet" : inUse(l, S.usage) ? null : "bad" }); })),
    `${full} of ${all.length} full`);
}
/** A state band: what is true right now, with a × that puts it away until its words change (banner.js). */
const BANDS = ["band.signin", "band.account", "band.stopped", "band.older", "band.ending"];
let bandOn = null;   // the state band's key drawn last time
// A phone shows the first sentence (css/look-a.css, .band-more): put into the person's language whole, then cut, since the language files know the whole line
// (a line given as [first, rest] is cut there: a date in it can hold a full stop of its own, "30. Dez.")
const twoParts = say => { if (Array.isArray(say)) return [tr(say[0]), h("span", { class: "band-more" }, " " + tr(say[1]))]; const t = tr(say), m = /^(.+?(?:\.(?=\s)|[。।]))(.+)$/s.exec(t); return m ? [m[1], h("span", { class: "band-more" }, m[2])] : t; };
const stateBand = (key, tone, dot, text, action) => { bandOn = key; return banner({ tone, cls: "band", key, lead: dot, text: twoParts(text), actions: action, age: false }); };
/** band() but with the record of a state that is over forgotten, so a × only puts away this time that state is true. */
function bandNow(current, update) {
  bandOn = null;
  const row = band(current, update);
  // only on a fresh, whole answer: lost contact, or a first draw before the data is in, says nothing about the states
  if (!S.failed && S.fresh && S.live && S.app.can && (S.usage || S.usageFailed)) for (const k of BANDS) if (k !== bandOn) forget(k);
  return row;
}
/** The button that opens Settings and starts the sign-in there (views/settings.js, accounts/signin). Pressed with that page already open, as after
 * Cancel, it starts it again. None there while one is under way: the page has it. */
function signInButton(label, update) {
  const there = () => { const r = parse(); return r.id === "settings" && r.arg === "accounts/signin"; };
  return there() && signingIn() ? null : button(label, e => { if (there()) { e.preventDefault(); LINK.again = true; update(); } }, { href: href("settings", "accounts/signin"), size: "s", kind: "quiet" });
}
/** In the last week of a Claude sign-in: when it ends, and the button that starts the new one (views/settings.js, accounts/signin). Its words change
 * when the day is tomorrow and again on the day itself, so a line put away comes back then. Only for someone who can sign in. */
function endingBand(update) {
  const l = S.app.can && can("logins") ? endingLogin() : null; if (!l) return null;   // S.app.can: before /api/app answers, can() says yes to all, a guest too
  const days = Math.round((new Date(l.ends).setHours(0, 0, 0, 0) - new Date(now()).setHours(0, 0, 0, 0)) / 864e5);   // calendar days, here; round: a clock change makes one of them 23 or 25 hours
  const when = (days < 1 ? `today at ${clock(l.ends)}` : days < 2 ? "tomorrow" : dayName(l.ends)).replace(/\.$/, ""), one = l.only || simpleOn();
  return stateBand("band.ending", "warn", statusDot("limited"), [one ? `Your Claude sign-in ends ${when}.` : `The Claude sign-in for ${l.name} ends ${when}.`,
    one ? "Sign in again before then to keep your Hive running." : "Sign in again before then to keep using that account."],
    signInButton("Sign in again", update));
}
/** The older part of the board, or of the log, hasn't come (core/store.js keeps trying): what the pages show begins at a time, so say from when (R9-7). */
function olderBand() {
  if (!olderMissing()) return null;
  const from = S.boardStart && S.posts.length ? S.posts[0].t : 0;
  return stateBand("band.older", "warn", statusDot("limited"), [S.boardStart ? "Older messages didn't load." : "Older activity didn't load.",
    from ? `Showing the ones since ${stamp(from)}. Trying again every few minutes.` : "Trying again every few minutes."],
    button("Try now", olderTry, { size: "s", kind: "quiet", busy: olderBusy() }));
}
/** The band under the bar when the hive has stopped: says why in words, and where to look. */
function band(current, update) {
  if (S.failed && S.signedOut) return banner({ tone: "bad", cls: "lost", dismiss: false, text: [h("b", null, "Your sign-in has run out."), " Sign in again to see your Hive; your typing is kept."],
    actions: button("Sign in again", () => location.reload(), { size: "s", kind: "quiet" }) });
  // E207: nothing came this load, so the chats are the copy kept on this device (core/offline.js): say that, not which read failed
  // Look A: one quiet line, not a red band (the person, 1212194579d3: "when hive disconnected old UI bar comes up"); css/look-a.css "out of reach" keeps the classic bar away
  if (S.failed && document.documentElement.dataset.look === "a") return banner({ tone: "info", cls: "lost reconn", dismiss: false, text: [h("b", null, navigator.onLine === false ? "You’re offline." : "Reconnecting…"), !S.offline && S.fresh ? h("span", { class: "reconn-at" }, ` Showing ${clock(S.fresh)}.`) : null, h("span", { class: "reconn-more" }, S.offline ? " Showing the chats this device last read. Trying again every few seconds." : (S.fresh ? ` What you see is from ${clock(S.fresh)}.` : "") + (S.failWhy ? " " + S.failWhy : "") + " Trying again every few seconds; your typing is kept.")],   // the time and which read got no answer stay (R7 step5-brief item 6; thread 112410095982), wide screens only
    actions: button("Try now", () => poll(), { size: "s", kind: "quiet" }) });
  if (S.failed && S.offline) return banner({ tone: "bad", cls: "lost", dismiss: false, text: [h("b", null, "Can't reach your Hive."), " Showing the chats this device last read. Trying again every few seconds."],
    actions: button("Try now", () => poll(), { size: "s", kind: "quiet" }) });
  if (S.failed) return banner({ tone: "bad", cls: "lost", dismiss: false, text: [h("b", null, "Can't reach your Hive."), S.fresh ? ` What you see is from ${clock(S.fresh)}.` : "", S.failWhy ? " " + S.failWhy : "", " Trying again every few seconds; your typing is kept."],
    actions: button("Try now", () => poll(), { size: "s", kind: "quiet" }) });
  const sign = signInWords(); if (sign) return stateBand("band.signin", "bad", statusDot("limited"), sign,
    can("logins") ? signInButton("Sign in", update) : null);
  if (simpleOn() && needsAccount() && current !== "start" && current !== "settings") return stateBand("band.account", "warn", statusDot("limited"),
    can("logins") ? "Your Hive can't start until you add your Claude account." : "Your Hive isn't ready yet. The person setting it up still has a step to finish.",
    can("logins") ? button("Add it", null, { href: href("settings", "accounts"), size: "s", kind: "quiet" }) : null);
  const st = hiveStopped(); if (!st) return olderBand() || endingBand(update);
  if (st.why === "off" && current === "start" && S.app.setup && S.app.setup.starter === false) { bandOn = "band.stopped"; return null; }   // Start says this itself, with the button that fixes it
  if (simpleOn()) return stateBand("band.stopped", "bad", statusDot(st.why === "off" ? "failed" : "limited"),
    (st.why === "off" ? "Your Hive isn't running right now, so it won't answer yet." : "Your Hive has used up its allowance for now and is taking a break." + (st.own ? " What you send still gets an answer." : "") + (st.until ? ` It comes back ${stamp(st.until)}. Nothing is lost.` : " Nothing is lost.")));
  const text = st.why === "off" ? "The Hive isn't running, so nothing you send starts an agent."
    : st.why === "paused" ? "Every Claude account is paused, so no new agents start. Running ones finish their turn."
    : limitWords(st);
  return stateBand("band.stopped", "bad", statusDot(st.why === "off" ? "failed" : "limited"), text,
    st.why === "limit" && !st.own && can("logins") ? button("Add an account", null, { href: href("settings", "accounts"), size: "s", kind: "quiet" }) : (to => current === to ? null : button(to === "settings" ? "Settings" : "Usage", null, { href: to === "usage" && document.documentElement.dataset.look === "a" ? href("now", "usage") : href(to), size: "s", kind: "quiet" }))(st.why === "off" ? "settings" : "usage"));   // no link to the page you're on
}

// ---- tabs: on the developer route every view in registry order; in the app core/nav.js says where each one sits ----
const NAV = { open: false };
// Chat's button bar (views/comms.js registers it): a row of its own under this bar, across the page, while Chat is the tab you're on. It is part
// of the sticky header, so it never scrolls, and the conversation list's width doesn't touch it (the person, 110819316eed "a static button bar",
// 11081933e722 "dont put it in the sidebar", 11081937e3e8 "above the sidebar, below the top bar ... cuz it's part of the chat page").
export const TOPX = { chat: null };
// Whether this browser's Chat pages have the row under the bar: index.html reads it before any code loads and keeps the row's room, so the page doesn't drop 44 px when the app mounts (R71). Nothing remembered keeps no room: a first visit may be setup, which has no row.
let chatRow = null;
const rememberChatRow = on => { if (on === chatRow) return; chatRow = on; try { localStorage.setItem("chatRow", on ? "1" : "0"); } catch (e) { /* no storage: the row comes in with the app */ } };
const lab = v => (typeof v.label === "function" ? v.label() : v.label);
const tabLink = (v, active) => { const b = v.badge ? v.badge() : null;
  return h("a", { class: "tab", href: href(v.id), "data-key": v.id, "aria-current": v.id === active ? "page" : null }, lab(v), b ? h("span", { class: "tab-badge", "aria-label": `${b} for you` }, b) : null); };
/** The "…" menu's Look part: System / Light / Dark as one segmented control, and Full screen (where the browser can). */
function lookItems(update) {
  const th = getTheme(), pick = t => () => { setTheme(t); update(); };
  return [
    h("div", { class: "menu-sep", role: "presentation", "data-key": "look-sep" }), moreHead("Look"),
    h("div", { class: "menu-seg", "data-key": "look" }, h("div", { class: "seg", role: "radiogroup", "aria-label": "Theme", onkeydown: e => {   // arrows move the choice, as in any radio group
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
        e.preventDefault(); const T = ["auto", "light", "dark"], t = T[(T.indexOf(getTheme()) + d + 3) % 3]; setTheme(t); update();
        requestAnimationFrame(() => document.querySelector(`.seg [data-pick=${t}]`)?.focus()); } },
      ...[["auto", "System", null], ["light", "Light", "sun"], ["dark", "Dark", "moon"]].map(([t, w, ic]) =>
        h("button", { type: "button", role: "radio", "aria-checked": String(th === t), "data-pick": t, title: t === "auto" ? "Follows your system setting" : null, onclick: pick(t) }, ic ? icon(ic) : null, w)))),
    fsDoc.fullscreenEnabled ? h("button", { type: "button", class: "more-i menu-i", role: "menuitem", "data-key": "fullscreen", onclick: () => { NAV.open = false; update(); fsToggle(); } },
      icon("expand"), h("b", null, fsOn() ? "Leave full screen" : "Full screen"), h("kbd", { class: "menu-i-r" }, "F")) : null,
  ];
}
const moreHead = text => h("div", { class: "more-h menu-h", role: "presentation" }, text);
addEventListener("hashchange", () => { NAV.open = false; });
document.addEventListener("click", e => { if (NAV.open && !e.target.closest(".more,dialog.fb")) { NAV.open = false; NAV.update && NAV.update(); } });
addEventListener("keydown", e => { if (e.key === "Escape" && NAV.open) { NAV.open = false; NAV.update && NAV.update(); } });

/** Full or limited, for a sign-in from outside. Limited is loud, since things quietly go missing from the page in it. */
export function modeBadge(mode) {
  const caps = "Allowed: " + (S.app.can || []).join(", ");
  if (mode === "full") {
    const m = Math.ceil((S.app.full_left || 0) / 60);
    return h("span", { class: "top-route", "data-mode": "full", title: `Full mode. It stays on while you use the app, and ends after 30 days with no clicks or typing. ${caps}` },
      m <= 10 ? `full, ${m} min left` : "full");
  }
  if (mode === "expired") return h("a", { class: "top-route", "data-mode": "limited", href: "/cdn-cgi/access/logout", onclick: signInAgain,
    title: `Full mode has ended, so commands, settings and logins are hidden. Sign in again to get them back. ${caps}` }, "Full mode ended · sign in again");
  if (mode === "view") return h("span", { class: "top-route", "data-mode": "limited", title: "Read-only: you can see everything here and type in the box, but nothing you send reaches an agent." }, "Read-only");
  if (mode) return h("span", { class: "top-route", "data-mode": "limited", title: `Your sign-in is limited: you can read, post and stop agents. ${caps}` }, "Limited");
  return h("span", { class: "top-route", title: caps }, can("post") ? "outside access" : "read-only");
}

export function topBar({ views, current, update, nav }) {
  const on = v => (typeof v.tab === "function" ? v.tab() : v.tab);
  const simple = simpleOn();
  const mode = S.app.mode, route = simple || S.app.route !== "outside" ? null : modeBadge(mode);
  const th = getTheme(), app = S.app.app && nav;
  // During the walkthrough only Settings (for Accounts) and Help: no tabs to wander off to before setup is finished. The same bar while a first-ever visit waits to hear which pages there are.
  const setup = app && (S.app.pending || S.app.settings && S.app.settings.setup_done === false);
  NAV.update = update;
  let tabs, row = null, icons = [], extra = null;
  if (!app) { tabs = views.filter(on).map(v => tabLink(v, current)); rememberChatRow(false); }
  else {
    const L = layout(views, nav, on, current);
    row = setup ? null : L.row;
    const inMore = L.more.find(v => v.id === current);
    // The grouped More menu, the same groups as the phone's sheet (core/nav.js moreGroups): every page the bar doesn't show, by where it belongs.
    const about = v => v.about ? (typeof v.about === "function" ? v.about() : v.about) : null;
    const page = v => h("a", { class: "more-i menu-i", role: "menuitem", href: href(v.id), "data-key": v.id, "aria-current": v.id === current ? "page" : null, title: about(v) },
      h("b", null, v.id === "agents" && nav.names && nav.names.agents || lab(v)));   // "All agents", as in the Agents row
    const groups = moreGroups(views, nav, on, L, [...L.main, ...L.icons].map(v => v.id), lab);
    const tools = groups.flatMap(([title, vs], i) => [title ? moreHead(title) : h("div", { class: "menu-sep", role: "presentation", "data-key": "sep-" + i }), vs.map(page)]);   // a heading draws its own rule (.more-h)
    const help = [
      h("a", { class: "more-i menu-i", role: "menuitem", href: HELP, target: "_blank", rel: "noopener", "data-key": "help" }, h("b", null, "User guide")),
      h("button", { type: "button", class: "more-i menu-i", role: "menuitem", "data-key": "tour", onclick: () => { NAV.open = false; update(); startTour(); } }, h("b", null, "Take the tour")),
      h("button", { type: "button", class: "more-i menu-i", role: "menuitem", "data-key": "shortcuts", onclick: () => { NAV.open = false; update(); openShortcuts(); } }, h("b", null, "Keyboard shortcuts"), h("kbd", { class: "menu-i-r" }, "?")),
      canFeedback() ? h("button", { type: "button", class: "more-i menu-i", role: "menuitem", "data-key": "feedback", onclick: () => { NAV.open = false; update(); openFeedback(); } }, h("b", null, "Send feedback"), h("kbd", { class: "menu-i-r" }, FEEDBACK_KEY)) : null,
      h("button", { type: "button", class: "more-i menu-i", role: "menuitem", "data-key": "simple", onclick: () => { NAV.open = false; setSimple(!simple); update(); } },
        h("b", null, simple ? "Show everything" : "Simple view"), h("span", null, simple ? "all the tabs and what's going on behind the scenes" : "just the chat")),
    ];
    const look = lookItems(update);
    tabs = setup ? [] : L.main.map(v => tabLink(v, L.active));
    extra = !setup && !simple && L.active === "comms" ? (TOPX.chat ? TOPX.chat() : app ? h("div", { class: "cm-places", "data-key": "places" }) : null) : null;   // its room is kept while comms.js loads, or the whole page drops 44 px (R67)
    if (L.active === "comms" && !S.app.pending) rememberChatRow(!!extra);
    icons = [...L.icons.filter(v => !setup || v.id === "settings").map(v => { const b = v.badge ? v.badge() : null;
        return h("a", { class: "btn", "data-kind": "icon", href: href(v.id), "data-key": v.id, "aria-label": lab(v), title: lab(v), "aria-current": v.id === L.active || v.id === current ? "page" : null },
          icon(v.icon || v.id), b ? h("span", { class: "more-dot", "aria-label": `${b} for you` }) : null); }),
      h("div", { class: "more pop", "data-key": "more" },
        h("button", { type: "button", class: "btn", "data-kind": "icon", "aria-label": "More views", title: inMore ? `More views (${lab(inMore)} is open)` : "More views", "aria-expanded": String(NAV.open), "aria-haspopup": "menu", "aria-current": inMore ? "page" : null, onclick: () => { NAV.open = !NAV.open; update(); } },
          icon("more"), inMore ? h("span", { class: "more-dot", "aria-hidden": "true" }) : null),
        NAV.open ? scrim(() => { NAV.open = false; update(); }) : null,
        NAV.open ? h("div", { class: "more-m menu", role: "menu", "data-side": "bottom-end" }, setup ? null : tools, look, moreHead("Help"), help) : null)];
  }
  setPageRow(row ? rowItems(row, nav, current, lab) : []);   // the row is drawn in the page's head now (kit.js pageNav), not under this bar
  const bits = setup ? () => null : app ? (simple ? simpleBits : appBits) : statusBits;
  return h("div", null,
    h("div", { class: "top-in" },
      h("a", { class: "brand", href: app ? "#comms" : "#now", "aria-label": (app ? "Home: " : "Now: ") + (brandName() || DEFAULT_NAME), onclick: logoClick }, brandMark()),
      h("nav", { class: "tabs", "aria-label": "Views" }, tabs),
      h("div", { class: "top-status", role: "status" }, route, bits()),
      h("div", { class: "top-icons" }, icons,
        deckSupported() && !app ? h("a", { class: "btn top-deck", "data-kind": "icon", href: "#deck", "data-on": deck.state === "on" ? "1" : null, "data-armed": deck.armed ? "1" : null, "aria-label": deck.armed ? "Deck: full control" : "Deck", title: deck.state === "on" ? "DDJ-FLX4 connected" : "Run this page from a DDJ-FLX4" }, icon("dial")) : null,
        app ? null : button(`Colour theme: ${THEMES.find(x => x[0] === th)[1]}`, () => { cycleTheme(); update(); }, { kind: "icon", icon: th === "light" ? "sun" : th === "dark" ? "moon" : "auto", cls: "theme", title: `Colour theme: ${THEMES.find(x => x[0] === th)[1]}. Auto follows your system setting` }),
        app ? null : fullscreenButton())),   // in the app both live in the "…" menu under Look
    h("div", { class: "top-sub", "aria-hidden": "true" }, bits()),
    extra,
    app ? bandNow(current, update) : null,
    demoNote() || newVersionNote(update) || oldAppNote(update) || starNote(update));   // its own row under the bar, so nothing on the page is covered; one row at a time
}
