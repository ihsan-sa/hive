// The Focus page (#focus/<id>, #focus/misc): one focus a level deeper than its home card. Its summary in full (Now, Lately),
// what waits on the person in it, the agents' to-do list, its conversations, who is on it now and in the last day, and its numbers.
// A focus is an abstraction for the person (person-doc-2026-11-07): the rail's By focus view and the home's cards open it.
// Stats hide in simple mode. Misc is the unfiled conversations: a plain list, no summary, no to-do.
// It shows in the chat's layout (comms.js inChat), where a conversation would: the rail beside it, its focus marked there.
import { h, tr, lit, titled } from "../core/dom.js";
import { LOC } from "../core/format.js";
import { S, can, post } from "../core/store.js";
import { threadTitle, agentOn, threadRun, threadParent } from "../core/model.js";
import { plural, dur, ago } from "../core/format.js";
import { href, go, threadHref } from "../core/router.js";
import { simpleOn, plainName } from "../core/simple.js";
import { button, empty, statusWord, section, waiting } from "../ui/kit.js";
import { icon } from "../ui/icons.js";
import { agentRef } from "../ui/refs.js";
import { openPreview, fileHref } from "../ui/preview.js";
import { docsOf, docLink } from "../ui/docs.js";
import { loadFoci, fociFailed, focusById, focusOf, threadsOf, needsOf, askedOf, yoursN, agentsOf, stateOf, pills, plainPills, needSource, scrub, focusName, MISC, FOCI_EVERY, activityOf, shareOf, fractionWords, pct, usd, leadOf, pageSince, newSince, hiddenAsks, markSeen } from "../core/foci.js";
import { waitingLater, waitingAside, laterSays, rowWords, waitKind, askedAt } from "../core/needs.js";
import { archived } from "../ui/threadmeta.js";
import { newChatIn, answer, focusComposer } from "../ui/composer.js";
import { boxOrigin } from "../ui/rootbox.js";
import { inChat, chatEscape, chatLeave, answerer, summaryWait, sumLines, lineText, flat, liftIn, rowLift, updatedAt, rowStand, newMark, leadWord, focusMore, popMenu, menuIs, closeRowMenu, renameFocusDialog, retireFocusDialog } from "./comms.js";
import { quickIs, laterButtons, moveTo, moveErr, decideBar, popup } from "../ui/quick.js";
import { when, exact } from "../ui/when.js";
import { linked, plainUrl, webLink } from "../ui/weblink.js";
import { yoursPosts, yoursText, answeredAfter, stillStands } from "../core/yours.js";
import { railSay, foci } from "../core/foci.js";
import { jump } from "../ui/message.js";
import { openQuick } from "../ui/quick.js";
import { uploadFile } from "../core/upload.js";
import { loadTiers, pauseOf, askPause, pausedStrip, projectControls, PAUSE_SAYS } from "../ui/worktiers.js";
import { lookA } from "../ui/looka.js";
import { tracks, trackBlocks, tracksOn, personTimes, newTrackDialog } from "../ui/tracks.js";
import { mergeDialog, splitDialog, historySec, mergedNote, mergedTo } from "../ui/pjmoves.js";
import { storySec, happenedAt } from "../ui/pjstory.js";

const idOf = arg => (arg === "misc" ? null : arg);
const say = t => (simpleOn() ? plainPills(t) : pills(t));
const FP = { more: false, yours: 3, mine: false, sent: [], brief: null, typed: {} };   // typed: the steer box's unsent words per focus, kept for the session (WCAG 3.3.7)   // sent: what the steer box sent from this page, with its state   // the Quiet and archived conversations, shown on asking (this page only)

/** Start a new conversation already tagged with this focus: the composer carries the tag and posts it with the first message. */
export function newIn(id, track) { newChatIn(id, track); go("comms", "~new"); }   // track: a named track in it (ROUTING.md step 3)

// The page, v3 (designs/ui-redesign-v3/V3-HANDOFF.md 3b): a header with the state and aim, then a main column (Needs you first, Now,
// To do, Lately, Conversations) and a side column (Agents, Activity). Every line full length: the card clamps, the page doesn't.
const head = (title, note, more) => h("div", { class: "fp-h" }, h("h2", null, title), note ? h("span", { class: "sec-n" }, note) : null, more || null);
const sec = (key, cls, title, note, ...kids) => h("section", { class: ["fp-sec", cls], "data-key": "fp-" + key, "aria-label": title, tabindex: "-1" }, head(title, note), ...kids);

// A conversation on the focus page: its mark, title and time, and under them where it stands in the word and the line the top of its chat leads with
// (comms.js rowStand; HA-11 review: this row said "paused", "waiting" and "failed, not fixed" where the chat said Stopped, Waiting on others and Blocked).
// The line is the stand's own words. In the app and simple looks they name each agent already (model.js labelCodes), so nothing here makes a pill: pills()
// took the code out of a path too, and "tmp/a9e03/out.csv" read "tmp/an agent/out.csv" on this page alone (test/drive_stand_words.mjs). The developer
// look keeps its codes, as links. Ids the person cannot read are out of the line already (comms.js standSay), and pills() takes them out there.
function threadRow(r) {
  const d = S.threads.get(r.th), x = rowStand(r.th), s = x.s;
  return h("li", { class: "lr", "data-key": "th:" + r.th }, h("a", { class: "lr-in", href: threadHref(r.th) },
    h("span", { class: "lr-t" }, x.mark, h("b", null, titled(threadTitle(r.th))), x.fresh, d ? when(d.last, "t") : null),
    s ? h("span", { class: "lr-x clamp-1", title: x.line }, x.word, s.why ? [" \u00b7 ", s.why] : null, s.text ? [" \u00b7 ", S.app && S.app.app ? s.text : pills(s.text)] : null) : null));
}
// A box the person can tick (the person, 110812372f5e): it marks the item done for the agents (the focus check done command), an untick reopens it.
// One that couldn't be saved comes undone and says so under the item, until the next press (drive_need_down.mjs).
const TICK_ERR = new Map();   // the item's id -> the line
function tick(c, ctx) {
  TICK_ERR.delete(c.id);
  const was = c.done, wok = c.ok; c.done = was ? null : Date.now() / 1e3; c.ok = null; ctx.update();
  return post("/api/focus", { check: c.id, done: !was }).then(() => loadFoci(true), e => { c.done = was; c.ok = wok; TICK_ERR.set(c.id, tr("Couldn't save that:") + " " + tr(String((e && e.message) || "can't reach the server").replace(/\.$/, "")) + "."); }).then(() => ctx.update());
}
const box = (c, ctx) => ctx && can("post") ? h("input", { type: "checkbox", class: "fp-box", checked: !!c.done, "aria-label": (c.done ? "Reopen: " : "Mark done: ") + c.text, onchange: () => tick(c, ctx) })
  : h("span", { class: "fp-box", "aria-hidden": "true" }, c.done ? "✓" : "");
// The person's tick waits for an agent (the person, 1108133400fb): it stays in the list, ticked, "an agent will check it", until
// an agent confirms it (the focus check confirm command) or reopens it with a why. Confirmed and agent-done steps sit last, struck through.
const finished = c => c.done && (c.ok || c.ok === undefined);   // ok undefined: a server from before the confirm step
const todoNote = c => TICK_ERR.has(c.id) ? h("span", { class: "fp-tnote", role: "status", "data-state": "failed" }, TICK_ERR.get(c.id)) : c.done && !finished(c) ? h("span", { class: "fp-tnote" }, "ticked by you · an agent will check it")
  : !c.done && c.why ? h("span", { class: "fp-tnote" }, "reopened: " + c.why) : null;
