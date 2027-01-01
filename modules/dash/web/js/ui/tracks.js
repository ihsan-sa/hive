// Tracks (look A, projects/dash-rethink/WORK-VIEW.md): a focus's active conversations as lanes over the last two weeks, so the page says
// what is moving without opening a chat. A track is a conversation in the focus. Each mark on its lane is a result: a post that closed a run
// with its reason line (Done:, Waiting:, Blocked:, Needs the person:, kept in the post's `reason`). Marks after the person's last look at the
// page are dark, older ones grey; a stop that needs the person is in the warning colour. On the right: where it stands, in the chat's own
// words (comms.js rowStand). The lane opens the chat at its latest result.
// Pure parts first (resultsOf, laneOf) so node can test them.
import { h, lit, titled } from "../core/dom.js";
import { S, can } from "../core/store.js";
import { threadTitle, threadStand, inConversation, displayText, FOR_YOU, postKind, SHOW } from "../core/model.js";
import { plural, firstSentence } from "../core/format.js";
import { stopPutAway, keyWords } from "../core/needs.js";
import { threadHref, go } from "../core/router.js";
import { when, exact } from "./when.js";
import { jump } from "./message.js";
import { rowStand, lineText, flat, pausedHere } from "../views/comms.js";
import { pauseOf } from "./worktiers.js";
import { newSince, trackOf } from "../core/foci.js";
import { newChatIn, focusComposer } from "./composer.js";
import { docsOf, docLink } from "./docs.js";
import { post as apiPost } from "../core/store.js";
import { loadFoci } from "../core/foci.js";
import { confirm as askDialog } from "./dialog.js";

