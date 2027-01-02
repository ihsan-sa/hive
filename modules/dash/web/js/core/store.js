// The store: one object of state, filled by polling. Board and log arrive as appended items only
// (from an offset), so each poll does work in proportion to what is new.
import { now } from "./format.js";
import { keptCopy, forget as forgetKept, setOwner } from "./offline.js";
import { keptUsage, keepUsage } from "./usagekept.js";   // the usage figures, kept there too
import { oldParts, partNames } from "./oldparts.js";   // the older board and log, kept on this device a part at a time

export const OUTSIDE = new Set(["person", "hives"]);
export const SYS = new Set(["starter", "dash", "anon", "all", "400", "mention", "name"]);
/** The person's pressed answers to an agent's questions, which the dash posts for them (dash.py answers_line; rich/choose.js): their own words, whoever carried them. */
export const ONE_TAP = /^Answer: ([\s\S]+?)\. The person pressed this choice /;   // a card's one-tap choice (dash.py focus_do, later.choice)
export const DONE_NOTE = /^✓ Done\. The person pressed Done /;   // Done on a card
export const pressedAnswers = p => p.from === "dash" && (ONE_TAP.test(p.text || "") || /^\s*My answers:\n/.test(p.text || "") && /\n\(The person pressed these answers[^\n]*Not a signed message\.\)\s*$/.test(p.text));

// Which of the two apps this browser last saw (/api/app "app"): the first paint draws that shell in the moment before the server answers. A browser with nothing remembered draws the app's, with no pages in its bar (pending), since it can't know yet which pages this Hive shows.
const lastApp = () => { try { return localStorage.getItem("appRoute"); } catch (e) { return null; } };
export const S = {
  app: { route: "open", can: null, app: lastApp() !== "0", pending: lastApp() === null, setup: null },
  live: null, usage: null, projects: null, agentCosts: null, helpers: null, helpersLive: null, threadNames: {}, threadMeta: {}, opened: {}, over: new Set(), shown: [], threadStatus: {}, waitsIn: {}, agentStatus: {},
  posts: [], byId: {}, threads: new Map(), off: 0, boardStart: null,
  sessions: [], lastByThread: {}, lastSess: {}, open: {}, byOut: {}, woke: {}, toHeir: {}, logOff: 0, logStart: null, history: false,
  agents: new Set(), killed: {}, limited: [], limitedSess: new Set(), limitedNow: new Set(), limitedUntil: {}, limitedScope: {}, diedNow: new Set(), cut: {},
  ledger: [],                 // {t, kind, parts:[string | {a:name} | {th:thread}], lc}
  running: new Map(), pending: {},
  stCache: new Map(),
  foci: undefined,            // /api/foci, read by core/foci.js
  heldYes: null,              // {the person's Yes: the post it approves}, from root's record (ui/rootword.js pollCard); null until it's read
  ver: 0, uver: 0, fresh: 0, failed: false,
};
/** Saved view settings. A TV page keeps its own, apart from the normal tabs. Values are JSON. */
const prefKey = k => (document.body.classList.contains("dt-page") ? "tv:" : "") + k;
export const onTV = () => document.body.classList.contains("dt-page");
export function getPref(k, dflt) { try { const v = localStorage.getItem(prefKey(k)); return v == null ? dflt : JSON.parse(v); } catch (e) { return dflt; } }
export const setPref = (k, v) => { try { localStorage.setItem(prefKey(k), JSON.stringify(v)); } catch (e) {} };   // no room to keep it: the page goes on
// Showing the chats kept on this device (S.offline, E207): reading only, since nothing could reach the Hive.
// A read-only guest (mode "view", dash.py person_can) gets the prompt box drawn as for "post", so they see the whole Hive; what they send is
// stopped in post() below and refused by the server whatever the page does.
export const VIEW_ONLY = "read-only, not sent";
export const viewOnly = () => !!(S.app && S.app.mode === "view");
export const can = c => (!S.offline || c === "read") && (!S.app.can || S.app.can.includes(c) || (c === "post" && viewOnly()));
// What the server says it has of the features designed ahead of it (/api/app "features"): stop, helper, knowledge, slack-door.
// A feature it doesn't list stays out of the app, so nobody meets a button that can't work. The preview shim lists them all.
export const built = f => (S.app.features || []).includes(f);
/** Setup is finished but no account is signed in, so nothing can start yet. */
export const needsAccount = () => { const s = S.app.setup; return !!s && !(S.app.settings && S.app.settings.setup_done === false) && !(s.signed_in || s.api_key || s.other); };
export const setupDone = () => { const s = S.app.setup; if (S.app.settings && S.app.settings.setup_done === false) return false; return !s || ((s.signed_in || s.api_key || s.other) && s.has_posts); };

// ---- change notification ----
const subs = new Set();
export const subscribe = fn => (subs.add(fn), () => subs.delete(fn));
// While the feedback screen is open the page under it must not change, so the boxes stay on what they were drawn round: news waits here and is told in order when it closes.
let still = null;
export const holdStill = on => { if (on) { still ||= []; return; } const q = still || []; still = null; for (const f of q) f(); };
/** true when held: fn runs once the page may change again. A draw on a timer of its own gives a key: only its first call waits, not one per tick. */
export const heldStill = (fn, key) => { if (!still) return false; if (key && still.some(f => f.key === key)) return true; const f = () => fn(); f.key = key; still.push(f); return true; };
/** Resolves once the page may change: at once, or when feedback closes. */
export const untilLoose = () => new Promise(r => heldStill(r) || r());
let aside = null;   // what was told while the whole history is being made ready (backfill): told in order with it, or the page drew everything in one go in the middle of that
export const emit = what => { if (aside) { aside.push(what); return; } if (heldStill(() => emit(what))) return; for (const f of subs) f(what); };

// ---- API ----
// The person's own input in the last minute: sent with reads so a full sign-in from outside stays full while they use the app (dash.py FULL_IDLE_S).
let lastInput = Date.now();
for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
export const activeNow = () => Date.now() - lastInput < 60000 && document.visibilityState === "visible";
/** fetch, with the browser's "Failed to fetch" said in plain words: it reaches the person through the pages' error lines. */
/** An HTTP status in plain words, for the pages' error lines ("Couldn't read the settings: <this>"). */
export const said = n => n === 403 ? "this sign-in isn't allowed to do that" : n === 404 ? "the Hive doesn't have that" : n === 408 || n === 504 ? "the Hive took too long to answer"
  : n === 413 ? "it's too big" : n === 429 ? "the Hive is busy, so try again in a moment" : n === 502 || n === 503 ? "the Hive isn't answering" : n >= 500 ? "the Hive hit a problem" : "the Hive turned it down";
