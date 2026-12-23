// Times in posts, in the reader's zone (the person, 11281425e250: "all user facing times in their timezone"; 11281426b107: "nothing clunky").
// Agents keep writing UTC ("19:45Z", "14:30 UTC", "2026-11-28T19:45Z", "19:45–20:15 UTC"). The dash shows each one as the reader's clock
// ("2:45 PM"), with the UTC as written on hover. A time without a date is the instance nearest the post's own time.
// Pure parts first (utcTimes, localLabel) so node can test them; localizeTimes() walks a rendered body.
import { clock, LOC } from "./format.js";

const DAY = 864e5;
// [[YYYY-]MM-DD T| ]HH:MM[:SS][–HH:MM](Z| UTC| GMT). A range shares the one zone mark at its end. Not after a letter, digit, dot,
// dash or a clock's colon, so ids, versions ("v1.2:30Z") and longer clocks stay as written; "after:18:00Z" still reads.
const RE = /(?<![\w.\-]|\d:)(?:(?:(\d{4})-)?(\d{2})-(\d{2})[T ])?([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s?[–-]\s?([01]?\d|2[0-3]):([0-5]\d))?(?:Z(?![\w])|\s?(?:UTC|GMT)\b)(?![+-]\d)/g;

// "9:30 PM Toronto", "5:50 to 5:59 pm Toronto time", "8:30 AM ET": Eastern clock times agents wrote out in words, for a reader who has left that zone.
const EAST = /(?<![\w.\-:])(?:(\d{1,2})(?::([0-5]\d))?\s?([ap]m)?\s?(?:[–-]|to)\s?)?(\d{1,2})(?::([0-5]\d))?\s?([ap])\.?m\.?,?\s(?:\((?:Toronto|Eastern|EST|EDT|ET)(?:\s(?:local\s)?time)?\)|(?:Toronto|Eastern|EST|EDT|ET)(?:\s(?:local\s)?time)?\b)/gi;
// "17:40 EST", the hive's own stop notes. The empty groups keep EAST's numbering.
const EAST24 = /(?<![\w.\-:])()()()([01]?\d|2[0-3]):([0-5]\d)()\s(?:EST|EDT|ET|Toronto(?:\stime)?)\b/g;
const DATED = /(?:\b(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s?(?:\d{1,2})?|\d{1,2}|\btomorrow|\btonight|\btoday)(?:,|\sat|\sby)?\s*$/i;
// The same with the day behind the time: "01:35 Toronto time on 14 Dec", "3 pm ET on Dec 14". A bare weekday or "tomorrow" there only says the day is written.
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" "), MO = `(${MONTHS.join("|")})[a-z]*\\.?`;
const AFTER = new RegExp(`^,?\\s(?:on\\s)?(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s)?(?:(\\d{1,2})\\s${MO}|${MO}\\s(\\d{1,2}))\\b(?!:)`, "i");
const DAYWORD = /^,?\s(?:on\s)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|mon|tue|wed|thu|fri|sat|sun|tomorrow|today)\b/i;
/** The date written right behind a time: {len, day} (day: its midnight, UTC), the year the one nearest ref; or null. */
function dateAfter(rest, ref) {
  const m = AFTER.exec(rest); if (!m) return null;
  const mo = MONTHS.indexOf((m[2] || m[3]).slice(0, 3).toLowerCase()), d = +(m[1] || m[4]), y = new Date(ref).getUTCFullYear();
  if (d < 1 || d > 31) return null;
  return { len: m[0].length, day: [y - 1, y, y + 1].map(v => Date.UTC(v, mo, d)).reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a)) };
}
const dayAt = (t, off) => Math.floor((t + off * 6e4) / DAY), here = t => -new Date(t).getTimezoneOffset();
let ef;
/** Minutes east of UTC in Toronto at t. */
function eastOff(t) {
  ef ||= new Intl.DateTimeFormat("en-US", { timeZone: "America/Toronto", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  const p = Object.fromEntries(ef.formatToParts(t).map(x => [x.type, +x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 6e4) * 6e4) / 6e4);
}
const h24 = (h, ap) => !ap ? +h : (+h % 12) + (/p/i.test(ap) ? 12 : 0);
/** Eastern clock times in one plain stretch of text, like utcTimes. A reader still on that clock keeps the text as written. */
function eastTimes(text, ref) {
  const off = eastOff(ref), out = []; let last = 0;
  if (-new Date(ref).getTimezoneOffset() === off || !/[ap]\.?m|E[SD]?T|Toronto/i.test(text)) return [text];
  for (const m of [...text.matchAll(EAST), ...text.matchAll(EAST24)].sort((x, y) => x.index - y.index)) {
    const [src, h1, m1, ap1, h, mi, ap] = m, end = m.index + src.length, on = dateAfter(text.slice(end), ref);
    if (m.index < last) continue;
    if ((ap && (+h < 1 || +h > 12)) || (h1 && (+h1 < 1 || +h1 > 12))) continue;
    const zone = on ? eastOff(on.day + DAY / 2) : off, utc = (hh, mm) => (on ? on.day : at(ref, 0, 0)) + (hh * 60 + +(mm || 0) - zone) * 6e4;
    const near = t => [t - DAY, t, t + DAY].reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
    let t = on ? utc(h24(h, ap), mi) : near(utc(h24(h, ap), mi)), t2 = null;
    if (h1) { t2 = t; t = utc(h24(h1, ap1 || ap), m1); while (t > t2) t -= DAY; while (t2 - t >= DAY) t += DAY; }
    // "Wed 23 Dec, 1:10 am Toronto" is Tuesday night here: with a day already written in front, only a time on that same day is safe to swap.
    // A full date behind it is taken in with the time, so both read right.
    const same = dayAt(t, zone) === dayAt(t, here(t)), dated = DATED.test(text.slice(0, m.index)) || DAYWORD.test(text.slice(end));
    if (dated && !on && !same) continue;
    const eat = on && !same ? on.len : 0;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ src: text.slice(m.index, end + eat), t, t2, plain: on ? !eat : dated, day: !!eat });
    last = end + eat;
  }
  if (last < text.length || !out.length) out.push(text.slice(last));
  return out;
}