const TRK_PHONE = 4;   // on a phone a project shows its four most pressing tracks, then a "N more tracks" button
const TRK_DOCS = 5;   // a track shows its five newest documents; the preview steps through the rest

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
/** A stop whose ask was put away (needs.js stopPutAway) is no longer one that needs the person: its kind is "away", so nothing draws it in the warning colour. */
export const calm = r => (r.kind === "person" && stopPutAway(r) ? { ...r, kind: "away" } : r);
// Words by which a post's first sentence is itself the ask, not what the post did.
const ASKS = /\?|@person\b|\bneeds? (?:the person|you|your)\b|\b(?:waits?|waiting|depends?|blocked|held) (?:only )?(?:on|for) (?:the person|you)\b|\b(?:your|the person's) (?:ok|okay|yes|go|go-ahead|pick|call|choice|word|answer|approval|decision|reply|signature|sign-off)\b|\b(?:is|are) yours\b|\byou (?:still )?(?:need to|must|have to|should|can)\b/i;
// What a sentence needs to be a report: it tells what is or was done, doesn't speak to the reader, and doesn't open with an instruction. In doubt it isn't one.
const TELLS = /\b(?:\w{2,}ed|is|are|was|were|has|have|built|made|done|sent|ran|found|wrote|went|got|cut|put|set|took|kept|left)\b/i, TO_READER = /\b(?:you|your|yours|me|please|need(?:s|ed)?|required?|requires|must|ha(?:s|ve) to|ready (?:to|for)|to be \w+|the person|choices?|options?|left:|either|waits?|waiting|pending|approval)\b|:\s*\S.*\bor\b/i;
const ORDERS = /^\W*(?:just |then |now |first |so )?(?:if|once|when|unless|until|add|allow|answer|approve|ask|book|buy|call|check|choose|click|confirm|decide|connect|copy|delete|download|drop|enter|fill|give|go|install|keep|let|look|make|mark|name|open|order|paste|pay|pick|plug|post|press|put|read|remove|reply|review|run|say|see|select|send|set|share|sign|take|tap|tell|test|try|turn|type|update|upload|use|write)\b(?!-)/i;
const reports = s => TELLS.test(s) && !TO_READER.test(s) && !ORDERS.test(s) && !ASKS.test(s) && !FOR_YOU.test(s);
/** Whether sentence `s` says the stop's own ask again: half or more of its telling words are the stop's. */
const saysAgain = (s, reason) => { const a = keyWords(s), b = keyWords(String(reason).replace(STOP, "")); return [...a].filter(x => b.has(x)).length >= a.size / 2; };
/** A wait its own agent has posted past: that later post, by its first sentence and in its plain kind ("said"), since "Waiting: the 6-song bench" is no longer the latest word once the agent
 *  writes "Paused mid-round". Only the same agent's posts count (another's note doesn't end a wait), and not one that is itself an ask, says the wait still holds, was relayed, or is behind the
 *  scenes (a job's finish note, a line to another agent). The wait stays a result in the lists and lanes. */
const HOLDS = /\bstill (?:holds?|stands?|waits?|waiting|blocked|on hold)\b/i;
function movedOn(r) {
  const p0 = (r.kind === "waiting" || r.kind === "blocked") && S.byId[r.id], d = p0 && S.threads.get(p0.th), ps = (d && d.posts) || [];
  for (let i = ps.length - 1; i >= 0 && ps[i].t > r.t; i--) {
    const p = ps[i]; if (p.from !== p0.from || p.reason || p.via === "relay" || postKind(p) === SHOW.comms) continue;
    const s = firstSentence(displayText(p)); if (s && !HOLDS.test(s) && !ASKS.test(s) && !FOR_YOU.test(s)) return { ...r, id: p.id, t: p.t, reason: s, kind: "said" };
  }
  return r;
}
/** The newest result as a line. For one put away it is what that post says it did, its first sentence; when that asks too, or the post isn't here, the result before it, but never an
 *  older stop on the person, or wait on their word, from the same conversation: nothing of it waits (stopPutAway), so that one is over. rs: newest first. */
export function latestOf(rs) {
  const away = new Set();
  for (const r of rs) {
    if (r.kind !== "away") { if (away.has(r.th) && (r.kind === "person" || ASKS.test(r.reason))) continue; return movedOn(r); }
    away.add(r.th);
    const p = S.byId[r.id], s = p ? firstSentence(displayText(p)) : "";
    if (s && reports(s) && !saysAgain(s, r.reason)) return { ...r, reason: s };
  }
  return null;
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
  const marks = laneOf(resultsOf(d && d.posts, from).map(m => calm({ ...m, th: r.th })), from, to, since), lm = latestOf(marks.slice().reverse());
  const said = s && s.text ? s.text : lm ? lm.reason.replace(STOP, "").replace(/^[:\s]+/, "") : "";
  return h("li", { class: "tk", "data-key": "tk:" + r.th, "data-new": marks.some(m => m.nw) ? "" : null },
    h("a", { class: "tk-t", href: threadHref(r.th) }, h("b", { class: "clamp-1" }, titled(threadTitle(r.th))), d ? when(d.last, "t") : null),
    lane(r.th, marks, since, from, to),
    h("span", { class: "tk-s" }, h("span", { class: "tk-w" }, x.mark, x.word || (lm ? KIND_WORD[lm.kind] : null)),
      said ? h("span", { class: "tk-x clamp-1", title: said }, said) : null));
}

/** The Tracks list: one row per conversation in rows (foci.js threadsOf rows), lanes from two weeks ago to now. since: the person's last look (ms) or null. */
export function tracks(rows, since, now = Date.now()) {
  const from = now - SPAN;
  return h("div", { class: "tk-list" },
    h("p", { class: "tk-axis meta", "aria-hidden": "true" }, h("span", null, "2 weeks ago"), h("span", null, "now")),
    h("ul", { class: "tk-ul" }, rows.map(r => row(r, since, from, now))));
}

// ---- Track blocks (the person, 112915202c52): a project split into the pieces of work that run side by side. A track is a conversation in
// the project that no other conversation in it started, with the helper conversations it started under it as its linked chats. Each block
// says where the track stands, its summary with its time, the chats on it now, and Show more opens the rest of the summary and its results,
// newest first, each with its time. A finished track is green for a while, then folds under "Finished earlier": how long it stays is counted
// in the person's own messages since it finished, not in hours, and only once they have seen it. So a person who is in the hive all day sees
// it go soon, and a project nobody touched for weeks still shows what finished last. On in look A; ?tracks=0 or localStorage "la-tracks" = "0" turns them off and brings back the list.

/** Whether the track blocks are on for this browser: on unless ?tracks=0 or la-tracks "0". */
export const tracksOn = () => { try { return !/[?&]tracks=0(&|$)/.test(location.search) && localStorage.getItem("la-tracks") !== "0"; } catch (e) { return true; } };

/** Groups conversations into tracks: [{th, kids}], th the one no conversation in `ths` started, kids the rest under it (any depth), in `ths` order. */
/** ths: a project's conversations, newest first. named(th): the named track a conversation is filed under (foci.js trackOf) or null. A conversation in
 *  a named track, or under one through its parents in the project, groups there, the newest of them first; the rest group by the top of their parent chain. */
export function groupTracks(ths, parentOf, named = () => null) {
  const inP = new Set(ths), top = th => { let t = th; const seen = new Set([t]); for (let p = parentOf(t); p && inP.has(p) && !seen.has(p); p = parentOf(t)) { seen.add(p); t = p; } return t; };
  const nOf = th => { const seen = new Set(); for (let t = th; t && inP.has(t) && !seen.has(t); t = parentOf(t)) { seen.add(t); const n = named(t); if (n) return n; } return null; };
  const m = new Map(), nm = new Map();
  for (const th of ths) {
    const n = nOf(th);
    if (n) { if (!nm.has(n.key)) nm.set(n.key, { n, ths: [] }); nm.get(n.key).ths.push(th); continue; }
    const r = top(th); if (!m.has(r)) m.set(r, []); if (r !== th) m.get(r).push(th);
  }
  return [...[...nm.values()].map(({ n, ths: [th, ...kids] }) => ({ th, kids, named: n })), ...[...m].map(([th, kids]) => ({ th, kids }))];
}

/** The person's messages a finished track waits for once seen; a finished track nobody has seen folds after DONE_CAP all the same. */
export const DONE_AROUND = 12, DONE_CAP = 30 * 864e5;
/** Whether a track that finished at doneAt (ms) still shows as finished. One the person hasn't seen (seenAt, their last look at the page before
 *  this visit, is before it or unknown) stays, however old. One they have seen stays until they have written DONE_AROUND messages since they
 *  first saw it (firstSeen: the first look after doneAt this browser noticed; seenAt moves on with every look, so it can't be the start), and
 *  never past DONE_CAP after it finished. personTimes: the times of the person's messages. */
export function doneShows(doneAt, seenAt, personTimes, now = Date.now(), firstSeen = seenAt) {
  if (!doneAt) return false;
  if (!seenAt || seenAt < doneAt) return true;
  if (now - doneAt > DONE_CAP) return false;
  const from = Math.max(doneAt, Math.min(seenAt, firstSeen || seenAt));
  let n = 0; for (const t of personTimes) if (t > from && ++n >= DONE_AROUND) return false;
  return true;
}
// The first look after each finish, kept in this browser (localStorage "la-done-seen": key -> [doneAt, firstSeen]), dropped after DONE_CAP.
const SEEN_KEY = "la-done-seen";
let seenMap = null;
function firstSeenOf(key, doneAt, seenAt) {
  if (!doneAt || !seenAt || seenAt < doneAt) return seenAt;
  try {
    if (!seenMap) { seenMap = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {}; const old = Date.now() - DONE_CAP; for (const k in seenMap) if (!Array.isArray(seenMap[k]) || seenMap[k][0] < old) delete seenMap[k]; }
    const e = seenMap[key];
    if (e && e[0] === doneAt) return e[1];
    seenMap[key] = [doneAt, seenAt]; localStorage.setItem(SEEN_KEY, JSON.stringify(seenMap));
  } catch (e) { /* no storage: count from this look */ }
  return seenAt;
}
/** doneShows for a block: its key (a track's conversation, a project's id) keeps the first look after it finished. */
const doneShowsFor = (key, doneAt, seenAt, pts) => doneShows(doneAt, seenAt, pts, Date.now(), firstSeenOf(key, doneAt, seenAt));

const TK_WORD = { needs: "Needs you", working: "Working", waiting: "Waiting", blocked: "Blocked", paused: "Paused", done: "Finished", quiet: "Quiet", stopped: "Stopped" };
/**
 * A conversation's state as a track shows it, from its stand (model.js threadStand, by its key and word) and its latest result. The stand's keys
 * are its own: "asks" waits on the person; a run on it now ("working", "quiet" while it waits on a job it started, "queue", "queued") is running;
 * "stuck", "failed" and "limited" are stopped short, unless the person paused it (held); "quiet" with "Waiting on others", a reply nobody answered or a fresh ask waits, as does "nobody"; "ended" was told to stop; "done" is Done only with
 * the word Done ("Quiet" and "Replied" are a chat nobody said was finished, so its latest result says, when nothing was written after it).
 * waits: the needs list has it. lr: its latest result ({t, kind}) or null. last: its last post (ms).
 */
export function stateOf(s, waits, lr, last) {
  if (waits || (s && s.key === "asks")) return "needs";
  if (s && s.running) return "working";
  const k = s ? s.key : "";
  if (s && s.held) return "paused";   // the person paused it
  if (k === "stuck" || k === "failed" || k === "limited") return "blocked";
  if (k === "ended") return "stopped";
  if (k === "nobody") return "waiting";   // the person wrote and nobody has picked it up
  // quiet, but owed: waits on others, the person's reply that no agent has answered yet, or an ask the needs list doesn't count
  if (k === "quiet") return s.word === "Waiting on others" || s.word === "Your turn" || s.word === "Asked" || (s.word === "You replied" && !/wrote back/.test(s.text || "")) ? "waiting" : "quiet";
  if (k === "done" && s.word === "Done") return "done";
  if (s && k !== "done" && k !== "nobody") return "quiet";
  // no stand that says, or a quiet one: the latest result, if it is the last thing in the chat
  if (lr && lr.t >= last - 1) return lr.kind === "done" ? "done" : lr.kind === "blocked" ? "blocked" : lr.kind === "waiting" ? "waiting" : lr.kind === "stopped" ? "stopped" : "quiet";
  return "quiet";
}
// a conversation's results, read again only when its posts change
const RS = new Map();
function resultsCached(th, d) {
  const n = d ? d.posts.length : 0, c = RS.get(th);
  if (c && c.n === n && c.d === d) return c.rs;
  const rs = resultsOf(d && d.posts, 0); RS.set(th, { n, d, rs }); return rs;
}
/** Where one conversation stands, as a track's state (stateOf), with its time and words. held: on a project's page a quiet chat the person paused says
 *  Paused, as its own page does: nothing in it starts until Resume (12232205e41b: a paused project's tracks said Quiet unless a run was waiting in one).
 *  So does one whose summary waits on the pause itself ("Waiting: resume the thread to continue at step 5"). A wait on anything else keeps its word. */
const ON_PAUSE = /\b(?:un)?paused\b|\ba pause on\b|\bresume\b/i, BY_PERSON = /^(?:the person|you) paused\b/i;
function standOf(th, waitTh, held = false) {
  const d = S.threads.get(th), s = rowStand(th).s, last = d ? d.last : 0;
  const rs = resultsCached(th, d);
  const state = stateOf(s, waitTh.has(th), rs[rs.length - 1] || null, last);
  const idle = state === "quiet" || (s && state === "waiting" && (s.word === "Waiting on others" ? ON_PAUSE : BY_PERSON).test(s.text || ""));
  return { th, state: held && idle && pausedHere(th) ? "paused" : state, s, last, rs };
}
const RANK = { needs: 0, working: 1, blocked: 2, waiting: 3, paused: 4, quiet: 5, stopped: 6, done: 7 };
const URGENT = RANK.waiting;

/** One track's whole state from its conversation and its linked chats. held: say Paused for the quiet ones the person paused (standOf); the home's
 *  projects leave it out, since they say the project's own pause and fold the quiet ones. */
export function trackState(t, waitTh, held = false) {
  if (!t.th) return emptyTrack(t, held);
  const all = [t.th, ...t.kids].map(th => standOf(th, waitTh, held)), root = all[0];
  // a linked chat shows through when it is more pressing than the track's own conversation: one that needs the person, runs, is blocked or waits.
  // So a track is finished only when its own conversation is and no chat on it is still any of those (a quiet or stopped helper doesn't hold it open).
  // A named track has no conversation of its own: its newest one stands for it, and any of them shows through.
  const urgent = (t.named ? all : all.slice(1)).filter(x => RANK[x.state] <= URGENT);
  const state = [root, ...urgent].sort((a, b) => RANK[a.state] - RANK[b.state])[0].state;
  const own = all.flatMap(x => x.rs.map(r => calm({ ...r, th: x.th })));
  const results = (t.named ? [...own, ...filedOn(t.named.key, new Set(all.map(x => x.th)), own).map(calm)] : own).sort((a, b) => b.t - a.t);
  const last = Math.max(...all.map(x => x.last || 0), results.length ? results[0].t : 0);
  const key = t.named ? "n:" + t.named.key : t.th, title = t.named ? t.named.name : threadTitle(t.th);
  return { ...t, key, title, state, last, root, all, results, doneAt: state === "done" ? last : 0 };
}

/** Single posts filed under a named track (hive post --track FOCUS/ID, R-1205-f) as results, from the foci's track `posts` (dash.py adds each one's
 *  thread, time and line): an agent's result reads on the lane while its chat stays where it is. Skips posts in the lane's own chats (`ths`) and
 *  ones already among `have`. foci: S.foci's shape. */
export function filedOn(key, ths = new Set(), have = [], foci = S.foci) {
  const [fid, id] = String(key).split("/"), f = ((foci && foci.foci) || []).find(x => x.id === fid), t = f && (f.tracks || []).find(x => x.id === id);
  const seen = new Set(have.map(r => r.id));
  return ((t && t.posts) || []).filter(p => p && p.post && p.thread && !ths.has(p.thread) && !seen.has(p.post))
    .map(p => { const reason = String(p.reason || p.line || "").trim(); return { id: p.post, t: p.t || (p.at || 0) * 1e3, reason, kind: p.reason ? kindOf(p.reason) : "done", th: p.thread, filed: true }; });
}
/** The agents on a named track (hive focus track --join), from the foci's agent_tracks; working: the ones alive now. */
export function agentsOn(key, agentTracks = (S.foci && S.foci.agent_tracks) || {}, running = S.running) {
  const on = Object.keys(agentTracks).filter(a => (agentTracks[a] || []).includes(key));
  return { on, working: on.filter(a => running && running.has && running.has(a)) };
}
/** A named track with no chat filed under it yet (D25: a track is a lane in its project, it needs no lead thread): working while an agent on it runs, else quiet, or paused with its project. */
function emptyTrack(t, held) {
  const ag = agentsOn(t.named.key), results = filedOn(t.named.key).map(calm).sort((a, b) => b.t - a.t);
  return { ...t, key: "n:" + t.named.key, title: t.named.name, state: ag.working.length ? "working" : held && (pauseOf("focus", t.named.focus) || {}).held ? "paused" : "quiet", last: Math.max(t.named.made ? t.named.made * 1e3 : 0, results.length ? results[0].t : 0), root: { s: null }, all: [], results, doneAt: 0 };
}
/** Named tracks with no chat in `ths` yet join the groups as empty ones: tracks (the focus's live tracks, foci.js shape) minus those already grouped. */
export function withEmpty(groups, tracks = [], focus = "") {
  const have = new Set(groups.filter(g => g.named).map(g => g.named.key));
  return [...groups, ...tracks.filter(t => t && t.id && !have.has((t.focus || focus) + "/" + t.id))
    .map(t => ({ th: null, kids: [], named: { key: (t.focus || focus) + "/" + t.id, id: t.id, focus: t.focus || focus, name: t.name || t.id, summary: t.summary || null, made: t.made || 0 } }))];
}

const TK = { open: new Set(), old: new Set(), all: new Set(), more: new Set() };   // this visit: which blocks Show more opened, which projects show their folded finished tracks, which blocks show every result, which projects show every track on a phone
const RES_SHOWN = 8;
const domId = k => "trk-" + String(k).replace(/[^A-Za-z0-9_-]/g, "_");
const jumpTo = id => e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); jump(id); };
/** The results list under Show more: the newest RES_SHOWN, and a button for the rest. key: the block's, for its toggle; inTh: the block's own conversation (its results don't say "in"). */
function resList(rs, key, inTh, set, update) {
  const all = set.has(key), shown = all ? rs : rs.slice(0, RES_SHOWN);
  return [h("ol", { class: "trk-res" }, shown.map(r => h("li", { "data-key": "r:" + r.id, "data-kind": r.kind },
      when(r.t, "trk-time"), h("a", { href: threadHref(r.th), onclick: jumpTo(r.id) }, flat(lineText(r.reason))),
      r.th !== inTh ? h("span", { class: "trk-in" }, "in " + threadTitle(r.th)) : null))),
    rs.length > RES_SHOWN ? h("button", { type: "button", class: "pj-more-b trk-all-b", "aria-expanded": String(all), onclick: () => { all ? set.delete(key) : set.add(key); update(); } }, all ? "Show the latest only" : `Show all ${rs.length} results`) : null];
}
/** What got done last (the person, 1201162503bd: "I cannot follow what is getting done"): the newest result's own line, with its time, under the
 *  block's summary; a click opens the chat at it. inTh: the block's own conversation (its result doesn't say "in"). */
