// Foci: the person's goals as the hive keeps them (focus.jsonl in the state folder, kept by the focus command). A focus has a name, its own thread, the threads
// tagged into it, a summary agents keep current (## Now / ## Lately bullets, @agent and #thread as pills) and a to-do list.
// Every thread is in exactly one focus or in Misc; the home draws one card per focus, the rail groups by them, #focus/<id> is the page.
// /api/foci is read once here for every page (S.foci), at most every 20 s; the server caches it as long.
import { h, tr, lit } from "./dom.js";
import { S, jget, emit, post, can } from "./store.js";
import { threadParent, isSystemThread, btwParent, isAgent, isRunning, threadTitle, agentLabel, inScope } from "./model.js";
import { mdPlain, now, DAY, short, fix, fenceWords, monthDay } from "./format.js";
import { faded, archived } from "../ui/threadmeta.js";
import { agentRef, threadRef } from "../ui/refs.js";
import { waitingNow, laterOf, judgePutAway, opensIn, rowForLine, askId } from "./needs.js";
import { plainName } from "./simple.js";
import { hereTimes, localLabel } from "./localtime.js";
import { postHref } from "./router.js";
import { lookA } from "../ui/looka.js";

export const FOCI_EVERY = 20e3, ACTIVE_FOR = 7 * DAY;
export const MISC = { id: null, get name() { return lookA() ? "Chats" : "Other"; }, misc: true, summary: null, checks: [], threads: [], links: [] };
const L = { at: 0, p: null, next: null, n: 0, failed: false, fails: 0, stale: false, seen: { at: 0, n: 0, t: 0 }, again: 0, say: "" };
/** Cards put away or brought back whose save a read may not have seen: key -> {put, saved}. put is the entry, or null when brought back; saved is the
 *  number of the last read that had left when the save was confirmed, null until then. A read that left before that is older than the press: it brought
 *  a card back just after Done, and a second press posted Done twice (122519346cce). */
const MOVES = new Map();
export function holdMove(key, put) { const m = { put, saved: null }; MOVES.set(key, m); return { saved() { m.saved = L.n; }, drop() { if (MOVES.get(key) === m) MOVES.delete(key); } }; }
const keepMoves = (v, n) => { for (const [key, m] of MOVES) { if (m.saved !== null && n > m.saved) { MOVES.delete(key); continue; } const rest = (v.later || []).filter(e => e.key !== key); v.later = m.put ? [m.put, ...rest] : rest; } };
/** The list on the page isn't the current one: the read failed, or the server keeps sending the same old one (staleNow). fociAt(): when that list was read, 0 if unknown.
 *  fociOld(): it is over 5 minutes old too, so what the cards say may be wrong; a restart of the server, a few seconds long, isn't that. */
export const fociFailed = () => L.failed || L.stale;
export const fociAt = () => L.seen.at * 1e3;
export const fociOld = () => fociFailed() && !!S.foci && !S.foci.failed && now() - fociAt() > OLD_AFTER;
const OLD_AFTER = 5 * 60e3;
/** When its own read fails the server sends the last good list and no error; only the list's `at` (seconds, when it was read) stays the same (R9-7).
 *  Reads close together share one too, and so do the first ones after a restart: so it takes the same `at` in three reads over 40 s, and a list over 5 minutes old. */
