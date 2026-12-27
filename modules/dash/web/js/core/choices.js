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
const NUM = /^\s*([1-9])\.\s+(.+)$/, NAMED = /^\s*[-*]\s+\*\*([A-Za-z][\w -]{0,14}?):?\*\*:?\s+(.+)$/;
const YESNO = /^(?:yes|no|go|no[- ]go|ok)$/i, MAX = 6, SHORT = 28;

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
const bare = s => String(s || "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
/** An option's few words for its button: up to its first stop, or "" when even that is too long. */
const fits = t => !!t && t.length <= SHORT && !/[@`]|\b(?:yes|approved?)\s*:/i.test(t);   // the dash posts these words: never a mention or a word
const short = s => { const t = bare(s).split(/[:;,.](?=\s|$)|\s[–—(]/)[0].trim(); return fits(t) ? cap(t) : ""; };

/** The same with more of its words kept, for options that start alike: "Enter, all rights reserved" beside "Enter, files free to reuse". */
const longer = s => { const t = bare(s).split(/[:;.](?=\s|$)|\s[–—(]/)[0].trim(); return t.length <= SHORT ? short(t.replace(/,/g, "\u0001")).replace(/\u0001/g, ",") : ""; };
/** No two buttons may read the same: ones that do take more of their words, or go back to their letter. */
function apart(cs) {
  const twin = c => cs.some(o => o !== c && o.label.toLowerCase() === c.label.toLowerCase()), name = (c, l) => { c.label = l || c.key.toUpperCase(); c.say = l ? `${c.key}: ${l}` : c.key; };
  for (const f of [c => longer(c.full), () => ""]) for (const c of cs.filter(c => c.key.length === 1 && twin(c))) name(c, f(c));
  return cs;
}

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
/** A post's last "1. 2. 3." list when it has exactly n lines, or null: steps are written that way too, so it is read only for a line that says "reply 1, 2 or 3". */
function numbered(text, n) {
  let cur = [], last = null;
  for (const line of String(text || "").split("\n")) { const m = NUM.exec(line); if (!m) continue; if (m[1] === "1") cur = []; if (Number(m[1]) !== cur.length + 1) { cur = []; continue; } cur.push(bare(m[2])); last = cur; }
  return last && last.length === n ? new Map(last.map((x, i) => [String(i + 1), x])) : null;
}
/** What a post says each of these words comes to ("- **send**: the 45 notes still go out"): a Map word -> words, empty unless it has them all. */
function named(text, words) {
  const all = new Map(); for (const line of String(text || "").split("\n")) { const m = NAMED.exec(line); if (m) all.set(m[1].trim().toLowerCase(), bare(m[2])); }
  return words.every(x => all.has(x)) ? all : new Map();
}
const choice = (key, words) => { const k = key.length === 1 ? key.toLowerCase() : cap(key.toLowerCase()), lab = key.length === 1 ? short(words) : "";
  return { key: k, label: lab || (key.length === 1 ? k.toUpperCase() : k), say: key.length > 1 ? k : lab ? `${k}: ${lab}` : k, full: bare(words) || k }; };

/** "Reply a (both), b or c": the last such list in text, its bare letters named from opts. */
function listed(text, opts, post) {
  let hit = null; for (const m of String(text || "").matchAll(LIST)) hit = m[1];
  if (!hit) return null;
  const items = hit.match(new RegExp(ITEM, "gi")) || [], out = [], seen = new Set();
  if (!opts && items.every(x => /^\W*[1-9]\W*$/.test(x))) opts = numbered(post, items.length);
  for (const it of items) { const m = ONE.exec(it.trim()); if (!m) return null; const k = m[1].toLowerCase(); if (seen.has(k)) return null; seen.add(k);
    const o = (opts && opts.get(k)) || "", c = choice(m[1], m[2] || o); if (bare(o).length > c.full.length) c.full = bare(o); out.push(c); }   // "a (both)" over "(a) Both boards now: US$558.": the short words name the button, the long ones say what it costs
  return out.length >= 2 && out.length <= MAX && !out.every(c => YESNO.test(c.key)) ? apart(out) : null;   // a plain yes or no stays Approve and Deny
}
/** The part of a post that asks: from its last "For you:" on, or from its last question that has options after it. */
function asking(text) {
  const t = String(text || ""), i = t.toLowerCase().lastIndexOf("for you:"); if (i >= 0) return t.slice(i);
  const ls = t.split("\n"); for (let n = ls.length - 1; n >= 0; n--) if (/\?\W*$/.test(ls[n]) && !OPT.test(ls[n])) return ls.slice(n).join("\n");
  return "";
}
const PICK = "send|hold|buy|skip|keep|drop|stop|swap|wait|publish|merge|leave|start|continue|pause|change";
const PAIR = new RegExp(`^(?:say|pick|choose|reply|answer|decide)(?:\\s+(?:with|whether to))?\\s+(${PICK})\\s+or\\s+(${PICK})\\b(?!\\s+(?:for\\s+)?each\\b)`, "i");
const QUOTED = /\b(?:say|pick|choose|reply|answer)(?:\s+with)?\s+["“]([A-Za-z][\w -]{0,14})["”]\s+or\s+["“]([A-Za-z][\w -]{0,14})["”]/i;
const YES_IF = /^(?:say|reply|answer) yes if\b/i, YES_NO = /^(?:say|reply|answer) yes\b/i, ASKS = /^(?:say|choose|pick|reply|answer|decide)\b/i;
const said = (word, words) => ({ key: word.toLowerCase(), label: cap(word.toLowerCase()), say: cap(word.toLowerCase()), full: words ? `${cap(word.toLowerCase())}: ${words}` : cap(word.toLowerCase()) });
/** A choice the line names in words: "Pick send or hold for the notes", 'Reply "swap" or "keep"', "Say yes if the arrangement looks right". */
function worded(line, post) {
  const m = PAIR.exec(line) || QUOTED.exec(line), ws = m ? [m[1].toLowerCase(), m[2].toLowerCase()] : YES_IF.test(line) ? ["yes", "no"] : null;
  if (!ws || ws[0] === ws[1] || (m && ws.every(x => YESNO.test(x)))) return null;
  const by = named(post, ws); return ws.map(x => said(x, by.get(x)));
}
/** A row's sentence without its lead "**Project** (…):". */
const unled = s => String(s || "").replace(/^\s*(?:\*\*[^*]*\*\*\s*)?(?:\([^)]*\)\s*)?:?\s*/, "");
/** Whether the post's own options are the ones the sentence names: as many, in the same order, and each has every word of its name. "(a) Both boards now: US$558.75" is "Both boards"; another list in the
 *  post is not. One word in common is too little: "the" is enough to take two ways to post a parcel for two cases. A miss costs little, since the buttons then read as the sentence does. */
const alike = (cs, names) => cs.length === names.length && cs.every((c, i) => { const has = new Set(wordsIn(c.full)), name = wordsIn(names[i]); return name.length > 0 && name.every(x => has.has(x)); });
const wordsIn = s => String(s || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** [{key, label, say, full}] or null: a waiting row's choices. asks is the answer its sentence was written for (core/needs.js answerOf), and it decides: a choice has the options named there, in the
 *  post's own words when it lists the same ones, since those say what each costs; a yes has none, but for "Say yes if …", whose Yes and No the post may explain; a thing to do, or to say in
 *  words, has none. Without it they are read from the words themselves (guessed). */
export function readChoices(line, post, shown = line, asks = null) {
  if (!asks) return guessed(line, post, shown);
  const own = asks.kind === "pick" || asks.kind === "yes" ? guessed(line, post, shown) : null;
  if (asks.kind === "yes") return own && own.every(c => YESNO.test(c.key)) ? own : null;
  if (asks.kind !== "pick" || asks.options.length < 2 || !asks.options.every(fits)) return null;
  return own && alike(own, asks.options) ? own : asks.options.map(o => ({ key: o.toLowerCase(), label: cap(o), say: cap(o), full: cap(o) }));
}
/** line is the row's words, post its post's text, shown the sentence the card shows when that is another one. The line's own list wins; then a choice the shown sentence names; the post's
 *  own list is read when either asks something or says to say, choose, pick or reply. */
function guessed(line, post, shown) {
  const ask = asking(post), opts = options(ask), l = unled(line), s = unled(shown) || l, own = listed(line, opts, post) || (s !== l && listed(shown, opts, post)) || worded(s, post) || worded(l, post);
  if (own) return own;
  if (!/\?/.test(line || "") && (YES_NO.test(s) || !(ASKS.test(s) || ASKS.test(l)))) return null;
  const reply = listed(ask, opts, post); if (reply) return reply;
  return opts && /\?/.test(ask) ? apart([...opts].map(([k, v]) => choice(k, v))) : null;
}

const ASKS_GO = /\b(?:approve|approval(?! (?:pages?|box(?:es)?|flow))|(?:your|give|grant) permission|permission (?:to|for)|allow|sign[- ]?off|green[- ]?light|(?:the|a|your) go[- ]ahead|give (?:the |your |a )?go|go or no[- ]go|yes or no|yes\/no|whether (?:\S+ ){0,3}should|ok(?:ay)? to)\b|^(?:say|reply|answer) yes (?:to|if)\b|\b(?:then|and) (?:say|reply|answer) yes\b/i;
const WANTS_WORDS = /^(?:choose|pick(?! (?:(?:it|them|the \S+) )?up\b(?! to\b))|decide|describe|explain|name|list)\b|\b(?:tell|say|reply|answer)(?: me| us| here)? (?:whether|which|what|how|with)\b|\bsend (?:(?:one |a |an )?line|(?:one |a |an |the )?(?:example|amount|answer|numbers?|choice|(?:\w+ )?name))\b/i;
const POLAR = /^(?:should|shall|can|may|could|do|does|is|are|will|would|want|ok(?:ay)?)\b[^?]*\?/i;
// several approvals in one line ("four Approve cards so rootwarden can install …"): one press can't cover them, root takes one word per action
// and each has its own card in the conversation. Its Approve opened the chat with the line quoted and said nothing about why (the person, 120108373e3f)
const CARDS = /\b(?:[2-9]|1\d|two|three|four|five|six|seven|eight|nine|ten|several)\s+(?:root\s+)?(?:approve|approval|yes)\s+(?:cards|presses|clicks|words)\b/i;
const TELLS = /\b(?:tell|say|reply|answer|send back|which|whether|what)\b/i;
// a deed for the hands with a word on it after: "Print the sheet, fold the ribbon over it, and tell what you see". Doing it is the ask, so it gets Done beside Comment; "Send the answer" is words
const DEED = /^(?:print|send|mail|e-?mail|post|plug|unplug|push|connect|install|fold|put|swap|charge|solder|order|buy|sign|upload)\b[^?]*?(?:,|;|\band\b|\bthen\b)\s*(?:and |then )*(?:tell|say|reply|answer)\b[^?]*$/i;
const SENDS_WORDS = /^send (?:(?:me|us) )?(?:(?:one |a |an )?line|(?:one |a |an |the )?(?:example|amount|answer|numbers?|choice|(?:\w+ )?name))\b/i;
const isDeed = t => DEED.test(t) && !SENDS_WORDS.test(t) && !ASKS_GO.test(t);
const lineKind = t => {
  if (isDeed(t)) return "todo";
  if (/^(?:which|what|how|when|where|who|why)\b/i.test(t)) return "words";
  if (/\b(?:stopped|failed|crashed|errored|is down|ran out)\b/i.test(t) && !ASKS_GO.test(t) && !/\?/.test(t)) return "words";
  if ((t.match(/\bwhether\b/gi) || []).length > 1) return "words";   // two questions in one line: one Approve can't answer both
  return ASKS_GO.test(t) || POLAR.test(t) ? "yn" : WANTS_WORDS.test(t) ? "words" : "todo"; };
const oneKind = t => { let k = lineKind(t); if (k === "todo") k = lineKind(t.replace(/^[^:?!\n]{1,90}:\s+/, ""));
  return k === "todo" && /\?(?=["”')*]*(?:\s|$))/.test(t) ? "words" : k; };
/** What a waiting row asks of the person: "yn", "words", "todo", "cards" or "choice" (ui/quick.js needKind says what each gets). asks is the answer its sentence was written for: the pass
 *  that writes the sentence reads the whole ask and names it (needs_you.py said_item, core/needs.js answerOf). Without it, as for an ask newer than the last pass, it is read from shown, the sentence
 *  on the card, so the buttons answer what the person reads: read from the row's stored words, "Say yes or no to an account" had Done (design round, 12230233e752). Read from words
 *  alone, about one row in ten had the wrong buttons, and each new wording could be the next (J22, 1225175170b2).
 *  choices is what readChoices gave; word is true when the row's post asks for a root word, whose card a yes or no opens. */
export function kindOf(line, shown, choices, word, asks = null) {
  const t = unled(line), s = unled(shown) || t;
  if (CARDS.test(t) || CARDS.test(s)) return "cards";
  if (choices) return "choice";
  const k = oneKind(s), old = s === t ? k : oneKind(t), root = word && (old === "yn" || t.toLowerCase().includes("yes:"));   // the line quotes the approval its post asks for: Approve, whatever its sentence reads like
  if (asks) return asks.kind === "yes" || root ? "yn" : asks.kind === "do" ? "todo" : "words";
  return root ? "yn" : k === "todo" && old === "words" && TELLS.test(s) && !isDeed(s) ? "words" : k;
}
/** Whether a yes or no reads Yes and No, not Approve and Deny. One the pass named does unless its sentence says approve; one read from its words does when the sentence asks for a yes in so many
 *  words, also after a step: Approve beside "Flash the file onto one board, then say yes or no to publishing it" read as approving the flashing (design round, J22). */
export const asksYes = (shown, asks = null) => (s => asks ? asks.kind === "yes" && !/\bapprov/i.test(s) : YES_NO.test(s) || /\b(?:say|reply|answer|tell me) (?:yes or no|go or no[- ]go)\b|\b(?:then|and) (?:say|reply|answer) yes\b/i.test(s))(unled(shown));
