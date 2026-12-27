// Which chats hold an answer the person hasn't seen: their last message there was answered while the chat wasn't open (everyday E521).
// The inbox can't say it: it holds only what is addressed to them, and a plain reply in their own chat isn't. Counted are the posts agents
// made after the person's own last message, up to the next post from anyone else: a keeper's round days later is no answer to them.
import { S, can, post } from "./store.js";
import { isAgent } from "./model.js";
import { now, DAY } from "./format.js";

const KEY = "h2.answers", KEEP = 14 * DAY, PAUSE = DAY;   // a day with no post ends an answer
// from: when this browser first looked, so an old Hive doesn't light up all at once; at: when each chat was last open here
const V = (() => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.from && v.at) return v; } catch (e) {} return { from: now(), at: {} }; })();
const save = () => { for (const k of Object.keys(V.at)) if (V.at[k] < now() - KEEP) delete V.at[k]; try { localStorage.setItem(KEY, JSON.stringify(V)); } catch (e) {} };
save();
addEventListener("storage", e => { if (e.key !== KEY) return; try { Object.assign(V.at, JSON.parse(e.newValue).at); } catch (x) {} });   // read in another tab

/** When the last post of the answer to the person's own last message came, or 0. Kept on the thread by its post count, as the list asks on every draw. */
function answeredAt(d) {
  const n = d.posts.length; if (d.ansN === n && d.ansL === d.posts[n - 1]) return d.ans;
  let t = 0, i = n;
  if (d.lastYou) {
    for (; i > 0 && d.posts[i - 1].t > d.lastYou; i--);
    for (; i < n; i++) { const p = d.posts[i]; if (isAgent(p.from)) { if (t && p.t - t > PAUSE) break; t = p.t; } else if (p.from !== "dash") break; }
  }
  d.ansN = n; d.ansL = d.posts[n - 1]; return (d.ans = t);
}
/** An answer nobody has seen yet. S.opened is when each chat was last open on any of the person's devices, from the server. */
export function newAnswer(th) {
  const d = S.threads.get(th); if (!d || !d.posts.length) return false;
  const t = answeredAt(d);
  return t > Math.max(V.from, V.at[th] || 0, (S.opened && S.opened[th]) || 0) && t > now() - KEEP;
}
/** The chat is on the screen. told: the open itself was already sent; an answer that lands while they watch is sent as a stay, so their other devices don't mark it. */
export function sawChat(th, told) {
  const d = S.threads.get(th); if (document.hidden || !d) return;
  const fresh = newAnswer(th); if (!fresh && !told) return;
  V.at[th] = d.last; save();   // up to the newest post they could see, in the board's own time: this device's clock may be off
  if (fresh && !told && can("post")) post("/api/opened", { thread: th, stay: true }).catch(() => {});
}
