// Times in posts, in the reader's zone (the person, 11281425e250: "all user facing times in their timezone"; 11281426b107: "nothing clunky").
// Agents keep writing UTC ("19:45Z", "14:30 UTC", "2026-11-28T19:45Z", "19:45–20:15 UTC") and Toronto time ("by 9 pm Toronto", "17:40 EST").
// The dash shows each one as the reader's clock ("2:45 PM"), with the words as written on hover. A time without a date is the instance nearest
// the post's own time. core/localtime.py is this file in Python (Slack, the times rule); core/test_localtime.py holds both to the same cases.
// Pure parts first (utcTimes, localLabel) so node can test them; localizeTimes() walks a rendered body.
import { clock, LOC } from "./format.js";

const DAY = 864e5, MIN = 6e4;
const S = `[ \\t\\u00a0\\u202f]`;   // a space on the same line
const DOT = `(?:\\.(?=,|${S}*(?:\\d|(?:at|by|from)(?!\\w))))?`;   // "Dec. 5", not the full stop of "on 23 Dec."
const MO = `(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\\w)${DOT}`;
const WD = `(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day(?!\\w)|(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)(?!\\w)${DOT})`;
const NUM = `(?:20\\d\\d-)?(?:0\\d|1[0-2])-(?:[0-2]\\d|3[01])(?![\\d-])`;
const CAL = `(?:\\d{1,2}(?:st|nd|rd|th)?${S}${MO}|${MO}${S}\\d{1,2}(?:st|nd|rd|th)?(?![\\w:]|[–-]\\d))(?:,?${S}20\\d\\d(?![\\w:]))?`;
const REL = `(?:(?:this|last|yesterday|tomorrow)${S}(?:morning|afternoon|evening|night)|today|tonight|tomorrow|yesterday)(?!\\w)(?:${S}\\((?:${NUM}|${CAL}|${WD})\\))?`;
const DATE = `(?:(?:${WD},?${S})?(?:${NUM}|${CAL})|${REL}|${WD})`;
const AP = `([ap])(?:\\.m\\.|m(?!\\w))`, AT = `(?:at|by|from|until|till|before|after|since|around|about)`;
// A clock: "[2026-12-14T]03:40[:27[.5]]", "9:30 pm", "8 pm", "07Z" behind its date, the 3 of "3 to 4 pm", noon, midnight. Not after a letter, digit, dot,
// dash or a clock's colon, so ids, versions ("v1.2:30Z") and longer clocks stay as written; "after:18:00Z" still reads.
const TOK = new RegExp(`(?<!\\w)(?<!\\d:)(?:((?:20\\d\\d-)?\\d\\d-\\d\\d)T)?(?:([01]?\\d|2[0-3]):([0-5]\\d)(?::[0-5]\\d(?:\\.\\d+)?)?(?!\\d|:\\d|\\.\\d)(?:${S}?${AP})?`
  + `|(\\d{1,2})${S}?${AP}|([01]\\d|2[0-3])(?=Z(?!\\w))|(\\d{1,2})(?=(?:${S}?[–-]${S}?|${S}(?:to|and|or)${S})\\d{1,2}(?::[0-5]\\d)?${S}?[ap](?:\\.m\\.|m(?!\\w)))|(noon|midnight)(?!\\w))`, "gi");
const LT = `(?:${S}(?:local${S})?time)?(?!\\w)`, CITY = `(Toronto|Eastern|EST|EDT|ET|Vancouver|Pacific|PST|PDT|PT)`;
// The zone mark behind it. "UTC-5" is no mark, nor is "3 pm Toronto campus".
const IN = `(?:(?:all|both)${S}(?:in${S})?|in${S})?`;
const ZONE = new RegExp(`^(?:(Z)(?!\\w)(?![+-]\\d)|,?${S}?(?:\\(${IN}(UTC|GMT)${LT}\\)|${IN}(UTC|GMT)${LT}(?![+-]\\d))|,?${S}(?:\\(${IN}${CITY}(?:${S}clock|${LT})\\)|${IN}${CITY}${LT}(?!['’-](?!ish(?!\\w))\\w)`
  + `(?!${S}(?:campus|airport|pearson|office|shop|store|warehouse|branch|island|street)(?!\\w))))`, "i");