// A web address in a to-do is a link, and so is the one it carries (focus check add --link), named by its site. ui/weblink.js: an address that hides where it goes stays text.
// The words are the "Open on claude.ai" every language already has, with the site put in.
const withLinks = parts => [parts].flat().flatMap(x => (typeof x === "string" ? linked(x) : [x]));
const todoLink = c => { const u = c.link && !c.done && plainUrl(c.link); return u ? h("span", { class: "fp-tnote" }, webLink(c.link, tr("Open on claude.ai").replace("claude.ai", u.host))) : null; };
const todoList = (rows, id, ctx) => h("ul", { class: "fp-todo" }, rows.map(c => h("li", { "data-key": "c:" + (c.id || c.text), "data-done": finished(c) ? "" : null, "data-ticked": c.done && !finished(c) ? "" : null }, box(c, ctx),
  h("span", null, withLinks(say(scrub(c.done ? c.text.replace(/^For you:\s*/i, "") : c.text))), c.focus && c.focus !== id ? h("span", { class: "meta" }, " · ", focusName(c.focus)) : null, todoLink(c), todoNote(c)), c.done ? when(c.done * 1e3, "t", "ticked") : h("span"))));
// An open to-do that goes stale (focus check add --top HOURS: the day's X post) comes first until then, the newest of several on top; the rest keep their order.
const isTop = c => !c.done && c.top > Date.now() / 1e3;
const openFirst = checks => { const o = checks.filter(c => !finished(c)); return [...o.filter(isTop).reverse(), ...o.filter(c => !isTop(c))]; };
const todoSec = (checks, id, ctx) => {
  const open = openFirst(checks), fin = checks.filter(finished).sort((a, b) => b.done - a.done);
  return [open.length ? null : h("p", { class: "fp-calm" }, "Everything on the list is done."), todoList([...open, ...fin], id, ctx)];   // done ones inline, struck through, last
};

// A line written since the person last looked at this page is marked (core/foci.js pageSince): a bar on the row, "New:" for a screen reader.
const tl = (kind, lines, since) => h("ol", { class: "fp-tl" }, lines.map(l => { const nw = newSince(l.at, since);
  return h("li", { class: "fp-ev", "data-kind": kind, "data-new": nw ? "" : null, "data-key": kind + ":" + l.text.slice(0, 80) }, when(l.at, "t") || h("span"), h("span", { class: "fp-ev-x" }, nw ? newMark() : null, lineText(l.text))); }));

/** In short (core/foci.js leadOf): where the focus stands against its aim, in the agents' one or two sentences. First on the page, before any list. */
function shortSec(lead, since) {
  if (!lead) return null;
  const nw = newSince(lead.since, since);
  return h("section", { class: "fp-sec fp-short", "data-key": "fp-short", "data-new": nw ? "" : null, "aria-label": "In short" },
    head("In short", null, h("span", { class: "fp-by meta" }, lead.from ? ["by ", simpleOn() ? plainName(lead.from) : agentRef(lead.from, { pill: true }), " \u00b7 "] : null, when(lead.at, "t"))),
    h("p", { class: "fp-short-x" }, nw ? newMark() : null, lineText(lead.body, { topic: false })));
}
/** A part of the since line takes the reader to its section and puts the keyboard there: Lately sits under the conversations, a long way down a busy page. */
const toSec = (key, text) => h("button", { type: "button", class: "linkbtn fp-jump", "data-to": key, onclick: (e, el) => {
  const s = el.closest(".fp")?.querySelector(`[data-key="fp-${key}"]`); if (!s) return;   // el: the button (a delegated handler's event has the document as currentTarget)
  s.focus({ preventScroll: true }); s.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } }, text);
/** What changed on the page since the person last looked, in one line, so a page they know says so and a page with news says where it is.
 *  Nothing on a first visit (since null): a page of marks says nothing. n: {lead, now, lately, asks, convs}. */
function sinceLine(since, n) {
  if (!since) return null;
  const parts = [n.lead ? "the In short" : null, n.asks ? toSec("needs", plural(n.asks, "thing") + " for you") : null, n.now ? toSec("now", `${n.now} in Now`) : null, n.lately ? toSec("lately", `${n.lately} in Lately`) : null].filter(Boolean);
  const convs = n.convs ? [toSec("convs", plural(n.convs, "conversation")), ` ${n.convs === 1 ? "has" : "have"} new messages`] : null;
  // One sentence with the time in it, said once: "New since you last looked 22h ago: 2 in Now; 3 conversations have new messages."
  const at = h("time", { datetime: new Date(since).toISOString(), title: "You last looked " + exact(since) }, ago(since));
  // Each part keeps the mark after it: a button is a box a line may break after, and a phone's second line began "; 11 conversations"
  const nw = (...k) => h("span", { style: "white-space:nowrap" }, k), last = parts.length - 1;
  const list = parts.flatMap((x, i) => i < last ? [nw(x, ","), " "] : [nw(x, convs ? ";" : ".")]);
  const said = parts.length ? ["New since you last looked ", at, ": ", list, convs ? [" ", convs, "."] : null]
    : convs ? ["Nothing new in the summary since you last looked ", at, "; ", convs, "."] : ["Nothing new here since you last looked ", at, "."];
  return h("p", { class: "fp-since", "data-key": "fp-since", "data-new": parts.length ? "" : null }, said);
}

/** One waiting item on the page: the whole row a button that opens the quick-answer panel; a plain row where this address can't post. */
function askRow(w, src, ctx, since) {
  const open = answerer(w), lf = rowLift(w), th = lf.th || (w.src !== "summary" && S.threads.has(w.th) ? w.th : null);
  const d = w.post && S.threads.get(w.th), p = d ? d.posts.find(x => x.id === w.post) : null, by = (w.st && w.st.who) || (p && p.from) || null;
  const body = [h("span", { class: "fp-ask-x" }, flat(lineText(lf.text))),
    h("span", { class: "fp-ask-m" }, h("span", null, th ? threadTitle(th) : src), by && by !== "person" ? (simpleOn() ? h("span", null, "· " + plainName(by)) : h("span", null, "· ", flat(agentRef(by, { pill: true })))) : null, askedAt(w) ? h("span", null, "· ", when(askedAt(w), "t")) : null),
  ];
  const key = (w.key || w.th + ":" + (w.post || w.src)) + (w.nth || ""), nw = newSince(w.t, since) ? "" : null;
  if (nw === "") body[0].prepend(newMark());
  if (!open) return h("li", { "data-key": key, "data-new": nw }, h("div", { class: "fp-ask" }, body));
  return h("li", { "data-key": key, class: "fp-ask-li", "data-new": nw }, h("button", { type: "button", class: "fp-ask", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), title: "Answer: " + rowWords(w), onclick: open }, body),
    h("div", { class: "fp-ask-b" }, laterButtons(w), h("button", { type: "button", class: "btn cm-need-a", "data-size": "s", "aria-haspopup": popup(), onclick: open }, "Answer")), moveErr(w));
}

