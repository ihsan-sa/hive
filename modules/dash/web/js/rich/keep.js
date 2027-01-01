import { deviceDay } from "../core/zone.js";
// What a person types or ticks on an agent's page in a chat, kept on this device (E515). The page's frame is sealed: it has no origin, so the
// browser gives it no storage and its localStorage throws. The frame gets a stand-in localStorage that starts with what this page kept
// and sends each change up as a message; only this file writes it down. A page is one name in one chat, so a newer version of it finds
// the entries, and another page, or the same name in another chat, gets nothing. The frame never says which page it is: the app does.
// Entries belong to the person signed in. Somebody else on this device can't read them, and core/offline.js deletes them then.
import { PAGE as PRE, whoNow } from "../core/offline.js";
// CAP: a page's entries as JSON. ALL: every page together, so drafts and settings always have room. MSG: one message. WAITING: what may wait for the next write. SECOND: what one page may send in a second.
// BURST: after this much in a second the stand-in below gathers its changes for half a second, so a page that saves through it stays well under SECOND.
const CAP = 100000, KEYS = 200, KEY_MAX = 200, NAME = 300, PAGES = 60, ALL = 1500000, MSG = 250000, WAITING = 1000000, SECOND = 2000000, BURST = SECOND / 4;
/** The name entries are filed under, or "" when the page isn't in a chat, has no name to go by or a very long one, or nobody is known to be signed in. */
export const slot = (th, name) => th && name && name.length <= NAME && whoNow() ? PRE + JSON.stringify([whoNow(), th, name]) : "";
const whoOf = key => { try { return JSON.parse(key.slice(PRE.length))[0]; } catch { return ""; } };
const read = key => { try { const r = JSON.parse(localStorage.getItem(key)); return r && r.who === whoOf(key) ? r : null; } catch { return null; } };
// The entries of a page that got another name are in one place, under the newer name; the older name only says where (`to`), so a page still open under it writes there too.
const home = key => { const r = read(key); return typeof r?.to === "string" && whoOf(r.to) === r.who ? r.to : key; };
const record = key => { const r = read(home(key)); return r?.v && typeof r.v === "object" ? r : null; };
export function kept(key) {
  if (!key) return {};
  flush();
  return Object.fromEntries(Object.entries(record(key)?.v || {}).filter(([, x]) => typeof x === "string"));
}
/** A page goes by a new name: `key` takes over what was kept under its older names, `others`. */
export function adopt(key, others) {
  if (!key) return;
  flush();
  for (const k of others) {
    const r = k && k !== key && read(k); if (!r?.v) continue;
    const own = record(key), [a, b] = own && own.at > r.at ? [r, own] : [own, r];   // the newer one wins where both have an entry
    let v = { ...a?.v, ...b.v }; if (Object.keys(v).length > KEYS || JSON.stringify(v).length > CAP) v = b.v;
    if (write(key, { v })) write(k, { to: key });
  }
}
const pages = () => Object.keys(localStorage).filter(k => k.startsWith(PRE)).map(k => { const s = localStorage.getItem(k) || ""; return { k, l: k.length + s.length, at: +/^\{"at":(\d+)/.exec(s)?.[1] || 0 }; });
function write(key, what) {
  try {
    const all = pages(), at = all.reduce((n, p) => Math.max(n, p.at + 1), Date.now());   // always the newest, also when the device's clock was put back
    const s = JSON.stringify({ at, who: whoOf(key), ...what });
    trim(all.filter(p => p.k !== key), key.length + s.length); localStorage.setItem(key, s); return true;
  } catch { return false; }   // no room or no storage: the page still works, it just isn't kept
}
function trim(all, more) {   // room for one more: the pages left alone the longest go first
  let n = all.reduce((m, p) => m + p.l, more), left = all.length + 1;
  for (const p of all.sort((a, b) => a.at - b.at)) { if (n <= ALL && left <= PAGES) break; localStorage.removeItem(p.k); n -= p.l; left--; }
}
// Changes wait here as they came, unread, and are written down together: a page that sends a lot costs the app little, and none is thrown away.
// Only a page that goes round the stand-in and sends more than SECOND in a second is held back: of what is over, the last change is the one that stays.
const queue = new Map(), sent = new Map(); let waiting = 0, timer = 0;
/** A change from a frame: JSON of { key: text, or null for one it took away }. */
export function keepFor(key, j) {
  if (!key || typeof j !== "string" || j.length > MSG) return;
  const now = performance.now(); let l = queue.get(key), c = sent.get(key);
  if (!l) queue.set(key, l = []);
  if (!c || now - c.t > 1000) sent.set(key, c = { t: now, n: 0, over: false });
  const over = (c.n += j.length + 50) > SECOND;
  if (over && c.over && l.length) l[l.length - 1] = j; else { l.push(j); waiting += j.length + 50; }
  c.over = over;
  if (waiting > WAITING) flush(); else timer ||= setTimeout(flush, 250);
}
export function flush() {
  clearTimeout(timer); timer = 0; if (!queue.size) return;
  const todo = [...queue]; queue.clear(); waiting = 0;
  for (const [k, l] of todo) {
    if (whoNow() && whoOf(k) !== whoNow()) continue;   // somebody else has signed in since. With nobody signed in (it ran out) they are kept, and go when somebody else signs in
    const key = home(k);
    const m = new Map(Object.entries(record(key)?.v || {})), st = { m, n: 1 }; let changed = false;
    for (const [k, x] of m) st.n += cost(k, x);
    for (const j of l) if (merge(st, j)) changed = true;
    if (changed) write(key, { v: Object.fromEntries(m) });
  }
}
addEventListener("pagehide", flush);
// The same page can be open twice: in its message and in the file panel beside it, or in two tabs. The copy that wasn't touched would show old
// ticks, and saving from it would put them back. So it starts again with the new ones: at once when the other copy is on this screen, and when
// the person comes back to its tab otherwise. Only the copy the person is in counts, so two pages that save as they open don't restart each other.
const OPEN = new Set(), LATER = new Map();
/** Frame `el` shows a page kept under key(); again() starts it with what is kept now. */
export function hold(el, key, again) { for (const o of OPEN) if (o.el === el) OPEN.delete(o); OPEN.add({ el, key, again, old: false, day: today(), used: Date.now(), typing: false }); }
// A page left open overnight still says yesterday: a plant due today reads "tomorrow", and what you tick is stored under the old day (everyday E561:
// 14 of 29 pages that go by the day). So a page that keeps entries and reads the date starts again with them once the day has changed. It is left alone
// while something typed in it isn't kept yet, for an hour after the last press in it (a timer may be running), and always if it has sound: an alarm
// that starts again can't ring until somebody presses it.
const today = deviceDay, HOUR = 3600000, SOUND = /AudioContext|\bAudio\(|<audio|<video|speechSynthesis/;
const yesterdays = o => o.day !== today() && !o.typing && Date.now() - o.used > HOUR && !!record(home(o.key())) && /\bnew Date\b/.test(o.el.srcdoc) && !SOUND.test(o.el.srcdoc);
// What the stand-in says about the person's hands in its page, beside the changes: a press, something typed that isn't kept yet, or that it is kept now.
const HANDS = new Set(["press", "typing", "saved"]);
/** A change from frame `el`, the page `key`. */
export function keepFrom(el, key, j) {
  if (HANDS.has(j)) { for (const o of OPEN) if (o.el === el) { o.used = Date.now(); if (j !== "press") o.typing = j === "typing"; } return; }
  keepFor(key, j);
  if (!key || document.activeElement !== el) return;
  clearTimeout(LATER.get(key)); LATER.set(key, setTimeout(() => { LATER.delete(key); flush(); renew(o => o.el !== el && home(o.key()) === home(key)); }, 500));
}
function renew(which) { for (const o of [...OPEN]) if (!o.el.isConnected) OPEN.delete(o); else if (o.key() && which(o)) { o.old = o.typing = false; o.day = today(); o.again(); } }
const back = () => { if (!document.hidden) renew(o => o.old || yesterdays(o)); };
setInterval(back, 30000);   // the screen stayed on all night: nothing else says it is a new day
addEventListener("storage", e => { if (e.key?.startsWith(PRE)) for (const o of OPEN) if (o.key() && home(o.key()) === e.key) o.old = true; });
addEventListener("focus", back); addEventListener("visibilitychange", back);
const cost = (k, v) => JSON.stringify(k).length + JSON.stringify(v).length + 2;
// Puts one change into what is there. One that isn't in that form, or would make the page hold too much, is left out whole.
function merge(st, j) {
  let d; try { d = JSON.parse(j); } catch { return false; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  const { m } = st, was = [], n = st.n; let good = true;
  for (const [k, x] of Object.entries(d)) {
    if (k.length > KEY_MAX || (x !== null && typeof x !== "string")) { good = false; break; }
    const old = m.get(k); was.push([k, old]); if (old !== undefined) st.n -= cost(k, old);
    if (x === null) m.delete(k); else { m.set(k, x); st.n += cost(k, x); }
  }
  if (good && m.size <= KEYS && st.n <= CAP) return was.length > 0;
  for (const [k, old] of was.reverse()) if (old === undefined) m.delete(k); else m.set(k, old);
  st.n = n; return false;
}
// Runs in the frame. The changes one piece of the page's code makes go up together, as soon as it is done.
function standIn(start, CAP, KEYS, KEY_MAX, BURST) {
  const cost = (k, v) => JSON.stringify(k).length + JSON.stringify(v).length + 2;
  const m = new Map(Object.entries(start)), up = new Set(m.keys()); let dirty = new Map(), room = CAP - 1, since = 0, sent = 0;
  for (const [k, v] of m) room -= cost(k, v);
  const send = () => {
    const d = dirty; dirty = new Map(); if (!d.size) return;
    for (const [k, v] of d) if (v === null) up.delete(k); else up.add(k);
    const j = JSON.stringify(Object.fromEntries(d)); sent += j.length + 50; parent.postMessage({ hive: 1, type: "keep", d: j }, "*");
  };
  // what is typed and not kept yet, box by box. A box is done with when a save holds its text, or it is empty or gone; a tick or a slider when a save comes right after it
  const typed = new Map(); let told = -1e9, was = false;
  const hands = d => parent.postMessage({ hive: 1, type: "keep", d }, "*"), tell = () => { if (was !== typed.size > 0) { was = !was; hands(was ? "typing" : "saved"); } };
  const text = b => /^(checkbox|radio|range|color|select-one)$/.test(b.type) ? null : String(b.value ?? b.textContent ?? "").trim();
  const press = e => {
    const t = performance.now(); if (t - told > 60000) { told = t; hands("press"); }
    if (e.type === "input") { if (text(e.target) === "") typed.delete(e.target); else typed.set(e.target, t); tell(); }
  };
  for (const t of ["pointerdown", "keydown", "input"]) addEventListener(t, press, { capture: true, passive: true });
  const saved = v => {
    if (typed.size) setTimeout(() => {   // after the page has emptied or redrawn its boxes
      const has = new Set([v.trim()]), now = performance.now(); try { JSON.parse(v, (k, x) => { has.add(String(x).trim()); return x; }); } catch { /* plain text */ }
      for (const [b, t] of typed) { const x = text(b); if (!b.isConnected || (x === null ? now - t < 3000 : !x || has.has(x))) typed.delete(b); }
      tell();
    });
  };
  const soon = () => { const t = performance.now(); if (t - since > 1000) { since = t; sent = 0; } if (sent > BURST) setTimeout(send, 500); else queueMicrotask(send); };
  const put = (k, v) => { if (!dirty.size) soon(); if (v === null && !up.has(k)) dirty.delete(k); else dirty.set(k, v); };
  const api = {
    getItem: k => m.has(k = String(k)) ? m.get(k) : null,
    setItem: (k, v) => {
      k = String(k); v = String(v); saved(v); const old = m.get(k); if (old === v) return;
      const left = room + (old === undefined ? 0 : cost(k, old)) - cost(k, v);
      if (left < 0 || k.length > KEY_MAX || (old === undefined && m.size >= KEYS)) throw new DOMException("This page has no room left to keep more.", "QuotaExceededError");
      room = left; m.set(k, v); put(k, v);
    },
    removeItem: k => { if (!m.has(k = String(k))) return; room += cost(k, m.get(k)); m.delete(k); put(k, null); },
    clear: () => { for (const k of [...m.keys()]) api.removeItem(k); },
    key: i => [...m.keys()][i] ?? null,
  };
  const O = Object.prototype;   // a real one has hasOwnProperty and the like too
  const s = new Proxy(api, {
    get: (t, k) => typeof k === "symbol" ? undefined : k === "length" ? m.size : Object.hasOwn(t, k) ? t[k] : k in O ? O[k] : m.get(k),
    set: (t, k, v) => { api.setItem(k, v); return true; },
    has: (t, k) => k === "length" || Object.hasOwn(t, k) || k in O || m.has(k),
    deleteProperty: (t, k) => { api.removeItem(k); return true; },
    ownKeys: () => [...m.keys()],
    getOwnPropertyDescriptor: (t, k) => m.has(k) ? { value: m.get(k), enumerable: true, configurable: true, writable: true } : undefined,
  });
  Object.defineProperty(window, "localStorage", { value: s, configurable: true });
}
const script = from => `<script>(${standIn})(${JSON.stringify(from).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")},${CAP},${KEYS},${KEY_MAX},${BURST})<\/script>`;
/** The script that gives a frame its localStorage, holding what `key` kept. No key, no stand-in: the page sees that nothing is kept. */
export const keepScript = key => key ? script(kept(key)) : "";
/** For a page kept nowhere (a share link, a tab of its own, every message): one that first reads localStorage with no `try` around it would stop dead there, so it gets
    one that lasts while the page is open. One with a `try` still sees that nothing is kept, and says so. */
export const looseScript = code => { const i = code.search(/\blocalStorage\b/); return i >= 0 && !/\btry\b/.test(code.slice(Math.max(0, i - 120), i)) ? script({}) : ""; };
