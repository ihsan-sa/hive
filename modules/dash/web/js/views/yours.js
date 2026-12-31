// Yours (#yours, and #yours/waits from the home's one line): one serial stream of every exchange the person had, newest day first, a thin
// rule with the conversation's name at each change of thread. An entry opens that post in its conversation, highlighted. The search box
// above it looks only over these exchanges. Built from the board (core/yours.js): the same in every build. The waiting list (#yours/waits) is the one list: the home's All, the menu and the old #needs address all open it.
import { h, lit, titled } from "../core/dom.js";
import { S, can, postsMissing } from "../core/store.js";
import { fillIds, wordsBad } from "../core/oldtext.js";
import { yoursPosts, yoursSearch, yoursItems, yoursText } from "../core/yours.js";
import { waitingOn, rowWords, opensAt, opensIn, askedAt, waitHref, laterSays, waitingLater, waitingMoot, waitingAside, olderWhy, needsN, needsSplit, waitKind, needsKinds, needsKnown, loadNeedsYou, queueOn, whatWaits } from "../core/needs.js";
import { lookA } from "../ui/looka.js";
import { quickPanel, closeQuick, laterButtons, moveTo, moveErr, quickIs, decideBar, decided, doneErr, popup } from "../ui/quick.js";
import { answerer, flat, chatPlace, lineText, rowLift, PART } from "./comms.js";
import { when } from "../ui/when.js";
import { agentRef } from "../ui/refs.js";
import { focusOf, focusName, focusById, railSay, loadFoci } from "../core/foci.js";
import { clock, plural, short, ago, mdPlain, stamp } from "../core/format.js";
import { threadTitle } from "../core/model.js";
import { threadHref, href, go } from "../core/router.js";
import { simpleOn, hiveName } from "../core/simple.js";
import { metrics } from "../templates.js";
import { bar, button, empty, input, pageHeader, scrim, section, waiting } from "../ui/kit.js";
import { waitsMore, waitsStale, waitsStaleRows } from "./waitsmore.js";
import { heldRoom } from "../core/room.js";
import { jump } from "../ui/message.js";

const Y = { q: "", limit: 40, by: "new", menu: false, at: 0, timer: 0, cap: {}, open: "", find: false };   // by: new (newest first) | focus (grouped by focus, the person, 11081355ecce)
const STEP = 60;
// The first read holds only about a day of the log, so an agent's closing word is missing until the older part arrives, and the stream re-orders under the reader (R67).
// Grey rows until it is in, at most HOLD_MS: a slow link gets what is held rather than a page that keeps waiting.
// The waits lists hold the same way for everything their rows are made of (needsKnown), so a row doesn't show old words and then change. A read that fails counts as in.
const HOLD_MS = 4000, HELD_W = ["72%", "54%", "64%", "46%", "68%", "58%", "40%", "62%"];
const heldStream = px => h("div", { class: "yr-stream yr-wait", "data-key": "stream-held", role: "status", style: px ? `min-height:${px}px` : null }, h("span", { class: "vh" }, "Reading\u2026"),
  HELD_W.map((w, i) => h("div", { class: "yr-wait-r", "data-key": "r" + i }, bar("14%", 10), bar(w, 12), bar("38%"))));
// An agent's code plain, not a pill (the Nov 8 handoff §4.6): agentRef with no pill, flattened to a span because the row is a link.
const who = p => (p.from === "person" ? "You" : simpleOn() ? hiveName() : flat(agentRef(p.from, { dot: false }))[0]);

/** #yours/waits: the one list itself (core/needs.js, what the badge counts), each entry with its reason in words, newest first;
 *  the R6 review found the stream of exchanges here didn't say why a thing waited. A search cuts it by the words. */
const waitRows = q => { const k = q.trim().toLowerCase(); return waitingOn().filter(w => (!Y.kind || waitKind(w) === Y.kind || (Y.kind === "blocked" && olderWhy(w))) && (!k || match(k)(w))); };
// The new look splits the list in two (the person, 112814511023): Blocked on you (#yours/waits) and Your thoughts wanted (#yours/thoughts). Set per draw.
const KIND = { blocked: ["Blocked on you", "Nothing is blocked on you.", "Work that can't go on until you act, newest first. Each one opens in its conversation, at that message."],
  thoughts: ["Your thoughts wanted", "No agent is asking for your thoughts.", "Agents would like your view, and the work goes on meanwhile. Newest first; each one opens at its message."] };
