// E207: the chats this phone last read, kept so it can open them with no connection. Each time a conversation is open and its messages
// change, its last posts (with its name and status bar) go into localStorage on this device only; the 5 most recently read are kept.
// With no answer from the Hive and nothing read yet, store.js loads them in place of the board and the app turns read only (can() is false
// for every write) until a read works again. sw.js keeps the page itself (E85); this keeps what was on it.
const KEY = "hive.lastRead", THREADS = 5, POSTS = 80, TEXT = 20000, BYTES = 1_500_000, MAX_AGE = 14 * 864e5;   // kept no longer than 14 days
const KEEP = ["id", "at", "from", "to", "thread", "text", "tags", "end", "reason", "files", "model", "effort", "via", "reply_to", "side_of", "highlight", "parent", "relay_of", "relay_by", "relay_why", "stop"];   // the board's own fields; not what the pages add to a post

function readAll() { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && Array.isArray(v.threads) ? v : null; } catch (e) { return null; } }
// A kept row is used only when it has the shape remember() writes; anything else (an older version, a hand edit, a cut-off write) is skipped.
const goodPost = p => p && typeof p === "object" && typeof p.id === "string" && typeof p.at === "string" && !isNaN(Date.parse(p.at))
  && (p.text == null || typeof p.text === "string") && (p.from == null || typeof p.from === "string") && (p.tags == null || Array.isArray(p.tags)) && (p.files == null || Array.isArray(p.files));
const goodRow = r => r && typeof r === "object" && typeof r.th === "string" && r.th && Array.isArray(r.posts) && (r.meta == null || typeof r.meta === "object");
// Who signed in when the copy was kept (/api/app "who": a hash of the route and the sign-in). A different one reading this device drops it.
let owner = null, known; const ready = new Promise(r => { known = r; });
/** Who is signed in, once /api/app has said (oldparts.js keeps nothing before that); null after 5 s without an answer. */
export const whose = () => Promise.race([ready.then(() => owner), new Promise(r => setTimeout(() => r(owner), 5000))]);
export function setOwner(w) { if (!w) return; owner = w; known(); const v = readAll(); if (v && v.who !== w) forget(); dropPages(w); }   // a copy with no owner goes too
/** Who the entries on an agent's page are kept for (rich/keep.js): the one signed in, or while the kept chats are on the screen the one they belong to. */
let shownFor = ""; export const whoNow = () => owner || shownFor;
export const PAGE = "page:";
// The entries somebody else left on this device go. They stay when the same person's sign-in runs out: the Hive has no other copy of them.
function dropPages(w) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PAGE)) { let who; try { who = JSON.parse(localStorage.getItem(k)).who; } catch (e) {} if (who !== w) localStorage.removeItem(k); } } catch (e) {}
}
const slim = p => { const o = {}; for (const k of KEEP) if (p[k] != null) o[k] = k === "text" ? String(p[k]).slice(0, TEXT) : p[k]; return o; };

let lastSig = "";
/** Keep thread th as it reads now. d: the store's thread entry (S.threads.get(th)); meta: its name, the person's title and its status bar. */
export function remember(th, d, meta) {
  if (!owner || !th || !d || !d.posts || !d.posts.length) return;   // nothing is kept until /api/app has said who is signed in
  if (d.posts.slice(-POSTS).some(p => p.cut)) return;   // only its start is here yet (oldtext.js): kept once the rest is
  const last = d.posts[d.posts.length - 1], sig = th + "\n" + last.id + "\n" + d.posts.length + "\n" + JSON.stringify(meta || {});
  if (sig === lastSig) return; lastSig = sig;
  const was = readAll(), all = was && was.who === owner ? was : { threads: [] };
  const row = { th, at: Date.now(), meta: meta || {}, posts: d.posts.slice(-POSTS).map(slim) };
  let list = [row, ...all.threads.filter(r => r && r.th !== th)].slice(0, THREADS);
  // Over the size cap (long chats): drop the oldest kept chats, then trim the oldest posts, so the write still fits.
  for (;;) {
    const s = JSON.stringify({ v: 1, saved: Date.now(), who: owner, threads: list });
    if (s.length <= BYTES || !list.length) { try { localStorage.setItem(KEY, s); } catch (e) { if (list.length > 1) { list = list.slice(0, -1); continue; } } return; }
    if (list.length > 1) list = list.slice(0, -1); else { const p = list[0].posts; if (p.length <= 5) return; list[0] = { ...list[0], posts: p.slice(Math.ceil(p.length / 4)) }; }
  }
}
/** The kept chats, newest read first, or null when none are kept. */
export function keptCopy() {
  const v = readAll(); if (!v) return null;
  if (!(Date.now() - Number(v.saved) < MAX_AGE)) { forget(); return null; }
  const threads = v.threads.filter(goodRow).map(r => ({ ...r, meta: r.meta || {}, posts: r.posts.filter(goodPost) })).filter(r => r.posts.length);
  if (threads.length) shownFor = v.who || "";
  return threads.length ? { ...v, threads } : null;
}
/** Forget them, and the older board and log and the home page (modules/front) kept beside them (sign-out, or the person's own clear). */
export const PARTS = "hive-old-parts";   // oldparts.js's cache; sw.js leaves it alone
export function forget() { lastSig = ""; try { localStorage.removeItem(KEY); } catch (e) {} try { caches.delete(PARTS).catch(() => {}); } catch (e) {} forgetHome().catch(() => {}); }
async function forgetHome() { for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) if (/^\/home\/([a-z0-9-]+\/)?$/.test(new URL(r.url).pathname)) await c.delete(r); } }
