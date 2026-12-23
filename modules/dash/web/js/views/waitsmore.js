// The foot of the waiting list (#yours/waits): what the half-hour summary (~/needs-you.json) knows beyond what waits now, each a shut fold.
// It was a page of its own (#needs), which listed the same asks a second time under another name; that address opens this list now.
import { h } from "../core/dom.js";
import { S, can } from "../core/store.js";
import { needsFailed } from "../core/needs.js";
import { scrub, noAskIds } from "../core/foci.js";
import { threadTitle } from "../core/model.js";
import { ago } from "../core/format.js";
import { href, threadHref } from "../core/router.js";
import { list, section } from "../ui/kit.js";

const SHOWN = {}, STALE_MS = 70 * 60e3;   // the summary is written every 30 min: past two missed runs the page says so
const when = at => (at ? ago(Date.parse(at)) : "");
const summary = () => (S.app.app && can("read") && S.needsYou && !S.needsYou.absent ? S.needsYou : null);

/** One row per conversation: its newest item, and how many more it had. */
function byThread(rows) {
  const seen = new Map();
  for (const r of rows) { const o = seen.get(r.thread); if (o) o.more++; else seen.set(r.thread, { ...r, more: 0 }); }
  return [...seen.values()].map(r => ({ key: "d:" + r.thread, href: threadHref(r.thread), title: threadTitle(r.thread),
    meta: [r.more ? `and ${r.more} more` : null, when(r.at)].filter(Boolean).join(" \u00b7 "),
    text: r.why && r.why.length > r.text.length ? scrub(r.why) : noAskIds(r.text) }));
}
const thRow = (key, r, more) => ({ key, href: threadHref(r.thread), title: threadTitle(r.thread), meta: when(r.at), ...more });
const askRow = a => thRow(a.id, a, { sub: a.owner || null, text: a.why ? `${noAskIds(a.text)}. ${scrub(a.why)}` : noAskIds(a.text) });
const builtRow = b => {
  const note = b.kind === "note";
  return { key: b.path, href: note ? href("knowledge", b.path) : b.thread ? threadHref(b.thread) : null, title: b.name, sub: note ? null : b.path, meta: b.thread ? `for ${threadTitle(b.thread)}` : null, text: b.why };
};

/** What to say when the summary is old or couldn't be read again: the list above may then be missing things. */
export function waitsStale() {
  const V = summary();
  if (!V) return null;
  const old = !!V.at && Date.now() - Date.parse(V.at) > STALE_MS;
  return needsFailed() || old ? h("p", { class: "meta", role: "alert", "data-tone": "warn", "data-key": "stale-note" }, needsFailed() ? "Couldn't refresh this page, so it shows what it read last. It tries again in a few minutes."
    : "This page hasn't refreshed in over an hour, so it may be missing things.") : null;
}

/** The folds, each with its count and a page of rows at a time; none when there is no summary to read. */
export function waitsMore(ctx) {
  const V = summary();
  if (!V) return null;
  const rows = k => V[k] || [];
  const paged = (key, xs, size = 12) => list(xs, { limit: SHOWN[key] || size, onMore: () => { SHOWN[key] = (SHOWN[key] || size) + 25; ctx.update(); } });
  const fold = (key, title, xs, body) => (xs.length ? section({ title, key, fold: true, summary: String(xs.length) }, body || paged(key, xs)) : null);
  const decided = rows("decided").map(d => ({ key: d.id, href: threadHref(d.thread), title: noAskIds(d.text), sub: d.what === "dropped" ? "dropped" : "your direction", meta: when(d.at), text: d.why ? scrub(d.why) : null }));
  const done = byThread(rows("done"));
  const parts = [
    fold("stale", "Probably no longer needs you", rows("stale").map(w => thRow("w:" + w.thread + w.post, w, { text: scrub(w.action), whole: true }))),
    fold("held", "Your requests on hold", rows("held").map(askRow)),
    fold("nobody", "You asked, and nobody is on it yet", rows("nobody").map(askRow)),
    fold("done", "Decided or done since yesterday", [...decided, ...done], [decided.length ? paged("decided", decided, 6) : null, done.length ? paged("done", done) : null]),
    fold("agentdecided", "Decided for you (open the thread and reply to reverse one)", rows("agent_decided").map(d => thRow(d.id, d, { sub: d.from, text: scrub(d.text), whole: true }))),
    fold("stalled", "Quiet with nobody on them", rows("stalled").map(s => thRow("s:" + s.thread, s, { text: scrub(s.text) }))),
    fold("built", "Already built that could help", rows("built").map(builtRow)),
  ].filter(Boolean);
  return parts.length ? h("div", { class: "yr-more", "data-key": "waits-more" }, parts, V.at ? h("p", { class: "meta" }, `Updated ${when(V.at)}`) : null) : null;
}