// With the queue on (core/needs.js queueOn) the list is in the order of what waits on each, and says so.
const LEAD = { blocked: "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.",
  thoughts: "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message." };
/** What waits now, then Stuff to address: the older ones (core/needs.js olderWhy: a day on work that moved on, two on quiet work),
 *  then Put aside: Later, what the person put off (the person, 1108133400fb, 110813526b10), and the other three kinds, as small headings in
 *  one fold (a4e94, 122702182358). Each part under the first is a shut fold with its count, so the page is what waits now; a search shows
 *  them open, as its matches may be in any. Blocked on you holds the older ones of both kinds,
 *  the number the home's Stuff to address gives, and the summary's own folds (views/waitsmore.js). */
function waitParts(rows, ctx, more) {
  const now = rows.filter(w => !olderWhy(w)), old = rows.filter(w => olderWhy(w));
  const later = putOff(waitingLater, Y.q), moot = putOff(waitingMoot, Y.q), aside = putOff(waitingAside, Y.q);
  const part = (k, title, lead, list, kind) => !list.length ? [] : !Y.q ? [section({ title, key: "yr-" + k, fold: true, summary: String(list.length) },
    lead ? h("p", { class: "meta", "data-key": k + "-l" }, lead) : null, grouped(list, kind || k, ctx))] : [
    h("h2", { class: "sec-t yr-older", "data-key": k + "-h" }, title, ` \u00b7 ${list.length}`),
    lead ? h("p", { class: "meta", "data-key": k + "-l" }, lead) : null, grouped(list, kind || k, ctx)];
  const off = [["later", "Later", queueOn() ? "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn." : "You put these off. They stay out of the count until you bring one back.", later],
    ["aside", "Probably not yours now", "Not in the count. Each says why; Show again keeps it on your list.", aside],
    ["moot", "Not needed", "You or an agent said these aren't needed. They're kept here in case you want one back.", moot]];
  const stale = more && !Y.q ? waitsStaleRows(ctx) : { n: 0 }, n = off.reduce((k, o) => k + o[3].length, stale.n);
  const small = (k, title, count, ...body) => count ? h("div", { "data-key": "yr-" + k }, h("h3", { class: "yr-gt" }, title, h("span", { class: "meta" }, " \u00b7 " + count)), body) : null;
  const put = n && !Y.q ? section({ title: "Put aside", key: "yr-put", fold: true, summary: String(n) }, off.map(([k, title, lead, list]) => [
    small(k, title, list.length, h("p", { class: "meta", "data-key": k + "-l" }, lead), grouped(list, k, ctx)),
    k === "aside" ? small("stale", "Probably no longer needs you", stale.n, stale.body) : null])) : null;
  return h("div", { "data-key": "wparts" },
    now.length ? grouped(now, "waits", ctx) : h("p", { class: "meta" }, Y.kind ? KIND[Y.kind][1] : rows.length ? "Nothing new waits on you." : "Nothing waits on you."),
    ...part("older", "Stuff to address", queueOn() ? "Not in the count: what comes next, in the same order. Answer one above and the next moves up." : "Not in the count: asks that sat a day while their work moved on (likely obsolete), or two days on quiet work. Go through them when you have time.", old),
    ...(Y.q ? off.flatMap(o => part(...o)) : [more ? more(put) : put]));
}
const match = q => { const k = q.trim().toLowerCase(); return w => !k || `${threadTitle(opensIn(w))} ${rowWords(w)} ${w.text || ""}`.toLowerCase().includes(k); };
const putOff = (src, q) => src().filter(w => (!Y.kind || waitKind(w) === Y.kind) && match(q)(w));
const focusFor = w => w.focus || focusOf(w.th) || "";
/** By focus: one small heading per focus, in the order its newest item came, then that focus's items newest first (with the queue on, both in its order). */
function grouped(rows, key, ctx) {
  if (Y.by !== "focus") return waitList(rows, key, ctx);
  const g = new Map();
  for (const w of queueOn() ? rows : [...rows].sort((a, b) => (b.t || 0) - (a.t || 0))) { const f = focusFor(w); if (!g.has(f)) g.set(f, []); g.get(f).push(w); }
  return h("div", { class: "yr-groups", "data-key": key + "-g" }, [...g].map(([f, ws]) => h("div", { class: "yr-group", "data-key": key + ":f:" + f },
    h("h3", { class: "yr-gt" }, f ? lit(focusName(f)) : (lookA() ? "No project" : "No focus"), h("span", { class: "meta" }, " \u00b7 " + ws.length)), waitList(ws, key, ctx))));
}
const WHY = { moved: "its work moved on", quiet: "quiet work" };
/** A row the app words itself ("The agent stopped with an error") is looked up in the reader's language; every other row is somebody's own words, drawn as written. */
const appSaid = w => !w.say && w.src === "live" && !!w.st && w.st.key !== "asks" && w.st.key !== "foryou";
const asSaid = (w, x) => (appSaid(w) ? x : lit(x));
const whyOf = (w, key) => whatWaits(w) || (key === "older" ? WHY[olderWhy(w)] : null);
const OFF = new Set(["later", "moot", "aside"]), BACK = k => (k === "aside" ? "Show again" : "Bring back");
function waitList(rows, key = "waits", ctx) {
  const post = can("post");
  // R78: on a phone each list opens on its first rows; the rest is one tap away. Four, not six: with four lists full, six made a page of 5,900 px.
  const cap = innerWidth < 640 ? (Y.cap[key] || 4) : Infinity, left = rows.length - cap;
  const shown = left > 0 ? rows.slice(0, cap) : rows;
  const ul = lookA() ? h("ul", { class: "cm-needs yr-needs", "data-key": key }, shown.map(w => rowA(w, key, ctx, post))) : h("ul", { class: "list yr-waits", "data-dense": "", "data-key": key }, shown.map(w => {
    const ans = post && !OFF.has(key) ? answerer(w) : null, why = whyOf(w, key), lf = rowLift(w), at = opensIn(w);
    const there = lf.th && threadTitle(lf.th) !== threadTitle(at) ? `in ${threadTitle(lf.th)}` : null;   // a trailing ", in #thread" goes to the meta, as on the card; the row is one link, so plain words here
    return h("li", { class: "lr yr-w", "data-key": "w:" + (w.key || w.th) + (w.nth || "") },
      h("a", { class: "lr-in", href: waitHref(w), title: opensAt(w) ? "Open it in the conversation, at that message" : "Open the conversation" },
        h("div", { class: "lr-t" }, h("b", null, titled(threadTitle(at))), h("span", { class: "meta" }, [why, askedAt(w) ? ago(askedAt(w)) : "", there].filter(Boolean).join(" \u00b7 "))),
        h("div", { class: "lr-x clamp-2" }, lf.text ? asSaid(w, railSay(lf.text, 400)) : "Waits on you"),
        laterSays(w) ? h("div", { class: "meta" }, laterSays(w)) : null),
      post ? h("div", { class: "yr-wb" },
        OFF.has(key) ? button(BACK(key), () => { moveTo(w, "back"); ctx && ctx.update(); }, { size: "s", kind: "quiet" })
          : [laterButtons(w), ans ? h("button", { type: "button", class: "btn cm-need-a", "data-size": "s", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), onclick: ans }, "Answer") : null]) : null, post ? moveErr(w) : null);
  }));
  return left > 0 ? h("div", { class: "yr-capped", "data-key": key + "-c" }, ul, h("div", { class: "lr-more", "data-key": key + "-more" }, button(`Show ${Math.min(left, 20)} more`, () => { Y.cap[key] = cap + 20; ctx && ctx.update(); }, { kind: "quiet", size: "s" }))) : ul;
}

