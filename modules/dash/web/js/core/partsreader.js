// A worker: reads the older board and log kept on this device (oldparts.js) ahead of the page asking, and gives each part's bytes once, when asked.
// It holds at most HOLD of them that nobody has asked for yet, so a phone's memory isn't filled with all of them twice.
const HOLD = 48e6;
let open = null, held = 0, room = null;
const parts = new Map();   // address -> its bytes, or null when they are being read or were given away
const read = async url => { const r = await (await open).match(url); return r ? r.arrayBuffer() : null; };
async function ahead() {
  for (const { url } of await (await open).keys()) {
    if (!/\/old-parts\/[0-9a-f]{40}$/.test(url) || parts.has(url)) continue;
    while (held > HOLD) await new Promise(go => { room = go; });
    if (parts.has(url)) continue;
    const p = read(url).then(b => { held += b ? b.byteLength : 0; return b; }); parts.set(url, p); await p.catch(() => {});
  }
}
onmessage = async ({ data: { cache, key } }) => {
  if (cache) { postMessage({ ready: true }); open = caches.open(cache); return ahead().catch(() => {}); }
  let b = null;
  try { const p = parts.get(key); parts.set(key, null); b = await (p || read(key)); if (p && b) { held -= b.byteLength; if (room) { room(); room = null; } } } catch (e) {}   // null: the page reads it itself
  postMessage({ key, b }, b ? [b] : []);
};
