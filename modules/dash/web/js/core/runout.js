// When the plans run out: how much of its week each one has used, how fast that goes, and when it is full. It imports nothing, so a page outside the app can load it
// too and say the same time. model.js hands it on to the rest of the app and adds who is signed out.
const HOUR = 36e5, DAY = 864e5;

/** Is a session's own limit reading the newest we have? An account nobody runs on keeps its last session's figure for days, so the API's reading wins when it's newer. */
export function sessionNewer(l) { return !l.read_at || ((l.limits && l.limits.at) || 0) >= l.read_at || l.weekly == null; }
/** When a login's week resets (ms), from the same reading its share comes from; the other one only when that has passed or isn't there. Null: neither is ahead. */
export function weekReset(l, t = Date.now()) {
  const a = l.limits && l.limits.seven_day && l.limits.seven_day.r, b = l.resets && l.resets.weekly;
  return (sessionNewer(l) ? [a, b] : [b, a]).map(r => (r ? r * 1e3 : 0)).find(r => r > t) ?? null;
}
/** A login's weekly share: the newest of the session logs' figure and the API reading. */
export function fresh7(l, t = Date.now()) { const w = l.limits && l.limits.seven_day; return w && sessionNewer(l) && w.r * 1e3 > t ? w.u * 100 : l.weekly; }
export const weeklyStop = (l, U) => { const st = l.stop || {}; return st.weekly ?? st.global ?? (U && U.stop_pct) ?? 98; };
/** A login's share of all the Claude capacity: what its plan gives a week, with Pro as 1. The person's ratio (2026-11-04): Ultra (Max 20x) is 10 Pros.
 * Max 5x is a guess at 5 until the person says. An unknown plan counts as 1. */
export const PLAN_WEIGHT = { Pro: 1, "Max 5x": 5, "Max 20x": 10, Ultra: 10 };
export const planWeight = l => PLAN_WEIGHT[l.plan] ?? 1;
/** Weekly use in percent as of t: 0 once the weekly reset has passed with no newer reading. null if never read. */
export function weekNow(l, t = Date.now()) {
  const v = fresh7(l, t); if (v == null) return null;
  const w = l.limits && l.limits.seven_day; if (w && sessionNewer(l) && w.r * 1e3 > t) return v;
  const r = l.resets && l.resets.weekly; return r && r * 1e3 < t ? 0 : v;
}
/** An account's readings in time order, without the false ones. Claude can give a wrong share of the week for a few minutes (46%, 20%, then 47% again on 2026-12-25),
 * and a dip reads as a weekly reset, so the pace and the run-out time went wrong for hours. A share over 3 points off the last one, with one back within 3 points of
 * that inside 2 hours, is left out along with the rows between. A real reset stays low, so it stays. */
export function realReadings(series) {
  const rows = [...(series || [])].sort((a, b) => a[0] - b[0]), kept = [], near = (r, v) => r[2] != null && Math.abs(r[2] - v) <= .03; let last = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r[2] != null && last != null && !near(r, last)) {
      const back = rows.findIndex((x, j) => j > i && near(x, last));
      if (back > i && rows[back][0] - r[0] <= 7200) { i = back - 1; continue; }
    }
    kept.push(r); if (r[2] != null) last = r[2];
  }
  return kept;
}
/** When an account's week ends: {at (ms), known}. Not known: it gave no reset, or that one has passed with no reading since; then a week on is the guess. */
function weekEnd(l, t) {
  const r = [l.limits && l.limits.seven_day && l.limits.seven_day.r, l.resets && l.resets.weekly].filter(Boolean).map(x => x * 1e3), next = weekReset(l, t);
  if (next) return { at: next, known: true };
  let at = r.length ? Math.max(...r) : t; if (at <= t) at += (Math.floor((t - at) / (7 * DAY)) + 1) * 7 * DAY;
  return { at, known: false };
}
/** The hours the agents were stopped in the last day: [[from, to], ...] in seconds, oldest first. While they work some account's share rises every 10 to 20 minutes, so
 * a stretch over 90 minutes with no rise on any account is a stop, when it is also over 4 times the usual one: slow, steady use has long stretches too. */
function stops(pts) {
  const ups = [...new Set(pts.flatMap(p => p.filter((x, i) => i && x[2] > p[i - 1][2]).map(x => x[0])))].sort((a, b) => a - b); if (ups.length < 4) return [];
  const gaps = ups.slice(1).map((x, i) => x - ups[i]).sort((a, b) => a - b), usual = gaps[gaps.length >> 1], end = Math.max(...pts.flat().map(x => x[0]));
  return [...ups, end].flatMap((x, i, all) => (i && x - all[i - 1] > Math.max(5400, 4 * usual) ? [[all[i - 1] + usual, x]] : []));   // the first part of it was work: the next rise was on its way
}
/** How fast each account's week fills, paused ones too: its rise over the last 6 hours the agents worked, looking back a day at most, or when none rose the week's
 * average since it began (the line the who command draws). {how: "6h" | "week", of: Map(account -> points an hour)}, or null when neither says anything yet. */