const ask = (u, o) => fetch(u, o).catch(e => { throw Object.assign(Error(e && e.name === "TimeoutError" ? said(408) : "can't reach the server"), { unreached: true }); });   // TimeoutError: the caller's AbortSignal.timeout
// A page's own read that failed for a passing reason (no answer, a 5xx, busy) while the store's reads may still answer: app.js tries the page again soon instead of on its timer.
const STORE_READS = /^\/api\/(live|log|board|old-parts|approvals|feedback-drafts)$/;
// A link that is connected but dead never answers, and then the app sat there saying nothing. The reads the page can't do without end when no
// answer has begun by `limit`, or when an answer that began stops coming for that long. A slow Hive gets twice as long each time, up to 80 s,
// until one answers. Other reads have no limit: some take minutes by design (a 3D model, a search of the notes). The list of the older parts has its
// own: the Hive may read the whole board to make it, and on a dead link the older messages never came and nothing said so (R9-7).
const OWN_LIMIT = { "/api/old-parts": 60e3, "/api/old-text": 60e3, "/api/old-words": 60e3 };
const LIMITED = /^\/api\/(live|log|board|approvals|feedback-drafts|app|thread-names|thread-meta|thread-status|agent-status)$/, LIMIT = 20e3;
let limit = LIMIT;
export async function timed(u, o, own) {
  const ac = new AbortController(), ms = own || limit; let t = 0, late = false;
  const arm = () => { clearTimeout(t); t = setTimeout(() => { late = true; ac.abort(); }, ms); };
  const s = o.signal, stop = () => ac.abort(s.reason);
  if (s) { if (s.aborted) stop(); else s.addEventListener("abort", stop, { once: true }); }
  const gone = e => { if (!late) throw e; if (!own) limit = Math.min(Math.max(limit, ms * 2), 80e3); throw Object.assign(Error(said(408)), { unreached: true }); };
  arm();
  try {
    const r = await ask(u, { ...o, signal: ac.signal }).catch(gone);
    if (!r.ok || !r.body || !r.body.getReader) return r;
    const rd = r.body.getReader(), got = [];
    for (;;) { arm(); const { done, value } = await rd.read().catch(gone); if (done) break; got.push(value); }
    if (!own) limit = LIMIT;
    return new Response(new Blob(got), { status: r.status, headers: r.headers });
  } finally { clearTimeout(t); if (s) s.removeEventListener("abort", stop); }
}
let ownFail = () => {};
export const onOwnFail = fn => { ownFail = fn; };
const passing = n => !n || n === 408 || n === 429 || n >= 500;
/** o.signal: an AbortSignal, as for post() below. */
export async function jget(u, o) {
  const at = new URL(u, location.href).pathname, own = !STORE_READS.test(at);
  let r;
  try { r = await (LIMITED.test(at) || OWN_LIMIT[at] ? timed : ask)(u, { cache: "no-store", headers: activeNow() ? { "X-Hive-Active": "1" } : {}, signal: (o && o.signal) || undefined }, OWN_LIMIT[at]); } catch (e) { if (own) ownFail(); throw e; }
  if (r.status === 401) location.replace("/");
  if (!r.ok) { if (own && passing(r.status)) ownFail(); const e = Error(said(r.status)); e.status = r.status; throw e; }
  try {
    const v = await answered200(r), lost = (NEEDS[at] || []).some(k => !v || v[k] == null) || at === "/api/settings" && (!v || v.settings && !v.accounts);   // a Hive with no settings file sends no accounts
    if (lost) throw garbled();
    return v;
  } catch (e) { if (own && e.garbled) ownFail(); throw e; }
}
// What the pages use of an answer without looking whether it is there. The Hive always sends these, so an answer without one is broken, and
// the page says so as for any failed read, where it used to crash half drawn.
const NEEDS = { "/api/live": ["agents", "pending"], "/api/log": ["items"], "/api/board": ["items"], "/api/docs": ["docs"], "/api/write": ["docs"], "/api/write/find": ["files"],
  "/api/jobs": ["machine", "split"], "/api/update": ["failed"], "/api/accounts": ["codex"], "/api/inbox": ["items"],
  "/api/progress": ["asks", "improvements", "outcomes"], "/api/share-funnel": ["links", "others"], "/api/mcp-url": ["servers", "max"] };
const garbled = () => Object.assign(Error("the Hive's answer came back broken"), { garbled: true });
/** The data in an answer that came back fine. One that is cut off, or a web page a proxy sent in its place, fails in plain words, not the browser's ("Unexpected token '<'"). */
export const answered200 = r => r.json().catch(e => { throw e && e.name === "AbortError" ? e : garbled(); });
/** POST with the header the server requires; throws an Error with a plain reason. o.signal: an AbortSignal for a caller with a time limit (board.js bridgePost).
 *  o.keepalive: the request goes on when the page is closed. A browser takes 64 KB of those at once, so a bigger body goes the usual way. */
export async function post(path, body, o) {
  if (viewOnly()) { const e = Error(VIEW_ONLY); e.status = 403; e.viewOnly = true; throw e; }   // nothing leaves this page; the server refuses it anyway
  // Every message carries an id (dash.py post_once), so the server keeps which post it became: the comment senders (a design, a file, a document) passed none.
  if (path === "/api/post" && body && !body.uid && !body.page) body = { ...body, uid: "p-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10).padEnd(8, "0") };
  const text = JSON.stringify(body), keepalive = !!(o && o.keepalive) && new Blob([text]).size < 60000;
  const r = await ask(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: text, keepalive, signal: (o && o.signal) || undefined });
  if (r.redirected) throw Error("sign in again and reload the page");
  // A fine answer that can't be read says nothing about whether the Hive took it: it counted as a yes until 2026-12-30. Callers treat it as unreached
  // (what was typed stays, the next try carries the same id), and those that can say "not sure" look at e.garbled.
  const j = r.ok && r.status !== 204 ? await answered200(r).catch(e => { throw e.garbled ? Object.assign(e, { unreached: true }) : e; }) : await r.json().catch(() => ({}));
  if (!r.ok) {
    // A bare 403 on a write that was allowed a moment ago: full mode from outside may have ended (dash.py FULL_IDLE_S). Ask /api/app once; if
    // it says "expired", the error says so in words with the way back, and the forms keep what was typed (WCAG 3.3.1, 2.2.5).
    if (r.status === 403 && !j.error) { await loadApp(); if (S.app.mode === "expired") { const e = Error(FULL_ENDED); e.status = 403; e.fullEnded = true; throw e; } }
    const e = Error(j.error || said(r.status)); e.status = r.status; e.body = j; throw e;
  }
  return j;
}
/** What a write says when full mode has ended, and what a form says that kept what was typed. The button beside them is kit.js backBeside. */
export const FULL_ENDED = "Full mode has ended. Sign in again, then try once more.";
export const FULL_KEPT = "Full mode has ended, so this isn't saved. What you typed is kept: sign in again, then save it.";
export const fullEnded = e => !!(e && e.fullEnded);
// The request never reached the Hive (offline, or the dashboard down): a form keeps what was typed and the next save tries again.
export const unreached = e => !!(e && e.unreached);
export const unread = e => !!(e && e.garbled);
/** A message whose answer couldn't be read: it may be on the board. */
export const UNSURE = "Not sure this was sent: the Hive's answer came back broken. It checks again by itself.";
export const unsure = s => String(s || "").startsWith(UNSURE);
/** "Couldn't send" with its reason, or the line above alone. */
export const sendFail = (head, err) => unsure(err) ? UNSURE : head + (err ? ": " + err : "");
// What a form held when full mode ended, kept in this tab's sessionStorage so it survives the sign-in reload (WCAG 2.2.5). Names and numbers
// only: a caller never passes a secret value. Each form clears its own entry after a save that works, or when it's closed.
const KEPT = "hive.kept";
const keptAll = () => { try { return JSON.parse(sessionStorage.getItem(KEPT) || "{}") || {}; } catch (e) { return {}; } };
export const kept = k => keptAll()[k] ?? null;
export const keep = (k, v) => { try { const o = keptAll(); if (v == null) delete o[k]; else o[k] = v; Object.keys(o).length ? sessionStorage.setItem(KEPT, JSON.stringify(o)) : sessionStorage.removeItem(KEPT); } catch (e) {} };
/** The line beside a form that came back with what was typed before a sign-in or a reload. */
export const KEPT_NOTE = "Kept from before the page was loaded again. It isn't saved yet.";

