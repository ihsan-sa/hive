// One needs-you count. Everything that says how much waits on the person (the Chat badge, the home's head, the Needs you page's
// lead and list, Work's header, Flow's "waits on you") reads the one list here, so the numbers agree wherever they are read.
// The list joins three sources, one entry per thread, newest first:
//   live: a thread whose last agent post asks the person something they haven't answered, or that stopped in trouble (threadState);
//   file: the 30-minute summary's waiting rows (~/needs-you.json, /api/needs-you), until something the person said since answers them (answeredSince);
//   and a "For you:" line written after that file was made (sinceFile), read or not, so an ask doesn't come off the list between their reading it and the next summary;
//   bar: a status bar whose last line is "Needs the person:", within a week, on the same terms;
//   summary: the Needs you bullets of a focus summary (what its home card shows), one entry each, on the focus's own thread.
// A thread an agent is working in now is not waiting on them by its live state or its bar (the home lists it under Working now); an ask of the file's, or one written since, stands
// all the same. Never on it: a thread archived by hand, a faded or system one, and one the summary dropped as obsolete until the thread said something newer.
// /api/needs-you is read once here, every five minutes, for every page that wants it (S.needsYou).
import { S, jget, emit, post, can, allPosts } from "./store.js";
import { threadState, isSystemThread, btwParent, displayText, agentLabel, agentish, isAgent, stRead, ASK_FOR, FOR_YOU, isOver, sameAct, oneAsk, askOn, lineOf, stepLine, stepAnswered, gaveWay, yoursIn, answersAsk, yesLine } from "./model.js";
import { seen, IB } from "./inbox.js";
import { simpleOn } from "./simple.js";
import { firstSentence, askSentence, mdPlain, short, now, DAY, MIN } from "./format.js";
import { fencesIn } from "../rich/choose_parse.js";
import { faded, archived, meta as tmeta, openFor } from "../ui/threadmeta.js";
import { fociUnread } from "./foci.js";
import { href, postHref, threadHref } from "./router.js";

export const NEEDS_FOR = ASK_FOR, NEEDS_EVERY = 5 * MIN;
const LISTS = ["waiting", "cards", "stale", "held", "nobody", "done", "states", "built", "stalled", "decided"];
/** The summary file as the pages read it: every list present, and a file with no waiting list is "absent" (not written yet). */
// A file missing a list must not crash a page: fill the lists. No file, an empty one, or one that says so is "absent".
export const normNeeds = v => { if (!v || typeof v !== "object" || v.absent || !Object.keys(v).length) return { absent: true }; for (const k of LISTS) if (!Array.isArray(v[k])) v[k] = []; return v; };

const L = { at: 0, p: null, failed: false };
/** True when the last read of /api/needs-you failed (the pages show what they read last, and say so). */
export const needsFailed = () => L.failed;
/** Read /api/needs-you into S.needsYou (at most every five minutes unless forced); resolves when it is there. Emits on change. */
export function loadNeedsYou(force) {
  if (L.p) return L.p;
  if (!force && S.needsYou !== undefined && now() - L.at < NEEDS_EVERY) return Promise.resolve(S.needsYou);
  L.at = now();
  L.p = Promise.resolve({ absent: true }).then(normNeeds).then(v => {
    L.p = null; L.failed = !!v.failed;
    if (v.failed && S.needsYou && !S.needsYou.absent) return S.needsYou;   // keep the last good read
    const sig = x => JSON.stringify(x && [x.at, x.waiting, x.stale, x.states, x.brief]);
    if (sig(v) !== sig(S.needsYou)) { S.needsYou = v; emit({ needs: true }); }
    return v;
  });
  return L.p;
}

/** A status bar's last line, split into its state word and the words after it, without the agent's name tag. Read by model.js stRead, the one reader
 *  of a state line, so the list and the conversation's head can't disagree about whether a summary asks. */
export function standLine(text) { const r = stRead(text), b = r.state; return { word: b ? b.kind : "", line: b ? b.tail : r.last, full: r.last }; }
/** Whether the person has answered this ask in the thread since t: one of their messages settles it (model.js answersAsk). Any other message of theirs leaves it on show. */
export function answeredSince(th, t, ask) { const mine = yoursIn(S.threads.get(th)); for (let i = mine.length - 1; i >= 0 && mine[i].t > t; i--) if (answersAsk(mine[i], { ...ask, t })) return true; return false; }
const theirs = d => !simpleOn() || d.posts.some(p => p.from === "person");
// A thread that went quiet is archived by age, but what it waits on still counts; one archived by hand doesn't.
export const shownHere = th => { const d = S.threads.get(th); return !(btwParent(th) || faded(th) || (tmeta(th).archived && archived(th)) || (d && isSystemThread(d))); };

// "limited" is not in WAIT: the hive restarts an agent stopped at a usage limit by itself; nothing is asked of the person (the person, 110812234faa).
const WAIT = new Set(["asks", "foryou", "failed", "stuck"]), BUSY = new Set(["working", "quiet", "queue", "queued"]);
/** The live state of every thread the person could be waiting on, by thread: {st} for one that waits, {busy: true} for one an agent is in. */
function liveStates() {
  const m = new Map();
  for (const d of S.threads.values()) {
    if (isSystemThread(d) || !theirs(d)) continue;
    const st = threadState(d.name, seen);
    if (WAIT.has(st.key)) m.set(d.name, { d, st });
    else if (BUSY.has(st.key)) m.set(d.name, { d, st, busy: true });
  }
  return m;
}
/** The step a post's "For you:" line asks of the person, as one sentence: the line and the rest of its paragraph ("in a terminal on the machine, run
 *  `sudo …` then say done here."). The post's first sentence was news ("It's built and tested."), not the step (friction review, 2026-11-25). */
