// The project page's "How the work moved" (look A; projects/ui-redesign/ROUTING.md, "Next", step 1): the days newest first, each day a short list
// with one bullet per update and its time, as "Since you last looked" draws them (the person, 12152316d214: updates as bullets or paragraphs, each
// timestamped), so someone away for three days can tell what happened from the page alone. Every line comes from what the chats already leave behind:
// a chat started (its first message), a chat that finished or got stuck or asks the person (its summary's state line, at the time the summary was
// written), and the project's own moves (splits, merges, renames: pjmoves.js). Nothing new is asked of the agents.
import { h } from "../core/dom.js";
import { S } from "../core/store.js";
import { LOC, clock } from "../core/format.js";
import { threadTitle, stRead } from "../core/model.js";
import { threadHref } from "../core/router.js";
import { moveLine } from "./pjmoves.js";
import { lineText } from "../views/comms.js";
import { exact } from "./when.js";

const DAY = 864e5, WINDOW = 7 * DAY, DAYS_SHOWN = 5, NAMED = 3, TAIL = 90, NOTES = 2;
// the summary states that count as something happening; Done is a finish, the rest say where a chat was left that day
const SAID = { done: 1, stuck: 1, asks: 1, ended: 1 };

/** A state line's words, short: the first sentence, cut at a word under TAIL characters. Agent tags and code ticks out. */
function short(t) {
  let s = String(t || "").replace(/`/g, "").replace(/\s*\(a[0-9a-f]{4,5}\)/g, "").trim();
  const dot = s.search(/[.;](\s|$)/); if (dot > 0) s = s.slice(0, dot);
  if (s.length > TAIL) { s = s.slice(0, TAIL); const sp = s.lastIndexOf(" "); s = (sp > 40 ? s.slice(0, sp) : s).replace(/[,:;\s-]+$/, "") + "…"; }
  return s;
}
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
let wd = null;
/** "Today", "Yesterday", else the weekday ("Tuesday"); in the interface language for the weekday. */
function dayName(t, now) {
  const n = Math.round((dayStart(now) - dayStart(t)) / DAY);
  if (n <= 0) return "Today";
  if (n === 1) return "Yesterday";
  return (wd ||= new Intl.DateTimeFormat(LOC, { weekday: "long" })).format(new Date(t));
}

/** When the thing a summary line tells of happened. The line's own time is when its words were last changed, so an old finish reworded this morning
 *  read as today's (test job J13, 2026-12-22: work of 10 Dec under Today). What the line links to knows better: a #post counts at its own time, a
 *  #thread at its newest post by then (not its newest result: an ask or a finish posted without a closing line would hide behind an old one); the newest of several links. Never later than the line's own time. A line that
 *  links to nothing the board holds keeps its own; null while the older posts are still loading, so it isn't drawn under Today and then taken away. */
export function happenedAt(text, at, th = null) {
  const ids = [...String(text || "").matchAll(/(?:^|[^\w&])#([\w-]+(?:\.[\w-]+)*)/g)].map(m => m[1]); if (th) ids.push(th);
  let best = 0, unread = false;
  for (const id of ids) {
    const p = S.byId[id], d = S.threads.get(id);
    // a chat's id is also its first post's: a link to it means the chat
    if (d) { const x = d.posts.filter(x => x.t <= at).pop(); if (x) best = Math.max(best, x.t); else unread = true; }
    else if (p) best = Math.max(best, p.t);
    else unread = true;
  }
  if (best) return Math.min(best, at);
  return unread && !S.history ? null : at;
}

/** The events of the last WINDOW for a project: [{at, th?, kind, text}]. rows: the project's chats ({th}); id: the project's id.
 *  more: what the page already holds, so the story tells what the person most wants to see (review 12-04 item 5): waits, the page's
 *  Waiting-on-you items ({t, th?, text, card: from the project's card}: one in a chat joins that day's "asked you", one for the whole project is its own line), and
 *  done, the summary's Lately lines ({at, text}: what the project finished, in the lead's words). */
export function storyEvents(id, rows, now = Date.now(), more = {}) {
  const from = now - WINDOW, out = [], mine = new Set(rows.map(r => r.th));
  for (const w of more.waits || []) {
    // a card's ask counts from the post it links to: asked before this week, it is not something that moved (Blocked on you above still holds it)
    const t = w.t && w.card ? happenedAt(w.text, w.t, w.th) : w.t;
    if (!t || t < from) continue;
    if (w.th && mine.has(w.th)) out.push({ at: t, th: w.th, kind: "asks", text: short(w.text) });
    else out.push({ at: t, kind: "wait", text: w.text });
  }
  for (const l of more.done || []) { const t = l.at && happenedAt(l.text, l.at); if (t && t >= from) out.push({ at: t, kind: "note", text: l.text }); }
  for (const r of rows) {
    const d = S.threads.get(r.th);
    // a start only once the whole board is in (S.history): before that, a chat's first message held may not be its first
    if (d && S.history && d.first >= from) out.push({ at: d.first, th: r.th, kind: "started" });
    const st = S.threadStatus && S.threadStatus[r.th], at = st && st.at ? st.at * 1e3 : 0;
    if (at < from) continue;
    const s = stRead(st.text).state;
    if (s && SAID[s.key]) out.push({ at, th: r.th, kind: s.key, text: short(s.tail) });
  }
  const moves = (S.foci && S.foci.moves && S.foci.moves.history && S.foci.moves.history[id]) || [];
  for (const x of moves) if (x.at && x.at * 1e3 >= from && !x.undone && x.kind !== "made") out.push({ at: x.at * 1e3, kind: "move", text: moveLine(x, id) });
  // once per chat, kind and day: a chat that asked on Monday and again today says so on both days (review 12-04 item 5), not once for the week
  const seen = new Set();
  return out.sort((a, b) => b.at - a.at).filter(e => { const k = e.kind + ":" + (e.th || e.text) + ":" + dayStart(e.at); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** "A", "A and B", "A, B and C": a list of nodes or words joined as a sentence would. */
function andList(xs) {
  const out = [];
  xs.forEach((x, i) => { if (i) out.push(i === xs.length - 1 ? [" ", "and", " "] : ", "); out.push(x); });
  return out;
}
// how busy a chat was that day: its posts on that day, so the names a line picks are the chats that did the most
const busy = (th, k) => { const d = S.threads.get(th); return d ? d.posts.filter(p => p.t >= k && p.t < k + DAY).length : 0; };

/** The days, newest first: [{day, at, groups: [{kind, at, ths (busiest first), n} | {kind: "wait"|"note"|"move", at, texts}]}]; each group is one
 *  bullet, at its newest event's time. A wait, a lead's line and a move are a bullet each. */
export function storyDays(events, now = Date.now()) {
  const by = new Map();
  for (const e of events) { const k = dayStart(e.at); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  return [...by.entries()].sort((a, b) => b[0] - a[0]).slice(0, DAYS_SHOWN).map(([k, es]) => {
    // one sentence per kind, in this order: what finished, what asks the person, what got stuck or stopped, what started, then the project's moves
    // first what waits on the person, then what the project finished in the lead's own words, then the chats' own moves
    const groups = [], waits = es.filter(e => e.kind === "wait").sort((a, b) => b.at - a.at), notes = es.filter(e => e.kind === "note").sort((a, b) => b.at - a.at);
    for (const e of waits) groups.push({ kind: "wait", at: e.at, texts: [e.text] });
    for (const e of notes.slice(0, NOTES)) groups.push({ kind: "note", at: e.at, texts: [e.text] });
    const said = new Set(es.filter(e => SAID[e.kind]).map(e => e.th));
    const began = new Set(es.filter(e => e.kind === "started").map(e => e.th));
    for (const kind of ["done", "asks", "stuck", "ended", "started"]) {
      // a chat that started and finished (or asked, or stopped) the same day is said once: "Quiz started and finished"
      const of = es.filter(e => e.kind === kind && !(kind === "started" && said.has(e.th)));
      if (!of.length) continue;
      const tail = new Map(of.map(e => [e.th, e.text]));
      const ths = [...tail.keys()].sort((a, b) => busy(b, k) - busy(a, k));
      groups.push({ kind, at: Math.max(...of.map(e => e.at)), ths: ths.slice(0, NAMED), n: ths.length, tail, fresh: ths.every(th => began.has(th)) });
    }
    for (const e of es.filter(e => e.kind === "move").sort((a, b) => b.at - a.at)) groups.push({ kind: "move", at: e.at, texts: [e.text] });
    // what waits on the person stays first; the rest newest first, so the times read down in order
    const order = g => g.kind === "wait" ? 0 : 1;
    groups.sort((a, b) => order(a) - order(b) || b.at - a.at);
    return { day: dayName(k, now), at: Math.max(...es.map(e => e.at)), groups };
  });
}

// The words around the links, each a whole key for the language tables (core/lang-*-story.js): one chat says "A finished.", several
// say the count first, "3 chats finished: A, B and C.", and past NAMED "10 chats finished, among them A, B and C." The count first
// keeps the verb clear of the names, so each language can say it with its own plural.
const ONE = { done: "finished", asks: "asked you", stuck: "got stuck", ended: "was stopped", started: "started" };
const MANY = { done: "finished", asks: "asked you", stuck: "got stuck", ended: "were stopped", started: "started" };

/** One kind's sentence as words and links. The state line's words ride in each link's tooltip. */
const stop = t => (/[.!?…]$/.test(t) ? t : t + ".");
function sentence(g) {
  if (g.kind === "move") return [stop(g.texts.join(". "))];
  // the waits and the lead's lines keep their own words (a #thread or an agent in them drawn as on the rest of the page)
  if (g.kind === "wait") return g.texts.flatMap(t => [h("span", { class: "pj-story-w" }, "Blocked on you"), ": ", ...lineText(stop(t), { topic: false })]);
  if (g.kind === "note") return g.texts.flatMap(t => lineText(stop(t), { topic: false }));
  const links = g.ths.map(th => { const t = threadTitle(th), tip = g.tail.get(th); return h("a", { href: threadHref(th), class: "pj-story-th", title: tip ? t + ": " + tip : t }, t); });
  const both = g.fresh && g.kind !== "started" ? "started and " : "";
  if (g.n === 1) return [links[0], " ", both + ONE[g.kind] + "."];
  const lead = `${g.n} ${g.kind === "started" ? "new " : ""}chats ${both}${MANY[g.kind]}` + (g.n > g.ths.length ? ", among them" : ":");
  return [lead, " ", ...andList(links), "."];
}

/** The section: null when nothing moved in the last week. sec: the page's own section maker (focus.js pjSec). at: where the page puts it,
 *  "side" (the right column, wide screens) or "main" (high in the one column, narrow screens); the CSS shows the one that fits the width. */
export function storySec(id, rows, sec, at = "main", more = {}) {
  const days = storyDays(storyEvents(id, rows, Date.now(), more));
  if (!days.length) return null;
  // a day's name, then its updates as bullets, each with its clock time (under a day's name "1d ago" on every line would say nothing); the
  // tooltip gives the date and hour
  const s = sec(at === "side" ? "story" : "story-n", "How the work moved", more.cut ? more.cut(days.flatMap(d => d.groups.map(g => g.text))) : null, h("ul", { class: "pj-story", "data-all": more.all ? "" : null }, days.map(d => h("li", { "data-key": "d:" + d.day },
    h("b", { class: "pj-story-d" }, d.day), h("ul", { class: "pj-story-ul" }, d.groups.map((g, i) => h("li", { "data-key": "g" + i, "data-kind": g.kind },
      h("span", { class: "pj-story-t" }, ...sentence(g)), g.at ? h("time", { class: "meta when pj-time", datetime: new Date(g.at).toISOString(), title: exact(g.at) }, clock(g.at)) : null)))))));
  s.classList.add("pj-story-at", "pj-story-" + at);
  return s;
}
