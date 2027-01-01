// Look A's home: Today, then Yesterday, each with the projects that moved that day and up to three short bullets under each (the person,
// 12241112204d: "it would be nice if the home page had the same like bullet views as a chat and project summary so like yesterday today and
// then like the bullets for each major project"). The events are the project page's own (pjstory.js storyEvents), so the home and the page
// tell the same story and nothing new is asked of the agents. What waits on the person is above, under Blocked on you, so it isn't said again.
// The three bullets are a first look, not the whole day: a chat past them is counted in a button that shows it ("2 more chats"), and one alone is just
// shown (E485: a newcomer's fourth chat of the evening was left out without a word, and the list read as all of today).
import { h, lit, titled } from "../core/dom.js";
import { S } from "../core/store.js";
import { clock } from "../core/format.js";
import { threadTitle, labelCodes } from "../core/model.js";
import { threadHref } from "../core/router.js";
import { storyEvents } from "./pjstory.js";
import { lineText } from "../views/comms.js";
import { exact } from "./when.js";

const LINES = 3, SHOWN = [5, 3];
const HD = { all: new Set() };   // this visit: the days whose other projects are showing, and "day:project" for a project's other chats
const dayStart = (t, back = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };   // by the calendar, so a 23 or 25 hour day keeps its edges
const RANK = { note: 0, done: 1, stuck: 2, ended: 3, move: 4, started: 5 };