// The day written with it: in front ("Wed 23 Dec, 1:10 am Toronto"), between ("9 pm tomorrow (Toronto)") or behind ("01:35 Toronto time on 14 Dec").
const FRONT = new RegExp(`(?<![\\w.\\-])(?<!\\d:)((?:on${S}+)?)(${DATE})((?:['’]s)?)(,?${S}+(?:${AT}${S}+)*[~≈]?)$`, "i");
const MID = new RegExp(`^(,?${S}+(?:on${S}+)?)(${DATE})`, "i");
const BACK = new RegExp(`^(?:(,?${S}+(?:(?:on|of)${S}+)?)(${DATE})|${S}+\\((${DATE})\\))(?!['’]s|:\\d|,?${S}+(?:${AT}${S}+)*[~≈]?(?:\\d{1,2}:\\d|\\d{1,2}${S}?[ap]\\.?m|noon|midnight|[012]\\dZ))`, "i");
// "Dec 8 and 9 at 04:00Z", "Mondays at 04:00Z": a day that can't be taken in with the time.
const STUCK = new RegExp(`(?:${MO}${S}\\d{1,2}(?:${S}?(?:,|&|and|to|[–-])${S}?\\d{1,2})+|(?:mon|tues|wednes|thurs|fri|satur|sun)days|\\d${S}?(?:,|&|and|to|[–-])${S}?${CAL})(?:,?${S}+(?:${AT}${S}+)*[~≈]?)?$`, "i");
const OFTEN = /\b(?:every|each|daily|nightly|hourly|weekdays|always|usually)\b[^.;:!?\n]{0,16}$/i;
const MORE = `(?:(?:at|about|around)${S}+)?[~≈]?`;
// What stands between two clocks: a range by a dash or by a word, a list, a correction (", not 4:40"), the same time told again.
const LINKS = [["R", `${S}?(?:[–—-]|\\.\\.)${S}?`], ["r", `${S}+(?:to|until|till|through)${S}+${MORE}`], ["L", `(?:${S}?,${S}*(?:(?:and|or|then)${S}+)?|${S}+(?:and|or|&)${S}+|${S}?/${S}?)${MORE}`],
  ["N", `,?${S}+not${S}+(?:(?:at|by|until)${S}+)?${MORE}`], ["D", `(?:${S}[a-z][\\w-]*){0,2}${S}?\\((?:(?:or|that is|that['’]s|which is|i\\.e\\.,?|=)${S}*)?${MORE}`],
  ["W", `(?:,?${S}+(?:which is|that is|that['’]s|i\\.e\\.,?)${S}+|${S}?=${S}?)${MORE}`]].map(([k, x]) => [k, new RegExp(`^${x}$`, "i")]);
