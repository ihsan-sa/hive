// The guides last opened on this device, kept so each opens again with no connection: its words, its 3D parts and its pictures. They lie with the
// older board parts and follow the same rules (core/oldparts.js): only for a sign-in that may read files, gone at sign-out and when somebody else
// signs in. A kept file is used only when the Hive gave no answer; a refusal or a file that is gone stays what it is.
import { openParts, keptParts, GUIDES } from "../core/oldparts.js";

const MANY = 5, BIG = 40e6, MAX_AGE = 14 * 864e5;   // this many guides, no file over 40 MB, and none older than the kept chats (core/offline.js)
const noAnswer = e => e instanceof TypeError || !!e?.unreached || [502, 503, 504, 530].includes(e?.status);   // 502, 530: the tunnel answers, the Hive behind it doesn't
const timeOf = r => +r?.headers.get("x-kept") || 0;

/** The copy of one guide. may(): whether this sign-in may keep it. lapsed(): whether the sign-in ran out, which also looks like no connection.
 *  file(name, read) is what read() gives, as bytes, and keeps them; with no answer it is the kept bytes. at: when the kept words now on the page were read, 0 while they are the Hive's own. */
export function guideCopy(key, { may, lapsed, signal } = {}) {
  const dir = GUIDES + encodeURIComponent(key) + "/", me = { at: 0, file };
  async function file(name, read) {
    let buf;
    try { buf = await read(); } catch (e) {
      if (signal?.aborted || !noAnswer(e)) throw e;
      const had = await (await keptParts())?.match(dir + encodeURIComponent(name)).catch(() => null), at = timeOf(had);
      if (!had || Date.now() - at > MAX_AGE || await lapsed?.()) throw e;
      if (name === "words") me.at = at;
      return had.arrayBuffer();
    }
    keep(name, buf).catch(() => {});   // a full device: it is read again next time
    return buf;
  }
  // The files belong to the words they were read with: other words, and the older files go, so new words never stand beside old parts.
  let last = Promise.resolve();
  const keep = (name, buf) => last = last.catch(() => {}).then(async () => {
    const c = await openParts(may); if (!c) return;
    const at = dir + encodeURIComponent(name);
    if (name === "words") { const had = await c.match(at); if (had && !same(await had.arrayBuffer(), buf)) await clear(c, u => u.includes("/" + dir)); }
    if (buf.byteLength > BIG) { await c.delete(at); return; }
    await c.put(at, new Response(buf, { headers: { "x-kept": String(Date.now()) } }));
    if (name === "words") await fewer(c);
  });
  return me;
}
const same = (a, b) => { if (a.byteLength !== b.byteLength) return false; const x = new Uint8Array(a), y = new Uint8Array(b); return x.every((v, i) => v === y[i]); };
const clear = async (c, which) => { for (const k of await c.keys()) if (which(k.url)) await c.delete(k); };
/** Only the guides opened last stay. */
async function fewer(c) {
  const seen = []; for (const k of await c.keys()) if (k.url.includes("/" + GUIDES) && k.url.endsWith("/words")) seen.push([timeOf(await c.match(k)), k.url.slice(0, -"words".length)]);
  const old = seen.sort((a, b) => b[0] - a[0]).filter(([t], i) => i >= MANY || Date.now() - t > MAX_AGE).map(x => x[1]);
  if (old.length) await clear(c, u => old.some(d => u.startsWith(d)));
}
/** Whether the words of this guide are kept here for whoever this page belongs to. */
export async function guideKeptHere(key) { try { const r = await (await keptParts())?.match(GUIDES + encodeURIComponent(key) + "/words"); return !!r && Date.now() - timeOf(r) < MAX_AGE; } catch { return false; } }
