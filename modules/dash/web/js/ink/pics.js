// The person's own pictures on a sheet (Insert photo, a pasted or dropped image): a picture is an item in the sheet's strokes,
// {id, k: "pic", p: [[x0, y0, 0], [x1, y1, 0]], src: "pic:<key>"} while unsent, so the lasso moves, resizes, copies and undoes it
// as it does ink. Its file waits in this browser (IndexedDB, as an unsent stroke waits in localStorage) and goes with the next
// message as ink-pic-<key>.jpg; the sheet's .json then names it (f), and store.js fold gives it the board's address (url).
import { W } from "./grammar.js";

const DB = "h2-ink-pics", ST = "b", MAX = 1600, Q = .85;
let dbp = null;
// An open that gets no answer (seen in a browser that has only just started) counts as a failure after WAIT ms, so the next call opens again.
const WAIT = 5000;
const db = () => dbp || (dbp = new Promise((ok, no) => {
  let late = false; setTimeout(() => { late = true; no(); }, WAIT);
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(ST);
  r.onsuccess = () => { const d = r.result; if (late) return d.close(); d.onclose = d.onversionchange = () => { dbp = null; try { d.close(); } catch (e) {} }; ok(d); }; r.onerror = () => no(r.error);
}).catch(() => (dbp = null)));
// null on any failure (quota, private mode, Safari dropping the connection: the next call opens it again)
const tx = async (mode, fn) => {
  const d = await db(); if (!d) return null;
  return new Promise(ok => { try { const t = d.transaction(ST, mode), r = fn(t.objectStore(ST)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => ok(null); } catch (e) { dbp = null; ok(null); } });
};
const URLS = new Map();   // key -> object URL (this page)
const MEM = new Map();    // key -> the file itself, put in on this page: it still sends if this browser wouldn't keep it
const key = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** A picture file made ready for a sheet: drawn at most MAX px on its long side, kept as a JPEG (a PNG with see-through parts stays
 *  a PNG). Returns {src, w, h, kept} in pixels, or null if it isn't a picture this browser can read. kept is a promise: true once this
 *  browser stored it, so it outlives the page. Don't hold the picture back for it: the store can take seconds, or never answer. */
export async function putPic(file) {
  if (!file || !/^image\//.test(file.type || "")) return null;
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { try { bmp = await createImageBitmap(file); } catch (e2) { return null; } }
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d"); ctx.drawImage(bmp, 0, 0, w, h); bmp.close && bmp.close();
  const png = file.type === "image/png" && seeThrough(ctx, w, h);
  const blob = await new Promise(ok => cv.toBlob(ok, png ? "image/png" : "image/jpeg", Q));
  if (!blob) return null;
  const id = key();
  URLS.set(id, URL.createObjectURL(blob)); MEM.set(id, blob);
  const keep = async () => (await tx("readwrite", s => s.put(blob, id))) === id;
  const kept = keep().then(k => k || keep());
  kept.then(async k => { for (let i = 0; !k && i < 20; i++) { await new Promise(ok => setTimeout(ok, 1000)); k = await keep(); } sweep(); });   // a browser's store can stay stuck for most of a minute
  return { src: "pic:" + id, w, h, kept };
}
function seeThrough(ctx, w, h) {
  try { const d = ctx.getImageData(0, 0, w, h).data; for (let i = 3; i < d.length; i += 4 * 17) if (d[i] < 250) return true; } catch (e) {}
  return false;
}
/** The item a picture of w×h px makes, centred on (x, y) in sheet units, at most half the sheet wide (or, with cap off, at its own
 *  size up to the sheet's width: ink pasted as a picture). */
export function picItem(src, w, h, x, y, cap = true) {
  const k = cap ? Math.min(1, (W * .5) / w, 600 / h) : Math.min(1, W / w), pw = Math.round(w * k), ph = Math.round(h * k);
  const x0 = Math.round(Math.max(0, Math.min(W - pw, x - pw / 2))), y0 = Math.round(Math.max(0, y - ph / 2));
  return { t: "pic", k: "pic", c: "ink", w: 0, src, p: [[x0, y0, 0], [x0 + pw, y0 + ph, 0]] };
}
const keyOf = src => /^pic:([\w]+)$/.exec(src || "")?.[1] || null;
/** Where the picture shows from: the board's file once sent, else this browser's copy (null while it is still being read; then
 *  done() is called when it can show). */
export function picUrl(st, done) {
  if (st.url) return st.url;
  const k = keyOf(st.src); if (!k) return null;
  const u = URLS.get(k); if (u) return u;
  if (!URLS.has(k)) {
    URLS.set(k, null);
    tx("readonly", s => s.get(k)).then(b => { if (b) { URLS.set(k, URL.createObjectURL(b)); done && done(); } else URLS.delete(k); });
  }
  return null;
}
/** The file a pending picture goes as, and the name the sheet's .json gives it. */
export async function picFile(st) {
  const k = keyOf(st.src); if (!k) return null;
  const b = MEM.get(k) || await tx("readonly", s => s.get(k)); if (!b) return null;
  const name = `ink-pic-${k}.${b.type === "image/png" ? "png" : "jpg"}`;
  return new File([b], name, { type: b.type });
}
/** Pictures no unsent ink names any more (sent, undone, discarded) go from this browser after a day. */
let swept = false;
async function sweep() {
  if (swept) return; swept = true;
  const want = new Set();
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("ink:")) for (const m of (localStorage.getItem(k) || "").matchAll(/"pic:(\w+)"/g)) want.add(m[1]); } } catch (e) { return; }
  const keys = await tx("readonly", s => s.getAllKeys()) || [], old = Date.now() - 864e5;
  const gone = keys.filter(k => !want.has(k) && !URLS.has(k) && parseInt(String(k).slice(0, 8), 36) < old);
  if (gone.length) await tx("readwrite", s => { for (const k of gone) s.delete(k); });
}