const at = (base, h, m) => { const d = new Date(base); d.setUTCHours(+h, +m, 0, 0); return d.getTime(); };
function nearest(ref, h, m) {
  const t = at(ref, h, m);
  return [t - DAY, t, t + DAY].reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
}

/** Splits text into plain strings and {src, t, t2} for each UTC time in it. ref is the post's time in ms. */
export function utcTimes(text, ref) {
  const out = []; let last = 0;
  for (const m of text.matchAll(RE)) {
    const [src, y, mo, d, h, mi, h2, mi2] = m, end = m.index + src.length, on = mo ? null : dateAfter(text.slice(end), ref);
    const t = mo ? Date.UTC(y ? +y : new Date(ref).getUTCFullYear(), +mo - 1, +d, +h, +mi) : on ? at(on.day, h, mi) : nearest(ref, h, mi);
    if (isNaN(t) || (mo && (+mo > 12 || +d > 31))) continue;
    let t2 = null;
    if (h2 != null) { t2 = at(t, h2, mi2); if (t2 < t) t2 += DAY; }
    const same = dayAt(t, 0) === dayAt(t, here(t)), dated = !mo && !on && (DATED.test(text.slice(0, m.index)) || DAYWORD.test(text.slice(end)));
    if (dated && !same) continue;
    const eat = on && !same ? on.len : 0;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ src: text.slice(m.index, end + eat), t, t2, plain: on ? !eat : dated, day: !!mo || !!eat });
    last = end + eat;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.flatMap(p => (typeof p === "string" ? eastTimes(p, ref) : [p]));
}

const dayKey = t => { const d = new Date(t); return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate(); };
let wd, md;
/** The reader's words for t: "2:45 PM"; "Sun 1:10 AM" on another day than the post; "Nov 3, 9:00 AM" a week or more away. */
export function localLabel(t, ref, t2 = null) {
  const span = t2 == null ? clock(t) : clock(t) + "–" + clock(t2);
  if (dayKey(t) === dayKey(ref)) return span;
  if (Math.abs(t - ref) < 6 * DAY) return (wd ||= new Intl.DateTimeFormat(LOC, { weekday: "short" })).format(t) + " " + span;
  return (md ||= new Intl.DateTimeFormat(LOC, { month: "short", day: "numeric" })).format(t) + ", " + span;
}

/** The same for a short line that is plain words (a card, a row, a to-do), `code` left as written. Without the line's own time (ref), an undated time is
 * only the clock: naming a weekday would be a guess. */
export function hereTimes(text, ref = null) {
  if (!/\d:\d\d|\d\s?[ap]\.?m/i.test(text) || !/\dZ|UTC|GMT|E[SD]?T\b|Toronto|Eastern/i.test(text)) return text;
  const r = ref ?? Date.now();
  if (new Date(r).getTimezoneOffset() === 0) return text;
  return text.split(/(`[^`\n]*`)/).map(s => (s[0] === "`" ? s : utcTimes(s, r).map(p => (typeof p === "string" ? p : localLabel(p.t, p.plain || (ref == null && !p.day) ? p.t : r, p.t2))).join(""))).join("");
}

const SKIP = "code, pre, a, time, kbd, samp, .katex, .rc-fig, svg, textarea, [contenteditable]";
/** Rewrites UTC (and Toronto) times in root's text into <time> elements. Leaves code, links and drawings alone, and does nothing for a reader on UTC. */
export function localizeTimes(root, ref = Date.now()) {
  if (!root || new Date(ref).getTimezoneOffset() === 0) return;
  const doc = root.ownerDocument, walk = doc.createTreeWalker(root, 4 /* text */), hits = [];
  for (let n; (n = walk.nextNode());) {
    if (!/\d:\d\d|\d\s?[ap]\.?m/i.test(n.data) || n.parentElement?.closest(SKIP)) continue;
    const parts = utcTimes(n.data, ref);
    if (parts.length > 1 || typeof parts[0] !== "string") hits.push([n, parts]);
  }
  for (const [n, parts] of hits) {
    const frag = doc.createDocumentFragment();
    for (const p of parts) {
      if (typeof p === "string") { frag.append(p); continue; }
      const el = doc.createElement("time");
      el.dateTime = new Date(p.t).toISOString();
      el.title = p.src;
      el.textContent = localLabel(p.t, p.plain ? p.t : ref, p.t2);
      frag.append(el);
    }
    n.replaceWith(frag);
  }
}