/** Later (the person, 1108133400fb): what they put off here, out of the home and its count, each with Bring back. */
function laterSec(id, ctx) {
  const ls = [...[...waitingLater(), ...waitingAside()].filter(w => (w.focus || focusOf(w.th) || null) === (id || null) || (w.later && w.later.focus === id)), ...hiddenAsks(focusById(id), { later: true })];
  if (!ls.length) return null;
  return section({ title: `Later · ${ls.length}`, key: "fp-later:" + (id || "misc"), fold: true },
    h("ul", { class: "fp-later" }, ls.map(w => h("li", { class: "fp-later-i", "data-key": "l:" + (w.key || w.th + (w.post || "")) + (w.nth || "") },
      h("span", { class: "fp-ask-x" }, flat(lineText(rowWords(w))), laterSays(w) ? h("span", { class: "meta" }, " ", laterSays(w)) : null), w.later && w.later.at ? when(w.later.at * 1e3, "t") : null,
      can("post") ? button(w.later && w.later.aside ? "Show again" : "Bring back", () => { moveTo(w, "back"); ctx.update(); }, { size: "s", kind: "quiet" }) : null, moveErr(w)))));
}

/** Yours here (the person, 11081533a572): the Yours page cut to this focus, what was said to the person in its conversations (and,
 *  on asking, what they said), newest first. Reply opens the conversation in the side panel at that message, to answer from here. */
export const replyWait = (p, id) => ({ th: p.th, post: p.id, text: yoursText(p), t: p.t, src: "reply", focus: id || null, key: "r:" + p.id });
/** Steer the whole focus: a message to its own conversation, for whoever keeps it (the same path as answering the summary's asks). */
function steer(f, el, ctx) {
  const text = el.value.trim(); if (!text) return;
  FP.sent.push({ f: f.id, it: answer(f.thread || f.id, text, { to: f.id }) }); el.value = ""; delete FP.typed[f.id]; ctx.update();
}
const sentWord = it => (it.state === "failed" ? "Couldn't send" : it.state === "sent" ? "Sent" : "Sending…");
const STEER_SAYS = () => (lookA() ? "Goes to the project's own conversation, for whoever keeps it. To steer one piece of work, reply to it below." : "Goes to the focus's own conversation, for whoever keeps it. To steer one piece of work, reply to it below.");   // asked at each draw: looka.js loads after this file
// The page's one primary action. It stays under For you here, right above Conversations, as the person asked (11081916c2cb, 11081917dced), not first as the Nov 8 handoff §3.2 drew it;
// and it keeps its own box: the chat composer is one per page and sends to a thread's agent, not to the focus.
function steerBox(f, ctx) {
  if (f.misc || !can("post")) return null;
  // signed: this box can't sign, so it opens the focus's own conversation with the cursor in root's box (review of 11291649)
  if (boxOrigin()) return h("div", { class: "fp-steer", "data-key": "fp-steer-box" },
    button((lookA() ? "Message the whole project" : "Message the whole focus"), () => { go("comms", f.thread || f.id); focusComposer(); }, { kind: "primary", size: "s", cls: "fp-steer-s", icon: "chat", title: STEER_SAYS() }));
  const mine = FP.sent.filter(x => x.f === f.id && !(x.it.state === "sent" && x.it.id && S.byId[x.it.id]));
  return h("div", { class: "fp-steer", "data-key": "fp-steer" },
    mine.length ? h("ul", { class: "fp-steer-o", "aria-live": "polite" }, mine.map(({ it }) => h("li", { "data-key": "o" + it.lid, "data-state": it.state },
      h("span", null, it.text), h("span", { class: "meta" }, sentWord(it))))) : null,
    h("textarea", { class: "input fp-steer-in", rows: 2, placeholder: (lookA() ? "Message the whole project…" : "Message the whole focus…"), "aria-label": (lookA() ? "Message the whole project" : "Message the whole focus"), title: STEER_SAYS(), value: FP.typed[f.id] || "", oninput: (e, n) => { FP.typed[f.id] = (n || e.target).value; },
      onkeydown: (e, n) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(max-width: 699px)").matches) { e.preventDefault(); steer(f, n || e.target, ctx); } } }),
    h("div", { class: "fp-steer-a" },
      button("Send", e => steer(f, e.target.closest(".fp-steer").querySelector(".fp-steer-in"), ctx), { kind: "primary", size: "s", cls: "fp-steer-s" })));
}
function yoursSec(f, ctx) {
  const id = f.misc ? null : f.id;
  const all = yoursPosts().filter(p => (focusOf(p.th) || null) === id);
  const rows = FP.mine ? all : all.filter(p => p.from !== "person");
  if (!all.length && f.misc) return null;
  const shown = rows.slice(0, FP.yours), more = rows.length - shown.length;
  const who = p => (p.from === "person" ? h("b", null, "You") : simpleOn() ? h("b", null, plainName(p.from)) : agentRef(p.from, { pill: true }));
  const answered = p => p.from !== "person" && answeredAfter(p);   // SU-3: an answered ask is not still waiting on the person
  const row = p => {
    const w = replyWait(p, id), open = e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); jump(p.id); };
    return h("li", { class: "fp-yr-i", "data-key": "y:" + p.id, "data-who": p.from === "person" ? "me" : null, "data-hover-acts": can("post") ? "" : null },
      h("a", { class: "fp-yr-in", href: threadHref(p.th), onclick: open, title: "Open it in the conversation, at that message" },
        h("span", { class: "fp-yr-m" }, who(p), h("span", { class: "fp-yr-th" }, titled(threadTitle(p.th))), when(p.t, "t")),
        h("span", { class: "fp-yr-x" }, yoursText(p) ? railSay(yoursText(p), 420) : "(no text)")),
      answered(p) ? h("span", { class: "meta fp-yr-ans" }, "answered") : can("post") ? h("span", { class: "row-acts" }, h("button", { type: "button", class: "btn fp-yr-r", "data-size": "s", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), title: "Reply here, beside the page",
        onclick: (e, n) => { e.preventDefault(); openQuick(w, n || e.target); } }, "Reply")) : null);
  };
  const tog = all.length ? h("label", { class: "fp-yr-mine meta" }, h("input", { type: "checkbox", role: "switch", class: "switch", checked: FP.mine, onchange: (e, n) => { FP.mine = n.checked; FP.yours = 3; ctx.update(); } }), "With what you said") : null;
  // HA-17: the number beside the heading is what waits on the person in this focus, the same count as its home card and list row (foci.js
  // yoursN); a message said to them with no reply after it is history, not a wait, so those are counted on a line of their own under it.
  const n = yoursN(id), unans = rows.filter(p => p.from !== "person" && !answered(p)).length;
  return h("section", { class: "fp-sec fp-yr", "data-key": "fp-yr", "aria-label": "For you here" }, head("For you here", n ? String(n) : null, tog),
    unans ? h("p", { class: "meta fp-yr-un", "data-key": "fp-yr-un" }, `${plural(unans, "message")} to you with no reply after ${unans === 1 ? "it" : "them"}`) : null,
    rows.length ? h("ul", { class: "fp-yr-l" }, shown.map(row)) : h("p", { class: "fp-calm" }, (lookA() ? "Nothing was said to you in this project yet." : "Nothing was said to you in this focus yet.")),
    more ? h("p", { class: "fp-more" }, button(`Show ${Math.min(more, 10)} more`, () => { FP.yours += 10; ctx.update(); }, { kind: "quiet", size: "s" })) : null,
    steerBox(f, ctx));
}

