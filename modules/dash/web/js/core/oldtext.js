// The words of old posts that the page doesn't hold. A load brings only the start of a post older than three weeks (dash.py short_text; the post
// carries cut: 1), since nearly nobody reads them and they were half of what a load read. A conversation's are read when it is opened, single
// posts when they are drawn elsewhere, and a search asks the Hive which old posts hold a word in the part left out.
import { S, emit, jget } from "./store.js";

const AGAIN = 30000, MOST = 200, WORDS = 40, KEEP = 60000;
const NONE = new Set();
let ver = 0;
const chats = new Map(), late = new Map(), found = new Map();   // chat -> its read under way or when it failed; post id -> when its read failed; word -> {ids} or {busy} or {bad}, and used: when it was last looked for
/** Counts up each time words arrive: part of the key of anything kept from posts' text or from a search. */
export const textVer = () => ver;
const told = () => { ver++; S.ver++; emit({ older: true }); };
const WORKED = ["cut", "lc", "disp", "dev", "step", "wants", "lv", "met"];   // what the page works out from a post's text and keeps on it
function fill(got) {
  let n = 0;
  for (const id of Object.keys(got)) { const p = S.byId[id]; if (p && p.cut) { p.text = got[id]; for (const k of WORKED) delete p[k]; const d = S.threads.get(p.th); if (d) d.lvN = 0; n++; } }
  return n;
}
const holds = th => { const d = S.threads.get(th); return !!d && d.posts.some(p => p.cut); };
/** Reads the rest of a conversation's old posts. Resolves true once none is cut, false when the Hive didn't answer. */
export function fillThread(th) {
  if (!holds(th)) return Promise.resolve(true);
  const c = chats.get(th); if (c && c.busy) return c.busy; if (c && Date.now() - c.bad < AGAIN) return Promise.resolve(false);
  const left = () => (S.threads.get(th) || { posts: [] }).posts.filter(p => p.cut).map(p => p.id);
  const busy = (async () => {
    try {
      fill(await jget("/api/old-text?thread=" + encodeURIComponent(th)));
      const more = left(); for (let i = 0; i < more.length; i += MOST) fill(await jget("/api/old-text?ids=" + more.slice(i, i + MOST).join(",")));   // the board has them under another chat's name
      if (left().length) throw new Error();
      chats.delete(th); told(); return true;
    } catch (e) { chats.set(th, { bad: Date.now() }); told(); return false; }
  })();
  chats.set(th, { busy, again: !!c }); return busy;
}
/** The rest of a cut post was asked for and didn't come; again() asks once more. */
export const restMissing = p => !!p.cut && !(chats.get(p.th) || {}).busy && (!!chats.get(p.th) || (late.get(p.id) || 0) < 0);
export const again = p => { chats.delete(p.th); late.delete(p.id); fillIds([p.id]); };
/** Its words are on the way: the conversation waits for them instead of drawing starts that grow. Not when it was drawn already and they are asked for once more. */
export const threadFilling = th => { const c = chats.get(th); return !!c && !!c.busy && !c.again; };

let asked = new Set(), timer = 0;
/** Reads the rest of single posts, those of one drawing together. */
export function fillIds(ids) {
  for (const id of ids) { const p = S.byId[id]; if (p && p.cut && !(Date.now() - Math.abs(late.get(id) || 0) < AGAIN)) asked.add(id); }
  if (asked.size && !timer) timer = setTimeout(send, 50);
}
async function send() {
  const all = [...asked]; asked = new Set();
  for (const id of all) late.set(id, Date.now());   // on its way, or failed: not asked again for a while
  try {
    let n = 0; for (let i = 0; i < all.length; i += MOST) n += fill(await jget("/api/old-text?ids=" + all.slice(i, i + MOST).join(",")));
    for (const id of all) if (S.byId[id] && S.byId[id].cut) { late.set(id, -Date.now()); n++; }   // the Hive has no more of it
    if (n) told();
  } catch (e) { for (const id of all) late.set(id, -Date.now()); told(); }   // below 0: it failed
  timer = 0; if (asked.size) fillIds([...asked]);
}

/** The ids of old posts with the word in the part this page lacks, or null while the Hive looks. A word of one letter, or a tag, has none. */
export function wordHits(w) {
  w = String(w || "").toLowerCase(); if (w.trim().length < 2 || w.startsWith("tag:")) return NONE;
  const f = found.get(w), now = Date.now(); if (f) f.used = now;
  if (f && (f.ids || f.busy || now - f.bad < AGAIN)) return f.ids || (f.busy ? null : NONE);
  if (!S.history) return null;   // the older messages come first
  if (found.size >= WORDS) for (const [k, o] of found) if (now - o.used > KEEP && !o.busy) found.delete(k);   // never one of a search that is on the screen: it would be asked for again without end
  found.set(w, { busy: true, used: now }); words.push(w); if (words.length === 1) setTimeout(look, 0);
  return null;
}
let words = [];
/** The words of one drawing are asked for together: the Hive reads its board through once. */
async function look() {
  const all = words; words = [];
  for (let i = 0; i < all.length; i += WORDS) {
    const some = all.slice(i, i + WORDS), put = o => { for (const w of some) found.set(w, { used: Date.now(), ...o(w) }); };
    try {
      const got = await jget("/api/old-words?" + some.map(w => "w=" + encodeURIComponent(w.slice(0, 200))).join("&"));
      if (!got || typeof got !== "object" || Array.isArray(got)) throw new Error();
      put(w => ({ ids: new Set(got[w.slice(0, 200)] || []) }));
    } catch (e) { put(() => ({ bad: Date.now() })); }
    told();
  }
}
/** Whether a cut post holds the word in the part left out. */
export const inRest = (p, w) => { if (!p.cut) return false; const s = wordHits(w); return !!s && s.has(p.id); };
/** A search for these words still waits for the Hive. Asks for all of them at once, so call it before looking through the posts. */
export const wordsBusy = ws => ws.map(wordHits).includes(null);
/** The Hive didn't answer for one of these words: older messages may hold it. It is asked again after a while, or at once with wordsAgain. */
export const wordsBad = ws => ws.some(w => (found.get(String(w).toLowerCase()) || {}).bad > 0);
export const wordsAgain = () => { for (const [k, o] of found) if (o.bad) found.delete(k); told(); };