const lastLine = (r, inTh) => r ? h("p", { class: "trk-last", "data-kind": r.kind }, h("span", { class: "trk-lbl" }, "Latest"),
  h("a", { class: "trk-last-t", href: threadHref(r.th), onclick: jumpTo(r.id) }, flat(inConversation(r.th, () => lineText(r.reason)))),
  r.th && r.th !== inTh ? h("span", { class: "trk-in" }, "in " + threadTitle(r.th)) : null, when(r.t, "trk-time")) : null;
/** A chat on a block: its dot, its name, its state word and when it last moved. */
const chipOf = k => h("a", { class: "trk-chat", href: threadHref(k.th), "data-state": k.state, title: TK_WORD[k.state] + (lineOf(k.s) ? " · " + lineOf(k.s) : "") },
  h("span", { class: "trk-dot", "data-state": k.state, "aria-hidden": "true" }), h("span", { class: "trk-chat-t" }, lit(k.name || threadTitle(k.th))), h("span", { class: "trk-chat-w" }, TK_WORD[k.state].toLowerCase()),
  k.last ? when(k.last, "trk-chat-time") : null);
const lineOf = s => (s && (s.text || (s.lines || [])[0])) || "";

/** A new chat filed under a named track (ROUTING.md step 3): the composer's new-chat draft gets the track's project and the track, and the server files it. */
function newInTrack(n) { newChatIn(n.focus, n.id); go("comms", "~new"); }