// ---- ingest ----
// S.ledger has a row for every post and event there ever was, and only the Ledger page (and its TV tile) shows them, 20 to 300 at a time. A row
// holds what it is made from; its words (parts) and what a search looks in (lc) are made when read. Ready-made, they were 106 of the 282 MB the
// board and the log took in every tab (2026-12-26).
const lower = words => words.join(" ").toLowerCase();
class LogRow {
  constructor(r, e) { this.t = r.t; this.kind = r.kind; this.parts = r.parts; this.e = e; }   // e: the words a search finds it by, one string
  get lc() { return this.e.toLowerCase(); }
}
class RunRow {   // an agent started or ended: s its session, exit the failure's number
  constructor(t, kind, s, name, end, exit) { this.t = t; this.kind = kind; this.s = s; this.name = name; this.end = end; this.exit = exit; }
  get parts() {
    const s = this.s, th = s && s.thread, tail = [th ? " in " : "", th ? { th } : ""];
    if (this.end) return [{ a: this.name }, this.kind === "trouble" ? ` failed (exit ${this.exit})` : " ended", ...tail];
    const by = s.from, known = by && by !== "anon", re = s.resumed;
    return [known ? { a: by } : "", known ? (re ? " woke " : " started ") : (re ? "Woke " : "Started "), { a: this.name }, ...tail];
  }
  get lc() { const s = this.s, th = (s && s.thread) || ""; return lower(this.end ? [this.kind === "trouble" ? "failed" : "ended", this.name, th] : ["started woke", this.name, s.from || "", th]); }
}
class PostRow {   // a row made from a board post: dropped and remade when older posts arrive
  constructor(p, opens) { this.p = p; this.t = opens ? p.t : p.t + 0.5; this.opens = opens; }   // opens: the row that says this post began its thread
  get b() { return 1; }
  get kind() { return this.opens ? "thread" : SYS.has(this.p.from) ? "hive" : "post"; }
  get post() { return this.opens ? undefined : this.p; }
  get tos() { return this.p.men.filter(m => m !== "new"); }
  get parts() {
    const p = this.p, th = p.th; if (this.opens) return ["New thread ", { th }, " from ", { a: p.from }];
    const tos = this.tos;
    return [{ a: p.from }, tos.length ? " → " : " in ", ...(tos.length ? tos.flatMap((m, i) => (i ? [", ", { a: m }] : [{ a: m }])) : [{ th }]), tos.length ? " in " : "", tos.length ? { th } : ""];
  }
  get lc() { const p = this.p; return lower(this.opens ? ["new thread", p.th, p.from] : [p.from, p.th, ...this.tos, String(p.text).slice(0, 600)]); }
}
const LOGTEXT = { delivered: "had queued posts handed to it mid-run", kill_dropped: "had its queued wakes dropped after a kill", model_set: "was moved to another model from its panel", paced: "waits for free memory", provider_held: "waits for its provider", fallback_held: "waits: no fallback has room", unknown_mention: "was mentioned, but nobody has that name", free_spawn_ignored: "tried to start agents from a free model; ignored", reaped: "had finished, so the starter closed its session", moved: "moved to another login", login_rejected: "had its login rejected", helper: "started as a helper: the agent asked was busy",
  // An event that isn't here or below gets no row: the rest is the starter's own bookkeeping (wakes, warm starts, tidying), and log.jsonl keeps it.
  died: "stopped unexpectedly", launch_failed: "couldn't start", wake_failed: "couldn't be woken", line_stop: "stopped: its login is near its limit", fallback_back_to_claude: "went back to Claude", stopped_by_hand: "was stopped by hand",
  limit_reset_early: "A usage limit reset early", login_back: "A login can be used again", improve: "The improver started a round", starter_crash: "The program that starts agents crashed", starter_recovered: "The program that starts agents is running again",
  "backup-failed": "A backup failed", oom_seen: "The computer ran out of memory" };