// Instructions for chats here (E37): the group's own instructions and files, which every agent started in one of its
// conversations is given (the focus brief command). Anyone can read them here; a full sign-in edits them.
const fileName = p => String(p).split("/").pop();
async function saveBrief(f, ctx) {
  const B = FP.brief; if (!B || B.busy) return;
  B.busy = true; B.err = ""; ctx.update();
  try {
    const refs = []; for (const x of B.add) refs.push(await uploadFile(x));
    await post("/api/focus", { brief: { focus: f.id, text: B.text, files: refs, drop: B.drop } });
    FP.brief = null; await loadFoci(true);
  } catch (e) { B.busy = false; B.err = "Couldn't save: " + (e && e.message || "the server didn't answer") + "."; }
  ctx.update();
}
/** A group file as a link that opens it in the preview beside the page (served from the group's own folder, E37b); a new tab on a modified click. */
function groupFile(f, files, i) {
  const items = files.map(x => ({ id: "groups/" + f.id, name: fileName(x) }));
  return h("a", { class: "fp-brief-l", href: fileHref(items[i]), target: "_blank", rel: "noopener",
    onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); openPreview(items, i); } }, items[i].name);
}

function briefSec(f, ctx) {
  if (f.misc) return null;
  const b = f.brief || { text: "", files: [] }, mine = can("config");
  const B = FP.brief && FP.brief.f === f.id ? FP.brief : null;
  const SAYS = (lookA() ? "Every new conversation in this project is given these, and so is an agent that comes back to one." : "Every new conversation in this focus is given these, and so is an agent that comes back to one.");
  if (!B) {
    if (!b.text && !(b.files || []).length && !mine) return null;
    return h("section", { class: "fp-sec fp-brief", "data-key": "fp-brief", "aria-label": "Instructions for chats here" }, head("Instructions for chats here", null,
        mine ? button(b.text || (b.files || []).length ? "Edit" : "Add", () => { FP.brief = { f: f.id, text: b.text || "", add: [], drop: [], err: "", busy: false }; ctx.update(); }, { kind: "quiet", size: "s", cls: "fp-brief-e" }) : null),
      b.text ? h("p", { class: "fp-brief-x" }, b.text) : h("p", { class: "fp-calm" }, "None yet. " + SAYS),
      (b.files || []).length ? h("ul", { class: "fp-brief-f" }, b.files.map((x, i) => h("li", { "data-key": "bf:" + x }, groupFile(f, b.files, i)))) : null);
  }
  const files = (b.files || []).filter(x => !B.drop.includes(fileName(x)));
  return h("section", { class: "fp-sec fp-brief", "data-key": "fp-brief", "aria-label": "Instructions for chats here" }, head("Instructions for chats here"),
    h("p", { class: "meta" }, SAYS),
    h("textarea", { class: "input fp-brief-in", rows: 4, maxlength: 4000, placeholder: "For example: reply in Spanish; keep answers short.", "aria-label": (lookA() ? "Instructions for chats in this project" : "Instructions for chats in this focus"),
      value: B.text, oninput: (e, n) => { B.text = (n || e.target).value; } }),
    h("ul", { class: "fp-brief-f" }, files.map(x => h("li", { "data-key": "bf:" + x }, fileName(x), " ", button("Remove", () => { B.drop.push(fileName(x)); ctx.update(); }, { kind: "quiet", size: "s" }))),
      B.add.map((x, i) => h("li", { "data-key": "ba:" + i + x.name }, x.name, " (new) ", button("Remove", () => { B.add.splice(i, 1); ctx.update(); }, { kind: "quiet", size: "s" })))),
    h("label", { class: "btn fp-brief-add", "data-size": "s", "data-kind": "quiet" }, "Add a file", h("input", { type: "file", multiple: true, hidden: true, class: "fp-brief-file", onchange: (e, n) => { B.add.push(...(n || e.target).files); ctx.update(); } })),
    B.err ? h("p", { class: "fmsg", "data-tone": "warn", role: "status" }, B.err) : null,
    h("div", { class: "fp-steer-a" }, button("Cancel", () => { FP.brief = null; ctx.update(); }, { kind: "quiet", size: "s" }),
      button(B.busy ? "Saving…" : "Save", () => saveBrief(f, ctx), { kind: "primary", size: "s", cls: "fp-brief-s" })));
}

/** The focus's share of the hive's work and cost: a labelled bar per window, then the plain numbers. Simple view: words, no bars. */
function shareSec(id) {
  const a = activityOf(id); if (!a) return null;
  const WIN = [["day", "Last day"], ["week", "Last week"]];
  const paid = win => usd((a[win] || {}).cost || 0) !== usd(0);
  const anyPaid = WIN.some(([w]) => paid(w));
  const bar = (label, d, what) => h("span", { class: "fp-bar", role: "img", "aria-label": `${label}: ${pct(d)} of the hive's ${what}` }, h("i", { style: `width:${(d * 100).toFixed(1)}%` }));
  const rows = what => WIN.map(([win, label]) => { const d = shareOf(a, win, what);
    return h("div", { class: "fp-share-r", "data-key": what + win }, h("span", null, label), h("b", null, simpleOn() ? fractionWords(d) : pct(d)), simpleOn() ? null : bar(label, d, what)); });
  const nums = WIN.map(([win, label]) => { const b = a[win] || {};
    return `${plural(b.posts || 0, "message")}${paid(win) ? ` and ${usd(b.cost || 0)}` : ""} ${label === "Last day" ? "in the last day" : "in the last week"}`; }).join("; ");
  return h("section", { class: "fp-sec", "data-key": "fp-act", "aria-label": "Activity" }, head("Activity"),
    h("div", { class: "fp-share" },
      h("p", { class: "fp-by" }, "Share of the hive's work"), ...rows("work"),
      anyPaid ? [h("p", { class: "fp-by" }, "Share of the hive's cost"), ...rows("cost")] : null,
      simpleOn() ? null : h("p", { class: "fp-share-n" }, nums + ".")));
}

/* ---- Look A: the project page (dash rethink frames p04a-d, thread 11281131e5a7; drawn only in look A) ----
   A focus is a project: its name and aim, where it is headed (the arc), what waits on the person, what is new since they last looked, its
   conversations, its to-dos and what it made. What a project can have done to it sits in the one menu at the top right (css/project-a.css). */
const PJ = { f: null, todos: false, made: false, brief: false, steer: false, yours: false, hist: false, cut: null, from: null };   // from: the merged-away project whose old link led here   // what this visit has opened, per focus
const pjReset = id => { if (PJ.f !== id) Object.assign(PJ, { f: id, todos: false, made: false, brief: false, steer: false, yours: false, hist: false, cut: null, from: null }); };
let todoOpen = (() => { try { return /[?&]lafull=1(&|$)/.test(location.search) || localStorage.getItem("pj.todos") === "1"; } catch (e) { return false; } })();
const PJ_CONVS = 8, PJ_MADE = 6, PJ_YOURS = 3;
const arcAt = f => (f.arc && f.arc.at ? f.arc.at * 1e3 : (leadOf(f) || {}).at || null);
const arcOf = f => { const a = f.arc && String(f.arc.text || "").trim(); if (a) return a; const l = leadOf(f); return l ? l.body : ""; };   // as the home's catch-up reads it (comms.js)