function block(x, since, update, move) {
  // the summary is the named track's own, else the track conversation's status bar (what it is about; where it stands), its other lines under Show
  // more; without either, its latest result
  const st = S.threadStatus && S.threadStatus[x.th], ns = x.named && x.named.summary;
  const bar = ns && ns.text ? [String(ns.text).trim()] : st && st.text ? String(st.text).split("\n").map(l => l.trim()).filter(Boolean) : [];
  const r0 = latestOf(x.results), sum = bar[0] || (r0 ? (r0.kind === "said" ? r0.reason : r0.reason.replace(STOP, "").replace(/^[:\s]+/, "")) : "");
  const at = bar[0] ? ((ns && ns.text ? ns.at : st.at) || 0) * 1e3 : r0 ? r0.t : 0;
  const chats = x.named ? x.all : x.all.slice(1);
  const open = TK.open.has(x.key), live = chats.filter(k => k.state === "needs" || k.state === "working");
  const docs = docsOf(x.all.map(k => k.th));   // the files given in this track's chats, newest first (ui/docs.js), under Show more
  const more = bar.length > 1 || x.results.length > 0 || chats.length > 0 || docs.length > 0 || !!move;
  const nw = newSince(x.last, since);
  const chip = chipOf, deep = domId("deep:" + x.key), ag = x.named ? agentsOn(x.named.key) : null;
  return h("li", { class: "trk", "data-key": "trk:" + x.key, "data-state": x.state, "data-new": nw ? "" : null, "data-named": x.named ? "" : null },
    h("div", { class: "trk-hd" },
      h("span", { class: "trk-dot", "data-state": x.state, "aria-hidden": "true" }),
      x.th ? h("a", { class: "trk-t", href: threadHref(x.th) }, titled(x.title)) : h("span", { class: "trk-t" }, lit(x.title)),
      h("span", { class: "trk-w", "data-state": x.state }, nw ? h("span", { class: "vh" }, "New: ") : null, TK_WORD[x.state]),
      x.last ? when(x.last, "trk-time") : null,
      // A + on every track (the person, 11301636e603): a named track starts a new chat filed under it; a track that is a chat and its helpers opens
      // that chat with the box ready, so what is written goes to the work on that track.
      can("post") ? x.named ? h("button", { type: "button", class: "trk-new", "data-key": "new", title: `Start a new chat in ${x.title}; the agent it starts works out the rest`, "aria-label": `New chat in ${x.title}`, onclick: () => newInTrack(x.named) }, "+")
        : x.th ? h("button", { type: "button", class: "trk-new", "data-key": "new", title: `Write in ${x.title}; the agent on it picks it up`, "aria-label": `Write in ${x.title}`, onclick: () => { go("comms", x.th); focusComposer(); } }, "+") : null : null),
    // the app look words the stand as every other place does (model.js threadStand: no agent codes or pills); the developer look keeps the raw line
    sum ? h("p", { class: "trk-sum" }, h("span", { class: "trk-sum-t" }, (() => { const ws = S.app && S.app.app && !(ns && ns.text) && bar[0] ? inConversation(x.th, () => threadStand(x.th)) : null; return ws && ws.lines && ws.lines[0] ? lineText(ws.lines[0]) : lineText(sum); /* the stand's line too goes through lineText, or a rung word and post ids show raw (look A nightly 12-01) */ })()), at ? when(at, "trk-time", "updated") : null) : null,
    bar[0] && r0 ? lastLine(r0, x.named ? null : x.th) : null,
    live.length ? h("p", { class: "trk-live" }, h("span", { class: "trk-lbl" }, "On it now"), live.slice(0, 4).map(chip), live.length > 4 ? h("span", { class: "trk-lbl" }, `and ${live.length - 4} more`) : null) : null,
    ag && ag.on.length && S.app && S.app.app ? h("p", { class: "trk-agents" }, h("span", { class: "trk-lbl" }, (ag.on.length === 1 ? "1 agent on it" : `${ag.on.length} agents on it`) + (ag.working.length ? `, ${ag.working.length} working now` : ""))) : /* the app shows no agent codes, so a count stands in for the names */
    ag && ag.on.length ? h("p", { class: "trk-agents" }, h("span", { class: "trk-lbl" }, "Agents on it"), ag.on.slice(0, 6).map(a => h("a", { class: "trk-ag", href: "#agent/" + encodeURIComponent(a), "data-working": ag.working.includes(a) ? "" : null, title: ag.working.includes(a) ? "Working now" : "Not running now" }, a)), ag.on.length > 6 ? h("span", { class: "trk-lbl" }, `and ${ag.on.length - 6} more`) : null) : null,
    !x.th && !sum ? h("p", { class: "trk-sum trk-empty" }, h("span", { class: "trk-sum-t" }, "No chats yet. Start one with +.")) : null,
    more ? h("button", { type: "button", class: "trk-more", "aria-expanded": String(open), "aria-controls": deep, "aria-label": open ? `Show less of ${x.title}` : `Show more of ${x.title}`, onclick: () => { open ? TK.open.delete(x.key) : TK.open.add(x.key); update(); } }, open ? "Show less" : "Show more") : null,
    open ? h("div", { class: "trk-deep", id: deep },
      bar.length > 1 ? h("ul", { class: "trk-lines" }, bar.slice(1).map((l, i) => h("li", { "data-key": "l" + i }, lineText(l)))) : null,
      x.results.length ? [h("h3", { class: "trk-h" }, "Results"), resList(x.results, x.key, x.named ? null : x.th, TK.all, update)] : null,
      docs.length ? [h("h3", { class: "trk-h" }, "Recent documents"), h("ul", { class: "pj-made trk-docs" }, docs.slice(0, TRK_DOCS).map(d => h("li", { "data-key": "d:" + d.key }, docLink(d, docs))))] : null,
      chats.length ? [h("h3", { class: "trk-h" }, "Chats in this track"), h("p", { class: "trk-live" }, chats.slice().sort((a, b) => RANK[a.state] - RANK[b.state] || b.last - a.last).map(chip))] : null,
      // a track can move to another project (the project page's Split window, this track ticked); a named track moves whole, a loose one its chats
      move ? h("button", { type: "button", class: "pj-more-b trk-move", "data-key": "move", onclick: () => move(x.named ? { tracks: [x.named.id] } : { threads: x.all.map(k => k.th) }) }, "Move to another project…") : null) : null);
}