function weekPace(ls, t) {
  const day = ls.map(l => realReadings(l.series).filter(x => x[2] != null && x[0] * 1e3 > t - DAY)), off = stops(day); let since = t / 1e3 - 6 * 3600;
  for (const [a, b] of [...off].reverse()) if (b > since) since -= b - a;   // the hours stopped don't count, so it goes back that much further
  const pts = day.map(p => p.filter(x => x[0] > since)), ts = pts.flat().map(x => x[0]), first = Math.min(...ts), last = Math.max(...ts);
  const hours = ts.length ? (last - first - off.reduce((n, [a, b]) => n + Math.max(0, b - Math.max(a, first)), 0)) / 3600 : 0;   // one span for all, so a pause that moved the agents over doesn't count them twice
  const rise = p => { let up = p.length ? p[p.length - 1][2] - p[0][2] : 0; for (let i = 1; i < p.length; i++) if (p[i][2] < p[i - 1][2] - .03) up += p[i - 1][2] - p[i][2]; return Math.max(0, up) * 100; };   // a drop of over 3 points is a weekly reset, not less use
  const six = hours >= .5 ? pts.map(p => rise(p) / hours) : [];
  if (six.some(v => v > 0)) return { how: "6h", of: new Map(ls.map((l, i) => [l, six[i]])) };
  const week = ls.map(l => { const e = weekEnd(l, t), v = weekNow(l, t), h = e.known ? (t - e.at + 7 * DAY) / HOUR : 0; return v > 0 && h >= .5 ? v / h : 0; });
  return week.some(v => v > 0) ? { how: "week", of: new Map(ls.map((l, i) => [l, week[i]])) } : null;
}
/** The time the sum starts from: the newest reading on any account, so two pages with the same readings say the same time whenever each one looks (counted from the clock
 * it moved every minute: 9:38 on one page, 9:50 on the other). The clock itself when that reading is over 30 minutes old, or an account's week has ended since. */
function readAt(ls, t) {
  const at = 1e3 * Math.max(0, ...ls.flatMap(l => [l.read_at, l.limits && l.limits.at, ((l.series || []).at(-1) || [])[0]]).filter(Boolean));
  return Math.abs(t - at) <= HOUR / 2 && ls.every(l => weekReset(l, at) === weekReset(l, t)) ? at : t;
}
/** When the accounts run out at this pace, each and all together. use: how they are used, {mode, order} (planUse, plans.js). The whole pace goes on: what the
 * agents of a paused or full account used, another one takes. "even": each account keeps its own pace and the emptiest takes theirs; "order": the
 * first with room takes all. Walked in steps to the last reset, where each account starts again at 0.
 * {how, per: Map(name -> row), all: row}. A row's is: "off" (paused, signed out or a stop line of 0), "used" (used up; at: its reset or null), "out" (at: when),
 * "left" (it lasts; left: the % unused at its reset, at), "unknown" (no pace, never read, or not read since its reset). Times in ms. */
export function forecast(U, use, t = Date.now(), away = new Set()) {
  const ls = (U && U.logins) || [], from = readAt(ls, t), pace = weekPace(ls, from), order = use && use.mode === "order" ? use.order || [] : null, per = new Map();
  const ps = ls.map(l => { const e = weekEnd(l, from), w = planWeight(l), stop = weeklyStop(l, U);
    return { name: l.name, w, stop, v: weekNow(l, from), end: e.at, known: e.known, off: !!l.paused || away.has(l.name) || !(stop > 0), own: pace ? pace.of.get(l) * w : 0, left: null }; });
  const on = ps.filter(p => !p.off), read = on.filter(p => p.v != null), full = p => p.v >= p.stop, say = (p, row) => { if (!per.has(p.name)) per.set(p.name, row); };
  for (const p of ps) if (p.off) say(p, { is: "off" }); else if (p.v != null && full(p)) say(p, { is: "used", at: p.known ? p.end : null }); else if (!pace || p.v == null || !p.known) say(p, { is: "unknown" });
  const done = all => ({ how: pace && pace.how, per, all });
  if (!on.length) return done({ is: "off" });
  if (on.every(p => p.v != null && full(p))) return done({ is: "used", at: Math.min(...on.map(p => (p.known ? p.end : Infinity))) });
  if (!pace || !read.length) return done({ is: "unknown" });
  const rank = p => { const i = order.indexOf(p.name); return i < 0 ? order.length : i; }, last = Math.max(...read.map(p => p.end));
  for (let x = from; x < last;) {
    const live = read.filter(p => !full(p));
    if (!live.length) return done(on.length > read.length ? { is: "unknown" } : { is: "out", at: Math.max(x, t) });   // an account never read comes last, and nothing says how much it has
    const to = live.reduce((a, p) => ((order ? rank(p) - rank(a) || p.v - a.v : p.v - a.v) < 0 ? p : a)), stays = p => !order && live.includes(p);
    const more = ps.reduce((a, p) => a + (stays(p) ? 0 : p.own), 0), rate = new Map(live.map(p => [p, ((stays(p) ? p.own : 0) + (p === to ? more : 0)) / p.w / HOUR]));
    const step = Math.min(HOUR / 2, ...read.map(p => p.end - x), ...live.map(p => (rate.get(p) > 0 ? (p.stop - p.v) / rate.get(p) : Infinity)));
    x += step;
    for (const p of live) { p.v += rate.get(p) * step; if (p.v > p.stop - 1e-6) { p.v = p.stop; say(p, { is: "out", at: Math.max(x, t) }); } }
    for (const p of read) if (p.end <= x) { p.left ??= 100 - p.v; say(p, { is: "left", left: 100 - p.v, at: p.end }); p.v = 0; p.end += 7 * DAY; }
  }
  return done({ is: "left", left: read.reduce((a, p) => a + p.left * p.w, 0) / read.reduce((a, p) => a + p.w, 0), at: last });
}
