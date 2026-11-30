// Times in posts, in the reader's zone (the person, 11281425e250: "all user facing times in their timezone"; 11281426b107: "nothing clunky").
// Agents keep writing UTC ("19:45Z", "14:30 UTC", "2026-11-28T19:45Z", "19:45–20:15 UTC"). The dash shows each one as the reader's clock
// ("2:45 PM"), with the UTC as written on hover. A time without a date is the instance nearest the post's own time.
// Pure parts first (utcTimes, localLabel) so node can test them; localizeTimes() walks a rendered body.
import { clock, LOC } from "./format.js";

const DAY = 864e5;
// [[YYYY-]MM-DD T| ]HH:MM[:SS][–HH:MM](Z| UTC| GMT). A range shares the one zone mark at its end. Not after a letter, digit, dot,
// dash or a clock's colon, so ids, versions ("v1.2:30Z") and longer clocks stay as written; "after:18:00Z" still reads.
const RE = /(?<![\w.\-]|\d:)(?:(?:(\d{4})-)?(\d{2})-(\d{2})[T ])?([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s?[–-]\s?([01]?\d|2[0-3]):([0-5]\d))?(?:Z(?![\w])|\s?(?:UTC|GMT)\b)(?![+-]\d)/g;

const at = (base, h, m) => { const d = new Date(base); d.setUTCHours(+h, +m, 0, 0); return d.getTime(); };
function nearest(ref, h, m) {
  const t = at(ref, h, m);
  return [t - DAY, t, t + DAY].reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
}

/** Splits text into plain strings and {src, t, t2} for each UTC time in it. ref is the post's time in ms. */
export function utcTimes(text, ref) {
  const out = []; let last = 0;
  for (const m of text.matchAll(RE)) {
    const [src, y, mo, d, h, mi, h2, mi2] = m;
    const t = mo ? Date.UTC(y ? +y : new Date(ref).getUTCFullYear(), +mo - 1, +d, +h, +mi) : nearest(ref, h, mi);
    if (isNaN(t) || (mo && (+mo > 12 || +d > 31))) continue;
    let t2 = null;
    if (h2 != null) { t2 = at(t, h2, mi2); if (t2 < t) t2 += DAY; }
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ src, t, t2 });
    last = m.index + src.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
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

const SKIP = "code, pre, a, time, kbd, samp, .katex, .rc-fig, svg, textarea, [contenteditable]";
/** Rewrites UTC times in root's text into <time> elements. Leaves code, links and drawings alone, and does nothing for a reader on UTC. */
export function localizeTimes(root, ref = Date.now()) {
  if (!root || new Date(ref).getTimezoneOffset() === 0) return;
  const doc = root.ownerDocument, walk = doc.createTreeWalker(root, 4 /* text */), hits = [];
  for (let n; (n = walk.nextNode());) {
    if (!/\d:\d\d/.test(n.data) || n.parentElement?.closest(SKIP)) continue;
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
      el.textContent = localLabel(p.t, ref, p.t2);
      frag.append(el);
    }
    n.replaceWith(frag);
  }
}
