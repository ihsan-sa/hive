// The clock's zone. A page whose <meta name="zone" content="America/Vancouver -420"> names a zone (dash.py, from ~/.hive/zone) shows
// every time in it, whatever the device is set to: the person asked for one place's time while a screen was still on another's.
// The number is that zone's minutes from UTC now, by the server's zone table. A browser's own table can be a year behind a change in
// the law (BC stopped changing its clocks in 2026; Chrome's table still put Vancouver an hour back that winter), so when the two
// disagree the server's wins, as a fixed offset. No tag, or a device already right: nothing here runs.
// Imported first by app.js and display/app.js: the formatters built later (format.js, when.js) take their zone from here.
const D = Date, F = Intl.DateTimeFormat;
const HOUR = 36e5;
/** The day by the device's own clock, whatever zone the app shows: the one a page in a frame goes by. */
const dayOf = D.prototype.toDateString;
export const deviceDay = () => dayOf.call(new D());

/** The zone's minutes from UTC at t, by this browser's table. */
function tableOffset(zone) {
  const f = new F("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  const seen = new Map();
  return t => {
    if (!Number.isFinite(t)) return 0;
    const k = Math.floor(t / (HOUR / 4));
    if (!seen.has(k)) {
      if (seen.size > 5000) seen.clear();
      const p = {}; for (const x of f.formatToParts(k * HOUR / 4)) p[x.type] = +x.value;
      seen.set(k, Math.round((D.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - k * HOUR / 4) / 6e4));
    }
    return seen.get(k);
  };
}

/** {zone, offset(t)} to show, or null when the device's own clock is already right. */
export function pick(content, now = D.now()) {
  const [zone, min] = String(content || "").trim().split(/\s+/);
  if (!zone) return null;
  const want = min === undefined || min === "" ? NaN : +min;
  let table = null; try { table = tableOffset(zone); } catch {}   // a zone this browser doesn't know
  if (table && (!Number.isFinite(want) || table(now) === want)) return new F().resolvedOptions().timeZone === zone ? null : { zone, offset: table };
  if (!Number.isFinite(want) || want % 60 || Math.abs(want) > 720) return null;
  return { zone: want ? "Etc/GMT" + (want > 0 ? "-" : "+") + Math.abs(want / 60) : "Etc/GMT", offset: () => want };
}

/** Makes `z` the zone of every local reading: formatters given no zone, the local getters and setters, and local date strings. */
export function use(z, g = globalThis) {
  const P = D.prototype, get = P.getTime, set = P.setTime, wall = t => t + z.offset(t) * 6e4;
  const back = w => { let t = w - z.offset(w) * 6e4; return w - z.offset(t) * 6e4; };   // the second look settles the hour around a change
  const def = (o, k, value) => Object.defineProperty(o, k, { value, writable: true, configurable: true });
  function Fmt(loc, o) { return Reflect.construct(F, [loc, o && o.timeZone ? o : { ...o, timeZone: z.zone }], new.target && new.target !== Fmt ? new.target : F); }
  Fmt.prototype = F.prototype; def(Fmt, "supportedLocalesOf", F.supportedLocalesOf);
  g.Intl.DateTimeFormat = Fmt;
  for (const k of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]) {
    const own = P[k]; def(P, k, function (loc, o) { return own.call(this, loc, o && o.timeZone ? o : { ...o, timeZone: z.zone }); });
  }
  def(P, "getTimezoneOffset", function () { const t = get.call(this); return isNaN(t) ? NaN : -z.offset(t) || 0; });
  for (const k of ["FullYear", "Month", "Date", "Day", "Hours", "Minutes"]) {
    const utc = P["getUTC" + k]; def(P, "get" + k, function () { return utc.call(new D(wall(get.call(this)))); });
  }
  for (const k of ["FullYear", "Month", "Date", "Hours", "Minutes"]) {
    const utc = P["setUTC" + k]; def(P, "set" + k, function (...a) { const d = new D(wall(get.call(this))); utc.apply(d, a); return set.call(this, back(get.call(d))); });
  }
  const str = P.toUTCString, day = d => { const s = str.call(new D(wall(get.call(d)))); return s.replace(/^(\w+), (\d+) (\w+) (\d+).*/, "$1 $3 $2 $4"); };   // "Mon Dec 21 2026"
  def(P, "toDateString", function () { return isNaN(get.call(this)) ? "Invalid Date" : day(this); });
  const LOCAL = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/;   // no zone mark: local by the standard ("2026-12-21T09:00", a date box's value)
  const parse = s => (typeof s === "string" && LOCAL.test(s.trim()) ? back(D.parse(s.trim().replace(" ", "T") + "Z")) : D.parse(s));
  g.Date = new Proxy(D, {
    construct(T, a, nt) {
      if (a.length > 1) a = [back(D.UTC(...a))]; else if (typeof a[0] === "string") a = [parse(a[0])];
      return Reflect.construct(T, a, nt === g.Date ? T : nt);
    },
    get(T, k) { return k === "parse" ? parse : T[k]; },
  });
}

if (typeof document !== "undefined" && document.querySelector) {
  const m = document.querySelector('meta[name="zone"]'), z = m && pick(m.content);
  if (z) use(z);
}
