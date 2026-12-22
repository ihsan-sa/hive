// The choices a waiting line offers, read from its own words or from the post it stands for, so its card can show them as buttons.
// A question's card had Done, which put it away and told the agent that asked only "done" (design round, 12220226634b).
// "Reply a (both), b (main only) or c (wait)." gives Both, Main only, Wait; "(a) Both boards now: US$558. / (b) … / (c) …" under a question
// gives the same from the post. Anything it can't read for certain gives null, and the card keeps Comment alone.

const WORDS = "yes|no|go|no[- ]go|both|neither|none|either|all|wait|skip|now|later|stop|keep|leave it";
const ITEM = `(?:\\*{0,2}["“'\`(]?(?:[a-hA-H]|[1-9]|${WORDS})["”'\`)]?\\*{0,2}(?![\\w-]))(?:\\s*\\([^()\\n]{1,80}\\))?`;
const SEP = "(?:\\s*,\\s*(?:or\\s+)?|\\s+or\\s+|\\s*/\\s*)";
const LIST = new RegExp(`\\b(?:reply|answer|respond|pick|choose|say|send)(?:\\s+(?:with|me|here|one of))*:?\\s+(${ITEM}(?:${SEP}${ITEM})+)\\s*(?=$|[.;!?\\n]|,?\\s+(?:and|to|if|in|here|below|by)\\b)`, "gi");
const ONE = new RegExp(`^\\*{0,2}["“'\`(]?([a-hA-H]|[1-9]|${WORDS})["”'\`)]?\\*{0,2}(?:\\s*\\(([^()]{1,80})\\))?$`, "i");
const OPT = /^\s*(?:[-*]\s+)?\*{0,2}(?:\(([a-hA-H]|[1-9])\)|([a-hA-H]|[1-9])\)|([a-hA-H])\.)\*{0,2}\s+(.+)$/;
const YESNO = /^(?:yes|no|go|no[- ]go|ok)$/i, MAX = 6, SHORT = 28;

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
const bare = s => String(s || "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
/** An option's few words for its button: up to its first stop, or "" when even that is too long. */
const short = s => { const t = bare(s).split(/[:;,.](?=\s|$)|\s[–—(]/)[0].trim(); return t && t.length <= SHORT && !/[@`]|\b(?:yes|approved?)\s*:/i.test(t) ? cap(t) : ""; };   // the dash posts these words: never a mention or a word

/** The lettered or numbered options in text, in order from a or 1: a Map key -> words, or null when there are none, one, or two lists. */
function options(text) {
  const out = new Map(); let n = 0;
  for (const line of String(text || "").split("\n")) {
    const m = OPT.exec(line); if (!m) continue;
    const k = (m[1] || m[2] || m[3]).toLowerCase(), want = /\d/.test(k) ? String(n + 1) : String.fromCharCode(97 + n);
    if (k !== want || (out.size && /\d/.test(k) !== /\d/.test([...out.keys()][0]))) return null;
    out.set(k, bare(m[4])); n++;
  }
  return out.size >= 2 && out.size <= MAX ? out : null;
}
const choice = (key, words) => { const k = key.length === 1 ? key.toLowerCase() : cap(key.toLowerCase()), lab = key.length === 1 ? short(words) : "";
  return { key: k, label: lab || (key.length === 1 ? k.toUpperCase() : k), say: key.length > 1 ? k : lab ? `${k}: ${lab}` : k, full: bare(words) || k }; };

/** "Reply a (both), b or c": the last such list in text, its bare letters named from opts. */
function listed(text, opts) {
  let hit = null; for (const m of String(text || "").matchAll(LIST)) hit = m[1];
  if (!hit) return null;
  const items = hit.match(new RegExp(ITEM, "gi")) || [], out = [], seen = new Set();
  for (const it of items) { const m = ONE.exec(it.trim()); if (!m) return null; const k = m[1].toLowerCase(); if (seen.has(k)) return null; seen.add(k);
    const o = (opts && opts.get(k)) || "", c = choice(m[1], m[2] || o); if (bare(o).length > c.full.length) c.full = bare(o); out.push(c); }   // "a (both)" over "(a) Both boards now: US$558.": the short words name the button, the long ones say what it costs
  return out.length >= 2 && out.length <= MAX && !out.every(c => YESNO.test(c.key)) ? out : null;   // a plain yes or no stays Approve and Deny
}
/** The part of a post that asks: from its last "For you:" on, or from its last question that has options after it. */
function asking(text) {
  const t = String(text || ""), i = t.toLowerCase().lastIndexOf("for you:"); if (i >= 0) return t.slice(i);
  const ls = t.split("\n"); for (let n = ls.length - 1; n >= 0; n--) if (/\?\W*$/.test(ls[n]) && !OPT.test(ls[n])) return ls.slice(n).join("\n");
  return "";
}
/** [{key, label, say, full}] or null. line is the row's words, post its post's text. The line's own list wins; the post's is read only when the line asks something. */
export function readChoices(line, post) {
  const ask = asking(post), opts = options(ask), own = listed(line, opts);
  if (own) return own;
  if (!/\?/.test(line || "")) return null;
  const said = listed(ask, opts); if (said) return said;
  return opts && /\?/.test(ask) ? [...opts].map(([k, v]) => choice(k, v)) : null;
}