export function forYouStep(text) {
  const s = String(text || ""), m = FOR_YOU.exec(s); if (!m) return "";
  const para = s.slice(m.index + m[0].length - m[1].length).split(/\n\s*\n/)[0];
  // a full stop inside `code` or in "e.g."/"i.e." does not end the step: "run `sudo approve-word "yes: a. b"` then say done." cut at "a." (a0ad9 #6).
  // Each code span stands in as private-use characters of its own length while the sentence is found (the sentence's 20-character floor counts it whole),
  // and comes back without its backticks, as mdPlain would give it.
  const code = [], dot = "\uE0FF", fill = "\uE0FE";
  const masked = para.replace(/`([^`\n]+)`/g, (_, c) => (code.push(c), String.fromCharCode(0xE000 + code.length - 1) + fill.repeat(c.length - 1)))
    .replace(/\b(e\.g|i\.e|vs)\./gi, w => w.replace(/\./g, dot)).replace(/\b([Ee]tc)\.(?=\s+[a-z])/g, "$1" + dot);   // "etc." ends the step only before a capital
  const one = (firstSentence(masked) || "").replace(/([\uE000-\uE0FD])\uE0FE*/g, (_, ch) => code[ch.charCodeAt(0) - 0xE000] ?? "").replace(/\uE0FE/g, "").split(dot).join(".");
  return one ? one[0].toUpperCase() + one.slice(1) : "";
}
/** The first question of a post's question card: a post without a "For you:" line starts with news, and its row didn't say what to decide (12262336204e). */
const cardQuestion = p => { const f = fencesIn(displayText(p))[0]; return f ? mdPlain(f.d.questions[0].q) : ""; };
/** The words for a live entry: who asks or says what, or how the agent stopped. */
function liveText({ st }) {
  const who = (w => w && w[0].toUpperCase() + w.slice(1))(agentLabel(st.who || ""));   // the app look says what the agent is on, not its code
  if (st.key === "asks") return `${who} asks: ${askSentence(mdPlain(displayText(st.post))).replace(/^For you:\s*/i, "")}`;
  if (st.key === "foryou") return `${who}: ${forYouStep(displayText(st.post)) || cardQuestion(st.post) || firstSentence(mdPlain(displayText(st.post)))}`;
  return `${who} ${st.label}`;
}
/** Everything that waits on the person, one entry per thread, newest first: {th, text, t, src: "live"|"file"|"bar", st?, post?}. */
// One page draw asks for the list many times (the badge in both bars, Work once per project): it is worked out once per task and
// handed out as copies. Nothing it reads changes inside one task, and a click or poll is a new task, so it is never stale.
// A read can land before that timer has fired, so the list also goes when what it reads has changed: the badge once kept 2 for a poll's length where the count was 3 (R74).
// The inbox's read marks are one of the reads too (liveStates asks seen): a conversation opened and marked read inside the task that drew it kept its
// "For you" at the top of the chat until the next draw (HA-11).
// It used to go at the end of every task, so each poll's redraw worked it out again: 100-160 ms on every page, every few seconds (adeaf's timings, 2026-11-30).
// Now it holds across tasks while what it reads is the same, for at most HOLD_MS (its time windows move that little), and a click, change or form send drops it,
// since a local mark (seen, faded, done) can change it without a new read.
const HOLD_MS = 15000;
const readsNow = () => [S.ver, S.foci, S.needsYou, IB.items, S.live, S.pending, simpleOn(), Math.floor(Date.now() / HOLD_MS), acts], sameReads = (a, b) => !!a && a.every((x, i) => x === b[i]);   // the foci, needs, inbox, live and pending reads don't move S.ver
let memo = null, memoAt = null, acts = 0;
if (typeof document !== "undefined") for (const ev of ["click", "change", "submit"]) document.addEventListener(ev, () => { acts++; setTimeout(() => { acts++; }, 0); }, true);   // before and after the handler's own marks
const all = () => { const at = readsNow(); if (!memo || !sameReads(memoAt, at)) { memo = waitingOnNow(); memoAt = at; } return memo; };
/** On the list now. What the look found nothing waits on comes after the rest (S.foci.aside with no fold); each part keeps its order, newest first. */
export function waitingOn() { if (queueOn()) { const q = queue(); return [...q.front, ...q.next]; } const ws = all().filter(w => !laterOf(w)); return S.foci && S.foci.aside ? [...ws.filter(w => !lookOf(w)), ...ws.filter(w => lookOf(w))] : ws; }
/** The list's row for a line of a project's card, put off or not: the line's own, or the row it folded into (the question it sends them to, or a chat's row for the same ask). That row stands for
 *  the line and has its buttons. The project's page made a row of its own for such a line, so it said Approve and Deny where the list said Yes and No (J22, 2026-12-26). */
export const rowForLine = (focus, text) => {
  const is = x => x.src === "summary" && x.focus === focus && x.text === text, has = w => is(w) || (w.alt || []).some(is);
  return all().find(w => has(w) || (w.folded || []).some(has));
};
/** Later and Not needed (the person, 1108133400fb): the person puts a needs-you item off, or says it isn't needed any more.
 *  It leaves the top level (the badge, the home, the rail) and a Later one lists on its focus page until they bring it back.
 *  The key is the item's: its post for a question, its words for a summary bullet (the bullets are renumbered when a summary is rewritten).
 *  A newer item on the same key (a new question in the thread) is not put off: it shows again. */
export const laterKey = w => (w.src === "summary" ? `sum:${w.focus}:${String(w.text || "").replace(/\s+/g, " ").slice(0, 120)}` : w.key || (w.post ? "p:" + w.post : w.src + ":" + w.th));
// Built once per foci read: laterOf runs for every waiting item on every draw, and rebuilt the map each time.
let LATER = { of: undefined, l: undefined, m: new Map() };
const laterMap = () => { const l = S.foci && S.foci.later; if (LATER.of === S.foci && LATER.l === l) return LATER.m; const m = new Map(); for (const e of l || []) if (e && e.key && !m.has(e.key)) m.set(e.key, e); LATER = { of: S.foci, l, m }; return m; };
/** An item's id for the put-away judge (core/putaway.py ask_id): its key and a hash (FNV-1a) of all its words, so a change at the end is a new ask.
 *  A live ask is its post, whose words don't change: its id is its key. A register row's post is often the one they asked in, so its own words count. */
const flatText = s => String(s || "").replace(/\s+/g, " ").trim(), HASHES = new Map();
const fnv = t => { let x = HASHES.get(t); if (x) return x; let n = 0x811c9dc5; for (const b of new TextEncoder().encode(t)) n = Math.imul(n ^ b, 0x01000193) >>> 0; x = n.toString(16).padStart(8, "0"); if (HASHES.size > 2000) HASHES.clear(); HASHES.set(t, x); return x; };
export const askId = w => { const t = flatText(w.text); return w.src === "summary" ? `sum:${w.focus}:${Array.from(t).slice(0, 120).join("")} ~${fnv(t)}` : w.src === "live" && w.post ? "p:" + w.post : `${w.post ? "p:" + w.post : w.src + ":" + w.th} ~${fnv(t)}`; };
/** The entry a model judged this item to be again, in other words or from another source (core/putaway.py, off unless its switch in
 *  core/config.json is on), with why; null once that entry is brought back. */
const sameOf = w => { const s = S.foci && S.foci.same && S.foci.same[askId(w)], e = s && laterMap().get(s.key); return e ? { ...e, same: s.why || true } : null; };
/** What the model look says of this item (core/asklook.py, off unless its switch in core/config.json is on): an entry {what: "aside", fold, why} when it
 *  is over, an agent's to do, optional or another one again. A copy folds only while the ask it copies is on the list itself, and in the count if this one is, so one of the two always shows. */
const lookOf = w => (S.foci && S.foci.aside && S.foci.aside[askId(w)]) || null;
const asideOf = w => {
  const a = lookOf(w); if (!a || !a.fold) return null;
  if (a.fold === "copy" && !all().some(o => askId(o) === a.of && (queueOn() || !isOlder(o) || isOlder(w)) && !exactLater(o) && !sameOf(o) && !(lookOf(o) || {}).fold)) return null;
  return { what: "aside", key: null, aside: a.fold, text: w.text || "", why: a.why || "" };
};
/** The entry that holds this item off, or null: put away by the person, the same as one they put away, or folded by the look. */
export function laterOf(w) { const e = heldBy(w); return e && agentPut(e) && queueOn() && queue().ids.has(askId(w)) ? null : e; }
const heldBy = w => exactLater(w) || sameOf(w) || asideOf(w);
/** The front as a queue (core/front.py, off unless its switch in core/config.json is on; S.foci.front is {ask id: {at: [step, worth], what}}): the list in
 *  the order of what it holds up, the first FRONT in the count and the rest next, in Stuff to address. An ask an agent put in Later takes a place among
 *  the first when it was looked at, something waits on it and it ranks there; until then it stays in Later, as one the person put there always does.
 *  It stays there too when the look folds it, or finds it the same ask as one already on the list: one of the two shows (the phone order stood twice, 122209368f50). */
export const FRONT = 7;
export const queueOn = () => !!(S.foci && S.foci.front);
const PLAIN = [3, 1], agentPut = e => e.what === "later" && byAgent(e);
/** What was found for each ask, by id. An ask and its copy (the look's `copy`) are one ask: both take the better of the two, so the one that shows keeps the place. A row with no look of its own (its question stands in a chat the look may not read) takes the best of the rows folded into it. */
function standings() {
  const m = new Map(Object.entries(S.foci.front));
  for (const w of all()) { const b = m.has(askId(w)) ? null : (w.alt || []).map(x => m.get(askId(x))).filter(Boolean).sort(rank)[0]; if (b) m.set(askId(w), b); }
  for (const w of all()) { const a = lookOf(w); if (!a || a.fold !== "copy" || !a.of) continue; const i = askId(w), x = m.get(i), y = m.get(a.of), b = !x || !y ? x || y : rank(x, y) <= 0 ? x : y; if (b) { m.set(i, b); m.set(a.of, b); } }
  return m;
}
/** The day core/front.py read an ask's soonest date as, the one its place goes by: a question with parts due today and Monday stands with today's. */
export const soonestDay = w => { const f = (S.foci && S.foci.front) || {}, x = [askId(w), ...(w.alt || []).map(askId)].map(i => f[i]).find(x => x && x.by); return x ? new Date(x.by + "T00:00").getTime() : null; };
const rank = (x, y) => { const a = (x || {}).at || PLAIN, b = (y || {}).at || PLAIN; return a[0] - b[0] || a[1] - b[1]; };
let line = null, lineAt = null;
function queue() {
  const at = readsNow(); if (line && sameReads(lineAt, at)) return line;
  const front = [], next = [], had = new Set(), one = w => { const a = lookOf(w); return a && a.fold === "copy" && a.of ? a.of : askId(w); }, by = standings(), of = w => by.get(askId(w)), ws = all().map(w => ({ w, e: heldBy(w) }));
  const stands = new Set(ws.filter(x => !x.e && (lookOf(x.w) || {}).fold === "copy").map(x => lookOf(x.w).of));   // its copy is on the list in its place
  for (const { w, e } of ws.sort((a, b) => rank(of(a.w), of(b.w)) || (b.w.t || 0) - (a.w.t || 0))) {
    if (e && !(agentPut(e) && of(w) && rank(of(w), { at: [5, 0] }) < 0 && !stands.has(askId(w)) && !had.has(one(w)) && !asideOf(w))) continue;
    if (front.length < FRONT) { front.push(w); had.add(one(w)); } else if (!e) next.push(w);
  }
  line = { front, next, ids: new Set(front.map(askId)), by }; lineAt = at; return line;
}
/** What waits on this ask, in a few words, or "" (queue off, not looked at yet, or nothing waits). */
export const whatWaits = w => (queueOn() && (queue().by.get(askId(w)) || {}).what) || "";
/** The entry that holds a row: its own, or one for a row it stands for (`alt`), so putting either of a pair away holds the pair. What the person put away always
 *  does. An agent's entry holds only what it was about: on a row filed from another chat it takes away that row, never the question (abad5 cleared a double that way,
 *  12230323624a, and the question would have gone with it), and one from before the chat's question was posted doesn't hold that newer question. */
const exactLater = w => ownLater(w) || (w.alt || []).map(a => { const e = ownLater(a); return e && byAgent(e) && ((a.opensTh && a.opensTh !== a.th && w.th !== a.th) || (e.at && w.src === "live" && e.at * 1e3 < w.t)) ? null : e; }).find(Boolean) || null;
const byAgent = e => !!e.from && e.from !== "person";
function ownLater(w) {
  const e = laterMap().get(laterKey(w));
  // a card line's key is its first 120 characters: with the judge on, one whose words differ is a new line, for the judge to settle. An entry keeps 300
  // characters: one cut there holds a longer line only when both have a time, which the check below compares.
  if (e && w.src === "summary" && S.foci && S.foci.same && e.text) { const a = flatText(e.text), b = flatText(w.text); if (a !== b && !(a.length >= 290 && e.t && w.t && b.startsWith(a))) return null; }
  const et = e && e.t && e.t < 1e11 ? e.t * 1000 : e && e.t;   // the later action's t takes seconds; the page sends ms
  return e && (!w.t || !et || et >= w.t || (e.text && e.text === w.text)) ? e : null;
}
/** What the judge is asked about: everything that waits and no entry's own key holds (with the queue on, also what an agent put in Later: `held`).
 *  `off` keeps one from the look: put away, and not one the queue can bring back, which the look must see to find its copy on the list. Sent when the list changes or the
 *  person writes in one of these chats, and every few minutes for what they put away since; the answer comes back with the next read of the foci (`same`). Until then an item shows. */
const JUDGE = { sig: "", at: 0, asks: null };
/** The rows the page last sent to the judges, as it sent them (test/ask_rows.mjs reads them, so the half-hour job can have them read while no page is open). */
export const judgedRows = () => JUDGE.asks;
export function judgePutAway(more = []) {
  if (!S.foci || !(S.foci.same || S.foci.aside || S.foci.front) || !can("config")) return;
  const held = w => { const e = queueOn() && exactLater(w); return !!e && agentPut(e); }, off = w => { const e = exactLater(w) || sameOf(w); return !!e && !(queueOn() && agentPut(e)); };
  const gone = Date.now() - JUDGE.at; if (gone < 25e3) return;
  const rows = all().concat(more).filter(w => !exactLater(w) || held(w)).slice(0, 200), said = Math.max(0, ...rows.flatMap(w => [w.th, ...standsIn(w)]).map(th => (yoursIn(S.threads.get(th)).at(-1) || {}).t || 0));
  const sig = rows.map(askId).join("\n") + "\n" + (S.foci.later || []).length + "\n" + said;   // said: something they wrote in one of these chats may have settled it in words only the look can read
  if (!rows.length || (sig === JUDGE.sig && gone < 5 * MIN)) return;
  JUDGE.at = Date.now();
  JUDGE.asks = rows.map(w => ({ id: askId(w), text: w.text || "", th: w.th || "", focus: w.focus || (S.foci.tags || {})[w.th] || "", src: w.src, post: w.post || "", t: w.t || 0, ...(held(w) ? { held: 1 } : {}), ...(off(w) ? { off: 1 } : {}) }));
  post("/api/focus", { asks: JUDGE.asks }).then(r => { if (r && r.judging) JUDGE.sig = sig; }, () => {});
}
/** Under an item held off as one they put away in other words: which one and when, so a wrong match shows and Bring back undoes it. */
export const laterSays = w => (w.later && w.later.aside ? asideSays(w.later) : w.later && w.later.same ? `Taken as the same one ${!w.later.from || w.later.from === "person" ? "you" : w.later.from} put away${w.later.at ? " " + new Date(w.later.at * 1e3).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}: \u201c${short(mdPlain(w.later.text || ""), 140)}\u201d` : "");
/** Why the look folded one, in the page's words and then the model's. */
const ASIDE = { over: "Looks done or past", ours: "An agent can do this", optional: "Nothing waits on it", copy: "Same as another one here" };
const asideSays = e => `${ASIDE[e.aside] || "Probably not yours now"}${e.why ? ": " + e.why : ""}`;
/** The items put off for later (not the Not needed ones), newest first, each with its entry: {...w, later: e}. */
export const waitingPutOff = (what = "later") => all().map(w => ({ w, e: laterOf(w) })).filter(x => x.e && x.e.what === what).map(x => ({ ...x.w, later: x.e }));
export const waitingLater = () => waitingPutOff("later");
/** Not needed is an archive, not a delete (the person, 11081355ecce): the full Waits on you page lists them, to bring one back. */
export const waitingMoot = () => waitingPutOff("moot");
/** What the look folded: shown under its own heading with the reason, and Show again. */
export const waitingAside = () => waitingPutOff("aside");
/** What a row says where it is drawn: the one plain sentence the half-hour pass writes from the post that asks (needs_you.py `say`), else the row's own
 *  words. A project card's bullet with no such row says the sentence written from the bullet itself (`cards`, found by its exact words). The card's buttons go with it (answerOf); keys, matching and what is stored about a row stay on `text`. */
/** The post a waiting row opens at: the agent's post that asks (needs_you.py `opens`). A row made from the asks register has the person's own message as its `post`, often weeks above the
 *  post with the button. "" opens the conversation at its end. `post` stays what keys, answers and what was put away hang on. */
export const opensAt = w => (w && ((w.opens == null || w.opens === w.post) && quotedAt(w) || (w.opens != null ? w.opens : lineAbove(w) || w.post))) || "";
/** The post with the button for a line this row's own post only quotes ("yes: reboot the machine"), which has no Approve under it: the same agent's post in that chat with the same words on a line of their own, or "".
 *  An agent told that its line had no button posted it again, and the row still opened the first post with only Done (01010224a117). */
// The row is about that line, not another step of the same post ("plug in the screen").
const ABOUT_LINE = /\bapprov|\b(?:the|this|that) line\b|\byes:/i;
const QUOTED = /["\u201c](?:yes|yes, standing|withdraw standing):/i;
const inChat = p => (S.threads.get(p.th) || { posts: [] }).posts;   // its own chat's posts: a walk over the whole board for each row was a third of every draw of the start page (2027-01-01)
export const quotedAt = w => { const p = w && S.byId[w.post]; if (!p || !agentish(p.from) || !QUOTED.test(p.text || "") || yesLine(p)) return "";
  const t = p.text.replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").toLowerCase(), q = inChat(p).filter(q => q.from === p.from && yesLine(q) && t.includes(`"${yesLine(q)}"`)).at(-1);
  return q && (ABOUT_LINE.test(w.text) || asksSame(w, q, yesLine(q))) ? q.id : ""; };
/** "Press Approve on the line above" (12270310e42d), until the next pass gives the row its post (needs_you.py opens_at): the asking agent's closest post above with a line to approve, or "". */
const lineAbove = w => { const t = String(w.text || "").toLowerCase(), p = t.includes("approve") && t.includes("above") && S.byId[w.post], q = p && !yesLine(p) && inChat(p).filter(q => q.from === p.from && q.t < p.t && yesLine(q)).at(-1); return q ? q.id : ""; };
/** The conversations a card's line names as #id that this page knows, in the order it names them. */
export const namedIn = w => [...String((w && w.text) || "").matchAll(/#([A-Za-z0-9][\w.-]{0,63})/g)].map(m => m[1].replace(/[.-]+$/, "")).filter(id => S.threads.has(id));
/** The conversation a waiting row opens in: the one the post it opens at is in, else the one the file says, else the last one a card's line names ("Steps in #a, then #b"), else its own.
 *  One answer for the row's link, the name beside it, the chat that shows its buttons (standsIn) and where a press on them is posted (ui/quick.js target): a project card's line opened the
 *  kit's chat, which held no Yes or No (aac34's check, 12251751e723). */
export const opensIn = w => { if (!w) return ""; const p = S.byId[opensAt(w)]; return (p && p.th) || w.opensTh || (w.src === "summary" && namedIn(w).at(-1)) || w.th || w.thread || ""; };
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
    if (d) { const x = d.posts.findLast(x => x.t <= at); if (x) best = Math.max(best, x.t); else unread = true; }
    else if (p) best = Math.max(best, p.t);
    else unread = true;
  }
  if (best) return Math.min(best, at);
  return unread && !allPosts() ? null : at;
}
/** When a row's question was asked, in ms: what every place shows as its time. It is the time of the agent's message the row opens at, so the row and the message behind it say one age. The
 *  row's own `t` is another time: when a card's line was last written, or when somebody last noted an ask in the register (twelve of 44 rows on 2026-12-26). The list said "2h ago" and the chat
 *  "2d ago" for one ask (aac34's check, 12251751e723). `t` stays what orders the list and what a put-away or an answer is held against: a row noted again counts as new. */
export const askedAt = w => {
  if (!w) return 0; const p = S.byId[opensAt(w)]; if (p && agentish(p.from)) return p.t;
  const th = opensIn(w), a = (w.alt || []).find(x => x.th === th && x.t); if (w.opensT || a) return w.opensT || a.t;
  // a card's line written since the last half-hour pass has no message named for it yet: what the line links to says when. 0, no time shown, while that post may still be loading: the
  // line's own time put an old ask under Today until its post came in
  return (w.src === "summary" && w.t ? happenedAt(w.text, w.t) : w.t) || 0;
};
const STANDS = new WeakMap();   // row -> its conversations: the rows are made again whenever something they rest on changes
/** The conversations that show a row's question with its buttons, and wait on them for it: the one it opens in, its own, and those of the rows it stands for. A card's line belongs to its
 *  project, so not to the project's main chat unless it opens there. Once they have answered it where it opens, that chat is done with it; the line stays on the list until its agent takes
 *  it off the card. */
export function standsIn(w) {
  let s = STANDS.get(w); if (s) return s;
  const card = w.src === "summary", at = opensIn(w), alt = (w.alt || []).map(a => a.th), met = card && !alt.includes(at) && answeredSince(at, Math.max(w.t || 0, askedAt(w)), { ids: [w.post, w.opens], text: w.text });
  s = new Set([...(card ? [] : [w.th, ...(w.also || [])]), ...(met ? [] : [at]), ...alt].filter(Boolean)); STANDS.set(w, s); return s;
}
/** The link of a waiting row, in the conversation it opens in: a link that names the wrong one never finds its post. A link, not a jump: it also finds a post that isn't read in yet. With
 *  `th`, the link of a named conversation: at the post only when the post is there. A line of a project that has no chat yet goes to the project's page. */
export const waitHref = (w, th) => { const at = opensIn(w), o = opensAt(w); return th && th !== at ? threadHref(th) : !o && w.focus && !S.threads.has(at) ? href("focus", w.focus) : postHref(at, o); };
export const rowWords = w => (w && (w.say || w.text)) || "";
/** A row's sentence, and with it the answer it was written for (needs_you.py said_item): `answer`, "yes", "pick", "do" or "tell", and `options` for a pick. Rows lend each other their sentence
 *  (waitingOnNow), and always through here, so the buttons belong to the words on the card. Looked up by the sentence instead, one that stood in the file twice, its options worded a little
 *  differently, had no answer and fell back to a guess (J22). */
const sentenceOf = r => { const say = (r && r.say) || "", answer = (say && r.answer) || ""; return { say, answer, options: answer && Array.isArray(r.options) ? r.options.map(String) : [] }; };
/** The answer a row's sentence was written for: {kind, options}, or null for a row in its own words. core/choices.js makes the buttons of it. */
export const answerOf = w => (w && w.say && w.answer ? { kind: w.answer, options: w.options || [] } : null);
/** An open "For you:" line as a live row: on the list for one written since the summary was made (sinceFile), and in the open chat until the summary is in (openHere). */
const askRow = p => { const st = { key: "foryou", label: "new reply for you", who: p.from, post: p }; return { th: p.th, text: liveText({ st }), t: p.t, src: "live", st, post: p.id, say: "" }; };
/** The "For you:" lines written since the summary file was made, which it can't hold yet: `rows`, those still open, as live rows, and `overtaken(post)`, whether its agent has since asked
 *  for the same step again. Without them an ask was on no list from the moment they read it (threadState), or while an agent worked in its chat, for up to half an hour (12231311ede6). */
function sinceFile(at, drop, has) {
  const rows = [], newer = new Map(), of = p => newer.get(p.th + " " + p.from) || [], overtaken = p => !!p && of(p).some(q => q.t > p.t && gaveWay(p, q));
  for (let i = S.posts.length - 1; i >= 0 && S.posts[i].t > at; i--) {
    const p = S.posts[i]; if (!isAgent(p.from) || !FOR_YOU.test(p.text || "")) continue;
    if (stepLine(p) && !has(p.id) && !isOver(p.id) && shownHere(p.th) && !(drop[p.th] && drop[p.th] * 1e3 >= p.t) && !overtaken(p) && !stepAnswered(p)) rows.push(askRow(p));
    newer.set(p.th + " " + p.from, [...of(p), p]);
  }
  return { rows, overtaken };
}
function waitingOnNow() {
  const live = liveStates(), out = [], has = new Set();
  const take = w => { const k = w.key || w.th; if (has.has(k)) return; has.add(k); out.push(w); };
  const st = S.threadStatus || {}, v = S.needsYou && !S.needsYou.absent ? S.needsYou : null;
  const drop = (v && v.brief && v.brief.dropped) || {};
  const says = new Map();   // the row whose sentence a post has: none when two rows share the post, since each then names half of it
  for (const w of (v && v.waiting) || []) if (w && !w.stale && w.post) says.set(w.post, says.has(w.post) ? null : w);
  const sayOf = st => sentenceOf(st.post && (st.key === "foryou" || st.key === "asks") && says.get(st.post.id));   // never for a run that broke: its row says what broke
  // A live row or a bar's line goes with its chat's marks, and a bar's own line waits for the run to end.
  const open = th => { const l = live.get(th); return !(l && l.busy) && shownHere(th) && !(drop[th] && drop[th] >= ((st[th] && st[th].at) || 0)); };
  // An agent can withdraw its own live question with a summary drop: a drop newer than the question settles it (a fade doesn't: the Haiku pass fades often and a person's mark only greys).
  const withdrawn = (th, l) => !!(drop[th] && l.st.post && drop[th] * 1e3 >= l.st.post.t);
  for (const [th, l] of live) if (!l.busy && !withdrawn(th, l)) take({ th, text: liveText(l), t: l.st.post ? l.st.post.t : l.d.last, src: "live", st: l.st, post: l.st.post ? l.st.post.id : null, ...sayOf(l.st) });
  // The summary's bullets are the agents' own words for what they put to the person (the person, 11071606f4d4: the card shows these), so they count as long as the summary keeps them.
  for (const f of (S.foci && S.foci.foci) || []) for (const [i, b] of ((f.summary && f.summary.needs) || []).entries()) if (b) take({ th: f.thread || f.id, text: b, t: ((((f.summary.needs_at || [])[i] || f.summary.at) || 0) * 1e3) || now(), src: "summary", focus: f.id, key: `sum:${f.id}:${i}` });
  const cardOf = s => ((v && v.cards) || []).find(c => c && c.focus === s.focus && c.text === s.text);
  // the card's line that opens where this row does: the two are one. A line stands for one ask (`took`), so a second one at it keeps a row of its own.
  const bulletAt = posts => out.find(s => { const c = s.src === "summary" && !s.took && cardOf(s); return !!c && posts.includes(c.post); });
  const absorb = (into, r) => { (into.alt = into.alt || []).push(r, ...(r.alt || [])); };
  const toBullet = (s, w) => {
    // the bullet takes the row's question post, so its Approve answers that post (root's signed box shows Yes only on a reply to an agent's post;
    // without it the bullet had Comment alone, the person, 1201005353aa: "approval buttons dont work sometimes")
    if (w.post && !s.post) { s.post = w.post; s.opens = w.opens; s.opensTh = w.opensTh || w.th; s.opensT = w.opensT; }
    Object.assign(s, sentenceOf(w), { took: true }); absorb(s, w);
  };
  const drops = r => { out.splice(out.indexOf(r), 1); };
  if (!simpleOn()) {
    // Each ask in the file stands on the page once, whatever mark its chat carries: agents are told to ask and carry on, and filing an ask is no post, so
    // neither a busy run nor a fade takes it off. It goes when they answer, an agent drops it after it was asked, or it is closed.
    const since = sinceFile(v && v.at ? Date.parse(v.at) : Infinity, drop, id => out.some(x => x.post === id)); out.push(...since.rows);
    const asks = [], had = new Set();
    for (const w of (v && v.waiting) || []) {
      const t = w && w.at ? Date.parse(w.at) : 0;
      // A row with no ask number goes when its line is closed (its own post's, or the one it opens at). A numbered ask stands while its number is open, also when a line that asked it was
      // closed as a copy of a newer one. A chat's top and the panel beside it both read these rows, so they agree (122318135b9c).
      if (!w || w.stale || !w.thread || (drop[w.thread] && drop[w.thread] * 1e3 >= t) || (!w.ask && !(w.also || []).length && (isOver(w.post) || isOver(w.opens) || since.overtaken(S.byId[w.post])))) continue;
      const row = { th: w.thread, text: rowText(w), t, src: "file", post: w.post || null, opens: w.opens, ...(w.opens_th ? { opensTh: w.opens_th } : {}), ...(w.opens_t ? { opensT: Date.parse(w.opens_t) || 0 } : {}), ...sentenceOf(w), ...(w.card ? { card: w.card } : {}), ...(w.confirmed ? { seenAt: Date.parse(w.confirmed) } : {}) };
      const same = `${w.post || w.thread}\n${row.text}`;
      const ask = { ids: [w.post, w.opens], text: row.text };
      if (had.has(same) || answeredSince(row.th, Math.max(t, row.seenAt || 0), ask) || (w.opens_th && answeredSince(w.opens_th, Math.max(Date.parse(w.opens_t) || Infinity, row.seenAt || 0), ask))) continue;   // once they've answered it, it's not waiting on them; an ask the register re-read since (confirmed) counts from that read. One asked in another chat (opens_th) is answered there too
      had.add(same); asks.push(row);
    }
    asks.sort((a, b) => b.t - a.t);
    const postsOf = w => [w.post, w.opens].filter(Boolean);
    for (const w of asks) {
      const posts = postsOf(w), s = bulletAt(posts) || out.find(x => w.card && x.src === "summary" && !x.took && x.focus === w.card.focus && x.text === w.card.text) || saidBySummary(w, out.filter(x => !x.took));   // w.card: the card's line the file says this row covers
      // the chat's own live row for the same ask: at the same post, or saying the same act from another one
      const l = out.find(x => x.src === "live" && !x.took && (posts.includes(x.post) || (x.th === w.th && ["asks", "foryou"].includes(x.st.key) && oneAsk(askOn([x.post], x.text.replace(/^[^:]{0,60}:\s*/, "")), askOn(posts, w.text)))));
      if (s) { toBullet(s, w); if (l) { drops(l); absorb(s, l); } }
      else if (l && posts.includes(l.post)) { l.took = true; absorb(l, w); }
      else { if (l) { drops(l); absorb(w, l); } out.push(w); }
    }
  }
  for (const l of out.filter(x => x.src === "live" && x.post && !x.took)) { const s = bulletAt([l.post]); if (s) { drops(l); toBullet(s, l); Object.assign(s, sentenceOf()); } }
  // A card's line that sends them to a chat for its question folds into that question's own row, never the other way: its words and its Approve then always belong together.
  for (const l of out.filter(x => x.src === "live" && x.post)) { const s = namesChat(l, out); if (s) { drops(s); absorb(l, s); } }
  if (!simpleOn()) {
    // A later Done or Told to stop on the thread doesn't settle a row: a For you line waits until they answer it (answeredSince) or an agent drops it (brief.dropped).
    const bars = [];
    for (const th of Object.keys(st)) { const s = standLine(st[th].text), t = st[th].at * 1e3; if (s.word === "needs the person" && now() - t < NEEDS_FOR && open(th)) bars.push({ th, text: s.line ? s.line[0].toUpperCase() + s.line.slice(1) : s.line, t, src: "bar" }); }   // a bar's tail is mid-sentence ("Needs the person: ribbon check…"); the row starts a sentence
    for (const w of bars.sort((a, b) => b.t - a.t)) {
      if (answeredSince(w.th, w.t, { text: w.text }) || out.some(x => (x.src !== "summary" && x.th === w.th) || (x.alt || []).some(a => a.src !== "summary" && a.th === w.th))) continue;   // a card's line that folded in stands in its project's main chat, whose own bar is another ask
      const s = saidBySummary(w, out);
      if (s) absorb(s, w); else take(w);
    }
  }
  // A card's bullet that no row lent a sentence: the one written for the bullet, only while its words are still exactly those it was written from.
  for (const s of out) if (s.src === "summary" && (!s.say || !s.post)) { const c = ((v && v.cards) || []).find(c => c && c.focus === s.focus && c.text === s.text); if (c && c.say && !s.say) Object.assign(s, sentenceOf(c)); if (c && c.post && !s.post) { s.opens = c.post; s.opensTh = c.thread; s.opensT = Date.parse(c.opens_t) || 0; } }
  // A row that opens at another row's post is the same ask put a second way, so it folds into that one. Worked out each time: it is back the moment that row goes.
  // One asked in another chat (opens_th) also folds into that chat's row, or a card's line, that opens at the same post: the question's own live row goes once they have read it.
  for (const w of [...out]) {
    const to = w.post && w.opens && w.opens !== w.post && out.find(x => x !== w && [x, ...(x.alt || [])].some(a => a.post === w.opens || (w.opensTh && w.opensTh !== w.th && a.opens === w.opens && (x.src === "summary" || x.th === w.opensTh))));
    if (to) { drops(w); absorb(to, w); }
  }
  // Two rows with one Approve are one ask. The register's row for the carpet tool's repo opened at the message that first asked and the card's line at the approval written after it, so the
  // chat asked it twice (12251956fd27). A yes with no approval line where it opens goes under the row that stands on the one its Approve opens.
  for (const w of [...out]) {
    const again = w.src !== "summary" && quotedAt(w), same = again && out.find(x => x !== w && x.post === again);   // asked again with the button: one row, the newer
    if (same) { drops(w); absorb(same, w); continue; }
    if (w.src === "summary" || (answerOf(w) || {}).kind !== "yes" || yesLine(S.byId[opensAt(w)])) continue;
    const at = opensIn(w), to = out.find(x => { const p = x !== w && S.byId[opensAt(x)]; return !!p && p.th === at && p.t >= w.t && agentish(p.from) && !!yesLine(p) && asksSame(w, p, yesLine(p)); });
    if (to) { drops(w); absorb(to, w); }
  }
  // A chat's own question is shown in its For you line, which can be half a thought out there ("Run both in a terminal", abad5, 12230323624a): the register's sentence for the same ask says
  // the whole. The chat's own ask lends it when there is one; where the chat filed several, each names a part, so one asked from another chat does; else the line stands as written.
  for (const x of out) if (x.src === "live" && !x.say && x.st && (x.st.key === "foryou" || x.st.key === "asks")) {
    const at = (x.alt || []).filter(a => a.src === "file" && a.opens === x.post), own = at.filter(a => a.th === x.th), far = at.filter(a => a.th !== x.th), one = own.length === 1 ? own[0] : far.length === 1 ? far[0] : null;
    if (one) Object.assign(x, sentenceOf(one));
  }
  const rows = {};   // a chat's second row and on need keys of their own where rows are drawn; what is put away still hangs on laterKey
  for (const w of out) if (w.src !== "summary") { rows[w.th] = (rows[w.th] || 0) + 1; if (rows[w.th] > 1) w.nth = `~${rows[w.th]}`; }
  foldSameAct(out, v && v.brief && v.brief.needs);
  return out.filter(w => !w.foldedIn).sort((a, b) => b.t - a.t);
}
// The words that carry a row's meaning, as needs_you.py's words(): three letters or more, the glue words out.
const GLUE = new Set("the and for you your with from that this then than are was were not but has have had will can its our any all into onto out off who what when where which there their them they".split(" "));
export const keyWords = t => new Set((String(t || "").toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).filter(x => !GLUE.has(x)));
/** The focus summary bullet already on the list that says this row's step, or undefined: it is on the row's thread (its focus's thread or a #thread it names) and shares three or more
 *  words, half or more of the shorter's, with the row's own words or with the sentence it is shown in (`say`): two asks that read alike on the page are one. The two are keyed apart (a bullet by its focus, a file row by its thread), so without this one step showed twice in two
 *  wordings ("Yes or no to two links on your own site" and "Decide yes or no on adding two small links on your own site", gtm-ladder; a0ad9, 112503360d00). */
function saidBySummary(w, rows) {
  const own = [w.text, w.say].filter(Boolean).map(keyWords);
  return rows.find(s => {
    if (s.src !== "summary" || !(s.th === w.th || (String(s.text || "").match(/#[\w-]+/g) || []).some(x => x.slice(1) === w.th))) return false;
    const b = keyWords(s.text);
    return own.some(a => { let n = 0; for (const x of a) if (b.has(x)) n++; return n >= 3 && n / Math.min(a.size, b.size) >= 0.5; });
  });
}
/** The card's line that sends them to this chat ("Press Approve in #chat ...") for the question it holds, or undefined. The line's own post is often the report in another chat, so the two share
 *  no post and stood as two asks. Two approvals in one chat can read alike, so the words alone don't settle it: the line is newer than the question (an older one is about the question before
 *  it), it is the only line that names the chat, the chat holds one question, and the act is the same with the words every approval has left out. */
const YES_WORDS = /\b(?:press|approve|approval|say|yes|no|post|leave)\b/gi;
/** What a line asks for, to hold against another's (model.js sameAct): without the conversations it names and the words every approval has. */
export const actOf = t => String(t || "").replace(/#[\w-]+/g, " ").replace(YES_WORDS, " ");
/** Does the approval post p, whose line is `line`, ask for what this row asks? Its Approve is then the row's (ui/quick.js rowWord), and a row that already stands on that post stands for both. */
export const asksSame = (w, p, line) => [line, stepLine(p)].some(x => [rowWords(w), w.text].some(y => sameAct(actOf(x), actOf(y))));
function namesChat(l, rows) {
  if (!l.st || !["asks", "foryou"].includes(l.st.key)) return undefined;
  const names = s => (String(s.text || "").match(/#[\w-]+/g) || []).some(x => x.slice(1) === l.th);
  const at = rows.filter(s => s.src === "summary" && s.th !== l.th && names(s)), s = at[0];
  if (at.length !== 1 || s.took || !(s.t > l.t) || rows.some(x => x !== l && x.src !== "summary" && x.th === l.th)) return undefined;
  return sameAct(actOf(l.text.replace(/^[^:]{0,60}:\s*/, "")), actOf(s.text)) ? s : undefined;
}
/** A waiting row's action with the steps the file merged into its `also` ({ask, post, action}): the file's own `shown` (needs_you.py's row_text) when it has one, so the dash and the file
 *  say one thing (a0ad9, 11250326d281); a file built before `shown` gets the simple join. A merged step shows where the row shows (a0ad9, 112503027c3b). */
export const rowText = w => {
  if (typeof w.shown === "string" && w.shown.trim()) return w.shown.trim();
  const a = String(w.action || "").trim(), more = [];
  for (const o of w.also || []) { const x = String((o && o.action) || "").trim(); if (x && !a.includes(x) && !more.includes(x)) more.push(x); }
  return [more.length && a && !/[.!?]$/.test(a) ? a + "." : a, ...more.map(x => `Also: ${x}`)].join(" ").trim();
};
/** One act of the person's that settles several threads is one thing to do (the summary's `also` names the others): those threads' rows fold into the row that carries the act, which keeps its own key, words and time, so a folded thread's Later or Not needed neither revives nor hides it.
 *  A thread whose carrying row isn't on the list stays a row of its own. A focus bullet is never folded. */
function foldSameAct(rows, briefNeeds) {
  const by = new Map(rows.filter(w => w.src !== "summary").map(w => [w.th, w]));
  for (const r of briefNeeds || []) for (const it of (r && r.items) || []) {
    const head = by.get(it.thread);
    if (!head || head.foldedIn) continue;
    for (const th of it.also || []) {
      const w = by.get(th);
      if (!w || w === head || w.foldedIn || w.folded || w.nth || rows.some(x => x !== w && x.th === th && x.src !== "summary")) continue;
      w.foldedIn = head.th; (head.folded = head.folded || []).push(w); (head.also = head.also || []).push(th);
    }
  }
}
/** Blocked on the person, or an agent would like their thoughts while the work goes on (the person, 112814511023: "there are sometimes where
 *  it's more of like hive is still working but would appreciate your thoughts or something. VS actually blocked"). Blocked: every row the
 *  register, a status bar or a focus summary puts to them; a run that stopped in trouble; a post with a "For you:" line or that closed on
 *  "Needs the person:", "Blocked:" or a "Waiting:" that names them; a thread whose bar says it needs them. Anything else (a question, or a
 *  reply to them, that closed on Done or a Waiting on someone else) is "thoughts". A row that folds in a blocked one is blocked. */
const NAMES_THEM = /\b(?:the person|you|your)\b/i, STOPS = new Set(["needs the person", "blocked"]);
export function waitKind(w) {
  if (!w) return "blocked";
  if ((w.folded || []).some(x => waitKind(x) === "blocked")) return "blocked";
  if (w.src !== "live") return "blocked";
  const st = w.st || {}; if (st.key !== "asks" && st.key !== "foryou") return "blocked";
  const p = st.post || (w.post && S.byId[w.post]); if (!p) return "blocked";
  const t = displayText(p); if (FOR_YOU.test(t)) return "blocked";
  const b = stRead(p.reason).state || stRead(t).state;
  if (b && (STOPS.has(b.kind) || (b.kind === "waiting" && NAMES_THEM.test(b.tail)))) return "blocked";
  const bar = (S.threadStatus || {})[w.th], bs = bar && bar.at * 1e3 >= p.t - 30 * MIN ? stRead(bar.text).state : null;   // a bar set with the post (agents set it just before)
  return bs && STOPS.has(bs.kind) ? "blocked" : "thoughts";
}
export const isBlocked = w => waitKind(w) === "blocked";
/** Older things leave the needs-you list and fold into one "Stuff to address" group, to go through with an agent when the person has time
 * (the person, 11081245f002: needs-me piles up, and often it went obsolete or is no longer the focus). How old is older depends on how
 * fast that work moves (the person, 110813526b10): an ask on work that moved on a lot since (MOVED posts in its conversation or its
 * focus's) is likely obsolete after FAST_FOR; on quiet work it stays relevant, just not first, and leaves the count after RECENT_FOR. */
export const RECENT_FOR = 2 * DAY, FAST_FOR = DAY, MOVED = 15;
let pace = null, paceAt = null;
const paceMemo = () => { const at = readsNow(); if (!pace || !sameReads(paceAt, at)) { pace = new Map(); paceAt = at; } return pace; };
/** Posts since t in w's conversation and the other conversations of its focus. */
function movedSince(w) {
  const m = paceMemo(), k = (w.key || w.th) + "@" + w.t; if (m.has(k)) return m.get(k);
  const tags = (S.foci && S.foci.tags) || {}, fid = w.focus || tags[w.th];
  const ths = new Set([w.th]); if (fid) for (const [th, f] of Object.entries(tags)) if (f === fid) ths.add(th);
  let n = 0;
  for (const th of ths) { const d = S.threads.get(th); if (!d) continue; for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > w.t; i--) n++; }
  m.set(k, n); return n;
}
/** Why w is older: "moved" (the work went on without it, likely obsolete), "quiet" (old, on work that's been quiet), or null.
 *  With the queue on age doesn't count: "next" for one past the first FRONT. */
export function olderWhy(w) {
  if (queueOn()) return queue().ids.has(askId(w)) ? null : "next";
  const why = olderOne(w);
  return why && (w.folded || []).every(olderOne) ? why : null;   // a row is as recent as the newest thread folded into it
}
function olderOne(w) {
  if (!w.t) return null;
  const age = now() - w.t;
  if (age < FAST_FOR) return null;
  if (movedSince(w) >= MOVED) return "moved";
  return age >= RECENT_FOR ? "quiet" : null;
}
export const isOlder = w => !!olderWhy(w);
/** What waits on the person now: the list without the older ones. */
// Both are kept per board state like waitingOn's own list: the badge, Home, the rail and each project card ask for them on one draw, and each
// refiltered the whole list through isOlder, 117 ms a call on a busy board (a43dd's profile, 2026-11-30). Handed out as copies.
let split = null, splitAt = null;
const splitNow = () => { const at = readsNow(); if (!split || !sameReads(splitAt, at)) { split = { now: [], older: [] }; for (const x of waitingOn()) (isOlder(x) ? split.older : split.now).push(x); splitAt = at; } return split; };
export const waitingNow = () => splitNow().now.slice();
/** The "Stuff to address" group: waiting, but past its time (olderWhy), newest first; with the queue on, what comes after the first FRONT, in its order. */
export const waitingOlder = () => splitNow().older.slice();
/** The one number: how many things wait on the person now (the older ones are in Stuff to address, not counted). */
export const needsN = () => waitingNow().length;
/** The count split for the new look's side list: what blocks on the person, and where their thoughts are welcome. */
export const needsKinds = () => { const w = waitingNow(), b = w.filter(isBlocked).length; return { blocked: b, thoughts: w.length - b }; };
/** Whether the count can be trusted yet: without the focuses (Later, Not needed, each focus's asks) and the summary it is a different number, 11 where the answer was 5.
 *  So is it before the older board and log are in (S.history): 2 where the answer was 5. The Chat badge is on every page, so it asks for both (at most every 20 s and 5 min); a page outside Chat doesn't load them itself.
 *  And before the thread marks and status bars: a faded thread counts until the marks say it's faded, 6 where the answer was 5 (R62). */
export const needsKnown = () => S.waitsIn.meta && S.waitsIn.status && S.history && (simpleOn() || (S.foci !== undefined && S.needsYou !== undefined));
/** {recent, older}: the count and the size of Stuff to address. */
export const needsSplit = () => { const w = waitingOn(), recent = w.filter(x => !isOlder(x)).length; return { recent, older: w.length - recent }; };
/** Whether this thread is on the list: the rail's Needs you group and the one count read the same answer. */
/** Does this conversation itself wait on the person (a live ask, a Needs line, a state word, a project card's line that opens here)? */
// The rail asks this up to 4 times per conversation per draw (1,600 on the live board): the set of conversations on the list is made once per read (a4106, a43dd: 240-315 ms of each 330-460 ms draw).
let onSet = null, onAt = null;
export const waitsOn = th => {
  const at = readsNow();
  if (!onSet || !sameReads(onAt, at)) { onSet = new Set(); onAt = at; for (const w of waitingNow()) for (const x of standsIn(w)) onSet.add(x); }
  return onSet.has(th);
};
/** Every row of the list that stands in this conversation (standsIn), in the list's order, its own first: {where: "now" | "older" | "later" | "moot" | "aside", text, say, src, st, t, off, w},
 *  each in the words it has here. t: when it was asked, as the list says it in the chat the row opens in. off: when it was put away, in ms. */
export function waitsIn(th) {
  const mine = x => x.src !== "summary" && (x.th === th || (x.also || []).includes(th)), rows = all();
  return [...rows.filter(mine), ...rows.filter(x => !mine(x) && standsIn(x).has(th))].map(w => {
    const e = laterOf(w), own = (w.src !== "summary" && w.th === th ? w : (w.folded || []).find(x => x.th === th) || (w.alt || []).find(a => a.th === th)) || w;
    // w: the list's item, so the chat's top puts off or brings back the same thing its row on the list does (HA-12)
    return { where: e ? (e.what === "later" ? "later" : e.what) : isOlder(w) ? "older" : "now", text: own.text || w.text || "", say: (own.text ? own.say : w.say) || "", src: own.src, st: own.st || null, t: askedAt(th === opensIn(w) ? w : own), off: e ? (e.at || 0) * 1e3 || 1 : 0, w };
  });
}
/** This conversation's place on the list, for its row there (model.js threadStand): of its rows the first in the count, else the first past it, else the first put away; null when it has none.
 *  where is "now" exactly when waitsOn(th) is true, so the row and the count can't disagree. */
export function waitOf(th) { const r = waitsIn(th); return r.find(x => x.where === "now") || r.find(x => x.where === "older") || r[0] || null; }
/** The same for the top of the open conversation (its bar, the panel's name beside it, a phone's title). With the queue on, an ask past the first FRONT is only next in line: it is still
 *  open, and the panel lists it under "Blocked on you". So the top has it as "now" and says Needs you, where "Working" read as nothing to do (the person, 12231311ede6). The rows of the
 *  list, the rail's groups and the badge stay with waitOf and the count. Until the summary is in, it goes by the chat's own open asks (openHere): such a row has no `w`, so it
 *  has no Later or Not needed yet. */
export function headWait(th) {
  const w = waitOf(th); if (w && w.where === "now") return w;
  const open = (queueOn() && w && w.where === "older" && waitsIn(th).find(x => x.where === "older" && asksThem(x.st))) || (openHere(th) || []).find(x => queueOn() || !isOlder(x));
  return open ? { ...open, where: "now" } : w;
}
/** A conversation's own open asks, for its top and the panel beside it until the summary is in (also when its read failed): every "For you:" line still open, read or not,
 *  less what was put away, as live rows, newest first. The card over the messages drops an ask once it was on screen, so without the summary's rows an open one stood nowhere and the top
 *  read Working (122318135b9c). null once the summary is in, and on a Hive that has none: the top goes by the list there. null too before the closed lines and the projects are read: one that
 *  was closed or put away would show for a moment. */
export function openHere(th) {
  if (simpleOn() || (S.needsYou && !S.needsYou.failed) || !S.waitsIn.meta || fociUnread() || !shownHere(th)) return null;
  const o = openFor(th, { seen: false });
  return (o ? o.items : []).map(askRow).filter(w => !laterOf(w) && !putAwayIn(th, w.st.post)).sort((a, b) => b.t - a.t);
}
/** Whether this post's ask is put away: by its own post, or by its words as another row of the list. One put away as the summary's row hangs on that row's post, often the message that
 *  started the work, and one put away as a card's line on the line, in its project's name: that row is among this conversation's own (waitsIn). A put-away older than the post doesn't count. */
export function putAwayIn(th, p) {
  const step = stepLine(p), same = (text, at, ...on) => at >= p.t && !!step && oneAsk(askOn(on, String(text || "").replace(/^[^:]{0,60}:\s*/, "")), lineOf(p));
  return ((S.foci && S.foci.later) || []).some(e => e && (e.key === "p:" + p.id || (e.th === th && same(e.text, (e.at || 0) * 1e3, String(e.key).replace(/^p:/, ""))))) || waitsIn(th).some(x => x.off && (x.w.post === p.id || opensAt(x.w) === p.id || same(x.text, x.off, x.w.post, opensAt(x.w))));
}
export const asksThem = st => !st || st.key === "asks" || (st.key === "foryou" && !!st.post && !!stepLine(st.post));   // a question or a For you step, or a row of the summary's or a bar's; not an unread reply, nor a run that broke
/** A stop that asked the person (its line "Needs the person: …", post `id` of `th` at `t` ms) and whose ask they, or an agent, put away: nothing of this conversation shows on the
 *  list, and this very post's ask is put away there. The home's Latest line then doesn't draw it as an ask (ui/tracks.js; the person's wants, 12212035995a). Another ask's words are never
 *  compared here: one word ("don't", "v2.1") turns an ask, and an open one must not hide. Only where the put-away match is on (S.foci.same). */
export function stopPutAway({ id, th, t }) {
  if (!(S.foci && S.foci.same) || !th) return false;
  const names = x => (String(x || "").match(/#[\w-]+/g) || []).includes("#" + th), mine = all().filter(w => w.th === th || standsIn(w).has(th) || names(w.text));
  // one folded as a copy: the ask it copies may still be open
  if (mine.some(w => { const e = laterOf(w); return !e || e.aside === "copy"; })) return false;
  if (id && mine.some(w => w.post === id && w.src === "live")) return true;
  return !!id && (S.foci.later || []).some(e => e && e.key === "p:" + id && e.at * 1e3 >= t);
}
/** Where the one line and the badge send the person: Yours, cut to what waits (views/yours.js), in every build and mode. */
export const needsHref = () => "#yours/waits";