/** Look A draws the list as plain lines on one sheet: the sentence and its time. A press on a line opens it in place, one at a time, with its
 *  project, its conversation (the link opens it at that message), what waits on it, and the same buttons as the home's row (ui/quick.js decideBar).
 *  Cards with every button showing were too much at once (the person, 1226014358f5). Put-off ones have Bring back in the same place. */
function rowA(w, key, ctx, post) {
  const off = OFF.has(key), open = post && !off ? answerer(w) : null, lf = rowLift(w), why = whyOf(w, key), asked = askedAt(w), at = opensIn(w);
  const inTh = lf.th && threadTitle(lf.th) !== threadTitle(at) ? lf.th : null;   // a trailing ", in #thread" goes beside the name, as on the home
  const id = key + ":" + (w.key || w.th) + (w.nth || ""), pressed = Y.open === id, on = pressed || (!!post && !!(moveErr(w) || (!off && (decided(w) || doneErr(w)))));   // a line that is sending, or couldn't, stays open and says so
  const pf = Y.by === "focus" ? null : focusById(w.focus || focusOf(w.th)), ptag = pf && !pf.misc ? h("a", { class: "cm-need-pj", href: href("focus", pf.id) }, lit(focusName(pf))) : null;
  const dot = () => h("span", { "aria-hidden": "true" }, "\u00b7");
  return h("li", { class: "cm-need yr-w", "data-key": "w:" + (w.key || w.th) + (w.nth || ""), "data-dec": "", "data-shown": on ? "" : null },
    h("div", { class: "yr-line" },
      h("button", { type: "button", class: "yr-tap", "aria-expanded": String(on), "aria-label": lf.text ? mdPlain(lf.text) : "Waits on you", onclick: () => { Y.open = pressed ? "" : id; ctx && ctx.update(); } }),
      h("p", { class: "cm-need-q" }, lf.text ? asSaid(w, on ? lineText(lf.text, { pill: false }) : flat(lineText(lf.text, { pill: false }))) : "Waits on you"), asked ? when(asked) : null),
    on ? h("p", { class: "cm-need-m meta" }, ptag ? [ptag, dot()] : null,
      h("a", { class: "th", href: waitHref(w), title: opensAt(w) ? "Open it in the conversation, at that message" : "Open the conversation" }, titled(threadTitle(at))),
      inTh ? [" in ", h("a", { class: "th", href: waitHref(w, inTh) }, titled(threadTitle(inTh)))] : null,
      why ? [dot(), h("span", null, why)] : null) : null,
    on && off && laterSays(w) ? h("p", { class: "meta" }, laterSays(w)) : null,
    !on ? null : off ? (post ? h("div", { class: "cm-need-b cm-need-dec" }, button(BACK(key), () => { moveTo(w, "back"); ctx && ctx.update(); }, { size: "s", kind: "quiet" }), moveErr(w)) : null)
      : open ? h("div", { class: "cm-need-b cm-need-dec" }, decideBar(w, open)) : null);
}