function staleNow(v) {
  const at = Number(v.at) || 0, t = now();
  if (!at || at !== L.seen.at) { L.seen = { at, n: 1, t }; return false; }
  return ++L.seen.n >= 3 && t - L.seen.t >= 40e3 && t - at * 1e3 > OLD_AFTER;
}
/** After every read. One that failed, or brought the list the page already had, is made again by itself: on a quiet page nothing else would. Redraws when what the pages say of it changes. */
function readTold(v, force) {
  L.failed = !v; if (v) L.stale = staleNow(v);
  clearTimeout(L.again); if ((!v || L.seen.n > 1) && !document.hidden) L.again = setTimeout(() => loadFoci(), force && L.stale ? 5e3 : FOCI_EVERY + 500);
  queueMicrotask(() => { const say = `${fociFailed()} ${fociOld()}`; if (say === L.say) return; const first = !L.say; L.say = say; if (!first) emit({ foci: true }); });   // after S.foci has the new list
}
/** True until the first read lands, its three quick tries included: a conversation's project, so what holds it, isn't known yet. */
export const fociUnread = () => S.foci === undefined || (!!S.foci.failed && L.fails <= 3);
/** Read /api/foci into S.foci (at most every 20 s unless forced); resolves when it is there. Emits on change. */
export function loadFoci(force) {
  // a forced read follows a change, and the one under way may have left before it: one more goes out after it
  const again = () => { L.next = null; return loadFoci(true); };
  if (L.p) return force ? L.next || (L.next = L.p.then(again, again)) : L.p;
  if (!force && S.foci !== undefined && now() - L.at < (L.failed ? 5e3 : FOCI_EVERY)) return Promise.resolve(S.foci);   // a failed read (a dash restart) retries soon
  L.at = now(); const n = ++L.n;
  L.p = jget("/api/foci").then(v => (v && v.error ? null : v && Array.isArray(v.foci) ? v : { foci: [], tags: {}, lint: [] }), () => null).then(v => {
    L.p = null; readTold(v, force);
    // a first read that failed is tried again after 2 s, 4 s and 8 s: nothing else would redraw the page (J18, 122321194ec0)
    L.fails = v ? 0 : L.fails + 1; if (!v && (S.foci === undefined || S.foci.failed)) { if (L.fails <= 3) setTimeout(() => loadFoci(true), 1e3 * 2 ** L.fails); else if (L.fails === 4 && S.foci) emit({ foci: true }); }
    if (!v) { if (S.foci === undefined) { S.foci = { foci: [], tags: {}, lint: [], failed: true }; emit({ foci: true }); } return S.foci; }
    if (L.want) { if (now() - L.want.at > 60e3 || sameOrder(v.foci, L.want.ids)) L.want = null; else v.foci = arrange(v.foci, L.want.ids); }   // a read that left before the move landed keeps the moved order
    keepMoves(v, n);
    const sig = x => JSON.stringify(x && [x.tags, x.same, x.aside, x.front, x.front && (x.later || []).map(e => [e.key, e.what, e.t, e.from, e.at]), (x.moved || []).length && x.moved[0].at, x.foci.map(f => [f.id, f.name, f.summary && f.summary.at, f.checks.map(c => c.id + (c.done ? 1 : 0)).join(), f.brief && [f.brief.at, f.brief.text, f.brief.files], f.lead && [f.lead.at, f.lead.text], f.seen && [f.seen.since, f.seen.at], f.summary && f.summary.hidden, (f.tracks || []).map(t => [t.id, t.name, t.at, t.summary && t.summary.at, (t.threads || []).join(), (t.agents || []).join(), (t.posts || []).map(p => p.post + ":" + (p.thread || "")).join()])])]) + (x && x.agent_tracks ? "|" + JSON.stringify(x.agent_tracks) : "") + (x && x.home_seen ? x.home_seen.since : "") + (x && x.retired ? "|" + x.retired.map(r => r.id).join() : "") + (x && x.moves ? "|" + JSON.stringify(x.moves) : "");   // the brief too (E37): a saved group instruction shows at once; and the tracks (D25): a track made, renamed, summed up, given a chat, joined by an agent or given a filed post (R-1205-f) redraws its lane
    if (sig(v) !== sig(S.foci)) { S.foci = v; emit({ foci: true }); }
    judgePutAway(((S.foci && S.foci.foci) || []).flatMap(f => hiddenAsks(f)));
    return v;
  });
  return L.p;
}
// The person's own order (the person, 1108031067f6): one order for the rail and the home, kept by the server (the focus order command) so every page and
// the command line's focus list agree. A move shows at once; the read after it confirms it.
const arrange = (fs, ids) => { const at = new Map(ids.map((id, i) => [id, i])), n = ids.length; return fs.map((f, i) => [f, at.has(f.id) ? at.get(f.id) : n + i]).sort((a, b) => a[1] - b[1]).map(x => x[0]); };
const sameOrder = (fs, ids) => { const got = fs.map(f => f.id).filter(id => ids.includes(id)); return got.join() === ids.filter(id => fs.some(f => f.id === id)).join(); };
/** Put focus `id` just before `before` (an id), or last with before null; or move it by `step` places (-1 up, +1 down). Resolves to the error, or null. */
export function moveFocus(id, { before, step } = {}) {
  const ids = foci().map(f => f.id), from = ids.indexOf(id); if (from < 0) return Promise.resolve(null);
  ids.splice(from, 1);
  let to = step != null ? Math.max(0, Math.min(ids.length, from + step)) : before == null ? ids.length : ids.indexOf(before);
  if (to < 0) to = ids.length;
  ids.splice(to, 0, id);
  if (ids.join() === foci().map(f => f.id).join()) return Promise.resolve(null);
  L.want = { ids, at: now() };
  S.foci = { ...S.foci, foci: arrange(S.foci.foci, ids) }; emit({ foci: true });
  return post("/api/focus", { order: ids }).then(() => { L.at = 0; return loadFoci(true).then(() => null); },
    e => { L.want = null; L.at = 0; loadFoci(true); return (e && e.message) || "the server didn't answer"; });
}
/** The foci in the person's order (none until read). */
export const foci = () => (S.foci && S.foci.foci) || [];
export const focusById = id => (id ? foci().find(f => f.id === id) || null : null);
// In short (focus.py set_lead; the person, 11160014bf8b: "I really can't get a good sense of what's going on"): the one or two sentences the agents
// keep on where a focus stands against its aim, opened with one of seven states. The card and the page say it before any line of the summary.
const LEAD_TONE = { "on track": "good", "at risk": "warn", blocked: "bad", "needs you": "info", waiting: "quiet", paused: "ended", done: "ended" };
const LEAD_WORD = { waiting: "waiting on others" };   // bare "waiting" reads as waiting on the reader (SU-3)
/** A focus's In short: {state (the word shown), key, tone, body, at, since (ms: last written, and since when it says this), from}, or null. */
export function leadOf(f) {
  const l = f && f.lead; if (!l || !l.text) return null;
  const key = l.state || null;
  return { key, state: key ? LEAD_WORD[key] || key : null, tone: key ? LEAD_TONE[key] || "quiet" : null, body: (key && l.body) || l.text, at: (l.at || 0) * 1e3 || null, since: (l.since || l.at || 0) * 1e3 || null, from: l.from || null,
    was: l.was && l.was !== key ? LEAD_WORD[l.was] || l.was : null, turned: (l.turned || 0) * 1e3 || null };
}
// What is new to the person (focus.py since_seen): the server keeps their looks at the home and at each focus's page, and gives the time the marks
// count from. null: they never looked, or this is their first visit, and nothing is marked (a page of marks says nothing).
/** The time (ms) a focus page's "new" marks count from: the person's last look at the page before this visit. */
export const pageSince = f => (f && f.seen && f.seen.since ? f.seen.since * 1e3 : null);
/** The same for its home card: the later of their last look at the home before this visit and their last look at the focus's own page. */
export const cardSince = f => { const hs = S.foci && S.foci.home_seen; return Math.max(hs && hs.since ? hs.since * 1e3 : 0, f && f.seen && f.seen.at ? f.seen.at * 1e3 : 0) || null; };
/** Whether something of time `t` (ms) is new against the baseline `since` (ms; null marks nothing). */
export const newSince = (t, since) => !!(since && t && t > since);
// The look itself. Not from a driven browser (the tests and the screenshot scripts must not write the person's looks) and not from a tab nobody
// sees. Arriving is a look only once they have stayed SEEN_DWELL: the home is where the app opens, and passing through it on the way to a
// conversation read nothing (review A3). While they stay, this asks again at most every SEEN_ASK per key, and when the tab comes back.
const SEEN = { at: {}, key: null, timer: 0 }, SEEN_ASK = 5 * 60e3;
export const SEEN_DWELL = 4e3;
const canSee = () => typeof document !== "undefined" && document.visibilityState === "visible" && !(typeof navigator !== "undefined" && navigator.webdriver) && can("post");
// The server's answer carries the look as it kept it ({at, start, base, since}, focus.py seen_out): the marks here count from the server's
// clock, never this browser's (review A8), and the page they are on counts as read on its home card at once (cardSince reads seen.at).
function sendLook(id, key) {
  SEEN.at[key] = now();
  return post("/api/focus", id ? { seen: id } : { seen_home: true }).then(r => {
    if (r && r.ok && r.look && S.foci) { if (id) { const f = focusById(id); if (f) f.seen = r.look; } else S.foci.home_seen = r.look; }
    return !!(r && r.noted);
  }, () => false);
}
/** Tell the server the person is looking at focus `id`'s page, or at the home (id null). force: a new arrival on the page, not a tick while on it. */
export function markSeen(id, force) {
  const key = id || "*home", came = force || SEEN.key !== key; SEEN.key = key;
  if (!canSee()) return Promise.resolve(false);
  if (came) {
    clearTimeout(SEEN.timer);
    SEEN.timer = setTimeout(() => { SEEN.timer = 0; if (SEEN.key === key && canSee()) sendLook(id, key); }, SEEN_DWELL);
    return Promise.resolve(false);
  }
  if (SEEN.timer || now() - (SEEN.at[key] || 0) < SEEN_ASK) return Promise.resolve(false);
  return sendLook(id, key);
}
/** Stop counting the person as looking (the view was left): a look still waiting out its dwell is dropped. */
export const seenLeave = () => { SEEN.key = null; clearTimeout(SEEN.timer); SEEN.timer = 0; };
if (typeof document !== "undefined") {
  // Back on the tab after being away: that is a look. While they read on, one tick every few minutes keeps the visit's end honest.
  const again = () => { if (SEEN.key) markSeen(SEEN.key === "*home" ? null : SEEN.key); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") again(); });
  for (const ev of ["pointerdown", "keydown", "wheel"]) document.addEventListener(ev, again, { passive: true, capture: true });
}
/** The Now lines that read as the person's to do though the agents did not list them under Needs you (focus.py `hidden`), as waiting items:
 *  the page lists them with what waits, so "nothing waits on you" is never said above a line that says something does. Put-off ones out. */
export function hiddenAsks(f, { later = false } = {}) {
  const s = f && f.summary, out = [];
  for (const i of (s && s.hidden) || []) {
    const text = (s.now || [])[i]; if (!text || typeof text !== "string") continue;
    if ((s.needs || []).includes(text)) continue;
    const w = { th: f.thread || f.id, text, t: ((s.now_at && s.now_at[i]) || s.at || 0) * 1e3 || null, src: "summary", focus: f.id, key: `hid:${f.id}:${text.replace(/\s+/g, " ").slice(0, 120)}`, hidden: true };
    const e = laterOf(w); if (later ? e && (e.what === "later" || e.what === "aside") : !e) out.push(later ? { ...w, later: e } : w);
  }
  return out;
}
/** The focus a thread is in: its tag, else the focus whose own thread it is, else its parent's, up the chain; null is Misc. */
export function focusOf(th) {
  const fs = foci(), tags = (S.foci && S.foci.tags) || {};
  let t = th;
  for (let i = 0; t && i < 8; i++) {
    if (tags[t]) return tags[t];
    const f = fs.find(x => x.thread === t || x.id === t); if (f) return f.id;
    t = btwParent(t) || threadParent(t);
  }
  return null;
}
/** The named track a thread is filed under (the focus track command): {key: "focus/id", id, focus, name, summary: {text, at} | null}, or null. Work lives in a
 *  track inside a project, not in one conversation (the person, 113015002146); a conversation not filed under one groups by its parents. */
export function trackOf(th) {
  const k = S.foci && S.foci.track_of && S.foci.track_of[th]; if (!k) return null;
  const [fid, id] = k.split("/"), f = foci().find(x => x.id === fid), t = f && (f.tracks || []).find(x => x.id === id);
  return t ? { key: k, id, focus: fid, name: t.name || id, summary: t.summary || null } : null;
}
/** Whether the person would list this thread at all: not a helper's side thread, not the hive's own, not marked away. */
// An agent at work in it right now keeps a "likely not needed" thread on its focus (the interaction round, 2026-11-13): the rule pass greys a
// thread with nothing for the person in a day, and its focus page then said "no agent running" with two agents at work on the focus's own loop.
export const workingIn = th => ((S.live && S.live.agents) || []).some(a => a.thread === th && a.alive !== false);   // the live list is short; the sessions are thousands
export const listed = th => memo().listed.has(th);
const listedNow = th => { const d = S.threads.get(th); return !!d && !btwParent(th) && !isSystemThread(d) && (!faded(th) || workingIn(th)) && !archived(th); };
// Put away by its age alone, not by a hand, and written in within the last two days: gone from the lists, but still part of what happened yesterday.
const agedOut = d => { const m = (S.threadMeta && S.threadMeta[d.name]) || {}; return !m.archived && now() - lastAt(d.name) < 2 * DAY && !btwParent(d.name) && !isSystemThread(d) && !faded(d.name) && archived(d.name); };
const lastAt = th => { const d = S.threads.get(th), p = d && d.posts.at(-1); return p ? p.t : 0; };
// What threadsOf and agentsOf work out holds until the board, the log, the foci, the thread marks or who is working where changes, or a minute passes
// (the week and day windows): the home asked for every focus's threads on every 1.5 s poll, each ask walking every thread (11231146bc6e, the person:
// the dashboard was laggy, typing included). The live list's own clock ticks on every poll, so it counts by who is alive in which thread only.
const LIVE_SIG = new WeakMap();
const liveSig = () => { const L = S.live; if (!L) return ""; let v = LIVE_SIG.get(L); if (v == null) { v = (L.agents || []).map(a => a.name + "@" + a.thread + (a.alive === false ? "-" : "")).sort().join(); LIVE_SIG.set(L, v); } return v; };
let MEMO = { key: null, by: null, aged: new Map(), agents: new Map() };
function memo() {
  const k = [S.ver, S.threads.size, S.posts.length, S.sessions.length, S.foci, S.threadMeta, liveSig(), Math.floor(now() / 60e3)];
  if (MEMO.key && MEMO.key.every((x, i) => x === k[i])) return MEMO;
  const by = new Map(), aged = new Map(), at = now(), ok = new Set();
  for (const d of S.threads.values()) {
    if (!listedNow(d.name)) { if (agedOut(d)) { const f = focusOf(d.name); aged.set(f, [...(aged.get(f) || []), { th: d.name, t: lastAt(d.name), active: true }]); } continue; }
    ok.add(d.name);
    const f = focusOf(d.name), t = lastAt(d.name); let l = by.get(f); if (!l) by.set(f, l = []);
    l.push({ th: d.name, t, active: at - t < ACTIVE_FOR });
  }
  for (const l of by.values()) l.sort((a, b) => b.t - a.t);
  return (MEMO = { key: k, by, aged, listed: ok, agents: new Map() });
}
/** The threads of a focus (id, or null for Misc), newest activity first: {th, t, active} where active is a post in the last week. A fresh array each call. */
export function threadsOf(id) { return (memo().by.get(id ?? null) || []).map(r => ({ ...r })); }
/** The threads of a focus that left the lists by age in the last two days, for a list of what happened yesterday: a short chat goes after 24 hours, so
 *  yesterday morning's was missing from the home's Yesterday by the next noon (E514). */
export const agedThreads = id => (memo().aged.get(id ?? null) || []).map(r => ({ ...r }));
export const activeThreads = id => threadsOf(id).filter(r => r.active);
/** The cards' order: the foci as listed, then Misc, only when something is going on there. */
export function fociOrder() { const fs = foci().slice(); if (activeThreads(null).length) fs.push(MISC); return fs; }
/** What waits on the person inside one focus (core/needs.js rows). */
export const needsOf = id => waitingNow().filter(w => (w.focus ? w.focus === id : focusOf(w.th) === id));
/** Agents in a focus's threads: running now, and the ones that worked there in the last day. */
export function agentsOf(id) {
  const m = memo(), had = m.agents.get(id ?? null); if (had) return { now: had.now.slice(), day: had.day.slice() };
  const v = agentsNow(id); m.agents.set(id ?? null, v); return { now: v.now.slice(), day: v.day.slice() };
}
function agentsNow(id) {
  const ths = new Set(threadsOf(id).map(r => r.th)), nowOn = new Set(), day = new Set(), since = now() - DAY;
  for (const a of (S.live && S.live.agents) || []) if (a.name && a.thread && ths.has(a.thread)) nowOn.add(a.name);
  const m = memo(), late = m.late ||= S.sessions.filter(s => s.thread && s.name && (!s.end || s.end > since));   // the rest ended before the last day: read through once, not again for each project
  for (const s of late) if (ths.has(s.thread)) { if (isRunning(s.name) && !s.end) nowOn.add(s.name); else if ((s.end || s.start) > since) day.add(s.name); }
  // Who posted in its threads, and who wrote its summary, in the last day: a run started elsewhere still counts (R21: Now from an agent 22 min ago
  // beside "No agent has been on this in the last day").
  for (const th of ths) { const d = S.threads.get(th); if (!d) continue; for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > since; i--) { const n = d.posts[i].from; if (n && isAgent(n)) day.add(n); } }
  const f = id && focusById(id), sm = f && f.summary; if (sm && sm.from && isAgent(sm.from) && sm.at * 1e3 > since) day.add(sm.from);
  for (const n of nowOn) day.delete(n);
  return { now: [...nowOn], day: [...day] };
}
/** The decisions the agents put to the person in the focus's summary (`## Needs you`): what the card shows, and nothing else.
 *  The person does not read the raw list (too many, 11071606f4d4); agents decide by default and keep this part for what is really theirs. */