const TROUBLE = new Set(["reaped", "died", "launch_failed", "wake_failed", "starter_crash", "backup-failed", "oom_seen"]);
function logRow(e, t) {
  const k = e.event, n = e.name, a = { a: n };
  switch (k) {
    case "start": case "end": return null;
    case "killed": return { t, kind: "trouble", parts: [a, " was killed", e.by ? " by " + e.by : ""] };
    case "limited": return { t, kind: "trouble", parts: [a, " stopped at a usage limit"] };
    case "login_rejected": return { t, kind: "trouble", parts: [a, " had its login rejected"] };
    case "paused": return { t, kind: "hive", parts: ["The hive stopped starting agents: usage"] };
    case "resumed": return { t, kind: "hive", parts: ["The hive started agents again"] };
    case "logins_paused": return { t, kind: "hive", parts: ["Logins paused: " + ((e.logins || []).length || "none")] };
    case "keeper": return { t, kind: "hive", parts: ["The keeper started a round (" + (e.why || "periodic") + ")"] };
    case "stop_dropped": return { t, kind: "hive", parts: ["Stop: queued starts dropped in ", { th: e.thread }] };
    case "fallback": return { t, kind: "agent", parts: [a, " went to a fallback model"] };
    case "heir": return { t, kind: "agent", parts: [{ a: e.heir }, " took over from ", a] };
  }
  const words = Object.hasOwn(LOGTEXT, k) ? LOGTEXT[k] : null;
  return words && { t, kind: TROUBLE.has(k) ? "trouble" : "hive", parts: n ? [a, " " + words] : [words] };
}
const PAGE = S;   // what the pages draw from. The two below fill that, or the object given: the older part is built beside it (backfill)
function ingestLog(items, S = PAGE) {
  for (const e of items) {
    const t = Date.parse(e.at);
    const r = logRow(e, t); if (r) S.ledger.push(new LogRow(r, [e.event, e.name || "", e.thread || "", e.by || ""].join(" ")));
    if (e.event === "start") {
      for (const id of [e.session, e.split_from]) { S.limitedNow.delete(id); S.diedNow.delete(id); } // resumed: limitedSess keeps the history, limitedNow means still stopped. split_from: the same chat, moved to a new file under a new session id (core/chat_split.py)
      const s = { out: e.out ? String(e.out).split("/").pop().replace(/\.jsonl$/, "") : null, name: e.name, session: e.session, start: t, end: null, exit: null,
        thread: e.thread, from: e.from, post: e.post, resumed: !!e.resumed, heirOf: e.heir_of || null, model: e.model || null, effort: e.effort || null, harness: e.harness || null, provider: e.provider || null, login: e.login || null };
      S.sessions.push(s); if (e.thread) S.lastByThread[e.thread] = s; S.lastSess[e.name] = s; S.open[e.name + e.session] = s; S.agents.add(e.name);
      S.ledger.push(new RunRow(t, "agent", s, e.name));
      if (s.out) S.byOut[s.out] = s;
      if (e.post) for (const id of new Set([e.post, ...(e.joined || [])])) (S.woke[id] ||= []).push(s);   // a start can take several waiting posts at once: each of them reached it (12240244c4d5)
    } else if (e.event === "end") {
      const s = S.open[e.name + e.session];
      // -9 right after the starter said it was handing over or tidying up is the starter's own doing, not a crash: it counts as 143, a run the hive ended.
      // A run the person stopped (-15, or -9 when it didn't go at once) is their own doing too, and so is any run ended by the same signal: 143, not a failure.
      // So is one their Pause ended while it waited on a helper: -9, and the chat they had just paused said "stopped with an error" three times (2026-12-31).
      const handed = e.exit === -9 && s && s.byStarter, exit = handed || e.exit === -15 || e.by === "person_killed" || e.by === "pause_stopped" ? 143 : e.exit;
      if (s) { s.end = t; s.exit = exit; delete S.open[e.name + e.session]; }
      const bad = exit && exit !== 143; S.ledger.push(new RunRow(t, bad ? "trouble" : "agent", s, e.name, true, exit));
    } else if (e.event === "woken" || e.event === "reaped") { const s = S.open[e.name + e.session]; if (s) s.byStarter = true; }
    else if (e.event === "killed") S.killed[e.name] = t;
    // what the starter did about a Stop and send, by its post (core/starter.py): the message's receipt says no more than this
    else if (e.event === "interrupt" && e.post) S.cut[e.post] = { did: e.did, t, name: e.name };
    // a post to an agent that will not run again, given to the one that took over from it (core/starter.py): its receipt follows it there
    else if (e.event === "to_heir") { for (const id of e.posts || []) (S.toHeir[id] = S.toHeir[id] || {})[e.name] = { heir: e.heir, t }; }
    else if (e.event === "heir") { const s = S.lastSess[e.name]; if (s) { s.replacedBy = e.heir; S.limitedNow.delete(s.session); S.diedNow.delete(s.session); } } // a new agent took over: the old name isn't "stopped" any more
    else if (e.event === "died") {
      // the starter queued the run that just ended to resume by itself (lost connection, restart, ...): not a failure the person must act on,
      // or the thread said "will carry on by themselves" and "Failed" side by side (feedback 2026-11-16). given_up ends that.
      const s = S.lastSess[e.name]; if (s && s.session === e.session && s.end) { s.retry = e.why || "other"; S.diedNow.add(e.session); }
    } else if (e.event === "resume_dropped_stale" || e.event === "resume_dropped_for_claude") {
      // the starter dropped the run's resume (core/starter.py: a stale status-bar run, or one asked since for a Claude model, which a message wakes
      // as a new run): nothing carries it on from its stop now. All 25 runs the live board still showed as paused on 2026-11-17 were these (HA-15).
      const s = S.lastSess[e.name]; if (s) { S.limitedNow.delete(s.session); S.diedNow.delete(s.session); }
    } else if (e.event === "login_rejected") {
      // the starter stopped the run because its login needs signing in again, and resumes it in its own session once the login is back
      // (core/starter.py: the run's "end" comes first, then this, with no session id). Parked like a run that died, not failed: the Write page
      // read a morning of this as nothing at all, and the chat called it "stopped with an error" (H4, 2026-12-14).
      // A demo Hive has no sign-in (holder: true): its login holder refused because the Hive's allowance is spent, so that reads as a usage limit.
      const s = S.lastSess[e.name];
      if (s && s.end && e.holder) { s.limited = true; S.limitedSess.add(s.session); S.limitedNow.add(s.session); }
      else if (s && s.end) { s.retry = "login"; S.diedNow.add(s.session); }
    } else if (e.event === "line_resume_queued") {
      // The starter stopped the run at its account's usage limit line and holds it until there is room (core/starter.py: the "end" comes first, then this,
      // with no session id). It carries on by itself, like a run that hit the limit; the chat called it "stopped with an error" (2026-12-31).
      const s = S.lastSess[e.name]; if (s && s.end) { s.limited = true; S.limited.push(t); S.limitedSess.add(s.session); S.limitedNow.add(s.session); }
    } else if (e.event === "given_up") { const s = S.lastSess[e.name]; if (s && s.session === e.session) s.retry = null; S.diedNow.delete(e.session); }
    else if (e.event === "limited") {
      // Mark the run that just ended, not the session: a resumed agent keeps its session id, so a session-wide mark
      // would call every later normal end of that agent a usage limit.
      const s = S.lastSess[e.name]; if (s && s.session === e.session && s.end) s.limited = true;
      S.limited.push(t); S.limitedSess.add(e.session); S.limitedNow.add(e.session);
      // when this run's own limit resets (core/starter.py logs it): a model's own bar (Fable's weekly share) can hold one run for days while the
      // Hive has room, and the strip said "There's room again now" with Carry on beside it (HA-15)
      const r = e.resets && Date.parse(e.resets); if (r) S.limitedUntil[e.session] = r;
      // scope: the model whose own share it was ("fable"); none for a login-wide limit, where another model would not help
      if (e.scope) S.limitedScope[e.session] = e.scope; else delete S.limitedScope[e.session];
    }
  }
}
// A test browser (web/test/cdp.mjs marks itself with this cookie) posts as person-test, so nothing takes its words for the person's. In that
// browser only, those posts are drawn as the person's own, or a test round can't see how a sent message looks. The board keeps person-test.
const testPage = () => /(?:^|;\s*)h2_test_\d+=./.test(globalThis.document?.cookie || "");
function ingestBoard(items, S = PAGE) {
  const test = testPage();
  for (const p of items) {
    if (test && p.from === "person-test") p.from = "person";
    p.t = Date.parse(p.at); p.men = (p.to || []).map(x => String(x).replace(/^@/, ""));
    const th = p.thread || "(none)"; p.th = th;
    S.posts.push(p); S.byId[p.id] = p;
    let d = S.threads.get(th);
    if (!d) { d = { name: th, posts: [], who: new Set(), first: p.t, last: p.t }; S.threads.set(th, d);
      S.ledger.push(new PostRow(p, true)); }
    S.ledger.push(new PostRow(p));
    d.posts.push(p); d.last = p.t; if (OUTSIDE.has(p.from) || pressedAnswers(p)) d.lastYou = p.t; if (!SYS.has(p.from)) d.who.add(p.from);
  }
}