function entry(p) {
  if (p.cut) fillIds([p.id]);
  const open = e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); jump(p.id); };
  return h("a", { class: "yr-e", "data-key": "y:" + p.id, "data-who": p.from === "person" ? "me" : "agent", href: threadHref(p.th), onclick: open, title: "Open it in the conversation" },
    h("span", { class: "yr-h" }, h("b", null, who(p)), h("time", { class: "meta", datetime: new Date(p.t).toISOString() }, clock(p.t))),
    h("span", { class: "yr-x" }, yoursText(p) ? lit(railSay(yoursText(p), 420)) : "(no text)"));
}

function stream(items, ctx) {
  const shown = items.slice(0, Y.limit);
  while (shown.length && !shown[shown.length - 1].post) shown.pop();   // never end on a day or a rule with nothing under it
  const more = items.length - shown.length, left = items.slice(shown.length).filter(it => it.post).length;
  return h("div", { class: "yr-stream", "data-key": "stream" },
    ...shown.map(it => it.day ? h("div", { class: "yr-day", "data-key": it.key, role: "heading", "aria-level": "2" }, h("span", null, it.day))
      : it.thread ? h("div", { class: "yr-rule", "data-key": it.key }, h("a", { class: "yr-rule-n", href: threadHref(it.thread), title: "The whole conversation" }, it.name))
      : entry(it.post)),
    more ? h("div", { class: "lr-more", "data-key": "more" }, button(`Show ${Math.min(left, STEP)} more`, () => { Y.limit += STEP; ctx.update(); }, { kind: "quiet", size: "s" })) : null);
}