// Less the ones the person put off (Later or Not needed, core/needs.js laterOf), by the line itself or by the row that stands for it (rowForLine), and less a second line of one row.
// The project's page draws needsOf's rows of its chats under these, so a line whose row is one of those is left out here; a home card has no place for them and asks for every line (`all`).
export const askedOf = (id, { all = false } = {}) => {
  const f = focusById(id), s = f && f.summary, had = new Set(all ? [] : needsOf(id).filter(w => w.src !== "summary").map(askId));
  return ((s && s.needs) || []).filter((text, i) => {
    if (!text || laterOf({ src: "summary", focus: id, text, t: needAt(s, i) })) return false;
    const w = rowForLine(id, text), k = w && askId(w); if (!w) return true;
    if (had.has(k) || laterOf(w)) return false;
    had.add(k); return true;
  });
};
/** How many things wait on the person in this focus: the home list's "for you" number and its Needs you group, and the one beside a focus
 *  page's For you here (HA-17). The badge's own count split by focus, so the focuses add up to the badge: an ask the agents listed that has aged
 *  into Stuff to address (needs.js olderWhy) is not in it, though askedOf still lists it. */
export const yoursN = id => needsOf(id).length;
/** When the summary's i-th ask was first raised (focus.py needs_at), in ms. */
export const needAt = (s, i) => (((s && s.needs_at && s.needs_at[i]) || (s && s.at) || 0) * 1e3) || null;
/** One word for where a focus stands, and its tone: needs you, moving, waiting, quiet. */
/** A focus's share of the hive's work: focus.py's runs and agent posts in its threads, with the dash's cost laid on them, over the last day and week.
 *  { day: {runs, posts, cost}, week: {...}, total: {day, week}, windows } or null when the API has none yet. id null is Misc. */