/** A project's tracks as blocks. rows: the project's conversations (foci.js threadsOf), waitTh: the ones that wait on the person, since: the
 *  person's last look at the page before this visit (ms) or null. Finished tracks the person is done with fold under "Finished earlier". */
export function trackBlocks(rows, { waitTh = new Set(), since = null, update = () => {}, parentOf, personTimes = [], key = "", move = null, named = [] } = {}) {
  const ts = withEmpty(groupTracks(rows.map(r => r.th), parentOf, trackOf), named, key).map(t => trackState(t, waitTh, true));
  const shows = x => x.state !== "done" || doneShowsFor("t:" + x.key, x.doneAt, since, personTimes);
  const up = ts.filter(shows).sort((a, b) => RANK[a.state] - RANK[b.state] || b.last - a.last), old = ts.filter(x => !shows(x)).sort((a, b) => b.last - a.last);
  // on a phone the first TRK_PHONE tracks show and the rest fold under one button: six tracks at about 250 px each took a focus page past
  // the 5000 px a page may be at 390 px (drive_sweep_390_live, nightly 12-19: #focus/ui-redesign 5033 px). The most pressing come first (RANK).
  const can = up.length > TRK_PHONE + 1 && matchMedia("(max-width: 600px)").matches, fold = can && !TK.more.has(key), shown = fold ? up.slice(0, TRK_PHONE) : up;
  return h("div", { class: "trk-list" },
    up.length ? h("ul", { class: "trk-ul" }, shown.map(x => block(x, since, update, move))) : h("p", { class: "pj-none" }, "Nothing running here now."),
    // the button stays once open, as Show fewer (design pass 1220 #2: it went away on a press, so focus fell to the page and the list never folded back)
    can ? h("button", { type: "button", class: "pj-more-b trk-more-b", "data-key": "more-tracks", "aria-expanded": String(!fold), onclick: () => { fold ? TK.more.add(key) : TK.more.delete(key); update(); } }, fold ? `${up.length - TRK_PHONE} more tracks` : "Show fewer") : null,
    old.length ? h("button", { type: "button", class: "pj-more-b trk-old-b", "aria-expanded": String(TK.old.has(key)), onclick: () => { TK.old.has(key) ? TK.old.delete(key) : TK.old.add(key); update(); } }, TK.old.has(key) ? "Hide finished" : `Finished earlier (${old.length})`) : null,
    old.length && TK.old.has(key) ? h("ul", { class: "trk-ul", "data-old": "" }, old.map(x => block(x, since, update, move))) : null);
}

