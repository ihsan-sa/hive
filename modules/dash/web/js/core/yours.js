// Yours: one serial stream of every exchange the person had, built from the board alone with the same classification Chat's For you uses:
// what they said, everything addressed to them, and the closing word of each finished run that worked for them (model.js closingPosts).
// Newest first. The Yours page (views/yours.js) draws it with a day heading and a thin rule at each change of conversation; Chat's @ question
// looks here before it asks an agent. Pure: no fetch, no DOM.
import { S } from "./store.js";
import { inRest, wordsBusy } from "./oldtext.js";
import { SHOW, SIDE_THREAD, postKind, closingPosts, displayText, chatText, threadTitle, isSystemThread, isOver } from "./model.js";
import { dayName, mdPlain, drawnWords } from "./format.js";

const Y = { sig: "", rows: [] };
const ended = () => { let n = 0; for (const s of S.sessions) if (s.end) n++; return n; };

/** The person's exchanges, newest first. Cached until the board or a run's end changes it. */
export function yoursPosts() {
  const sig = S.posts.length + ":" + ended() + ":" + (S.posts.length ? S.posts[S.posts.length - 1].id : "");
  if (sig === Y.sig) return Y.rows;
  const closing = closingPosts(), rows = [];
  for (const p of S.posts) {
    if (p.th === SIDE_THREAD || isSystemThread(S.threads.get(p.th))) continue;
    if (postKind(p) === SHOW.you || closing.has(p.id)) rows.push(p);
  }
  rows.sort((a, b) => b.t - a.t);
  Y.sig = sig; Y.rows = rows;
  return rows;
}

/** When the person last said something in each conversation (thread -> time), one pass over the board, cached like yoursPosts.
 *  "Answered" checks used S.posts.some() per row, a full board scan for each of ~200 rows on every 1.5 s poll: the project page
 *  froze for about a second at a time on the live board (the person, 112914597d08: "the hive dashboard is rlly slow"). */
const PT = { sig: "", at: new Map() };
export function personLastAt(th) {
  const sig = S.posts.length + ":" + (S.posts.length ? S.posts[S.posts.length - 1].id : "");
  if (sig !== PT.sig) { const m = new Map(); for (const q of S.posts) if (q.from === "person" && !(m.get(q.th) >= q.t)) m.set(q.th, q.t); PT.sig = sig; PT.at = m; }
  return PT.at.get(th);
}
/** The person said something in p's conversation after p. */
export const answeredAfter = p => { const t = personLastAt(p.th); return t != null && t > p.t; };
/** Still something to read or answer: no word from the person after it, and its ask isn't over (closed by an agent, or judged done). */
export const stillStands = p => !answeredAfter(p) && !isOver(p.id);

/** Plain text of an exchange, as the stream and the search see it. */
// The "yes:" the signed box asks for in front of an approval is for the machine that checks it, not for reading back.
// The starter's note on an answer it relayed (core/starter.py relay_final) stays in the conversation; a one-line row starts at the answer itself.
const RELAY_HEAD = /^\s*\(This run ended without posting[^)]*\)\s*/i;
// A drawn block is named before mdPlain takes the backticks off: after that its source can't be told from words (a page showed as "<title>...<style>").
export const yoursText = p => { const c = drawnWords(chatText(p) || ""), t = mdPlain(p.via === "relay" ? c.replace(RELAY_HEAD, "") : c); return p.from === "person" && p.via === "word-shell" ? t.replace(/^\s*yes:\s*(\S)/i, (m, c) => c.toUpperCase()) : t; };

/** The exchanges that hold every word of q (in the text, the author or the conversation's name). */
export function yoursSearch(q, rows = yoursPosts()) {
  const ws = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!ws.length) return rows;
  wordsBusy(ws); return rows.filter(p => { const t = (mdPlain(displayText(p) || "") + " " + p.from + " " + threadTitle(p.th)).toLowerCase(); return ws.every(w => t.includes(w) || inRest(p, w)); });
}

/** The stream as items to draw: {day} at each new day, {thread, name} at each change of conversation within it, {post} for each exchange. */
export function yoursItems(rows) {
  const out = []; let day = null, th = null;
  for (const p of rows) {
    const d = dayName(p.t);
    if (d !== day) { out.push({ day: d, key: "day:" + d }); day = d; th = null; }
    if (p.th !== th) { out.push({ thread: p.th, name: threadTitle(p.th), key: "th:" + d + ":" + p.th }); th = p.th; }
    out.push({ post: p, key: "y:" + p.id });
  }
  return out;
}