function page(ctx) {
  const waits = ctx.arg === "waits" || ctx.arg === "thoughts";
  if (waits && !simpleOn()) { loadFoci(); loadNeedsYou(); }   // what the rows and their sentences come from; each reads at most every few minutes
  const held = !(waits ? needsKnown() : S.history) && !Y.q && !S.failed && performance.now() - Y.at < HOLD_MS;   // a failed read has nothing coming: say so now
  Y.kind = waits && lookA() ? (ctx.arg === "thoughts" ? "thoughts" : "blocked") : null;
  const all = yoursPosts(), base = waits ? waitRows("") : all, rows = waits ? waitRows(Y.q) : Y.q ? yoursSearch(Y.q, all) : all;
  const threads = new Set(rows.map(p => (waits ? opensIn(p) : p.th))).size;
  const title = Y.kind ? KIND[Y.kind][0] : waits ? "Waits on you" : "Yours";
  const lead = Y.kind ? (queueOn() ? LEAD[Y.kind] : KIND[Y.kind][2]) : waits
    ? queueOn() ? "What waits on you, what holds up the most first: each one opens in its conversation, at that message." : "What waits on you, newest first: each one opens in its conversation, at that message."
    : "Every exchange you had, newest first: what you said, what was said to you, and each agent's answer. An entry opens in its conversation, at that message.";
  const split = needsSplit();   // the switch below counts the recent ones only: say both halves, so 5 there and 47 here don't look like a mistake
  const halves = (a, b) => (queueOn() ? `${a} in front, ${b} next` : `${a} recent, ${b} older`);
  const meta = !base.length || (Y.kind && !Y.q) ? null : Y.q ? `${plural(rows.length, "match", "matches")} of ${base.length}` : Y.kind ? `${halves(rows.filter(w => !olderWhy(w)).length, rows.filter(w => olderWhy(w)).length)}, in ${plural(threads, "conversation")}` : waits ? `${halves(split.recent, split.older)}, in ${plural(threads, "conversation")}` : `${plural(base.length, "exchange")} in ${plural(threads, "conversation")}`;
  // One switch between the two lists (the Nov 8 handoff §4.2).
  const n = held ? 0 : needsN();
  const kn = Y.kind ? (held ? { blocked: 0, thoughts: 0 } : needsKinds()) : null, segB = (on, to, label, c) => h("button", { type: "button", class: "seg-b", "data-key": "k:" + (to || "all"), "aria-pressed": String(on), onclick: () => go("yours", to) }, label, c ? h("i", { class: "n" }, String(c)) : null);
  const actions = Y.kind ? h("span", { class: "seg yr-seg", role: "group", "aria-label": "Show" },
    segB(Y.kind === "blocked", "waits", "Blocked", kn.blocked), segB(Y.kind === "thoughts", "thoughts", "Thoughts", kn.thoughts), segB(false, undefined, "Everything"))
    : h("span", { class: "seg yr-seg", role: "group", "aria-label": "Show" },
    h("button", { type: "button", class: "seg-b", "data-key": "s:all", "aria-pressed": String(!waits), onclick: () => go("yours") }, "Everything"),
    h("button", { type: "button", class: "seg-b", "data-key": "s:waits", "aria-pressed": String(waits), onclick: () => go("yours", "waits") }, "Waits on you", n ? h("i", { class: "n" }, String(n)) : null));
  const ORDER = [["new", queueOn() ? "What waits on it" : "Newest first"], ["focus", (lookA() ? "By project" : "By focus")]];
  // aria-haspopup lets popup.js put keyboard focus in the menu and back on the button after Escape (drive_app_keys part 3).
  const menuButton = (b, open) => { b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", String(!!open)); return b; };
  const order = waits ? h("span", { class: "yr-order", style: "position:relative" },
    menuButton(button(queueOn() ? (lookA() ? "Order: by what waits on it, or by project" : "Order: by what waits on it, or by focus") : (lookA() ? "Order: newest first, or by project" : "Order: newest first, or by focus"), () => { Y.menu = !Y.menu; ctx.update(); }, { kind: "icon", size: "s", icon: "filter", cls: "yr-sort" }), Y.menu),
    Y.menu ? [scrim(() => { Y.menu = false; ctx.update(); }), h("div", { class: "menu", role: "menu", "data-side": "bottom-end", "data-key": "yr-menu" }, ORDER.map(([k, l]) =>
      h("button", { type: "button", class: "menu-i", role: "menuitemradio", "aria-checked": String(Y.by === k), onclick: () => { Y.by = k; Y.menu = false; ctx.update(); } }, l)))] : null) : null;
  // The two lists keep their search behind an icon beside the switch; it stays open while it holds words.
  const finding = !Y.kind || Y.find || !!Y.q;
  const find = Y.kind ? button("Search this list", () => { Y.find = !finding; if (!Y.find) Y.q = ""; ctx.update(); if (Y.find) requestAnimationFrame(() => { const el = document.querySelector("#main .yr-search input"); if (el) el.focus(); }); }, { kind: "icon", size: "s", icon: "search", cls: "yr-find" }) : null;
  if (find) find.setAttribute("aria-expanded", String(finding));
  const search = !finding ? null : h("div", { class: "yr-tools", "data-key": "tools" }, h("div", { class: "yr-search", "data-key": "search" },
    input({ type: "search", value: Y.q, placeholder: waits ? (lookA() ? "Search what is blocked on you" : "Search what waits on you") : "Search your exchanges", "aria-label": "Search your exchanges",
      oninput: e => { Y.q = e.target.value; Y.limit = 40; ctx.update(); } }),
    waits ? h("div", { class: "seg yr-by", role: "group", "aria-label": "Order" }, ORDER.map(([k, l]) =>
      h("button", { type: "button", class: "seg-b", "aria-pressed": String(Y.by === k), onclick: () => { Y.by = k; ctx.update(); } }, l))) : null), Y.kind ? null : order);
  const more = waits && !held && !Y.q && Y.kind !== "thoughts" ? aside => waitsMore(ctx, aside) : null;   // the summary's folds, under Blocked on you
  const body = !S.live && !S.posts.length ? waiting(S.failed, "Reading…", "your exchanges")
    : !rows.length && !(waits && (waitingLater().length || waitingMoot().length || waitingAside().length || (more && (waitsMore(ctx) || waitsStaleRows(ctx).n)))) ? empty(postsMissing() ? PART : Y.q ? (wordsBad(Y.q.split(/\s+/)) ? "Older messages didn't load." : "Nothing of yours has those words.") : Y.kind ? KIND[Y.kind][1] : waits ? "Nothing waits on you." : "No exchanges yet. What you say in Chat, and what is said to you, shows up here.")
    : waits ? waitParts(rows, ctx, more) : stream(yoursItems(rows), ctx);
  const px = waits ? heldRoom("yours-" + (Y.kind || "waits"), '[data-key="wparts"]', { settled: !held && !!needsKnown(), usual: !Y.q })
    : heldRoom("yours", ".yr-stream", { settled: !held && !!S.history, usual: !Y.q && Y.limit === 40 });
  const pg = metrics({ header: pageHeader({ title, hint: lead, actions: Y.kind ? h("span", { class: "yr-acts" }, actions, find, order) : actions, after: search }), sections: [postsMissing() && S.posts.length ? h("p", { class: "meta", role: "status", "data-tone": "warn", "data-key": "older-note" }, `Older messages didn't load, so anything from before ${stamp(S.posts[0].t)} may be missing here.`) : null, waits && !held ? waitsStale() : null, held && !Y.kind ? h("p", { class: "meta yr-meta", "data-key": "meta" }, "\u00a0") : meta ? h("p", { class: "meta yr-meta", "data-key": "meta" }, meta) : null, held ? heldStream(px) : body, waits && !(S.live && S.app.app) ? quickPanel(ctx.update) : null].filter(Boolean) });
  pg.setAttribute("data-view", "yours");   // centred at the reading width (the Nov 8 handoff §4.1)
  return pg;
}

export default chatPlace("yours", {
  id: "yours", label: "Yours", about: "every exchange you had, newest first",
  tab: true,
  enter(ctx) { Y.limit = 40; Y.menu = false; Y.open = ""; Y.find = !!Y.q; Y.at = performance.now(); clearTimeout(Y.timer); if (!S.history || !needsKnown()) Y.timer = setTimeout(ctx.update, HOLD_MS + 20); ctx.update(); },
  render(ctx) { return page(ctx); },
  // The waiting list left open reads the summary and the foci again; page() itself reads them only when something redraws it.
  poll: { every: 5 * 60e3, run(ctx) { if ((ctx.arg === "waits" || ctx.arg === "thoughts") && !simpleOn() && needsKnown()) Promise.all([loadNeedsYou(true), loadFoci()]).then(() => ctx.update()); } },
  escape: ctx => { if (closeQuick()) return; if (Y.menu) { Y.menu = false; ctx && ctx.update(); } else if (Y.open) { const li = document.activeElement?.closest("#main .yr-w[data-shown]"), key = li ? li.dataset.key : ""; Y.open = ""; ctx && ctx.update();
    if (key) requestAnimationFrame(() => { const b = document.querySelector(`#main .yr-w[data-key="${CSS.escape(key)}"] .yr-tap`); if (b) b.focus({ preventScroll: true }); }); } },   // Escape closes the Order menu too (WCAG 2.1.2)
  leave() { clearTimeout(Y.timer); closeQuick(); },
});
