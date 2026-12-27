// What a person ticks, buys and types in a build guide, and the step they are at. It is kept in this browser, and with their sign-in on the server
// (dash.py, /api/guide), so a guide begun on the laptop goes on at the bench on the phone. Each entry has the time it was set, and the newest wins.
// With no connection, or in a copy without `sync` (a public page), it all stays in this browser; what the server hasn't got goes up the next time.
const further = (n, a, b) => (n === "at" || n.startsWith("done.")) && a > b;   // of two entries as old, a tick and the further step win

/** kept: {done, have, read, at, sent, sentTimes, when}. set(name, value): "at", "done.<step>", "have.<row>" or "read.<step>.<reading>" ("" clears it).
 *  pull(): asks the server and takes in what is newer. onnews(names, busy) then hears what changed; busy: they did something here meanwhile. */
export function guideKept(key, sync, signal) {
  const KEY = "h2-guide:" + key, dirty = new Set(), raw = new Set(), here = new Set(); let kept = {}, timer = 0, last = 0, sending = false, wait = 0;   // raw: set since the last answer; here: set since the page opened
  try { kept = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch {}
  for (const k of ["done", "have", "read", "when"]) kept[k] ||= {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch {} };
  const split = n => [n.slice(0, 4), n.slice(5)];
  const value = n => { if (n === "at") return kept.at; const [p, id] = split(n); return p === "read" ? kept.read[id] ?? (n in kept.when ? "" : undefined) : kept[p]?.[id]; };
  const time = n => kept.when[n] || 1;   // 1: from before entries had a time
  const put = (n, v, t) => { kept.when[n] = t; if (n === "at") { kept.at = v; return; } const [p, id] = split(n); if (p === "read" && !v) delete kept.read[id]; else kept[p][id] = v; };
  const names = () => new Set([...["done", "have", "read"].flatMap(p => Object.keys(kept[p]).map(id => p + "." + id)), ...Object.keys(kept.when), ...(kept.at == null ? [] : ["at"])]);
  const me = { kept, save, onnews: null, pull, set(n, v) { last = Date.now(); put(n, v, Math.max(last + (kept.skew || 0), time(n) + 1)); save(); dirty.add(n); raw.add(n); here.add(n); later(); } };
  const later = () => { if (!sync) return; clearTimeout(timer); timer = setTimeout(push, 600); };
  // no answer: it asks again after 10 seconds, then less and less often. A refusal isn't asked again until something changes.
  const again = e => { if (signal?.aborted || e?.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) return; wait = Math.min(wait * 2 || 1e4, 3e5); clearTimeout(timer); timer = setTimeout(() => dirty.size ? push() : pull(), wait); };

  // Somebody else signed in to this browser: what the last person left here is theirs (the server has it), so only what was set since the page opened stays.
  function whose(who, news) {
    if (!who) return; if (kept.who && kept.who !== who) { for (const n of names()) if (!here.has(n)) { news.push(n); dirty.delete(n); if (n === "at") delete kept.at; else { const [p, id] = split(n); delete kept[p][id]; } delete kept.when[n]; } delete kept.sent; delete kept.sentTimes; }
    kept.who = who;
  }
  // This device's clock against the server's. What was set before that was known has this device's own time, so it moves by as much, or a fast clock would win for hours.
  function clock(now) {
    const was = kept.skew, skew = Math.round(now - Date.now()) || 0, by = skew - (was || 0);
    if (was == null || Math.abs(by) > 3000) { for (const n of was == null ? Object.keys(kept.when) : raw) if (kept.when[n] > 1) kept.when[n] = Math.max(2, kept.when[n] + by); kept.skew = skew; }
    raw.clear();
  }

  // The server's answer {now, kept}: newer entries come in, and what is newer here is sent.
  function take(r, asked) {
    if (!r || !r.kept || typeof r.kept !== "object") return;
    const news = []; wait = 0; whose(r.who, news); clock(r.now);
    for (const [n, [v, t]] of Object.entries(r.kept)) { const mine = value(n); if (mine === undefined || t > time(n) || t === time(n) && v !== mine && !further(n, mine, v)) { if (v !== mine) news.push(n); put(n, v, t); } }
    for (const n of names()) { const s = r.kept[n], v = value(n); if (v !== undefined && (!s || time(n) > s[1] || time(n) === s[1] && further(n, v, s[0]))) dirty.add(n); else dirty.delete(n); }
    save(); if (news.length) me.onnews?.(news, last >= asked);
  }
  async function pull() { if (!sync) return; const asked = Date.now(); try { take(await sync.get(key), asked); if (dirty.size) later(); } catch (e) { again(e); } }
  async function push(o = { keepalive: true }) {   // keepalive: a page closed right after a tick still sends it
    clearTimeout(timer); if (!sync || !dirty.size || sending && !o) return;
    const some = [...dirty]; dirty.clear(); sending = true; let went = false;
    try { const r = await sync.put(key, Object.fromEntries(some.map(n => [n, [value(n), time(n)]])), o); went = true; const since = [...dirty]; take(r, 0); some.forEach(n => dirty.delete(n)); since.forEach(n => dirty.add(n)); }   // what the server turned down is not sent over and over
    catch (e) { some.forEach(n => dirty.add(n)); again(e); }
    finally { sending = false; if (went && dirty.size) later(); }
  }
  if (sync) {
    document.addEventListener("visibilitychange", () => { if (document.hidden) push({ keepalive: true }); else pull(); }, { signal });
    addEventListener("pagehide", () => push({ keepalive: true }), { signal }); addEventListener("online", pull, { signal });
    signal?.addEventListener("abort", () => push({}));
  }
  return me;
}