// The lead writes a subject's line again as it moves ("Fan bracket: 3 of 5 printed", then "4 of 5"): only the newest one of a name is news.
const lead = e => (/^([^:()\n]{2,60})(?: \(#[\w.-]+\))?: /.exec(e.text || "") || [])[1];
const newest = xs => { const by = new Map(); for (const e of xs) { const k = lead(e); if (k && !(by.has(k) && by.get(k).at >= e.at)) by.set(k, e); } return xs.filter(e => { const k = lead(e); return !k || by.get(k) === e; }); };

/** One project's bullets for a day, at most LINES: what its lead says it finished, then the chats that finished, then what got stuck or
 *  stopped. A chat that only started shows when nothing else happened. A chat a lead's line links to isn't said twice, and a helper's
 *  chat comes after the chats people opened. es: storyEvents of that day. */
export function dayLines(es, parentOf = () => null) {
  const told = new Set(es.filter(e => e.kind === "note").flatMap(e => [...String(e.text).matchAll(/#([\w-]+(?:\.[\w-]+)*)/g)].map(m => m[1])));
  const said = new Set(es.filter(e => e.th && e.kind !== "started").map(e => e.th));
  const xs = es.filter(e => RANK[e.kind] !== undefined && !(e.th && told.has(e.th)) && !(e.kind === "started" && said.has(e.th)));
  // the lead wrote its lines for a reader; the chats' own last words are for whoever is in them, so they stand in only on a day the lead wrote nothing
  const notes = newest(xs.filter(e => e.kind === "note")), main = xs.filter(e => e.kind !== "started" && e.kind !== "move"), use = notes.length ? notes : main.length ? main : xs;
  return use.sort((a, b) => RANK[a.kind] - RANK[b.kind] || !!(a.th && parentOf(a.th)) - !!(b.th && parentOf(b.th)) || b.at - a.at).slice(0, LINES).sort((a, b) => b.at - a.at);
}

/** The day's chats dayLines left out, newest first, helpers' chats last: one event each. went: the chats with a message that day ({th, at}), so one that
 *  is still going counts too. None on a day the lead wrote its own lines: those tell of the project, they don't list chats. waits: the chats shown above. */
export function dayRest(es, lines, went = [], waits = new Set(), parentOf = () => null) {
  if (lines.some(e => e.kind === "note")) return [];
  const by = new Map(went.map(w => [w.th, { ...w, kind: "went" }]));
  for (const e of es) if (e.th && RANK[e.kind] !== undefined && (!by.has(e.th) || (RANK[by.get(e.th).kind] ?? 9) > RANK[e.kind])) by.set(e.th, e);
  for (const th of [...waits, ...lines.map(e => e.th)]) by.delete(th);
  return [...by.values()].sort((a, b) => !!parentOf(a.th) - !!parentOf(b.th) || b.at - a.at);
}

/** Today and Yesterday: [{day, ps: [{id, name, href, lines, rest}]}], the projects with the most written in them that day first, the chats in no project
 *  last; a day with nothing is left out. rest: the day's other chats; one with news to tell is shown instead of a button for just it. */
export function homeDays(ps, now = Date.now(), parentOf) {
  const evs = ps.map(p => ({ p, es: storyEvents(p.id, p.rows, now, { done: p.done }) }));
  return ["Today", "Yesterday"].map((day, back) => {
    const from = dayStart(now, back), to = back ? dayStart(now) : Infinity;
    const wrote = p => p.rows.map(r => { const d = S.threads.get(r.th), ps = d && d.last >= from ? d.posts : []; let n = 0, at = 0; for (let i = ps.length - 1; i >= 0 && ps[i].t >= from; i--) if (ps[i].t < to) { n++; at ||= ps[i].t; } return { th: r.th, n, at }; }).filter(x => x.n);   // from the newest back, so a long chat isn't read from its start at each draw
    return { day, ps: evs.map(({ p, es }) => {
      const of = es.filter(e => e.at >= from && e.at < to), ws = wrote(p), own = dayLines(of, parentOf), rest = dayRest(of, own, ws.map(({ th, at }) => ({ th, at })), p.waits, parentOf);
      // a chat that only had messages says nothing but its name, so it waits behind the button, unless it is all there is
      const can = rest.filter(e => e.kind !== "went"), more = can.slice(0, Math.max(0, LINES - own.length)); let left = rest.filter(e => !more.includes(e)); if (left.length === 1 && (left[0].kind !== "went" || !(own.length + more.length))) { more.push(left[0]); left = []; }
      const lines = more.length ? [...own, ...more].sort((a, b) => b.at - a.at) : own;
      return { ...p, lines, rest: left, n: ws.reduce((n, x) => n + x.n, 0) };
    }).filter(p => p.lines.length || p.rest.length).sort((a, b) => !!a.loose - !!b.loose || b.n - a.n) };
  }).filter(d => d.ps.length);
}

const WORD = { stuck: "got stuck.", ended: "was stopped.", started: "started.", done: "finished.", went: "had new messages." };
/** A bullet: the lead's own line, or the chat's name and what came of it. */
function words(e) {
  // "Name (#thread): words": the name is the link, so the conversation's title isn't said beside it
  const m = /^([^:()\n]{2,60}) \(#([\w.-]+)\): ([\s\S]+)$/.exec(e.text || "");
  if (!e.th && m) return [h("a", { href: threadHref(m[2]), class: "hd-th" }, lit(m[1])), ": ", ...lineText(labelCodes(m[3]), { pill: false, topic: false })];
  if (!e.th) return lineText(labelCodes(e.text), { pill: false });
  const a = h("a", { href: threadHref(e.th), class: "hd-th" }, titled(threadTitle(e.th)));
  return e.text && e.kind === "done" ? [a, ": ", ...lineText(labelCodes(e.text), { pill: false, topic: false })] : WORD[e.kind] ? [a, " ", WORD[e.kind]] : [a];
}

/** The section, or null when nothing moved on either day. ps: [{id, name, href, rows, done, waits, loose}] (done: the summary's Lately lines; waits: the
 *  chats that wait on the person, shown above; loose: the chats in no project). said is filled with the chats it names, not those behind a button. */
export function homeDaysSec(ps, { update = () => {}, parentOf, said = new Set() } = {}) {
  const days = homeDays(ps, Date.now(), parentOf);
  said.clear();
  if (!days.length) return null;
  const line = e => h("li", { "data-key": e.kind + ":" + (e.th || e.text), "data-kind": e.kind },
    h("span", { class: "hd-x" }, ...words(e)), h("time", { class: "meta hd-t", datetime: new Date(e.at).toISOString(), title: exact(e.at) }, clock(e.at)));
  const fold = (key, words) => { const open = HD.all.has(key); return h("button", { type: "button", class: "hd-more", "data-key": "m:" + key, "aria-expanded": String(open), onclick: () => { open ? HD.all.delete(key) : HD.all.add(key); update(); } }, open ? "Show fewer" : words); };
  return h("section", { class: "hd", "data-key": "days", "aria-label": "Today and yesterday" }, days.map(d => {
    const all = HD.all.has(d.day), cut = SHOWN[d.day === "Today" ? 0 : 1], top = d.ps.length === cut + 1 ? cut + 1 : cut, more = d.ps.length - top;   // one project alone takes the button's place, as one chat does
    return h("div", { class: "hd-day", "data-key": "d:" + d.day },
      h("h2", { class: "hd-d" }, d.day),
      h("ul", { class: "hd-ps" }, (all ? d.ps : d.ps.slice(0, top)).map(p => h("li", { class: "hd-p", "data-key": "p:" + p.id },
        h("h3", { class: "hd-n" }, h("a", { href: p.href }, lit(p.name))),
        h("ul", { class: "hd-ul" }, [...p.lines, ...(HD.all.has(d.day + ":" + p.id) ? p.rest : [])].map(e => { if (e.th) said.add(e.th); return line(e); })),
        p.rest.length ? fold(d.day + ":" + p.id, p.lines.length ? (p.rest.length === 1 ? "1 more chat" : `${p.rest.length} more chats`) : `${p.rest.length} chats had new messages`) : null))),
      more > 0 ? fold(d.day, `${more} more projects`) : null);
  }));
}