// The first read takes only the last FIRST_BYTES of the board and LOG_FIRST_BYTES of the log (each about a day), so the pages draw in about a second;
// the older parts are fetched right after and the state is rebuilt in order with them. S.boardStart and S.logStart are where what's held begins (0: all of it); S.history turns true once it is all in, and what counts across old threads (the waits) waits for it.
// When it doesn't come in OLD_SOON tries S.history turns true all the same, so the pages stop waiting; olderMissing() then says a part is missing, the
// band under the bar says it (ui/shell.js), and the tries go on at longer waits until it is in (R9-7: after five it was given up for good, unsaid).
const FIRST_BYTES = 2_000_000, LOG_FIRST_BYTES = 600_000;
let logHeld = [];   // the log items read so far, kept until the older part has arrived: ingestLog keeps no raw events to rebuild from
let filling = false;   // the older part is on its way: a poll that lands meanwhile has nothing older of its own, and must not call the history complete (R73)
const noLog = () => ({ sessions: [], lastByThread: {}, lastSess: {}, open: {}, byOut: {}, woke: {}, toHeir: {}, agents: new Set(), killed: {}, limited: [], limitedSess: new Set(), limitedNow: new Set(), limitedUntil: {}, limitedScope: {}, diedNow: new Set(), cut: {}, ledger: [] });
const noBoard = () => ({ posts: [], byId: {}, threads: new Map(), ledger: [] });
/** Lets the page draw and take an answer that came in, then goes on. Not in a hidden tab: nobody waits there, and its timers take a second each. */
// A timer set from a timer waits at least 4 ms, a third of the work between two; postTask doesn't (Safari has none).
const breath = () => document.hidden ? null : new Promise(go => globalThis.scheduler?.postTask ? scheduler.postTask(go) : setTimeout(go));
/** A long job a few ms at a time: each step of it, with a breath when 12 ms have gone. In one go the older part held the page for over a second, and a board's 3D picture that was ready waited behind it (2026-12-31). */
async function inTurns(steps) { let t = performance.now(); for (const _ of steps) if (performance.now() - t > 12) { await breath(); t = performance.now(); } await breath(); }
/** The older items put in o by take: ingestLog or ingestBoard. */
function* fill(o, items, take) { for (let i = 0; i < items.length; i += 200) { take(items.slice(i, i + 200), o); yield; } }
let ahead = null;
/** True while the older part is put in order and the first draw with it prepared, a few seconds on a phone: the start page leaves out the draws for a poll meanwhile (app.js). */
export let sorting = false;
/** steps(): a generator of what the page's first draw with the whole history works out and keeps (app.js). It runs in turns before that draw, so the draw itself is short. */
export const beforeWhole = steps => { ahead = steps; };
const OLD_WAITS = [3, 6, 9, 12, 15, 60, 120, 240, 480, 600], OLD_SOON = 5;   // seconds after each try that failed; the last one again and again
const old = { n: 0, at: 0, timer: 0, busy: false, asked: false, names: null };   // names: the parts' names, asked for ahead of the first try
/** Older messages, or the older log, aren't here though the pages no longer wait for them: what's held begins at boardStart and logStart. */
export const olderMissing = () => S.history && !S.offline && !!(S.boardStart || S.logStart);
/** Older messages aren't here and the pages no longer wait for them: what a list or a search doesn't find may be among those. */
export const postsMissing = () => S.history && !S.offline && !!S.boardStart;
/** Every message of the board is held: a chat's first message, or how old the Hive is, can be told. */
export const allPosts = () => S.history && !S.boardStart;
/** The band's "Try now": a try at once, or the one under way. olderBusy(): that try is still going. */
export const olderTry = () => { if (!olderMissing()) return; old.asked = true; backfill(); emit({ older: true }); };
export const olderBusy = () => old.busy && old.asked;
const olderIn = s => { clearTimeout(old.timer); old.timer = setTimeout(backfill, s * 1000); };
async function backfill() {
  if (old.busy || !(S.boardStart || S.logStart)) return;
  const late = old.n >= OLD_SOON; if (late && !old.asked && document.hidden) return olderIn(60);   // nobody is looking at this page
  clearTimeout(old.timer); old.busy = true; old.at = Date.now(); let ok = false;
  try {
    const names = old.names; old.names = null;
    const [b, lg] = await oldParts(jget, S.boardStart || 0, S.logStart || 0, mayKeep, names);
    // All of it or none: a row it can't take leaves the state as it was, and the try counts as failed. What came in meanwhile goes on top in the same step as the swap.
    sorting = true;
    if (lg) { const o = noLog(); await inTurns(fill(o, lg.items, ingestLog)); ingestLog(logHeld, o); o.ledger = S.ledger.filter(r => r.b).concat(o.ledger); Object.assign(S, o, { logStart: 0 }); logHeld = []; }
    if (b) { const o = noBoard(); await inTurns(fill(o, b.items, ingestBoard)); ingestBoard(S.posts, o); o.ledger = S.ledger.filter(r => !r.b).concat(o.ledger); Object.assign(S, o, { boardStart: 0 }); }
    ok = true;
  } catch (e) { console.warn("the older messages didn't load", e); }
  old.busy = old.asked = false; if (!ok) sorting = false; old.n = ok ? 0 : old.n + 1;
  if (!ok) olderIn(OLD_WAITS[Math.min(old.n, OLD_WAITS.length) - 1]);
  if (!ok && old.n < OLD_SOON) return;
  if (ok || !S.history) S.ver++;
  S.history = true;
  if (ok && ahead) { aside = []; try { await inTurns(ahead()); } catch (e) { console.warn(e); } const q = aside; aside = null; sorting = false; for (const w of q) emit(w); }   // a step that fails: the draw works it out itself
  sorting = false; emit({ live: ok, older: true });
}