function pjMenu(b, f, ctx, tierOn, pz) {
  const it = (label, key, run, tip, danger) => h("button", { type: "button", class: "menu-i", role: "menuitem", "data-key": key, "data-tone": danger ? "bad" : null, title: tip || null,
    onclick: e => { e.stopPropagation(); closeRowMenu(); run(); } }, h("span", { class: "menu-i-t" }, label));
  const open = what => { PJ[what] = !(what === "brief" && FP.brief); ctx.update(); setTimeout(() => { const el = document.querySelector(what === "brief" ? "#main .pj .fp-brief textarea, #main .pj .fp-brief" : "#main .pj .fp-steer-in"); el?.scrollIntoView({ block: "center" }); el?.focus?.(); }, 60); };
  const brief = f.brief || { text: "", files: [] };
  const n = threadsOf(f.id).length, others = foci().some(x => x.id !== f.id);
  const items = [
    tierOn && pz ? it(pz.held ? "Resume this project" : "Pause this project", "pj-pause", () => askPause("focus", f.id, null, ctx.update), pz.held ? null : PAUSE_SAYS) : null,
    can("config") ? it("Rename", "pj-rename", () => renameFocusDialog(f, ctx)) : null,
    // reshape it (the person, 11301616812d): one of the person's priority projects can take others in but is not merged away
    can("config") && !f.own && others ? it("Merge into another project…", "pj-merge", () => mergeDialog(f, ctx), "Its tracks, chats and open to-dos move there; undo for a week") : null,
    can("config") && n ? it("Split or move tracks…", "pj-split", () => splitDialog(f, ctx), "Move some tracks or chats to a new project or another one") : null,
    can("config") || brief.text || (brief.files || []).length ? it("Instructions for chats here", "pj-brief", () => {
      if (can("config")) FP.brief = { f: f.id, text: brief.text || "", add: [], drop: [], err: "", busy: false };
      open("brief"); }) : null,
    can("post") ? it("Message the whole project", "pj-steer", () => open("steer")) : null,
    can("config") && !f.own ? [h("div", { class: "menu-sep", role: "separator" }), it("Archive", "pj-archive", () => retireFocusDialog(f, n, ctx, () => go("comms")), (lookA() ? "Its conversations go back to Chats; it can be brought back" : "Its conversations go back to Other; it can be brought back"), true)] : null,
  ].flat().filter(Boolean);
  if (!items.length) return;
  popMenu(b, h("div", { class: "menu pj-menu", role: "menu", "aria-label": "Project actions" }, items), "pj:" + f.id);
}

/** A conversation's mark and the words at the end of its row (p04a): it waits on the person, an agent is on it, it replied, or it is over. */
function pjRow(r, waiting) {
  const d = S.threads.get(r.th), s = rowStand(r.th).s, t = d ? d.last : 0;
  let mark = "ended", meta = t ? ago(t) : "";
  if (waiting) { mark = "needs"; meta = "blocked on you"; }
  else if (s && s.running && !/^queue/.test(s.key)) { mark = "working"; meta = s.word.toLowerCase(); }   // p04a adds the agent's code; R16 keeps ids off a project page outside pills, and a row is one link
  else if (s && s.key !== "done" && s.key !== "ended") { mark = "quiet"; meta = `${s.word.toLowerCase()} ${ago(t)}`; }
  return h("li", { "data-key": "th:" + r.th }, h("a", { class: "pj-conv", href: threadHref(r.th), title: s ? [s.word, s.text].filter(Boolean).join(" · ") : null },
    h("span", { class: "pj-mark", "data-mark": mark, "aria-hidden": "true" }), h("span", { class: "pj-conv-t" }, titled(threadTitle(r.th))), h("span", { class: "pj-conv-m", "data-mark": mark }, meta)));
}

/** For you here (the person, 11081533a572 and 11081534c772: "a place where you can interact with all the threads in one place, reply to
 *  messages"): what agents said to the person in this project's conversations with no reply from them after it and no closed ask, newest first. A row opens
 *  the quick reply beside the page; the conversation's name under it opens the conversation at that message. What already sits under
 *  Waiting on you is left out here. Nothing unanswered: no section. */
function pjYours(f, waits, ctx) {
  const asked = new Set(waits.map(w => w.post).filter(Boolean));
  const rows = yoursPosts().filter(p => p.from !== "person" && (focusOf(p.th) || null) === f.id && !asked.has(p.id) && stillStands(p));
  if (!rows.length) return null;
  const shown = PJ.yours ? rows : rows.slice(0, PJ_YOURS);
  // "Messages to you", not "For you here" (review 12-04 item 8): beside "Waiting on you" the old name read as the same list; these are what the
  // agents said to the person here with no reply yet, the asks to decide are the list above
  return pjSec("yours", "Messages to you", rows.length > PJ_YOURS ? pjMore(PJ.yours ? "Show fewer" : `Show all ${rows.length}`, PJ.yours, () => { PJ.yours = !PJ.yours; ctx.update(); }) : null,
    h("ul", { class: "pj-yr" }, shown.map(p => {
      const w = replyWait(p, f.id), text = yoursText(p);
      const body = [h("span", { class: "pj-mark", "data-mark": "msg", "aria-hidden": "true" }), h("span", { class: "pj-wait-t" }, text ? lit(railSay(text, 240)) : "(no text)"), when(p.t, "pj-time")];
      return h("li", { "data-key": "y:" + p.id },
        can("post") ? h("button", { type: "button", class: "pj-wait", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), title: "Reply here, beside the page", onclick: (e, n) => { e.preventDefault(); openQuick(w, n || e.target); } }, body)
          : h("div", { class: "pj-wait" }, body),
        h("span", { class: "pj-wait-l pj-yr-in" }, h("a", { href: threadHref(p.th), title: "Open it in the conversation, at that message",
          onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); jump(p.id); } }, "in " + threadTitle(p.th))));
    })));
}

const pjHead = (title, more) => h("div", { class: "pj-h" }, h("h2", null, title), more || null);
const pjSec = (key, title, more, ...kids) => h("section", { class: "pj-sec", "data-key": "pj-" + key, "aria-label": title }, pjHead(title, more), ...kids);
/** On a phone a list of updates shows two lines of each until Show more (css/frame-a.css; the person, 12241112204d: "just too much information shown").
 *  Wider screens show every word, so the button isn't there. */
const pjCut = (k, texts, redraw) => texts.length > 3 || texts.some(t => String(t || "").length > 80)
  ? h("button", { type: "button", class: "pj-more-b pj-cut-b", "data-key": "cut-" + k, "aria-expanded": String(PJ.cut === k), onclick: () => { PJ.cut = PJ.cut === k ? null : k; redraw(); } }, PJ.cut === k ? "Show less" : "Show more") : null;
const pjMore = (label, open, run) => h("button", { type: "button", class: "pj-more-b", "aria-expanded": String(!!open), onclick: run }, label);