const PREP = new RegExp(`(?<!\\w)(?:${AT.slice(3, -1)}|on|to)${S}+[~≈]?$`, "i");
const FROM = new RegExp(`(?<!\\w)(?:from|between)${S}+${MORE}$`, "i"), QUOTE = /["“”'‘’]/;

const here = t => -new Date(t).getTimezoneOffset(), dayNo = (t, off) => Math.floor((t + off * MIN) / DAY), mod = (a, b) => ((a % b) + b) % b;
let ef;
/** Minutes east of UTC in Toronto at t. */
function eastOff(t) {
  ef ||= new Intl.DateTimeFormat("en-US", { timeZone: "America/Toronto", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  const p = Object.fromEntries(ef.formatToParts(t).map(x => [x.type, +x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 6e4) * 6e4) / 6e4);
}

const MON3 = `jan feb mar apr may jun jul aug sep oct nov dec`.split(" "), DAY3 = `sun mon tue wed thu fri sat`.split(" ");
/** A written day: {mo, d[, y]}, {wd} (a weekday alone), {n[, part]} (today, tomorrow night); null when the words are no day ("it may 5", "sat"). */
function dateOf(s) {
  const b = /[ \t\u00a0\u202f]\((.*)\)$/.exec(s), sure = b && dateOf(b[1]); if (sure && sure.mo != null) return sure;   // "tonight (11-22)": the date decides
  s = s.replace(/[ \t\u00a0\u202f]\(.*\)$/, "").replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[.,]*[ \t\u00a0\u202f](?=.*\d)/i, "");   // "tomorrow (Fri)", "Wed 23 Dec"
  let m = /(?:(20\d\d)-)?(\d\d)-(\d\d)$/.exec(s), y, mo, d;
  if (m) [y, mo, d] = [+m[1] || 0, m[2] - 1, +m[3]];
  else if ((m = /(?:^|[^a-z\d])(\d{1,2})[a-z]*[ \t\u00a0\u202f]([a-z]{3})[a-z]*|(?:^|[^a-z\d])([a-z]{3})[a-z]*\.?[ \t\u00a0\u202f](\d{1,2})(?!\d)/i.exec(s))) {
    if (/(?:^|[^a-z])(?:may|mar|march)(?![a-z])/.test(s)) return null;
    [mo, d, y] = [MON3.indexOf((m[2] || m[3]).toLowerCase()), +(m[1] || m[4]), +(/20\d\d$/.exec(s) || [0])[0]];
  } else if ((m = /^(this|last|yesterday|tomorrow)?[ \t\u00a0\u202f]?(morning|afternoon|evening|night)$/i.exec(s))) return { n: { tomorrow: 1, yesterday: -1, last: -1 }[(m[1] || "").toLowerCase()] || 0, part: m[2].toLowerCase() };
  else if ((m = /^(today|tonight|tomorrow|yesterday)$/i.exec(s))) return { n: { tomorrow: 1, yesterday: -1 }[s.toLowerCase()] || 0, part: /tonight/i.test(s) ? "night" : "" };
  else return /^(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\.?$/.test(s) ? null : { wd: DAY3.indexOf(s.slice(0, 3).toLowerCase()) };
  return mo >= 0 && mo < 12 && d > 0 && new Date(Date.UTC(2024, mo, d)).getUTCMonth() === mo ? { y, mo, d } : null;
}
// The hours a part of the day runs, from its day's midnight.
const HOURS = { morning: [3, 12.5], afternoon: [12, 18.5], evening: [16, 24], night: [17, 29] };
/** The part of the day `date` names on a clock `off` minutes from UTC, seen from ref, in ms: [from, to]. In the small hours "tonight" is the night still running. */
function span(date, ref, off) {
  const [a, b] = HOURS[date.part], day = dayNo(ref - (date.part === "night" && !date.n ? 5 * 36e5 : 0), off) + date.n;
  return [day * DAY - off * MIN + a * 36e5, day * DAY - off * MIN + b * 36e5];
}
const near = (ts, ref) => ts.reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
const h24 = k => (k.ap ? k.h % 12 + (k.ap === "p" ? 12 : 0) : k.h);
const offOf = (z, t) => (z === "U" ? 0 : eastOff(t));
/** The clock of k on day number `day` of its zone, or of k.wz: "11 am Vancouver on December 27 (18:00Z)" is 18:00Z on Vancouver's 27th. */
const on = (k, day) => { const o = offOf(k.z, day * DAY + DAY / 2), w = k.wz ?? o; return day * DAY + (mod(h24(k) * 60 + k.mi - o + w, 1440) - w) * MIN; };
/** The instant of a clock with its own written day. */
function dated(k, ref) {
  const { y, mo, d, wd, n, part } = k.date, today = dayNo(ref, k.wz ?? offOf(k.z, ref));
  if (mo != null) { const yr = new Date(ref).getUTCFullYear(); return on(k, near((y ? [y] : [yr, yr - 1, yr + 1]).map(v => Date.UTC(v, mo, d)), ref) / DAY); }
  if (wd != null) return near([-10, -3, 4].map(v => on(k, today + v + mod(wd - 4 - today - v, 7))), ref);
  const all = [-2, -1, 0, 1, 2].map(v => on(k, today + v));
  if (part) { const [a, b] = span(k.date, ref, eastOff(ref)), t = all.filter(x => x >= a && x <= b); return near(t.length ? t : all, ref); }
  const two = [today + n, dayNo(ref, eastOff(ref)) + n].map(v => on(k, v)), side = two.filter(t => !n || (t - ref) * n > 0);   // late in the evening UTC is a day ahead of the writer's
  const t = near(side.length ? side : two, ref);
  k.loose = !n && (two[0] - ref) * (two[1] - ref) < 0 && Math.abs(t - ref) > 72e5;   // "14:39 UTC today" at 03:36Z: this morning's or tomorrow's? Only the clock is sure
  return t;
}
/** Whether the written day still holds on the reader's clock. known: ref is when the words were written. */
function holds(k, t, ref, known) {
  const { mo, n, part } = k.date, off = here(t), day = dayNo(t, off);
  if (k.loose) return false;
  if (mo != null || n == null || !known) return day === dayNo(t, k.wz ?? offOf(k.z, t)) && (!part || known || part !== "night");
  if (part) { const [a, b] = span(k.date, ref, here(ref)); return t >= a && t <= b; }
  return day - dayNo(ref, here(ref)) === n;
}

/** Every clock in text with its zone mark and written day. start and end hold all of it, c0 to z1 the clock and its mark. */
function clocks(text) {
  const out = []; let pos = 0;
  for (let m; ;) {
    TOK.lastIndex = pos; if (!(m = TOK.exec(text))) return out;
    const [all, iso, h, mi, ap, hAp, ap2, hz, bare, word] = m, c0 = m.index, c1 = c0 + all.length, from = pos; pos = c1;
    const k = { c0, c1, start: c0, end: c1, z1: c1, h: +(h || hAp || hz || bare || 12), mi: +(mi || 0), ap: word ? (/noon/i.test(word) ? "p" : "a") : (ap || ap2 || "").toLowerCase(), word: !!word, bare: !!bare, mark: "", date: null, at: "" };
    if ((k.ap || bare) && (k.h < 1 || k.h > 12)) continue;
    // "18:00-19:30" and "03:00Z..12-07 04:00Z" are ranges, "v2-10:30" and "2.3.293.10:30" names
    const tie = out.length && out[out.length - 1].end === from ? (/^[ \t]?(?:\.\.|[–—-])/.exec(text.slice(from, c0)) || [""])[0].length : 0;
    if (/[.-]/.test(text[c0 - 1] || "") && !(tie && from + tie === c0)) continue;
    const cut = Math.max(from + tie, c0 - 72), before = text.slice(cut, c0), f = !iso && FRONT.exec(before), day = iso ? dateOf(iso) : f && dateOf(f[2]);
    if (iso && !day) continue;
    if (iso) Object.assign(k, { date: day, at: "iso", dig: true });
    else if (day) Object.assign(k, { date: day, at: "front", start: cut + f.index, on: f[1], join: f[4], dig: /^(?:20\d\d-)?\d\d-\d\d$/.test(f[2]), num: /^,?[ \t\u00a0\u202f]+$/.test(f[4]) && !f[1] && /^(?:20\d\d-)?\d\d-\d\d$/.test(f[2]) });
    else if (STUCK.test(before)) k.stuck = true;
    else if (/(?:^|[^\w-])\d\d-\d\d[ \t]$/.test(before)) continue;   // "13-45 10:00Z"
    if (hz && !iso && !k.num) continue;
    if (bare && /(?:and|or)/i.test(text.slice(c1, c1 + 5)) && !/(?:between|from|at|either)[ \t]+$/i.test(before)) continue;
    let rest = text.slice(c1, c1 + 80), z = ZONE.exec(rest), mid = null;
    if (!z && !hz && !day && (mid = MID.exec(rest))) { const d2 = dateOf(mid[2]), z2 = d2 && ZONE.exec(rest.slice(mid[0].length)); if (z2) { z = z2; Object.assign(k, { date: d2, at: "mid", words: mid[0] }); } else mid = null; }
    const name = z && (z[1] || z[2] || z[3] || z[4] || z[5]);
    if (z && !(z[1] && k.ap) && !(/^(?:[ep][sd]?t)$/i.test(name) && name !== name.toUpperCase())) {
      k.mark = /^(?:Z|UTC|GMT)$/i.test(name) ? "U" : /^(?:Tor|E)/i.test(name) ? "E" : "P"; k.zed = !!z[1];
      k.z1 = k.end = c1 + (mid ? mid[0].length : 0) + z[0].length;
    } else if (hz) continue;
    if (!k.date) { const b = BACK.exec(text.slice(k.z1, k.z1 + 80)), d = b && dateOf(b[2] || b[3]); if (d) { Object.assign(k, { date: d, at: "back", words: b[0] }); k.end = k.z1 + b[0].length; } }
    pos = k.end; out.push(k);
  }
}
const link = gap => (LINKS.find(([, re]) => re.test(gap)) || [""])[0];

/** "17:30Z (10:30 am Vancouver)", "15:00Z, which is 10:00 Toronto": the offset at which clock a tells b's time, if there is one. */
function same(a, b, ref) {
  const offs = k => ({ U: [0], E: [eastOff(ref)], P: [-420, -480] })[k.mark] || [eastOff(ref), here(ref), -420], at = (k, o) => mod(h24(k) * 60 + k.mi - o, 1440);
  return offs(a).find(x => offs(b).some(y => at(a, x) === at(b, y)));
}
const real = k => k.mark === "U" || k.mark === "E";
/** Takes the second telling of a time into the first: the clock with a zone we know (and a day, if one has it) is the one that counts. */
function fold(text, ks, ref) {
  for (let i = 0; i + 1 < ks.length; i++) {
    const a = ks[i], b = ks[i + 1], gap = text.slice(a.end, b.start), how = link(gap);
    if (!how || how === "R" || how === "r" || how === "N") continue;
    // a range told twice: "04:11–04:27Z (23:11–23:27 Toronto)"
    const ranged = k => /r/i.test(k + 1 < ks.length ? link(text.slice(ks[k].end, ks[k + 1].start)) : ""), two = i > 0 && ranged(i - 1) && ranged(i + 1), last = two ? ks[i + 2] : b;
    if (how === "L" && !(a.mark ? last.mark && a.mark !== last.mark : a.ap && b.mark === "U" && !b.ap)) continue;
    // "the 12:00Z reading (07:00 Toronto)" keeps its word
    const words = how === "D" ? gap.replace(/^[ \t\u00a0\u202f](?:local|machine|[a-z]+(?=[ \t\u00a0\u202f]time))(?:[ \t\u00a0\u202f]time)?(?!\w)/i, "").replace(/[ \t\u00a0\u202f]*\([^]*$/, "") : "";
    if (words && !(real(a) && last.mark)) continue;
    if (!two && ranged(i + 1)) continue;
    if (!real(a) && !real(last)) continue;
    const pairs = two ? [[ks[i - 1], b], [a, last]] : [[a, b]];
    for (const [x, y] of pairs) { if (!x.mark) x.was = x.mark, x.mark = two ? a.mark : x.mark; if (!y.mark && two) y.mark = last.mark; }
    const wz = pairs.map(([x, y]) => same(x, y, ref));
    if (wz.some(o => o == null)) { if (two) for (const [x, y] of pairs) { if ("was" in x && x !== a) x.mark = x.was; if (y !== last) y.mark = ""; } continue; }
    let end = last.end, after = "";
    if (how === "D") {
      const tail = text.slice(end), shut = /^[ \t]?\)/.exec(tail), more = /^[,;]?[ \t]+(?=[^()\n]{1,120}\))/.exec(tail);
      if (shut) { end += shut[0].length; after = words; } else if (more) { end += more[0].length; after = words + " ("; } else continue;
    }
    const take = !real(a) || (real(last) && !a.date && !pairs[0][0].date && (last.date || pairs[0][1].date));
    for (const [i, [x, y]] of pairs.entries()) {
      if (take) { const own = x.date && !real(x) ? { wz: wz[i] } : { date: y.date, at: y.date ? "in" : "" }; Object.assign(x, { h: y.h, mi: y.mi, ap: y.ap, word: y.word && !y.date, z: y.mark, took: true }, own); }
      else if (y.date) x.word = false;
    }
    if (two && "was" in ks[i - 1]) ks[i - 1].mark = ks[i - 1].was;
    Object.assign(a, { end, after, told: true, nz: how === "W" ? last.mark : a.mark || last.mark });
    ks.splice(i + 1, two ? 2 : 1); i--;
  }
  return ks;
}

const NAMED = new RegExp(`(?<![\\w.:-])(?:${NUM}|${CAL})`, "gi"), CUT = /[.!?:]["')\]*]*\s+(?=[A-Z`*(\d])/;
/** The day named last in the sentence before i: t of the clock it belongs to, or its number; seen: the day the reader is shown for it; open: whether i is in a bracket behind it. */
function dayBefore(text, i, ks, ref) {
  const sent = text.slice(Math.max(0, i - 400), i).split("\n").pop().split(CUT).pop(), m = [...sent.matchAll(NAMED)].pop(), date = m && dateOf(m[0]);
  if (!date || date.mo == null) return null;
  const p = i - sent.length + m.index, k = ks.find(x => x.t != null && p >= x.start && p < x.end), yr = new Date(ref).getUTCFullYear();
  const day = near((date.y ? [date.y] : [yr, yr - 1, yr + 1]).map(v => Date.UTC(v, date.mo, date.d)), ref) / DAY;
  let open = 0; for (const c of text.slice(p + m[0].length, i)) open = c === "(" ? open + 1 : c === ")" ? Math.max(0, open - 1) : open;
  return { t: k ? k.t : null, day, seen: k ? dayNo(k.t, here(k.t)) : day, open: open > 0 };
}
const THAT = /^[ \t\u00a0\u202f]+(?:that|the[ \t\u00a0\u202f](?:next|same|following))[ \t\u00a0\u202f](?:day|morning|afternoon|evening|night)(?!\w)/i;

/** Splits text into plain strings and {src, t, t2, plain, day} for each time in it that the reader's clock tells otherwise. ref is the post's time in ms;
 * known: false when the line's own time isn't known. plain: only the clock is shown (its day is written beside it, or is no news); day: its day is known.
 * A string can hold a word that isn't in the text ("Mon " before a time whose day would go missing) or lack a second telling; `at` is where src stands.
 * digits: only times with a date in digits ("12-14 06:10Z"), for a file, which has no time of its own to be nearest to. */
export function utcTimes(text, ref, known = true, digits = false) {
  if (!/\d(?::\d\d|Z|[ \t\u00a0\u202f]?[ap]\.?m)|noon|midnight/i.test(text) || !/\dZ|UTC|GMT|E[SD]?T|Toronto|Eastern/i.test(text)) return text ? [text] : [];
  const ks = fold(text, clocks(text), ref), out = []; let last = 0;
  const say = s => { if (!s) return; if (typeof out[out.length - 1] === "string") out[out.length - 1] += s; else out.push(s); };
  const today = dayNo(ref, here(ref)), wday = t => (wd ||= new Intl.DateTimeFormat(LOC, { weekday: "short" })).format(t);
  for (let i = 0; i < ks.length;) {
    // One run: clocks joined by a dash, "to", "and", a comma. Its zone mark stands for the clocks before it, and for ", not 4:40" behind it.
    const run = [ks[i]], by = [];
    while (++i < ks.length) { const how = link(text.slice(ks[i - 1].end, ks[i].start)); if (!/^[RrLN]$/.test(how) || run[run.length - 1].after) break; by.push(how); run.push(ks[i]); }
    for (let j = run.length - 1; j >= 0; j--) {
      const k = run[j], next = run[j + 1];
      if (!k.z) k.z = k.mark || (next && by[j] !== "N" && !next.took && next.z && !(k.ap && next.z === "U" && !next.ap) ? next.z : "");
    }
    for (let j = 1; j < run.length; j++) if (!run[j].z && by[j - 1] === "N") run[j].z = run[j - 1].nz || run[j - 1].z;
    // "started 03:04 Toronto, about 05:00", "from 10:07 Toronto to noon": the zone holds for the clock behind it, unless that one is the same time here
    for (let j = 1; j < run.length; j++) {
      const k = run[j], o = run[j - 1];
      if (k.z || by[j - 1] === "N" || !real({ mark: o.z }) || (by[j - 1] === "L" && (o.z !== "E" || o.ap || (k.ap && !k.word)))) continue;
      if (mod(h24(k) * 60 + k.mi - h24(o) * 60 - o.mi - here(ref) + offOf(o.z, ref), 1440)) k.z = o.z;
    }
    // "7:20 to 7:53 pm", "11:00 and 2:00 pm": a clock without am or pm beside one that has it takes the half of the day that runs on to it.
    const half = (k, o, back) => { if (k.ap || !o || !o.ap || k.zed || k.took || k.h < 1 || k.h > 12) return; const gap = p => mod((h24({ h: k.h, ap: p }) * 60 + k.mi - h24(o) * 60 - o.mi) * (back ? 1 : -1), 1440); k.ap = gap("a") < gap("p") ? "a" : "p"; };
    for (let j = run.length - 2; j >= 0; j--) half(run[j], run[j + 1]);
    for (let j = 1; j < run.length; j++) if (by[j - 1] === "N") { const k = run[j], o = run[j - 1]; if (!k.ap && o.ap && k.h > 0 && k.h < 13) { const d = p => { const g = mod(h24({ h: k.h, ap: p }) * 60 + k.mi - h24(o) * 60 - o.mi, 1440); return Math.min(g, 1440 - g); }; k.ap = d("a") < d("p") ? "a" : "p"; } } else half(run[j], run[j - 1], true);
    if (run.some(k => k.bare && !k.ap)) continue;
    if (run.length === 1 && run[0].word && run[0].ap === "a" && !run[0].date && /(?:^|\W)from[ \t\u00a0\u202f]+$/i.test(text.slice(Math.max(0, run[0].c0 - 8), run[0].c0))) continue;   // where a day named elsewhere starts
    // Their instants, left to right: a written day carries on to the clocks behind it, and one written last counts for those before it.
    const live = run.filter(k => k.z === "U" || k.z === "E"), range = j => /r/i.test(by[j]), around = (k, t) => near([-1, 0, 1].map(v => on(k, dayNo(t, offOf(k.z, t)) + v)), t);
    let named = null, vague = false;   // the day the sentence named before it; no day we can be sure of
    if (!live.length) continue;
    const step = (k, o, j, dir) => { if (by[j] === "N") return around(k, o.t); let t = on(k, dayNo(o.t, offOf(k.z, o.t))); if (range(j)) while ((t - o.t) * dir <= 0) t += dir * DAY; else if ((o.t - t) * dir > DAY / 2) t += dir * DAY; return t; };
    const idx = live.map(k => run.indexOf(k)), first = live.findIndex(k => k.date);
    if (first >= 0) {
      live.forEach((k, j) => { if (k.date) k.t = dated(k, ref); else if (j > first) { k.t = step(k, live[j - 1], idx[j] - 1, 1); k.from = live[j - 1].from || live[j - 1]; } });
      for (let j = first - 1; j >= 0; j--) { const o = live[j + 1]; live[j].t = /^(?:front|iso)$/.test(live[first].at) && !range(idx[j]) ? around(live[j], ref) : step(live[j], o, idx[j], -1); if (!/^(?:front|iso)$/.test(live[first].at)) live[j].from = live[first]; }
    } else {
      const tries = [-1, 0, 1].map(v => { const ts = []; live.forEach((k, j) => { k.t = j ? step(k, { t: ts[j - 1] }, idx[j] - 1, 1) : on(k, dayNo(ref, offOf(k.z, ref)) + v); ts.push(k.t); }); return ts; });
      const off = ts => { const a = Math.min(...ts), b = Math.max(...ts); return [ref < a ? a - ref : ref > b ? ref - b : 0, Math.abs((a + b) / 2 - ref)]; };
      const best = tries.reduce((a, b) => { const x = off(a), y = off(b); return y[0] < x[0] || (y[0] === x[0] && y[1] < x[1]) ? b : a; });
      live.forEach((k, j) => { k.t = best[j]; });
      // A day named earlier in the sentence: in a bracket behind it the clock is that day's, unless it is about now; elsewhere, where the two disagree, only the clock is sure.
      const c = dayBefore(text, run[0].start, ks, ref), away = off(best)[0], k0 = live[0];
      const tc = c && (c.t == null ? on(k0, c.day) : around(k0, c.t));
      if (c && tc === k0.t) named = c;
      else if (c && c.open && (away > 72e5 || !known)) { named = { ...c, taken: true }; live.forEach((k, j) => { k.t = j ? step(k, live[j - 1], idx[j] - 1, 1) : tc; }); }
      else vague = !!c || away > 216e5;
      if (THAT.test(text.slice(run[run.length - 1].end, run[run.length - 1].end + 40))) vague = true;
    }
    if (digits && !live.every(k => (k.from || k).dig)) continue;
    // Text that quotes a time ("not "02:14 UTC""), and a day that would be wrong here but can't be taken in, stay as written.
    const g0 = run[0].start, g1 = run[run.length - 1].end;
    if (QUOTE.test(text[g0 - 1] || "") && QUOTE.test(text[g1] || "") && !run.some(k => k.at === "iso" || k.num)) continue;
    for (const k of live) k.keep = k.date ? holds(k, k.t, ref, known) : null;
    if (live.some(k => (k.stuck && dayNo(k.t, here(k.t)) !== dayNo(k.t, offOf(k.z, k.t))) || (k.keep === false && !known && k.date.mo == null))) continue;
    const often = OFTEN.test(text.slice(Math.max(last, g0 - 60), g0));
    let shown = today, told = false;
    for (let j = 0; j < live.length; j++) {
      const k = live[j], n = idx[j], owner = k.from || k, r = dayNo(k.t, here(k.t)), nx = live[j + 1];
      // "5:50 to 5:59 pm Toronto" is one span; "from 5:50 to 5:59 pm" keeps its words.
      const pair = nx && idx[j + 1] === n + 1 && range(n) && !k.mark && !k.took && (!nx.date || nx.at === "back" || nx.at === "mid") && !(by[n] === "r" && FROM.test(text.slice(Math.max(0, k.c0 - 24), k.c0))) ? nx : null;
      const z = pair || k, all = [k, ...(pair ? [pair] : [])];
      const eatsDay = z.keep === false || k.keep === false, behind = z.date && (z.at === "back" || z.at === "mid") ? z : null;
      // a day written behind a list holds for all of it, or it is taken in
      const whole = behind ? live.filter(x => x === z || x.from === z || x === k).every(x => x.keep !== false && (x === z || !x.from || dayNo(x.t, here(x.t)) === dayNo(z.t, here(z.t)))) : true;
      if (here(k.t) === offOf(k.z, k.t) && !all.some(x => x.told)) { shown = r; told = !!k.date; if (pair) j++; continue; }   // already the reader's clock
      const ownFront = k.date && (k.at === "front" || k.at === "iso" || k.at === "in"), eat = ownFront && (k.keep === false || k.at !== "front" || (k.num && k.z === "U" && k.wz == null));
      const eatBack = behind && !(behind.keep && whole);
      const covered = owner !== k && (owner.at === "back" || owner.at === "mid") && live.filter(x => x === owner || x.from === owner).every(x => dayNo(x.t, here(x.t)) === dayNo(owner.t, here(owner.t))) && owner.keep;
      const dayKnown = !!(k.date || k.from || z.date || named);
      let plain = owner.loose || z.loose || (ownFront && !eat) || (behind && !eatBack) || covered || (j > 0 && told && r === shown) || k.stuck || ((k.word || often) && !dayKnown)
        || vague || (n > 0 && by[n - 1] === "N") || (named && named.taken && r === named.seen);
      const a = eat ? k.start : k.c0, b = behind && !eatBack && !z.told ? (z.at === "mid" ? z.z1 : z.z1) : z.end;
      say(text.slice(last, a));
      // "on Dec 1 at 03:37 UTC" is "on Nov 30, 8:37 PM", and "at 8:37 PM" when that is the post's own day
      if (eat && k.at === "front") say((r !== today && !k.loose ? k.on : (k.on || /at[ \t\u00a0\u202f]/i.test(k.join)) && !PREP.test(text.slice(Math.max(last, a - 12), a)) ? (/^O/.test(k.on) ? "At " : "at ") : "")
        + (k.join.match(/[a-z]+|[~≈]/gi) || []).filter(w => !/^at$/i.test(w)).map(w => (/[~≈]/.test(w) ? w : w + " ")).join(""));
      // the reader would take it for the day just named
      if (!plain && j === 0 && named && r === today && r !== named.seen) say(wday(k.t) + " ");
      if (!plain && j > 0 && r === today && shown !== today && told && (!range(n - 1) || k.t - live[j - 1].t >= DAY) && (known || dayKnown)) say(wday(k.t) + " ");
      out.push({ src: text.slice(a, b), t: k.t, t2: pair ? pair.t : null, plain: !!plain, day: dayKnown && !plain, at: a });
      if (behind && !eatBack && (z.told || z.at === "mid")) say(z.words.replace(/,$/, ""));
      say(z.after || "");
      last = b; shown = r; told = true;
      if (pair) { shown = dayNo(pair.t, here(pair.t)); j++; }
    }
  }
  say(text.slice(last));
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

/** The same for a short line that is plain words (a card, a row, a to-do), `code` left as written. Without the line's own time (ref), an undated time is
 * only the clock: naming a weekday would be a guess. */
export function hereTimes(text, ref = null) {
  if (!text || !/\dZ|UTC|GMT|E[SD]?T\b|Toronto|Eastern/i.test(text)) return text;
  const r = ref ?? Date.now();
  if (new Date(r).getTimezoneOffset() === 0) return text;
  return text.split(/(```[^]*?(?:```|$)|`[^`\n]*`)/).map(s => (s[0] === "`" ? s : utcTimes(s, r, ref != null).map(p => (typeof p === "string" ? p : localLabel(p.t, p.plain || (ref == null && !p.day) ? p.t : r, p.t2))).join(""))).join("");
}

const SKIP = "code, pre, a, time, kbd, samp, .katex, .rc-fig, svg, textarea, [contenteditable]";
/** Rewrites UTC (and Toronto) times in root's text into <time> elements. Leaves code, links and drawings alone, and does nothing for a reader on UTC. */
export function localizeTimes(root, ref = Date.now()) {
  if (!root || new Date(ref).getTimezoneOffset() === 0) return;
  const doc = root.ownerDocument, walk = doc.createTreeWalker(root, 4 /* text */), hits = [];
  for (let n; (n = walk.nextNode());) {
    if (n.parentElement?.closest(SKIP)) continue;
    const parts = utcTimes(n.data, ref);
    if (parts.length > 1 || (parts.length && typeof parts[0] !== "string")) hits.push([n, parts]);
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