export function activityOf(id) {
  const a = S.foci && S.foci.activity; if (!a || !a.total) return null;
  const b = id ? a.foci && a.foci[id] : a.misc; if (!b) return null;
  return { day: b.day, week: b.week, total: a.total, windows: a.windows };
}
/** Work is runs and posts together, cost is money: each as this focus's fraction of the hive's over the window, 0..1 (0 when the hive did nothing). */
export function shareOf(act, win, what) {
  if (!act || !act[win] || !act.total[win]) return 0;
  const v = what === "cost" ? (act[win].cost || 0) : (act[win].runs || 0) + (act[win].posts || 0);
  const t = what === "cost" ? (act.total[win].cost || 0) : (act.total[win].runs || 0) + (act.total[win].posts || 0);
  return t > 0 ? Math.min(1, v / t) : 0;
}
/** A fraction in words, for simple view: it reads as a share, not a number. */
export function fractionWords(x) {
  return x >= 0.9 ? "nearly all" : x >= 0.6 ? "most" : x >= 0.4 ? "about half" : x >= 0.28 ? "a third" : x >= 0.18 ? "a quarter" : x >= 0.12 ? "a sixth" : x >= 0.07 ? "a tenth" : x > 0 ? "a little" : "none";
}
export const pct = x => `${Math.round(x * 100)}%`;
export const usd = c => (c >= 100 ? `$${Math.round(c)}` : `$${fix(c, 2)}`);   // one money format under $100 (R6 review: "$6.40 … $30.1" read as two)