// ---- polling: live + appended log and board every 1.5 s, usage every 3 s, only while the tab is visible ----
let polling = false, lastSig = "", lastEmit = 0;
// Which read failed and how, for the band ("Can't reach your Hive" alone left nobody able to tell a lapsed sign-in from a broken read).
const named = (p, what) => p.catch(e => { e.what = what; throw e; });
// Plain words, not "the agents read failed" (design pass 12-13 #6): what didn't load, then no answer or the reason.
const READ_WORDS = { agents: "The agents at work", activity: "The activity", conversations: "The conversations" };
const failWords = e => e && e.what ? `${READ_WORDS[e.what] || "Part of the page"} didn't load: ${e.unreached ? "no answer" : e.message || "no reason given"}.` : (e && e.message) || null;
// Behind Cloudflare Access, a lapsed sign-in turns every read into a redirect to the Access sign-in, which fetch can't follow across sites, so it looks like no answer.
// A read with redirect: "manual" tells the two apart; reloading the page then goes through the sign-in.
export async function signInLapsed() {
  try { return (await fetch("/api/app", { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout?.(8000) })).type === "opaqueredirect"; } catch (e) { return false; }
}
export async function poll() {
  if (polling) return; polling = true;
  try {
    if (streamUp()) {   // the stream carries the board and log: a read after an action (a stop, a post) asks only for who runs, so the offsets have one owner
      const [l, a] = await Promise.all([named(jget("/api/live"), "agents"), jget("/api/approvals").catch(() => null)]);
      applyRead(l, { offset: S.logOff, start: S.logStart, items: [] }, { offset: S.off, start: S.boardStart, items: [] }, a, null);
      return;
    }
    // The first one takes who runs as last read (?first=1): the stream brings it fresh right after. All read together, then applied in one go: S.live set with a wait before the board is ingested let a page draw "No conversations yet" while they were still on their way.
    const from = S.off, logFrom = S.logOff;
    const [l, lg, b, a, d] = await Promise.all([named(jget("/api/live" + (from || S.live ? "" : "?first=1")), "agents"), named(jget("/api/log?from=" + S.logOff + (S.logOff || S.logStart != null ? "" : "&last=" + LOG_FIRST_BYTES)), "activity"), named(jget("/api/board?from=" + S.off + (S.off || S.boardStart != null ? "" : "&last=" + FIRST_BYTES)), "conversations"), jget("/api/approvals").catch(() => null), jget("/api/feedback-drafts").catch(() => null)]);
    // The stream can open and bring the same rows while these are on their way: then what they hold is on the page already, and applying it again drew a message twice (a7baf).
    const nb = S.off === from ? b : { offset: S.off, start: S.boardStart, items: [] }, nl = S.logOff === logFrom ? lg : { offset: S.logOff, start: S.logStart, items: [] };
    applyRead(l, nl, nb, a, d);
  } catch (e) { S.failed = true; S.failWhy = failWords(e); S.signedOut = !!e.unreached && await signInLapsed(); if (S.signedOut) forgetKept(); else if (e.unreached || [502, 503, 504, 530].includes(e.status)) enterOffline(); emit({ failed: true }); }   // 502/530 too: the tunnel answers but the Hive behind it doesn't
  finally { polling = false; }
}
/** One read applied: from poll() or a message on the stream. l, lg, b: /api/live, /api/log, /api/board's answers; a, d: approvals and feedback drafts (null: not read). */
function applyRead(l, lg, b, a, d) {
  S.stCache.clear(); S.live = l;
  if (typeof l.starter === "boolean" && S.app.setup && S.app.setup.starter !== l.starter) { S.app.setup.starter = l.starter; emit({ app: true }); }   // the Hive stopped or is back: from the live read, not /api/app's 15 s one
  S.approvals = a == null ? S.approvals || [] : Array.isArray(a) ? a : [];
  if (d && d.length) import("../ui/feedback.js").then(m => m.offerDraft(d[0]));   // an agent's drafted feedback: open the window prefilled
  S.running = new Map(l.agents.filter(a => a.alive).map(a => [a.name, a]));
  S.pending = Object.fromEntries(l.pending.map(p => [p.name, p]));
  const runSig = [...S.running.keys()].sort().join();
  const changed = b.items.length || lg.items.length || runSig !== S.runSig; S.runSig = runSig;
  if (S.offline) leaveOffline();   // a read worked: the kept copy goes, and this first read (from=0) fills the board as on any first load
  S.logOff = lg.offset; S.off = b.offset;
  const older = S.boardStart == null && b.start > 0, olderLog = S.logStart == null && lg.start > 0; if (S.boardStart == null) S.boardStart = b.start || 0; if (S.logStart == null) S.logStart = lg.start || 0;
  if (S.logStart) logHeld.push(...lg.items);
  ingestLog(lg.items); ingestBoard(b.items);
  filling ||= older || olderLog;
  S.history ||= !filling;
  if (older || olderLog) { old.names = partNames(jget, S.boardStart || 0, S.logStart || 0); old.names.catch(() => {}); olderIn(.05); }   // a refusal is oldParts' to handle
  else if (S.failed && old.n >= OLD_SOON) olderIn(Math.max(1, 30 - (Date.now() - old.at) / 1000));   // the Hive answers again: the older part soon too
  if (changed) S.ver++;
  // A read with nothing new skips the redraw (k3946): every 1.5 s redrew the whole page, which froze a phone or tablet. The clock-only fields
  // (now, a job's waited seconds) don't count, and a redraw still comes every 15 s so times on the page move.
  const sig = JSON.stringify(l, (k, v) => (k === "now" || k === "waited" ? undefined : v)) + JSON.stringify(S.approvals), t = now();
  const quiet = !changed && !older && !olderLog && !S.failed && !S.signedOut && sig === lastSig && t - lastEmit < 15e3; lastSig = sig;
  S.fresh = t; S.failed = false; S.failWhy = null; S.signedOut = false;
  if (quiet) return false;
  lastEmit = t;
  emit({ live: true, posts: b.items, log: lg.items });
  return true;
}

