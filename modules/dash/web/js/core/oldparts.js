// The older part of the board and the log (everything before the last day). Every page load used to fetch all of it again, 28 MB each, though
// none of it changes. The Hive names it in parts of about 8 MB by their content (/api/old-parts, dash.py old_parts); a part once read is kept
// on this device, so a load fetches only the parts it lacks and the piece after the last one. A part whose words were edited has a new name, so
// a stale one is never used (short=1: posts older than a week come with only the start of their text, core/oldtext.js), and one that is no longer named is deleted. Sign-out and another sign-in delete them all (offline.js forget).
import { PARTS, whose, whoNow } from "./offline.js";

const AT_ONCE = 3;
// A worker (partsreader.js) reads the kept parts while the page is still starting: on the page itself that took 4 s of a 9 s opening (Chrome slowed 3 times, 2027-01-02).
// It hands one over only when asked, and oldParts asks only after openParts has said whose they are. Dropped once the parts are in, for another sign-in, after a minute, and when it says nothing in 4 s (its script never came): the page then reads them itself.
let ahead = null;
const drop = () => { if (!ahead) return; const a = ahead; ahead = null; clearTimeout(a.timer); a.w.terminate(); for (const go of a.waits.values()) go(null); };
if (typeof Worker !== "undefined" && typeof caches !== "undefined") try {
  const w = new Worker(new URL("./partsreader.js", import.meta.url)), waits = new Map();
  w.onmessage = e => { if (e.data.ready) { if (ahead) { clearTimeout(ahead.timer); ahead.timer = setTimeout(drop, 60000); } return; } const go = waits.get(e.data.key); waits.delete(e.data.key); if (go) go(e.data.b); };
  w.onerror = e => { e.preventDefault(); drop(); };   // the page reads them itself
  ahead = { w, waits, timer: setTimeout(drop, 4000) }; w.postMessage({ cache: PARTS });
} catch (e) {}
/** A kept part's bytes from the worker. null: it has none, or there is no worker. */
const fromAhead = key => ahead ? new Promise(go => { const k = new URL(key, document.baseURI).href; ahead.waits.set(k, go); ahead.w.postMessage({ key: k }); }) : null;
export const GUIDES = "old-parts/guide/";   // the build guides opened here (preview/guidecopy.js), which stay when the parts below are tidied
/** The kept parts, or null: no Cache API on a plain http page, or this sign-in isn't one that may keep them. Another owner's parts go first. */
// One at a time: on a first visit the old parts, the figures and the home page all ask at once. Each found no owner and deleted the cache, and Safari's engine then
// lost what was kept next in about one first visit in three (2027-01-02). An empty cache is nobody's: it is used as it is.
let turn = Promise.resolve();
export async function openParts(may) { const who = await whose(); return turn = turn.then(() => openOne(who, may)); }
async function openOne(who, may) {
  try {
    if (!who || !may() || typeof caches === "undefined") return null;
    let c = await caches.open(PARTS); const had = await c.match("old-parts/who"), is = had && await had.text();
    if (is === who) return c;
    if (had || (await c.keys()).length) { drop(); await caches.delete(PARTS); c = await caches.open(PARTS); }
    await c.put("old-parts/who", new Response(who));
    return c;
  } catch (e) { return null; }
}
/** The same cache to read from when the Hive can't be asked: only while it belongs to whoever the page is shown for (the kept chats' owner after a load with no connection). */
export async function keptParts() {
  try { const w = whoNow(); if (!w || typeof caches === "undefined" || !await caches.has(PARTS)) return null; const c = await caches.open(PARTS), had = await c.match("old-parts/who"); return had && await had.text() === w ? c : null; } catch (e) { return null; }
}
async function one(jget, c, path, [from, upto, tag]) {
  const key = "old-parts/" + tag, plain = `${path}?from=${from}&upto=${upto}`;
  if (c) try { let b = await fromAhead(key); if (!b) { const had = await c.match(key); b = had && await had.arrayBuffer(); } if (b) return JSON.parse(new TextDecoder().decode(b)); } catch (e) {}   // unreadable: read it again. Not json(): that took 2.1 s for 20 parts where this takes 1.4 (Chrome slowed 3 times, 2027-01-02)
  let v;
  try { v = await jget(plain + "&part=" + tag); } catch (e) { if (e.status !== 409) throw e; return jget(plain); }   // 409: edited since the list was made
  if (c && v.start === from && v.offset === upto) c.put(key, new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } })).catch(() => {});   // a full device: it is read again next time
  return v;
}
/** What the parts before those bytes are called. Asked for on its own as soon as the first read says where they end: the page's first draw comes next, and the answer can be on its way meanwhile. */
export const partNames = (jget, boardUpto, logUpto) => jget(`/api/old-parts?board=${boardUpto}&log=${logUpto}&short=1`);
/** The board's and the log's items before those bytes, as [{items}, {items}], null for one whose upto is 0. may(): whether this sign-in may keep them. */
export async function oldParts(...a) { try { return await readParts(...a); } finally { drop(); } }
async function readParts(jget, boardUpto, logUpto, may, names = null) {
  const all = [["/api/board", boardUpto], ["/api/log", logUpto]], whole = () => Promise.all(all.map(([p, n]) => n ? jget(`${p}?from=0&upto=${n}`) : null));
  const c = await openParts(may);   // null: the same parts, none kept
  let v; try { v = await (names || partNames(jget, boardUpto, logUpto)); } catch (e) { return whole(); }
  const lists = [v.board, v.log]; if (!lists.every(Array.isArray)) return whole();
  const jobs = [], out = all.map(() => []);
  all.forEach(([p, n], i) => {
    if (!n) return;
    lists[i].forEach((r, k) => jobs.push(async () => { out[i][k] = (await one(jget, c, p, r)).items; }));
    const end = lists[i].length ? lists[i][lists[i].length - 1][1] : 0, k = lists[i].length;
    if (end < n) jobs.push(async () => { out[i][k] = (await jget(`${p}?from=${end}&upto=${n}`)).items; });
  });
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let j; (j = jobs.shift());) await j(); }));
  if (!c) return all.map(([, n], i) => n ? { items: out[i].flat() } : null);
  const named = new Set(["who", "usage", "home", ...lists.flat().map(r => r[2])]);
  c.keys().then(ks => Promise.all(ks.filter(k => !k.url.includes("/" + GUIDES) && !named.has(k.url.split("/").pop())).map(k => c.delete(k)))).catch(() => {});
  return all.map(([, n], i) => n ? { items: out[i].flat() } : null);
}