/** The times (ms) of the person's messages, for doneShows; read again only when the board changes. */
const PT = { sig: "", at: [] };
export const personTimes = () => { const sig = S.posts.length + ":" + (S.posts.at(-1) || {}).id; if (sig !== PT.sig) { PT.sig = sig; PT.at = S.posts.filter(p => p.from === "person" && !(p.tags || []).includes("page:edit")).map(p => p.t); } return PT.at; };

// The home, one level up (the person, 112915202c52: "The main dashboard page has the same idea but for projects instead of tracks"): a block per
// project saying where it stands, its arc with the arc's time, the tracks on it now, and Show more for its to-dos, its latest results and its tracks.
// A finished project (every track finished) is green, then folds as a finished track does.
/** One project as a block's data. p: {id, name, href, arc, arcAt, rows (its conversations), waitTh, nd (how many wait on the person), working, cs, done,
 *  since (the person's last look at it, ms, or null)}. */
export function projectState(p, parentOf) {
  const ts = groupTracks(p.rows.map(r => r.th), parentOf, trackOf).map(t => trackState(t, p.waitTh)).sort((a, b) => RANK[a.state] - RANK[b.state] || b.last - a.last);
  let state = ts.length ? ts[0].state : "quiet";
  if (p.nd) state = "needs"; else if (p.working && RANK[state] > RANK.working) state = "working";
  const last = Math.max(0, p.t || 0, ...ts.map(t => t.last || 0));
  const results = ts.flatMap(t => t.results).sort((a, b) => b.t - a.t);
  return { ...p, ts, state, last, results, doneAt: state === "done" ? last : 0 };
}
const PB = { open: new Set(), old: false, all: new Set() };
function pblock(x, update) {
  const open = PB.open.has(x.id), on = x.ts.filter(t => t.state === "needs" || t.state === "working"), nw = newSince(x.last, x.since);
  const chip = t => chipOf({ th: t.th, name: t.named ? t.title : null, state: t.state, s: t.root.s, last: t.last }), deep = domId("pdeep:" + x.id);
  const more = x.results.length > 0 || x.ts.length > 0 || x.cs > 0;
  return h("li", { class: "trk", "data-kind": "project", "data-key": "pb:" + x.id, "data-state": x.state, "data-new": nw ? "" : null },
    h("div", { class: "trk-hd" },
      h("span", { class: "trk-dot", "data-state": x.state, "aria-hidden": "true" }),
      h("a", { class: "trk-t", href: x.href }, lit(x.name)),
      h("span", { class: "trk-w", "data-state": x.paused && !x.nd ? "stopped" : x.state, "data-paused": x.paused && !x.nd ? "" : null }, nw ? h("span", { class: "vh" }, "New: ") : null,
        x.nd > 1 ? `${x.nd} need you` : x.paused && !x.nd ? x.paused : TK_WORD[x.state]),
      x.last ? when(x.last, "trk-time") : null),
    x.arc ? h("p", { class: "trk-sum" }, h("span", { class: "trk-sum-t" }, lineText(x.arc)), x.arcAt ? when(x.arcAt, "trk-time", "updated") : null) : null,
    lastLine(latestOf(x.results), null),
    on.length ? h("p", { class: "trk-live" }, h("span", { class: "trk-lbl" }, "On it now"), on.slice(0, 4).map(chip), on.length > 4 ? h("span", { class: "trk-lbl" }, `and ${on.length - 4} more`) : null) : null,
    more ? h("button", { type: "button", class: "trk-more", "aria-expanded": String(open), "aria-controls": deep, "aria-label": open ? `Show less of ${x.name}` : `Show more of ${x.name}`, onclick: () => { open ? PB.open.delete(x.id) : PB.open.add(x.id); update(); } }, open ? "Show less" : "Show more") : null,
    open ? h("div", { class: "trk-deep", id: deep },
      x.cs ? h("p", { class: "trk-todo" }, `${x.done} of ${plural(x.cs, "to-do")} done`) : null,
      x.results.length ? [h("h3", { class: "trk-h" }, "Latest results"), resList(x.results, x.id, null, PB.all, update)] : null,
      x.ts.length ? [h("h3", { class: "trk-h" }, "Tracks"), h("p", { class: "trk-live" }, x.ts.slice(0, 12).map(chip))] : null,
      h("a", { class: "trk-open", href: x.href }, "Open the project")) : null);
}
/** The home's projects as blocks: those with something going first, finished ones green until the person is done with them, then folded with
 *  the quiet ones. Each project's own since (its p.since, the person's last look at it) says whether they have seen it finish. */