/** What waits on the person here, under the two lists' own names (views/yours.js); the first shown is "needs", where the links above go. */
function waitSecs(ws, row) {
  const blocked = ws.filter(w => waitKind(w) === "blocked"), thoughts = ws.filter(w => waitKind(w) !== "blocked"), ul = xs => h("ul", { class: "pj-waits" }, xs.map(row));
  return [blocked.length ? pjSec("needs", "Blocked on you", null, ul(blocked)) : null, thoughts.length ? pjSec(blocked.length ? "thoughts" : "needs", "Your thoughts wanted", null, ul(thoughts)) : null];
}
function projectPage(ctx, f, x) {
  const { rows, sum, checks, name, since, waits, tierOn, pz } = x, id = f.id;
  pjReset(id);
  const redraw = () => ctx.update();
  // since the person last looked: the summary's lines written after that look; with none (or on a first look) the three newest of Now and Lately, as "Latest": results alone hid what the project is on (12261439def9)
  // new words count as new (`wrote`: a line can say something new and link an old post), but each line shows, and sorts by, when what it links to happened
  // (ui/pjstory.js happenedAt): an old finish whose words were touched today doesn't say "11m ago" (J13, 12-22)
  const dated = k => sumLines(sum, k).map(l => ({ ...l, wrote: l.at, at: l.at ? happenedAt(l.text, l.at) : l.at }));
  const lines = [...dated("lately"), ...dated("now")].sort((a, b) => (b.at || 0) - (a.at || 0));
  const fresh = since ? lines.filter(l => newSince(l.wrote, since)) : [];
  const latest = fresh.length ? fresh.slice(0, 5) : lines.slice(0, 3);
  // one answer to "what happened here": the paragraph shows only while no line is newer than it, and the latest results only while the paragraph is not newer (design round 12-25)
  const arc = arcOf(f), newest = Math.max(0, ...latest.map(l => l.at || 0)), stands = !!arc && (arcAt(f) || 0) >= newest;
  const news = fresh.length || !stands ? latest : [];
  const waitTh = new Set(waits.map(w => (w.src !== "summary" ? w.th : liftIn(w.text).th)).filter(Boolean));
  const last = r => S.threads.get(r.th)?.last || 0, working = r => { const s = rowStand(r.th).s; return !!s?.running && !/^queue/.test(s.key); }, rank = r => (waitTh.has(r.th) ? 0 : working(r) ? 1 : 2);
  const live = rows.filter(r => !archived(r.th)).map(r => [rank(r), r]).sort((a, b) => a[0] - b[0] || last(b[1]) - last(a[1])).map(a => a[1]);
  const all = [...live, ...rows.filter(r => archived(r.th))], shown = FP.more ? all : live.slice(0, PJ_CONVS);
  const openC = openFirst(checks), fin = checks.filter(finished).sort((a, b) => b.done - a.done);
  const todos = PJ.todos ? [...openC, ...fin] : openC;
  // recent documents: the project folder's files and the files given in its chats (ui/docs.js), so none needs a scroll up a chat to find
  const made = docsOf(rows.map(r => r.th), (f.files || []).filter(m => !/^kb\//.test(m.path))), madeShown = PJ.made ? made : made.slice(0, PJ_MADE);
  const aim = f.aim || "", tkOn = tracksOn();
  const brief = FP.brief && FP.brief.f === id ? briefSec(f, ctx) : PJ.brief ? briefSec(f, ctx) : null;
  const sent = FP.sent.some(m => m.f === id);
  const more = tierOn || can("config") || can("post") || f.brief?.text;
  // The project's own + (the person, 11301636e603): a new chat filed under this project, beside each track's own + for its track.
  // How the work moved (review 12-04 item 1: it sat two screens down): in the right column at wide widths, high in the one column on narrow ones
  // and it says what waits on the person and what the project finished, not only which chats started (item 5)
  // a lead's line the news above already shows is not said again in the story (design pass 12-18 item 10: the same line twice, back to back)
  const newsText = new Set(news.map(l => l.text));
  const storyMore = { waits: waits.map(w => { const l = w.src !== "summary" ? { th: w.th, text: rowWords(w) } : rowLift(w); return { t: askedAt(w), th: l.th, text: l.text }; }), done: sumLines(sum, "lately").filter(l => !newsText.has(l.text)) };
  const story = storySec(id, rows, pjSec, "side", storyMore), side = checks.length || made.length || story;
  const newBtn = can("post") ? h("button", { type: "button", class: "pj-new", "data-key": "new", title: `Start a new chat in ${focusName(f)}; the agent it starts works out the rest`, onclick: () => newIn(id) }, icon("plus"), "New chat") : null;
  return h("div", { class: "page fp pj", "data-key": "pj:" + id },
    h("div", { class: "pj-top" }, h("span", { class: "pj-bar-name", "aria-hidden": "true" }, name),
      more ? h("button", { type: "button", class: "pj-menu-b", "data-key": "pj-menu", "aria-label": "Project menu", title: "Project menu", "aria-haspopup": "true", "aria-expanded": String(menuIs("pj:" + id)), "data-open": menuIs("pj:" + id) ? "" : null,
        onclick: (e, n) => { e.preventDefault(); e.stopPropagation(); const b = (n || e.target).closest("button"), was = b.hasAttribute("data-open"); closeRowMenu(); if (!was) pjMenu(b, f, ctx, tierOn, pz); } }, icon("more")) : null),
    h("div", { class: "pj-grid", "data-solo": side ? null : "" },   // nothing for the side: one centred column, not a column pushed left of an empty one (the person, 1129140217fa)
      h("div", { class: "pj-main" },
        // Pause, Resume and the weekly limit in the open, under the name (the person, 1201033176c8); the … menu keeps its Pause item too
        h("header", { class: "pj-hd" }, h("h1", { class: "pj-name", dir: "auto" }, lit(name)), aim ? h("p", { class: "pj-aim", dir: "auto" }, lit(aim)) : null,
          tierOn ? projectControls(id, ctx.update) : null),
        PJ.from ? mergedNote(PJ.from) : null,
        fociFailed() ? h("p", { class: "fmsg", "data-tone": "warn", role: "status" }, "Couldn't refresh this project; this is what was read last. ", button("Try now", () => loadFoci(true).then(redraw), { kind: "quiet", size: "s" })) : null,
        brief,
        PJ.steer || sent || FP.typed[id] ? steerBox(f, ctx) : null,
        ...waitSecs(waits, w => {
          const at = askedAt(w), open = answerer(w), body = [h("span", { class: "pj-mark", "data-mark": "needs", "aria-hidden": "true" }), h("span", { class: "pj-wait-t" }, flat(lineText(rowLift(w).text))), at ? when(at, "pj-time") : null];
          const key = (w.key || w.th + ":" + (w.post || w.src)) + (w.nth || "");
          return h("li", { "data-key": key }, open ? h("button", { type: "button", class: "pj-wait", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), title: "Answer: " + rowWords(w), onclick: open }, body)
            : h("div", { class: "pj-wait" }, body), open ? h("span", { class: "pj-wait-l" }, decideBar(w, open)) : null);
        }),
        // what waits on the person first, then what is newest: the lines since they last looked, or the paragraph when no line is newer (design rounds 12-22 and 12-25)
        news.length ? pjSec("since", fresh.length ? "Since you last looked" : "Latest", pjCut("news", news.map(l => l.text), redraw), h("ul", { class: "pj-news", "data-all": PJ.cut === "news" ? "" : null }, news.map(l => h("li", { "data-key": "n:" + l.text.slice(0, 80) },
          h("span", { class: "pj-news-t" }, lineText(l.text)), l.at ? when(l.at, "pj-time") : null)))) : null,
        stands ? pjSec("stands", "Where it stands", null, h("p", { class: "pj-arc" }, lineText(arc, { topic: false }), tkOn && arcAt(f) ? when(arcAt(f), "pj-time") : null)) : null,
        laterSec(id, ctx),
        pjYours(f, waits, ctx),
        story ? storySec(id, rows, pjSec, "main", { ...storyMore, cut: ts => pjCut("story", ts, redraw), all: PJ.cut === "story" }) : null,
        tkOn ? pjSec("tracks", "Tracks", [newBtn, can("config") ? h("button", { type: "button", class: "pj-new", "data-key": "new-track", title: `Add a track to ${focusName(f)}: a lane for one piece of work, with no chat until one starts in it`, onclick: () => newTrackDialog(f.id, focusName(f), f.tracks || [], redraw) }, icon("plus"), "New track") : null],
          trackBlocks(live, { waitTh, since, update: redraw, parentOf: threadParent, personTimes: personTimes(), key: id, named: f.tracks || [], move: can("config") ? pre => splitDialog(f, ctx, pre) : null }),
          rows.some(r => archived(r.th)) ? pjMore(FP.more ? "Hide archived" : `Archived (${rows.filter(r => archived(r.th)).length})`, FP.more, () => { FP.more = !FP.more; redraw(); }) : null,
          FP.more ? h("ul", { class: "pj-convs" }, rows.filter(r => archived(r.th)).map(r => pjRow(r, false))) : null) :
        pjSec("convs", "Conversations", newBtn,
          shown.length ? h("ul", { class: "pj-convs" }, shown.map(r => pjRow(r, waitTh.has(r.th)))) : h("p", { class: "pj-none" }, all.length ? "Only archived ones." : "No conversations yet."),
          all.length > live.slice(0, PJ_CONVS).length ? pjMore(FP.more ? "Show fewer" : `Show all ${all.length}`, FP.more, () => { FP.more = !FP.more; redraw(); }) : null),
        historySec(f, ctx, pjSec, PJ.hist, () => { PJ.hist = !PJ.hist; redraw(); })),
      side ? h("aside", { class: "pj-side", "aria-label": "To-dos and files" },
        // the to-dos are mostly the agents' own checklist (the person, 1129151366e0: "are these todos rlly useful tbh idk maybe just clutter"): one line
        // that says how many are open and opens the open ones; done ones only on Show done. Folded or open is kept per device.
        checks.length ? h("section", { class: "pj-sec pj-todo", "data-key": "pj-todo", "aria-label": "To-dos", "data-open": todoOpen ? "" : null },
          h("button", { type: "button", class: "pj-todo-b", "aria-expanded": String(todoOpen), onclick: () => { todoOpen = !todoOpen; try { localStorage.setItem("pj.todos", todoOpen ? "1" : "0"); } catch (e) {} redraw(); } },
            icon(todoOpen ? "chevron-down" : "chevron-right"), h("span", null, "To-dos"), h("span", { class: "pj-todo-n" }, openC.length ? `${openC.length} open` : "all done")),
          todoOpen ? [todos.length ? todoList(todos, id, ctx) : null,
            fin.length ? pjMore(PJ.todos ? "Hide done" : `Show ${fin.length} done`, PJ.todos, () => { PJ.todos = !PJ.todos; redraw(); }) : null]
            : openC.length && isTop(openC[0]) ? todoList(openC.slice(0, 1), id, ctx) : null) : null,   // folded: only the one that goes stale, so the fold can't hide it
        made.length ? pjSec("made", "Recent documents", null, h("ul", { class: "pj-made" }, madeShown.map(m => h("li", { "data-key": "m:" + m.key }, docLink(m, made)))),
          made.length > PJ_MADE ? pjMore(PJ.made ? "Show fewer" : `Show all ${made.length}`, PJ.made, () => { PJ.made = !PJ.made; redraw(); }) : null) : null,
        story) : null));
}

function page(ctx) {
  const id = idOf(ctx.arg), f = id ? focusById(id) : MISC;
  // an old project's link (merged away): open the one it went into, with a line that says so
  const mt = !f && mergedTo(id);
  if (mt && focusById(mt.to)) { queueMicrotask(() => { pjReset(mt.to); PJ.from = id; history.replaceState(null, "", href("focus", mt.to)); dispatchEvent(new HashChangeEvent("hashchange")); }); return h("div", { class: "page fp" }); }
  if (!f) return h("div", { class: "page fp" }, S.foci && !S.foci.failed ? empty((lookA() ? `No project called ${ctx.arg}. It may have been merged or renamed.` : `No focus called ${ctx.arg}. It may have been merged or renamed.`), { kind: "empty" }) : waiting(fociFailed(), "Reading…", (lookA() ? "the projects" : "the focuses")), h("p", null, h("a", { href: href("comms") }, "Back to Chat")));
  const st = stateOf(id), rows = threadsOf(id), active = rows.filter(r => r.active && !archived(r.th)), quiet = rows.filter(r => !r.active && !archived(r.th)), arch = rows.filter(r => archived(r.th));
  const ag = agentsOf(id), needs = needsOf(id), live = needs.filter(w => w.src !== "summary"), asked = askedOf(id), sum = f.summary, checks = f.checks || [], done = checks.filter(c => finished(c));
  const now = sumLines(sum, "now"), lately = sumLines(sum, "lately"), up = updatedAt(f, rows), name = focusName(f);
  // In short and what is new to the person (core/foci.js): the lead's state is the page's word, as on the card; the Now lines that read as
  // theirs to do (the server's `hidden`) list under Needs you after the asks the agents listed, so the page never says nothing waits above one.
  const lead = f.misc ? null : leadOf(f), since = f.misc ? null : pageSince(f), hid = f.misc ? [] : hiddenAsks(f);
  const waits = [...asked.map((t, i) => summaryWait(f, i, t)), ...hid, ...live];
  const fresh = { lead: lead && newSince(lead.since, since) ? 1 : 0, now: now.filter(l => newSince(l.at, since)).length, lately: lately.filter(l => newSince(l.at, since)).length, asks: waits.filter(w => newSince(w.t, since)).length,
    convs: since ? rows.filter(r => { const d = S.threads.get(r.th); return d && d.last > since && d.posts.some(p => p.t > since && p.from !== "person"); }).length : 0 };
  // Agents as the chat's pills, each with how long it has been on and its own one line (the me command), never bare codes.
  const pill = n => (simpleOn() ? h("b", null, plainName(n)) : agentRef(n, { pill: true }));
  const agRow = n => { const o = agentOn(n), t = o && scrub(o.text), s = S.lastSess[n];
    return h("li", { "data-key": "ag:" + n }, h("span", null, pill(n), s && s.start && !s.end ? h("span", { class: "meta t", title: "Started " + new Date(s.start).toLocaleString(LOC) }, " for " + dur(Date.now() - s.start)) : null),
      t ? h("span", { class: "fp-ag-x" }, say(t)) : null); };
  const agents = ag.now.length || ag.day.length ? h("section", { class: "fp-sec", "data-key": "fp-ag", "aria-label": "Agents" },
    head("Agents", [ag.now.length ? `${ag.now.length} now` : null, ag.day.length ? `${ag.day.length} in the last day` : null].filter(Boolean).join(", ")),
    ag.now.length ? (ag.now.length > 6 ? h("p", null, h("a", { class: "fp-agn", href: href("agents") }, `${plural(ag.now.length, "agent")} are on this now`)) : h("ul", { class: "fp-ag" }, ag.now.map(agRow))) : h("p", { class: "fp-calm" }, "No agent is on it right now."),
    ag.day.length ? [h("p", { class: "fp-by" }, "In the last day"), h("p", { class: "fp-rel" }, ag.day.slice(0, 12).map(pill), ag.day.length > 12 ? h("a", { href: href("agents") }, `+${ag.day.length - 12}`) : null)] : null)
    : h("section", { class: "fp-sec", "data-key": "fp-ag", "aria-label": "Agents" }, head("Agents"), h("p", { class: "fp-calm" }, "No agent has been on this in the last day."));
  const meta = [h("span", null, plural(rows.length, "conversation")), ag.now.length ? h("span", null, `${ag.now.length} working now`) : null, up ? h("span", null, when(up, "t", "updated")) : null];
  // Send in the box below is the page's primary; New conversation is the plain button, Flow an icon (the Nov 8 handoff §3.1).
  // Pause / Resume (ad748, friction-redesign): Pause… sits with the page's buttons; while paused, the state line says so and holds Resume.
  const tierOn = !f.misc && can("tier") && !simpleOn(); if (tierOn) loadTiers(ctx.update);
  const pz = tierOn ? pauseOf("focus", id) : null;
  const actions = h("div", { class: "fp-a" }, can("post") ? button("New conversation", () => newIn(id), { size: "s", icon: "new" }) : null,
    pz && !pz.held ? button("Pause…", () => askPause("focus", id, null, ctx.update), { size: "s", kind: "quiet", icon: "pause", cls: "fp-pause", title: PAUSE_SAYS }) : null,
    // Rename or retire the group from its own page, as from its heading in the list and its home card (E201g, GAPS row 28); a retired one leaves for Chat.
    !f.misc && can("config") ? focusMore(f, name, ctx, { cls: "btn fp-menu", key: "fp-menu", attrs: { "data-kind": "icon", "data-size": "s" }, after: () => go("comms") }) : null);
  if (!f.misc && lookA()) return projectPage(ctx, f, { rows, sum, checks, name, since, waits, tierOn, pz });
  const allDone = checks.length && done.length === checks.length;
  const extra = quiet.length + arch.length;
  // Look A: the active ones as tracks (ui/tracks.js), each a lane of its last two weeks of results and where it stands, second on the page after
  // what needs the person: they are what the page is for. The box stays low, above the history, where the person put it.
  const trA = lookA() && !f.misc;
  const convs = sec("convs", "fp-convs", trA ? "Tracks" : "Conversations", active.length ? `${active.length} active this week` : null,
    !active.length ? h("p", { class: "fp-calm" }, "Nothing active this week.") : trA ? tracks(active, since) : h("ul", { class: "list", "data-dense": "" }, active.map(threadRow)),
    extra ? [FP.more ? h("ul", { class: "list", "data-dense": "", "data-key": "fp-quiet" }, [...quiet, ...arch].map(threadRow)) : null,
      h("p", { class: "fp-more" }, h("button", { type: "button", class: "btn", "data-kind": "quiet", "data-size": "s", "aria-expanded": String(FP.more), onclick: () => { FP.more = !FP.more; ctx.update(); } },
        FP.more ? "Show only the active ones" : [quiet.length ? `Quiet (${quiet.length})` : null, quiet.length && arch.length ? " and " : null, arch.length ? `${quiet.length ? "archived" : "Archived"} (${arch.length})` : null]))] : null);
  return h("div", { class: "page fp", "data-key": "fp:" + (id || "misc") },
    h("header", { class: "fp-hd" },
      h("div", { class: "fp-hd-t" },
        f.misc ? null : h("div", { class: "fp-state" }, lead && lead.state ? leadWord(lead, since, st.key === "moving" || st.moving) : statusWord(st.tone, st.word), ag.now.length && !simpleOn() ? h("span", { class: "fc-ag" }, ag.now.slice(0, 4).map(n => agentRef(n, { pill: true }))) : null,
          pz && pz.held ? pausedStrip("focus", id, null, ctx.update) : null),
        h("h1", { class: "fp-title", dir: "auto" }, lit(name)),
        h("p", { class: "fp-aim" }, f.misc ? (lookA() ? "Conversations not in a project." : "Conversations not filed under a focus.") : f.aim || null),
        simpleOn() ? null : h("p", { class: "fp-meta" }, meta)),
      actions),
    fociFailed() ? h("p", { class: "fmsg", "data-tone": "warn", role: "status" }, (lookA() ? "Couldn't refresh this project; this is what was read last. " : "Couldn't refresh this focus; this is what was read last. "), button("Try now", () => loadFoci(true).then(() => ctx.update()), { kind: "quiet", size: "s" })) : null,
    h("div", { class: "fp-grid" },
      // The main column (the Nov 8 handoff §3.3, the box kept where the person put it): Needs you, Now, To do, For you here and the box, Conversations, Lately.
      h("div", { class: "fp-main" },
        shortSec(lead, since),
        f.misc ? null : sinceLine(since, fresh),
        waits.length ? h("section", { class: "fp-sec fp-needs", "data-key": "fp-needs", "aria-label": "Needs you", tabindex: "-1" }, head("Needs you", String(waits.length)),
          h("ul", null, waits.map(w => askRow(w, w.hidden ? "Reads as yours, from Now" : w.src === "summary" ? "From the summary" : needSource(w), ctx, since))))
          : f.misc ? null : h("p", { class: "fp-calm", "data-key": "fp-calm" }, h("span", { class: "st", "data-tone": "quiet", "aria-hidden": "true" }), "Nothing waits on you here."),
        laterSec(id, ctx),
        trA ? convs : null,
        f.misc ? null : h("section", { class: "fp-sec", "data-key": "fp-now", "aria-label": "Now", tabindex: "-1" }, head("Now", null, sum && sum.from ? h("span", { class: "fp-by meta" }, "by ", simpleOn() ? plainName(sum.from) : agentRef(sum.from, { pill: true }), sum.at ? ` \u00b7 ${ago(sum.at * 1e3)}` : null) : null),
          now.length ? tl("now", now, since) : h("p", { class: "fp-calm" }, sum ? "Nothing listed as moving." : "No summary yet. The agents on this focus write one as they work; until then, its conversations below show what runs.")),
        f.misc ? null : sec("todo", null, "To do", checks.length ? (allDone ? null : `${checks.filter(finished).length} of ${checks.length} done`) : null,
          checks.length ? todoSec(checks, id, ctx) : h("p", { class: "fp-calm" }, "Nothing on the to-do list here.")),
        yoursSec(f, ctx),
        trA ? null : convs,
        f.misc || !lately.length ? null : sec("lately", null, "Lately", null, tl("lately", lately, since))),
      f.misc ? null : h("aside", { class: "fp-side", "aria-label": "Who and how much" },
        briefSec(f, ctx),
        agents,
        shareSec(id),
        (f.links || []).length ? h("section", { class: "fp-sec", "data-key": "fp-rel", "aria-label": "Related" }, head("Related"), h("p", { class: "fp-rel" }, f.links.map(l => h("a", { href: href("focus", l) }, lit(focusName(l)))))) : null)));
}

export default {
  id: "focus", get label() { return lookA() ? "Project" : "Focus"; }, tab: false,
  // Arriving is a look (core/foci.js markSeen): the marks count from the look before this visit, and the focus's home card counts as read from now.
  enter(ctx) { if (!ctx.arg) { location.hash = "#comms"; return; } const id = idOf(ctx.arg); if (id) markSeen(id, true); loadFoci(true).then(() => ctx.update()); },
  leave: chatLeave, escape: chatEscape,
  poll: { every: FOCI_EVERY, async run(ctx) { await loadFoci(); ctx.update(); } },
  render(ctx) {
    if (!S.live) return h("div", { class: "page" }, S.failed ? empty("Couldn't read the conversations. It keeps trying.", { kind: "error" }) : empty("Reading…", { kind: "loading" }));
    return inChat(ctx, idOf(ctx.arg), page(ctx));
  },
};
