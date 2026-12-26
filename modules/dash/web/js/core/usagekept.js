// The usage figures (/api/usage: every session's cost and tokens, 1.6 MB packed) kept on this device beside the old board parts, so opening the
// dash asks only for the sessions that changed since (?since=&epoch=). The Hive decides: a copy of another count (epoch) gets the whole again.
// Same rules as oldparts.js: only for a sign-in that may keep them, deleted at sign-out and when somebody else signs in.
import { openParts } from "./oldparts.js";

const KEY = "old-parts/usage", MANY = 1500;   // this many sessions changed since the copy was kept: it is written again
const changed = new Set();
export async function keptUsage(may) {
  try {
    const c = await openParts(may), had = c && await c.match(KEY), v = had && await had.json();
    return v && v.files && v.epoch && v.ver != null && !v.scanning ? v : null;
  } catch (e) { return null; }
}
/** Keep u, the whole figures as the page holds them. names: the sessions the last answer changed, or null when it was everything. */
export function keepUsage(u, names, may) {
  if (names) for (const n of names) changed.add(n);
  if (u.scanning || (names && changed.size < MANY)) return;
  changed.clear();
  const write = async () => { try { const c = await openParts(may); if (c) await c.put(KEY, new Response(JSON.stringify(u), { headers: { "content-type": "application/json" } })); } catch (e) {} };   // a full device: the whole is read again next time
  (window.requestIdleCallback || (f => setTimeout(f, 3000)))(write, { timeout: 20000 });
}
