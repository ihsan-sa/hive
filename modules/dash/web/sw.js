// Installable page + offline app shell. Same-origin GETs are network-first: online the page is always the server's latest (no stale page after a deploy),
// and each good answer is kept in a versioned cache so that with no network the installed app still opens from the last copy. /api, login and the
// event streams are never cached. Files with a version in their address come from that cache first (versioned). It also lets notifications work from a background tab and brings the app window forward when one is clicked.
const CACHE = "hive-shell-v1";
const SHELL = ["./", "index.html"];
// Writes never pass through this worker (static routing, Chrome 123+): a POST the page sends as it unloads, board.js's keepalive release of the
// serial bridge on a reload, never reached the Hive when a fetch handler stood in its way, so the reloaded tab found its own old hold for 20 s.
const WRITES = ["POST", "PUT", "PATCH", "DELETE"].map(m => ({ condition: { requestMethod: m }, source: "network" }));
// Except the share target (manifest share_target, E118): another app on the phone POSTs a shared text, link or file to share-in, and only this
// worker can take it (the Hive refuses a form without its own header). A browser without the "not" condition gets the plain list: shares then
// open an empty new conversation (dash.py's share-in redirect) and every write still skips the worker.
const SHARE_IN = "share-in", SHARED = "hive-shared", PARTS = "hive-old-parts";   // PARTS: js/core/oldparts.js, wiped at sign-out
// A condition with "not" or "or" takes no other key, so "a write and not share-in" is written not(not write, or share-in).
const WRITES_BUT_SHARE = WRITES.map(r => ({ ...r, condition: { not: { or: [{ not: r.condition }, { urlPattern: new URL(SHARE_IN, self.location.href).pathname }] } } }));
const addWrites = e => e.addRoutes(WRITES_BUT_SHARE).catch(() => e.addRoutes(WRITES)).catch(() => {});
self.addEventListener("install", e => {
  e.waitUntil(Promise.all([e.addRoutes ? addWrites(e) : null, caches.open(CACHE).then(c => c.addAll(SHELL).then(() => Promise.race([keepLoaded(c), wait(20e3)]))).catch(() => {})]));
  self.skipWaiting();
});
const wait = ms => new Promise(r => setTimeout(r, ms));
// The first visit loads its scripts and styles before this worker is there to keep them, so the app opened empty with no connection until a second
// visit. The page names them all with their version; the browser still has them, so this asks the Hive for next to nothing.
async function keepLoaded(c) {
  const page = await c.match("index.html"), html = page ? await page.text() : "";
  const urls = [...new Set([...html.matchAll(/<(?:link|script)\b[^>]*\s(?:href|src)="((?:js|css)\/[^"]+\?v=[^"]+)"/g)].map(m => new URL(m[1], self.location.href).href))];
  const one = async () => { for (let u; (u = urls.shift());) try { const r = new Request(u); if (!await c.match(r)) await keep(c, r, await fetch(r)); } catch (err) { /* the next visit keeps it */ } };
  await Promise.all(Array.from({ length: 8 }, one));
}
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== SHARED && k !== PARTS).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const SLOW_MS = 3000, isApp = u => ["./", "index.html", "home/", "home/page/"].some(p => new URL(p, self.location.href).pathname === u.pathname);   // not a shared page or a TV page
const atHome = u => u.pathname.startsWith(new URL("home/", self.location.href).pathname);   // the home page (modules/front): only its own copy stands in for it, the app's page would look for its files under /home/
const cacheable = u => u.origin === self.location.origin && !/\/(api|login|logout|events|stream|files|share|home\/img)(\/|$)/.test(u.pathname);   // home/img: those never change, so the browser keeps them itself
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method === "POST" && new URL(r.url).pathname.endsWith("/" + SHARE_IN)) { e.respondWith(shareIn(r)); return; }
  if (r.method !== "GET") return;
  let u; try { u = new URL(r.url); } catch (err) { return; }
  if (!cacheable(u)) return;
  if (u.search.startsWith("?v=")) { e.respondWith(versioned(r)); return; }
  const net = fetch(r).then(res => {
    if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)).catch(() => {}); }
    return res;
  });
  const saved = () => caches.match(r, { ignoreSearch: r.mode !== "navigate" }).then(m => m || (r.mode === "navigate" && !atHome(u) ? caches.match("index.html") : undefined));
  const answer = net.catch(() => saved().then(m => m || Response.error()));
  // Opening the app on a link that is connected but dead: the saved copy after 3 s, when there is one. The answer is still kept when it comes, for the next time.
  if (r.mode !== "navigate" || !isApp(u)) { e.respondWith(answer); return; }
  e.waitUntil(net.catch(() => {}));
  e.respondWith(Promise.race([answer, wait(SLOW_MS).then(saved).then(m => m || answer, () => answer)]));
});
// The page's own css and js carry their file's version in the address (dash.py index_html), so a kept one is right for as long as the page asks for it.
// Only an answer the Hive marks as that very version is kept, and it takes the place of the file's older ones. With no network any version will do.
async function versioned(r) {
  const c = await caches.open(CACHE).catch(() => null), had = c && await c.match(r).catch(() => null);
  if (had) return had;
  let res;
  try { res = await fetch(r); } catch (err) { return (c && await c.match(r, { ignoreSearch: true }).catch(() => null)) || Response.error(); }
  if (c) keep(c, r, res.clone()).catch(() => {});
  return res;
}
async function keep(c, r, res) {
  if (!res.ok || !/\bimmutable\b/.test(res.headers.get("cache-control") || "")) return;
  await c.put(r, res);
  const ks = await c.keys(r, { ignoreSearch: true });
  await Promise.all(ks.filter(k => k.url !== r.url).map(k => c.delete(k)));
}
// A share from another app: keep its words and files in a cache of their own, then open a new conversation with them in the box (composer.js
// takeShared reads ?shared=ID and deletes the entry). Nothing is sent: the person reads it, adds to it, and presses Send.
async function shareIn(r) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  try {
    const f = await r.formData(), c = await caches.open(SHARED), one = k => String(f.get(k) || "").trim();
    const files = f.getAll("files").filter(x => x && typeof x === "object" && x.size >= 0);
    await Promise.all(files.map((x, i) => c.put(`${SHARE_IN}/${id}/${i}`, new Response(x, { headers: { "content-type": x.type || "application/octet-stream", "x-name": encodeURIComponent(x.name || "shared-" + (i + 1)) } }))));
    await c.put(`${SHARE_IN}/${id}/meta`, new Response(JSON.stringify({ title: one("title"), text: one("text"), url: one("url"), files: files.length, t: Date.now() }), { headers: { "content-type": "application/json" } }));
  } catch (err) { return Response.redirect("./#comms/~new", 303); }
  return Response.redirect(`./?shared=${id}#comms/~new`, 303);
}
// Web Push (module conn-webpush): the conversation's name and the reply's first words (E123), or one fixed line, with the page closed. Each chat
// keeps its own alert (tag), so a second chat's reply doesn't hide the first. Nothing shows if the page is already in front.
const PUSH_LINE = "Your Hive has a message for you";
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data.json() || {}; } catch (err) { /* the fixed line will do */ }
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    if (list.some(c => c.focused)) return;
    return self.registration.showNotification(String(m.title || "Hive"), { body: String(m.body || PUSH_LINE), icon: "icons/icon-192.png", tag: m.thread ? "hive-" + String(m.thread).slice(0, 80) : "hive-waiting", data: { url: m.url } });
  }));
});
// Only ever this site: a click can't be sent anywhere else, whatever a message says.
const clickTarget = n => {
  try { const u = new URL(n.data.url || "./", self.location.href); if (u.origin === self.location.origin) return u.href; } catch (err) { /* no link */ }
  return "./";
};
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    const w = list.find(c => "focus" in c), to = clickTarget(e.notification);
    if (!w) return self.clients.openWindow(to);
    // An open window is brought forward first (focus needs the click), then taken to the alert's chat; a window this worker doesn't control stays where it is.
    return w.focus().then(c => new URL(to).hash && c && c.url !== to ? c.navigate(to).catch(() => c) : c);
  }));
});