// ---- one event stream (dash-rethink 5b): /api/events carries the board, the log, who runs, approvals and the drafts of the threads
// being watched, as they change, in place of the 1.5 s poll and the draft loops' 0.1-0.5 s reads. The stream starts from this page's
// offsets, so poll() and the stream never both move them. It ends every few minutes (the server's "bye") and opens again from where
// it left off; on an error the page reads once by poll() (which tells a lapsed sign-in or no network apart), and after three errors
// in a row it goes back to the 1.5 s poll and tries the stream again a minute later. No EventSource (old browsers): the poll as before.
// 5c: it also carries usage (a delta from the version this page holds, ?usage=&uepoch=), the threads brought up (shown), the inbox and
// the delivered marks, on a change; while it is up their 3-5 s polls skip their reads. inbox.js and message.js take theirs by onStream().
const ES = { es: null, up: false, fails: 0, next: 0, opened: 0, last: 0, want: new Map(), drafts: new Map(), threads: "", reopen: 0, defer: 0, off: false, ask: false };
export const streamUp = () => !!(ES.es && ES.up);
const ON = new Map([["usage", v => applyUsage(v)], ["shown", v => applyShown(v)]]);
/** fn(value) gets each stream message's `key` (inbox, delivered): the module that polls it keeps it, and skips its poll while streamUp(). */
export function onStream(key, fn) { ON.set(key, fn); }
/** This tab reads by the 1.5 s poll from now on: for a drive that fakes a poll's answer (window.fetch on /api/live), which the stream would go around. */
export function pollOnly() { ES.off = true; closeStream(); }
function closeStream() { if (ES.es) ES.es.close(); ES.es = null; ES.up = false; }
function openStream() {
  clearTimeout(ES.defer); ES.defer = 0;
  if (ES.off || typeof EventSource === "undefined" || document.hidden || S.offline || S.signedOut || S.failed) return closeStream();
  if (polling) { ES.defer = setTimeout(openStream, 200); return; }   // a full read in flight would move the offsets after the stream took them
  closeStream();
  const t = Date.now(); for (const [th, w] of ES.want) if (t - w > 4000) { ES.want.delete(th); ES.drafts.delete(th); }
  ES.threads = [...ES.want.keys()].sort().join(","); ES.opened = t; ES.ask = false;
  const u = S.usage && S.usage.epoch && S.usage.ver != null ? `&usage=${S.usage.ver}&uepoch=${encodeURIComponent(S.usage.epoch)}` : "";
  const es = ES.es = new EventSource(`/api/events?board=${S.off}&log=${S.logOff}&uask=1` + u + (ES.threads ? "&threads=" + encodeURIComponent(ES.threads) : ""));
  es.onmessage = e => {
    if (ES.es !== es) return;
    let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    ES.up = true; ES.fails = 0; ES.last = Date.now();
    for (const [th, ds] of Object.entries(m.drafts || {})) ES.drafts.set(th, Array.isArray(ds) ? ds : []);
    for (const [k, fn] of ON) if (m[k] !== undefined) try { fn(m[k]); } catch (x) { console.warn(x); }
    if ((m.board && m.board.start !== S.off) || (m.log && m.log.start !== S.logOff)) return openStream();   // out of step (should not happen): start again from this page's offsets
    if (!m.live && !m.board && !m.log && m.approvals === undefined && !m.fdrafts) return;   // drafts only, or the 15 s keepalive
    if (!m.live && !S.live) return;
    applyRead(m.live || S.live, m.log || { offset: S.logOff, start: S.logStart, items: [] }, m.board || { offset: S.off, start: S.boardStart, items: [] }, m.approvals, m.fdrafts);
  };
  es.addEventListener("bye", () => { if (ES.es === es) openStream(); });
  es.onerror = () => { if (ES.es === es) streamFailed(); };
}
function streamFailed() {   // the poll runs again at once (and tells a lapsed sign-in, no network or a stopped Hive apart); the stream is tried again 2 s, 4 s, then each minute later
  closeStream(); ES.fails++; ES.next = Date.now() + (ES.fails >= 3 ? 60e3 : 2000 * ES.fails);
  poll();
}
/** Every 1.5 s while the tab shows: the poll when there is no stream, a new stream when it is due, and a stream that went quiet replaced. */
function streamTick() {
  const t = Date.now();
  if (ES.es) {
    if (!ES.up ? t - ES.opened > 8000 : t - ES.last > 35e3) streamFailed();   // no first message, or no keepalive: something between holds the stream back
    else if (!ES.reopen && [...ES.want.values()].some(w => t - w > 4000)) openStream();   // threads nobody watches any more: the server stops reading their drafts
    return;
  }
  poll().then(() => { if (!ES.es && Date.now() >= ES.next) openStream(); });
}
/** The drafts the stream carries for thread th, or undefined when there is no stream (the caller reads /api/drafts itself). A thread the stream
 *  doesn't carry yet gets [] until its reopen lands (about 0.1 s): a read of its own then was one more request each time a thread was opened.
 *  Asking is what keeps th on the stream: a thread nobody asked about for 4 s drops off at the next reopen. */
