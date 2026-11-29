// Tracks (look A, projects/dash-rethink/WORK-VIEW.md): a focus's active conversations as lanes over the last two weeks, so the page says
// what is moving without opening a chat. A track is a conversation in the focus. Each mark on its lane is a result: a post that closed a run
// with its reason line (Done:, Waiting:, Blocked:, Needs the person:, kept in the post's `reason`). Marks after the person's last look at the
// page are dark, older ones grey; a stop that needs the person is in the warning colour. On the right: where it stands, in the chat's own
// words (comms.js rowStand). The lane opens the chat at its latest result.
// Pure parts first (resultsOf, laneOf) so node can test them.
import { h } from "../core/dom.js";
import { S } from "../core/store.js";
import { threadTitle } from "../core/model.js";
import { plural } from "../core/format.js";
import { threadHref } from "../core/router.js";
import { when, exact } from "./when.js";
import { jump } from "./message.js";
import { rowStand } from "../views/comms.js";

export const SPAN = 14 * 864e5;
const STOP = /^(Done|Waiting|Blocked|Needs the person|Told to stop)\b/i;
/** A result's kind from its reason line: "done", "waiting", "blocked", "person", "stopped". */
export function kindOf(reason) {
  const m = String(reason || "").trim().match(STOP); if (!m) return "done";
  const w = m[1].toLowerCase();
  return w === "needs the person" ? "person" : w === "told to stop" ? "stopped" : w;
}
/** The results in one conversation's posts since `from` (ms): [{id, t, reason, kind}], oldest first. */
export function resultsOf(posts, from) {
  const out = [];
  for (const p of posts || []) if (p.reason && p.t >= from) out.push({ id: p.id, t: p.t, reason: String(p.reason).trim(), kind: kindOf(p.reason) });
  return out;
}
/** Where each result sits on a lane from `from` to `to`, 0..100, with whether it is new since the person's last look. */
export const laneOf = (rs, from, to, since) => rs.map(r => ({ ...r, x: Math.max(0, Math.min(100, ((r.t - from) / (to - from)) * 100)), nw: !!since && r.t > since }));

const KIND_WORD = { done: "Done", waiting: "Waiting", blocked: "Blocked", person: "Needs you", stopped: "Stopped" };

function lane(th, marks, since, from, to) {
  const last = marks[marks.length - 1], nw = marks.filter(m => m.nw).length;
  const name = threadTitle(th);   // each lane says whose it is: two lanes with the same count must not read as one link to two places
  const label = marks.length ? `${name}: ${plural(marks.length, "result")} in the last two weeks${nw ? `, ${nw} new since you looked` : ""}. Opens the latest.` : `${name}: no results in the last two weeks.`;
  const look = since && since > from ? h("i", { class: "tk-look", style: `left:${(((since - from) / (to - from)) * 100).toFixed(2)}%`, title: "You last looked " + exact(since) }) : null;
  const ticks = marks.map(m => h("i", { class: "tk-m", "data-kind": m.kind, "data-new": m.nw ? "" : null, style: `left:${m.x.toFixed(2)}%`, title: `${exact(m.t)}\n${m.reason}` }));
  return last ? h("a", { class: "tk-lane", href: threadHref(th), "aria-label": label, title: last.reason, onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); jump(last.id); } }, look, ticks)
    : h("span", { class: "tk-lane", "data-empty": "", "aria-label": label, role: "img" }, look);
}

function row(r, since, from, to) {
  const d = S.threads.get(r.th), x = rowStand(r.th), s = x.s;
  const marks = laneOf(resultsOf(d && d.posts, from), from, to, since);
  const said = s && s.text ? s.text : marks.length ? marks[marks.length - 1].reason.replace(STOP, "").replace(/^[:\s]+/, "") : "";
  return h("li", { class: "tk", "data-key": "tk:" + r.th, "data-new": marks.some(m => m.nw) ? "" : null },
    h("a", { class: "tk-t", href: threadHref(r.th) }, h("b", { class: "clamp-1" }, threadTitle(r.th)), d ? when(d.last, "t") : null),
    lane(r.th, marks, since, from, to),
    h("span", { class: "tk-s" }, h("span", { class: "tk-w" }, x.mark, x.word || (marks.length ? KIND_WORD[marks[marks.length - 1].kind] : null)),
      said ? h("span", { class: "tk-x clamp-1", title: said }, said) : null));
}

/** The Tracks list: one row per conversation in rows (foci.js threadsOf rows), lanes from two weeks ago to now. since: the person's last look (ms) or null. */
export function tracks(rows, since, now = Date.now()) {
  const from = now - SPAN;
  return h("div", { class: "tk-list" },
    h("p", { class: "tk-axis meta", "aria-hidden": "true" }, h("span", null, "2 weeks ago"), h("span", null, "now")),
    h("ul", { class: "tk-ul" }, rows.map(r => row(r, since, from, now))));
}