export function projectBlocks(ps, { update = () => {}, parentOf, personTimes: pts = [] } = {}) {
  const xs = ps.map(p => projectState(p, parentOf));
  const shows = x => x.state === "done" ? doneShowsFor("p:" + x.id, x.doneAt, x.since, pts) : x.state !== "quiet" && x.state !== "stopped";
  const up = xs.filter(shows).sort((a, b) => RANK[a.state] - RANK[b.state] || b.last - a.last), rest = xs.filter(x => !shows(x)).sort((a, b) => b.last - a.last);
  return h("div", { class: "trk-list", "data-key": "pblocks" },
    up.length ? h("ul", { class: "trk-ul" }, up.map(x => pblock(x, update))) : h("p", { class: "pj-none" }, "Nothing is moving in your projects now."),
    rest.length ? h("button", { type: "button", class: "pj-more-b trk-old-b", "aria-expanded": String(PB.old), onclick: () => { PB.old = !PB.old; update(); } }, PB.old ? "Hide quiet and finished" : `Quiet and finished (${rest.length})`) : null,
    rest.length && PB.old ? h("ul", { class: "trk-ul", "data-old": "" }, rest.map(x => pblock(x, update))) : null);
}

/** New track (D25, k3586/k3653): a name, and the project gets a lane for it with no chat of its own; the + on the lane starts the first one. */
export function newTrackDialog(fid, pname, have, update) {
  const field = h("input", { class: "input", maxlength: "80", "aria-label": "Name", autocomplete: "off" });
  const dlg = askDialog({ title: `New track in ${pname}`, ok: "Add track", failText: "Not added",
    body: [h("label", { class: "field" }, h("span", { class: "field-l" }, "Name"), field),
      h("p", { class: "meta" }, "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.")],
    onOk: async () => {
      const name = field.value.trim().replace(/\s+/g, " "); if (!name) { field.focus(); throw new Error("give it a name first"); }
      if (have.some(t => String(t.name || t.id).toLowerCase() === name.toLowerCase())) { field.focus(); field.select(); throw new Error(`a track called ${name} is already in this project; pick another name`); }
      const j = await apiPost("/api/focus", { track: { focus: fid, name } }); if (j && j.ok === false) throw Error(j.error || "Not added"); await loadFoci(true); update();
    } });
  queueMicrotask(() => field.focus());
  return dlg;
}