export function streamDrafts(th) {
  if (!th || typeof EventSource === "undefined") return undefined;
  const fresh = !ES.want.has(th); ES.want.set(th, Date.now());
  if (fresh && ES.es && !ES.reopen) ES.reopen = setTimeout(() => { ES.reopen = 0; if (ES.es) openStream(); }, 50);
  return streamUp() ? (ES.threads.split(",").includes(th) && ES.drafts.get(th)) || [] : undefined;
}
/** No answer at all and nothing read on this load (E207): draw the chats this device last read, from offline.js, read only. */
function enterOffline() {
  if (S.offline || S.posts.length || S.live) return;
  const c = keptCopy(); if (!c) return;
  const was = [{ ...S.threadNames }, { ...S.threadMeta }, { ...S.threadStatus }];
  try { drawKept(c); } catch (e) { console.warn(e); leaveOffline(); S.live = null; [S.threadNames, S.threadMeta, S.threadStatus] = was; forgetKept(); }
}
function drawKept(c) {
  const rows = c.threads.slice().reverse();
  for (const r of rows) { const m = r.meta || {}; if (m.name) S.threadNames[r.th] = m.name; if (m.meta) S.threadMeta[r.th] = m.meta; if (m.status) S.threadStatus[r.th] = m.status; }
  ingestBoard(rows.flatMap(r => r.posts).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  S.offline = c.saved || Date.now(); S.live = { agents: [], pending: [], signin: [], offline: true }; S.history = true; S.ver++;
  emit({ live: true, offline: true });
}
function leaveOffline() {
  S.posts = []; S.byId = {}; S.threads = new Map(); S.ledger = S.ledger.filter(r => !r.b); S.history = false; S.offline = 0; S.off = 0; S.boardStart = null;
}
export const mayKeep = () => !!S.app.can && S.app.can.includes("files");
let usageBusy = null, held = null;
export async function pollUsage(force) {
  // After the first read only the session files that changed come (?since=, delta: true; ~2 MB a read otherwise). The files object
  // is kept as it is when none changed, so what is cached on it stays good, and nothing redraws when nothing moved.
  if (!force && streamUp() && S.usage && !ES.ask) return;   // the stream brings the same delta
  return usageBusy = usageBusy || readUsage().finally(() => { usageBusy = null; });   // one at a time: on a slow line the whole takes longer than the 3 s between polls
}
async function readUsage() {
  try {
    if (!S.usage && !held) held = await keptUsage(mayKeep);   // from the last visit: not shown before the Hive has answered, its limits are old
    const was = S.usage || held, q = was && was.epoch && was.ver != null ? `?since=${was.ver}&epoch=${encodeURIComponent(was.epoch)}` : "";
    applyUsage(await jget("/api/usage" + q), was);
    if (S.usage) held = null;
    if (ES.ask && ES.es) openStream();   // the stream asked for this read; a new one goes on from its version
  }
  catch (e) { if (!S.usageFailed) { S.usageFailed = true; emit({ usage: true }); } }
}
function applyUsage(v, was = S.usage) {
  if (v && v.ask) { ES.ask = true; pollUsage(true); return; }   // the stream has no version to go on from: read the whole, packed
  if (!v || typeof v !== "object" || !v.files || !v.logins) { if (!S.usage && !S.usageFailed) { S.usageFailed = true; emit({ usage: true }); } return; }
  const fresh = S.usageFailed || !S.usage;
  if (v.delta && was) {
    if (v.epoch !== was.epoch) return;   // a delta from another run of the dash: the next full read puts it right
    const names = Object.keys(v.files), n = names.length;
    v.files = n ? { ...was.files, ...v.files } : was.files; delete v.delta;
    const rest = x => JSON.stringify([x.logins, x.scanning, x.stop_pct, x.providers, x.login_order]);
    S.usage = v; S.usageFailed = false;
    if (n || fresh || rest(v) !== rest(was)) { S.uver++; emit({ usage: true }); }
    keepUsage(v, names, mayKeep);
  } else if (!v.delta) { S.usage = v; S.usageFailed = false; S.uver++; emit({ usage: true }); keepUsage(v, null, mayKeep); }
}
/** Cost and tokens per agent from the transcripts. Asked for only while a page that shows them is open; the server refreshes at most every 5 minutes. */
export async function loadAgentCosts() {
  try {
    const was = S.agentCosts, v = await jget("/api/agent-costs");
    S.agentCosts = v;
    if (!was || v.at !== was.at || v.refreshing !== was.refreshing) { S.uver++; emit({ usage: true }); }
    return v;
  } catch (e) { return S.agentCosts; }
}
/** The helpers (subagents) agents started inside Claude Code or Codex. running: just the running ones, for the counts on every page;
 *  else the last 7 days, for Agents and an agent's page. The server reads them at most every 45 s; the board never sees them. */
export async function loadHelpers(running) {
  try {
    const v = await jget("/api/subagents" + (running ? "?running=1" : "")), key = running ? "helpersLive" : "helpers", was = S[key];
    if (!v || !Array.isArray(v.rows)) return was;
    S[key] = v;
    if (!was || v.at !== was.at || v.rows.length !== was.rows.length) { S.ver++; emit({ helpers: true }); }
    return v;
  } catch (e) { return S[running ? "helpersLive" : "helpers"]; }
}
export async function loadApp() {
  try { const v = await jget("/api/app"); const was = JSON.stringify(S.app); Object.assign(S.app, v); delete S.app.pending; setOwner(v.who || "route:" + v.route); try { localStorage.setItem("appRoute", S.app.app ? "1" : "0"); } catch (e) {} if (JSON.stringify(S.app) !== was) emit({ app: true }); } catch (e) {}
}
/** Readable names for number threads, from the Slack mirror's indexer. Display only: the board and every link keep the id. */
export async function loadThreadNames() {
  try { const v = await jget("/api/thread-names"); if (JSON.stringify(v) !== JSON.stringify(S.threadNames)) { S.threadNames = v; S.ver++; emit({ names: true }); } } catch (e) {}
}
// Which of the reads the count of waits depends on have answered once, right or wrong (needsKnown): a read that fails mustn't keep the number away for good.
const answered = k => { if (S.waitsIn[k]) return; S.waitsIn[k] = true; S.ver++; emit({ names: true }); };
/** The person's pins, archive and titles for threads (/api/thread-meta), kept beside the board. */
export async function loadThreadMeta() {
  try {
    const v = await jget("/api/thread-meta"), over = v["~over"] || [], opened = v["~opened"] || {}; delete v["~over"]; delete v["~opened"];   // the For you lines that are over (dash.py over_asks), sent along with the marks
    const gone = over.length !== S.over.size || over.some(id => !S.over.has(id));
    if (gone) S.over = new Set(over);
    const looked = JSON.stringify(opened) !== JSON.stringify(S.opened);   // when each chat was last open, on any device (core/answers.js)
    if (looked) S.opened = opened;
    if (gone || looked || JSON.stringify(v) !== JSON.stringify(S.threadMeta)) { S.threadMeta = v; S.ver++; emit({ names: true }); }
  } catch (e) {}
  answered("meta");
}
/** Threads an agent brought up for the person (/api/shown): `hive show THREAD --why ...`. The strip drops each at its end time. */
export async function loadShown(force) {
  if (!force && streamUp()) return;   // the stream sends it on a change
  try { applyShown(await jget("/api/shown")); } catch (e) {}
}
function applyShown(v) { if (JSON.stringify(v) !== JSON.stringify(S.shown)) { S.shown = Array.isArray(v) ? v : []; S.ver++; emit({ names: true }); } }
/** The two-line status bar of each thread (/api/thread-status): `hive status THREAD`. */
export async function loadThreadStatus() {
  try { const v = await jget("/api/thread-status"); if (JSON.stringify(v) !== JSON.stringify(S.threadStatus)) { S.threadStatus = v && typeof v === "object" ? v : {}; S.ver++; emit({ names: true }); } } catch (e) {}
  answered("status");
}
/** What each agent says it is on (/api/agent-status): `hive me "..."`. */
export async function loadAgentStatus() {
  try { const v = await jget("/api/agent-status"); if (JSON.stringify(v) !== JSON.stringify(S.agentStatus)) { S.agentStatus = v && typeof v === "object" ? v : {}; S.ver++; emit({ names: true }); } } catch (e) {}
}
export async function loadProjects() {
  if (S.projects) return; S.projects = "loading"; emit({ projects: true });
  try { const p = await jget("/api/projects"); p.sort((a, b) => (b.t || 0) - (a.t || 0)); S.projects = p; } catch (e) { S.projects = null; }
  emit({ projects: true });
}
export function start() {
  const every = (ms, f) => setInterval(() => { if (!document.hidden) f(); }, ms);
  every(1500, streamTick); every(3000, () => pollUsage()); every(15000, loadApp); every(60000, loadThreadNames); every(15000, loadThreadMeta); every(5000, () => loadShown()); every(20000, loadThreadStatus); every(20000, loadAgentStatus); every(20000, () => loadHelpers(true));
  document.addEventListener("visibilitychange", () => { if (document.hidden) closeStream(); else { ES.next = 0; streamTick(); pollUsage(true); } });   // a hidden tab holds no stream open on the server
  // The browser knows first: an open stream can take 40 s to notice that the network went. The read asked for here fails at once and the app's own line shows, so index.html's stand-in goes for good.
  document.documentElement.setAttribute("data-app-up", "");
  addEventListener("offline", () => { if (!document.hidden) ES.es ? streamFailed() : poll(); });
  addEventListener("online", () => { ES.next = 0; if (!document.hidden) streamTick(); });
  return Promise.all([loadApp(), pollUsage(true), poll().then(() => openStream()), loadThreadNames(), loadThreadMeta(), loadShown(true), loadThreadStatus(), loadAgentStatus(), loadHelpers(true)]);
}