export function stateOf(id) {
  // Both at once (the person, 110812313986: a focus can need them and still be working): the needs part first, then "moving".
  if (needsOf(id).length) return { key: "needs", word: agentsOf(id).now.length ? "needs you, moving" : "needs you", tone: "info", moving: !!agentsOf(id).now.length };
  if (agentsOf(id).now.length) return { key: "moving", word: "moving", tone: "good" };
  if (activeThreads(id).length) return { key: "waiting", word: "no agent running", tone: null };   // not "waiting": readers take that for waiting on them (SU-3)
  return { key: "quiet", word: "quiet", tone: "ended" };
}
/** A summary bullet with its @agent and #thread words as pills. */
// No ids on the home or the focus pages (the person, 1107151649a6; R16): an agent code, backticked or bare, is the chat's agent pill; a 12-hex post id
// and an ask's own id are dropped; a leading step word ("R14:") goes. Agents' text is kept, only what the person cannot read is taken out.
const CODE = /^[a-z](?=[0-9a-f]{0,3}\d)[0-9a-f]{4}$/;   // a letter and 4 hex with a digit in it: "a9179", not "added"
export const isCode = w => isAgent(w) || CODE.test(w);
/** Ask ids out and nothing else, for text in the person's own words. A bracket of nothing but ask ids goes whole; a real agent's code stays. */
export const noAskIds = text => String(text || "")
  .replace(/\s*\(\s*k\d{4}(?:\s*(?:,|;|\/|&|and)\s*k\d{4})*\s*\)/g, m => (m.match(/k\d{4}/g).some(isAgent) ? m : ""))
  .replace(/\b(the|this|that)(\s+)(k\d{4})\b/gi, (m, w, sp, id) => (isAgent(id) ? m : w + sp + "ask"))   // "the k4331 row": "the ask row", not "the an ask row"
  .replace(/\bk\d{4}'s\s+/g, m => (isAgent(m.slice(0, 5)) ? m : "the ")).replace(/\bk\d{4}\b/g, w => (isAgent(w) ? w : "an ask"));
// A ladder step's id: R14, R107b, R-1110f-b, R-1111-r18a, and the two-letter kinds (IM-1b, WT-1, SU-1b). A leading one ("R-1110f-b: the stop…")
// or a bracket of nothing but them ("… on thread open (R107)") goes; one inside a sentence stays, since taking it out would break the sentence.
const STEP = String.raw`(?:R-?\d+(?:[a-z]|-[a-z0-9]+)*|[A-Z]{2}-\d+[a-z]?)`;
const STEP_LEAD = new RegExp(String.raw`^\s*(?:rung\s+)?${STEP}(?:\s*(?:,|and|\+|&|\/)\s*${STEP})*\s*[:.–-]\s+(\S)`, "i");
const STEP_BRACKET = new RegExp(String.raw`\s*\(\s*(?:rung\s+)?${STEP}(?:\s*(?:,|;|and|\+|&|\/)\s*${STEP})*\s*\)`, "g");
/** A ladder step's own start mark ("after:2026-12-30T08:30Z") as the day or the time on the reader's clock: "from Dec 30, " in front of what is to be done,
 *  "(from Wed 1:30 AM)" behind it. `code` stays as written. */
const startMarks = text => text.split("`").map((s, i) => (i % 2 ? s : s.replace(/(^|[\s(])after:(20\d\d-\d\d-\d\d)(?:T(\d\d:\d\d)Z?)?(?![\w-]|:\d)(,? (?=[\w"'#@]|$))?/g, (m, a, day, at, more) => {
  const t = Date.parse(day + "T" + (at || "12:00") + "Z"), say = t && "from " + (at ? localLabel(t, now()) : monthDay(t));
  return !say ? m : a + (more ? say + ", " : a === "(" ? say : `(${say})`);
}))).join("`");
/** The text with post ids, ask ids and a leading or bracketed step id taken out, and the punctuation they leave tidied; a UTC or Eastern time in it reads on
 *  the reader's clock, as in a message (localtime.js). ref: when it was written, if known. */
export function scrub(text, ref = null) {
  return hereTimes(noAskIds(startMarks(String(text || ""))
    .replace(STEP_LEAD, (m, c) => c.toUpperCase()).replace(STEP_BRACKET, "")
    .replace(/\s*\((?:(?:post|thread|chat|conversation)\s+)?[0-9a-f]{12}\)/g, "")
    .replace(/(?:\b(?:in|from|see|at)\s+)?\bpost\s+[0-9a-f]{12}\b/gi, "")
    .replace(/(^|[\s(:,])(?:(?:on|in|from|at|see|by)\s+)?[0-9a-f]{12}\b/g, "$1"))
    .replace(/\(\s*[,;]?\s*\)/g, "").replace(/\(\s*[,;]\s*/g, "(").replace(/\s+([,.;:)])/g, "$1").replace(/([,;:])\s*([.,;:])/g, "$2").replace(/[:,;]\s*$/, "").replace(/\s{2,}/g, " ").trim(), ref);
}
/** "#<post id>": the conversation that post is in, or null for anything else. */
const postIn = w => { const p = /^[0-9a-f]{12}$/.test(w) && S.byId && S.byId[w]; return p ? p.th || p.thread : null; };
const postRef = w => { const th = postIn(w), a = th && threadRef(th); if (a) a.setAttribute("href", postHref(th, w)); return a || null; };
const WORD = /(^|[\s(\[,;:"'/])(?:([@#])([A-Za-z0-9_][A-Za-z0-9_.:-]*[A-Za-z0-9_])|`([a-z][0-9a-f]{4})`|([a-z][0-9a-f]{4})(?![\w-]))/g;
/** Summary, status and needs text as nodes: @agent, a backticked or bare agent code and #thread as the chat's pills, ids scrubbed (above). */
export function pills(text) {
  text = scrub(text);
  const out = []; let last = 0, m; WORD.lastIndex = 0;
  while ((m = WORD.exec(text))) {
    const at = m.index + m[1].length, word = m[3] || m[4] || m[5];
    const el = m[2] === "#" ? (S.threads.has(word) ? threadRef(word) : postRef(word))
      : m[2] === "@" ? (isAgent(word) || /^[a-f0-9]{5}$/.test(word) || word === "person" ? agentRef(word, { dot: false }) : null)
      : m[4] || isCode(word) ? agentRef(word, { dot: false, cap: /(?:^|[.!?:]\s|\n)\s*(?:[-*]\s*)?$/.test(text.slice(0, at)) }) : null;
    if (!el && m[2] === "@" && /^(new|free|claude|codex|opus|sonnet|haiku|fable|astra)$/.test(word)) { out.push(text.slice(last, at), word); last = at + m[0].length - m[1].length; continue; }   // "@new builder" read as a word, not a mention
    if (!el) continue;
    out.push(text.slice(last, at), el); last = at + m[0].length - m[1].length;
  }
  out.push(text.slice(last));
  return out.filter(x => x !== "");
}
/** An agent code as a pill that is not a link, for text that already sits inside one (a rail row, a Yours entry); anything else as it is. */
export const codePill = n => (n && isCode(n) ? h("span", { class: "ref pill", "data-kind": "agent", title: inScope() ? agentLabel(n) : n }, agentLabel(n)) : n || "an agent");
/** A Python box line in a post (`pytutor:box/<16 hex>`, ui/pybox.js) reads as "Python box" in a preview. */
const BOXLINE = /(^|\n)[ \t]*`?pytutor:box\/[0-9a-f]{16}`?[ \t]*(?=\n|$)/g;
/** A one-line preview said for the person (R21): ids scrubbed, a leading "Rung:"/"Next:" word and any step word gone, agent codes as codePill. */
export const sayPlain = (text, max = 70) => short(scrub(fenceWords(text).replace(BOXLINE, "$1Python box").replace(/(^|[\s(\[,;:"'])#([\w.-]*\w)/g, (m, a, w) => (S.threads.has(w) ? a + threadTitle(w) : m)).replace(/`/g, "").replace(/^[ \t]*[-*•][ \t]+/gm, "").replace(/\s+/g, " ").replace(/^\s*(?:rung(?:\s+done)?|next|step)\s*:\s*/i, "")).replace(/\b(?:(?:the|rung)\s+)?R\d+[a-z]?\b/g, "the step").replace(/\b(?:[Ll]eftovers\s+)?rung(?:\s+\d+[a-z]?(?:\s+part\s+\w+)?)?(?=\s*[:(" ]|$)/g, "step").replace(/\bstep\s*:\s*/g, ""), max);
/** A thread's title for a list row: a 12-hex post id in it is dropped. */
export const railTitle = t => { const x = scrub(threadTitle(t)); return x && x !== "Untitled" ? x : threadTitle(t) || "A conversation"; };
export function railSay(text, max = 70) {
  const t = sayPlain(text, max);
  const out = []; let last = 0, m; const re = /(^|[^\w`])`?([a-z][0-9a-f]{4})`?(?![\w-])/g;
  while ((m = re.exec(t))) { if (!isCode(m[2])) continue; const at = m.index + m[1].length; out.push(t.slice(last, at), codePill(m[2])); last = re.lastIndex; }
  out.push(t.slice(last)); return out.filter(x => x !== "");
}
/** The same text for the simple view: ids scrubbed and every agent named as the hive, as plain words. */
export const plainPills = text => scrub(text).replace(WORD, (m, a, at, w1, w2, w3) => (at === "#" ? (postIn(w1) ? a + threadTitle(postIn(w1)) : m) : at === "@" || w2 || isCode(w3) ? a + plainName(w1 || w2 || w3) : m));
/** A thread's one-line description: its status bar's first line, else nothing (the title says what it is). */
export function threadLine(th) { const r = S.threadStatus && S.threadStatus[th]; const l = r && mdPlain(scrub(r.text.split("\n")[0]).replace(/\s*\(a[0-9a-f]{4,5}\)/g, "")); return l && l !== threadTitle(th) ? l : ""; }
/** Where a needs row comes from, said for the person: the conversation it opens in, as its link does (friction pass: the focus's name made the Amazon cart ask
 *  read "The web app beats the chat apps"); a focus summary's line names its focus, which is where it comes from. */
export function needSource(w) {
  const f = w.focus ? focusById(w.focus) : focusById(focusOf(w.th)), th = opensIn(w);
  if (w.src === "summary") return f ? focusName(f) : (th && railTitle(th)) || "";
  return (th && railTitle(th)) || (f ? focusName(f) : "");
}
/** A focus's name, said short where the long name explains more than it names. */
/** The focus's name from its record or its id (the thread header's crumb and the focus page's links pass ids; handed an id this said Misc for every filed thread, the person, 11081224cf6a); "Misc" for none. */
export const focusName = f => { if (typeof f === "string") f = focusById(f); return (f && f.name) || tr(lookA() ? "Chats" : "Other"); };
export const focusTitle = f => h("span", { class: "fc-name" }, lit(focusName(f)));
