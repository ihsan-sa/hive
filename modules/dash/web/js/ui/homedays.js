// Look A's home: Today, then Yesterday, each with the projects that moved that day and up to three short bullets under each (the person,
// 12241112204d: "it would be nice if the home page had the same like bullet views as a chat and project summary so like yesterday today and
// then like the bullets for each major project"). The events are the project page's own (pjstory.js storyEvents), so the home and the page
// tell the same story and nothing new is asked of the agents. What waits on the person is above, under Blocked on you, so it isn't said again.
import { h, lit, titled } from "../core/dom.js";
import { S } from "../core/store.js";
import { clock } from "../core/format.js";
import { threadTitle, labelCodes } from "../core/model.js";
import { threadHref } from "../core/router.js";
import { storyEvents } from "./pjstory.js";
import { lineText } from "../views/comms.js";
import { exact } from "./when.js";

const LINES = 3, SHOWN = [5, 3];
const HD = { all: new Set() };   // this visit: the days whose other projects are showing
const dayStart = (t, back = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };   // by the calendar, so a 23 or 25 hour day keeps its edges
const RANK = { note: 0, done: 1, stuck: 2, ended: 3, move: 4, started: 5 };

/** One project's bullets for a day, at most LINES: what its lead says it finished, then the chats that finished, then what got stuck or
 *  stopped. A chat that only started shows when nothing else happened. A chat a lead's line links to isn't said twice, and a helper's
 *  chat comes after the chats people opened. es: storyEvents of that day. */
export function dayLines(es, parentOf = () => null) {
  const told = new Set(es.filter(e => e.kind === "note").flatMap(e => [...String(e.text).matchAll(/#([\w-]+(?:\.[\w-]+)*)/g)].map(m => m[1])));
  const said = new Set(es.filter(e => e.th && e.kind !== "started").map(e => e.th));
  const xs = es.filter(e => RANK[e.kind] !== undefined && !(e.th && told.has(e.th)) && !(e.kind === "started" && said.has(e.th)));
  // the lead wrote its lines for a reader; the chats' own last words are for whoever is in them, so they stand in only on a day the lead wrote nothing
  const notes = xs.filter(e => e.kind === "note"), main = xs.filter(e => e.kind !== "started" && e.kind !== "move"), use = notes.length ? notes : main.length ? main : xs;
  return use.sort((a, b) => RANK[a.kind] - RANK[b.kind] || !!(a.th && parentOf(a.th)) - !!(b.th && parentOf(b.th)) || b.at - a.at).slice(0, LINES).sort((a, b) => b.at - a.at);
}

/** Today and Yesterday: [{day, ps: [{id, name, href, lines}]}], the projects with the most written in them that day first; a day with nothing is left out. */
export function homeDays(ps, now = Date.now(), parentOf) {
  const evs = ps.map(p => ({ p, es: storyEvents(p.id, p.rows, now, { done: p.done }) }));
  return ["Today", "Yesterday"].map((day, back) => {
    const from = dayStart(now, back), to = back ? dayStart(now) : Infinity;
    const wrote = p => p.rows.reduce((n, r) => { const d = S.threads.get(r.th); return n + (d && d.last >= from ? d.posts.filter(x => x.t >= from && x.t < to).length : 0); }, 0);
    return { day, ps: evs.map(({ p, es }) => ({ ...p, lines: dayLines(es.filter(e => e.at >= from && e.at < to), parentOf) })).filter(p => p.lines.length)
      .map(p => ({ ...p, n: wrote(p) })).sort((a, b) => b.n - a.n) };
  }).filter(d => d.ps.length);
}

const WORD = { stuck: "got stuck.", ended: "was stopped.", started: "started.", done: "finished." };
/** A bullet: the lead's own line, or the chat's name and what came of it. */
function words(e) {
  // "Name (#thread): words": the name is the link, so the conversation's title isn't said beside it
  const m = /^([^:()\n]{2,60}) \(#([\w.-]+)\): ([\s\S]+)$/.exec(e.text || "");
  if (!e.th && m) return [h("a", { href: threadHref(m[2]), class: "hd-th" }, lit(m[1])), ": ", ...lineText(labelCodes(m[3]), { pill: false, topic: false })];
  if (!e.th) return lineText(labelCodes(e.text), { pill: false });
  const a = h("a", { href: threadHref(e.th), class: "hd-th" }, titled(threadTitle(e.th)));
  return e.text && e.kind === "done" ? [a, ": ", ...lineText(labelCodes(e.text), { pill: false, topic: false })] : [a, " ", WORD[e.kind]];
}

/** The section, or null when nothing moved on either day. ps: [{id, name, href, rows, done}] (done: the summary's Lately lines). */
export function homeDaysSec(ps, { update = () => {}, parentOf } = {}) {
  const days = homeDays(ps, Date.now(), parentOf);
  if (!days.length) return null;
  return h("section", { class: "hd", "data-key": "days", "aria-label": "Today and yesterday" }, days.map(d => {
    const all = HD.all.has(d.day), top = SHOWN[d.day === "Today" ? 0 : 1], more = d.ps.length - top;
    return h("div", { class: "hd-day", "data-key": "d:" + d.day },
      h("h2", { class: "hd-d" }, d.day),
      h("ul", { class: "hd-ps" }, (all ? d.ps : d.ps.slice(0, top)).map(p => h("li", { class: "hd-p", "data-key": "p:" + p.id },
        h("h3", { class: "hd-n" }, h("a", { href: p.href }, lit(p.name))),
        h("ul", { class: "hd-ul" }, p.lines.map(e => h("li", { "data-key": e.kind + ":" + (e.th || e.text), "data-kind": e.kind },
          h("span", { class: "hd-x" }, ...words(e)), h("time", { class: "meta hd-t", datetime: new Date(e.at).toISOString(), title: exact(e.at) }, clock(e.at)))))))),
      more > 0 ? h("button", { type: "button", class: "hd-more", "aria-expanded": String(all), onclick: () => { all ? HD.all.delete(d.day) : HD.all.add(d.day); update(); } },
        all ? "Show fewer" : more === 1 ? "1 more project" : `${more} more projects`) : null);
  }));
}
