// What the data means: statuses, the agent card, hive stats, usage pace. Pure reads of the store.
import { S, OUTSIDE, SYS, getPref, setPref, pressedAnswers, DONE_NOTE, allPosts } from "./store.js";
import { answersShown } from "../rich/choose_parse.js";
import { simpleOn, plainName } from "./simple.js";
import { tr } from "./dom.js";
import { LOC, money, now, ago, dur, stamp, median, short, mdPlain, bareLinks, firstSentence, onWords, namesNoWork, MIN, HOUR, DAY } from "./format.js";

export const isAgent = n => S.agents.has(n);
// An agent code the log hasn't reached yet (the page reads only its last 600 kB, so an older conversation's agent isn't in S.agents) is still an agent:
// without this a Needs-you card from it lost its Approve/Deny reply and yes/no (the person, 1201005353aa). A word like "abcde" does not count.
export const agentish = n => !!n && (isAgent(n) || (/^[a-z][0-9a-f]{4}$/.test(n) && /\d/.test(n)));
/** A warden judges whether work crosses the hard limits. The starter names them w + 4 hex (core/starter.py is_warden); `warden` and `rootwarden` are the fixed names. */
export const isWarden = n => /^(warden|rootwarden|w[0-9a-f]{4})$/.test(n);
export const WARDEN_HINT = "A warden: it judges whether work crosses the hard limits, and doesn't take ordinary work.";
export const isRunning = n => S.running.has(n);
/** When a run ended; one still running ends at t. A list that ranks runs reads the clock once and passes it: read again for each run, two running rows swap places whenever a millisecond passes in between. */
export const sEndAt = (s, t) => s.end ?? (isRunning(s.name) ? t : s.start);
export const sEnd = s => sEndAt(s, now());
export function agentThread(n) { const l = sessionsOf(n); return l.length ? l[l.length - 1].thread : null; }   // its last session: a scan back through every session per label was 43 µs a call, 100 ms a draw (2026-11-30)

/** What the app look calls an agent: its conversation's agent ("Project 66's agent"), or "an agent". Outside a conversation the code stays in the hover title; it is always on the agent page, and the developer look shows it. */
// Inside a conversation an agent is named by its place in that conversation, not by whatever it last worked on (R-1110e-b..e): one agent is "the agent", several are
// "Agent A", "Agent B" in the order they first appeared, so a name and its avatar letter hold still as the agents move on. Drawing code scopes it with inConversation(th, fn).
let HERE = null;
export const inConversation = (th, fn) => { const was = HERE; HERE = th || null; try { return fn(); } finally { HERE = was; } };
// An agent's code by its shape: a + 4 hex for Claude's, and another letter for the rest (c ChatGPT's, f a free model's), which needs a digit in it or a run in the log. Not w, a warden's.
// Only for a name from a post or a run: a to-do in a text (c2940) has this shape too, so agentLabel gives an unknown one back as it is.
export const codeName = n => /^a[0-9a-f]{4}$/.test(n) || (/^[b-vx-z][0-9a-f]{4}$/.test(n) && (/\d/.test(n) || isAgent(n)));
const CAST = new Map();
// Sessions by thread and by agent, in log order: cast, agentLabel, threadParent and threadPeople each scanned every session per call (16k sessions on
// the machine: 100-215 ms a draw each, 2026-11-30). The list only grows (the store pushes) or is replaced whole (resetLog), so the index takes the new ones as
// they come and starts over on a new list. Callers must not change the lists it hands out.
const SX = { arr: null, n: 0, th: new Map(), name: new Map() };
function sx() {
  if (SX.arr !== S.sessions || SX.n > S.sessions.length) { SX.arr = S.sessions; SX.n = 0; SX.th = new Map(); SX.name = new Map(); }
  const add = (m, k, s) => { const l = m.get(k); if (l) l.push(s); else m.set(k, [s]); };
  for (; SX.n < S.sessions.length; SX.n++) { const s = S.sessions[SX.n]; add(SX.th, s.thread, s); add(SX.name, s.name, s); }
  return SX;
}
const NO_SESS = [];
function sessionsIn(th) { return sx().th.get(th) || NO_SESS; }
export function sessionsOf(n) { return sx().name.get(n) || NO_SESS; }
// Who the live poll puts in each thread, as one string per thread, worked out once per poll: S.live is a new object every 1.5 s, and keying the cast on it
// rebuilt every cast on every poll (the home view drew in 300-600 ms, and typing waited on it). A poll that moves nobody keeps every cast.
const LIVE_IN = new WeakMap(), NO_LIVE = new Map();
function liveIn(th) {
  const L = S.live; if (!L) return "";
  let m = LIVE_IN.get(L);
  if (!m) {
    const by = new Map(), add = (t, n) => { if (!t || !n) return; let l = by.get(t); if (!l) by.set(t, l = []); l.push(n); };
    for (const a of L.agents || []) add(a.thread, a.name);
    for (const p of L.pending || []) for (const t of p.threads || []) add(t, p.name);
    m = new Map(); for (const [t, l] of by) m.set(t, l.sort().join(","));
    LIVE_IN.set(L, m);
  }
  return m.get(th) || "";
}
// The page first holds only the last day of the board and the log. Letters given out from that changed seconds later, when the rest was in: one agent was "Agent C", then
// "Agent A" (1225152949b8). Until then a chat whose first message isn't held uses the names it had last time on this device, and an agent not among them is "an agent".
const KEPT = "cast", KEEP = 200;
let kept = null, keepSoon = 0, onScreen = "";
// a chat is called after its first message, and the log held has to reach back that far too
const partOf = th => {
  const p = S.byId[th]; if (p && S.sessions[0] && S.sessions[0].start <= p.t) return false;
  return !S.history || !!((S.offline || S.boardStart || S.logStart) && (kept ||= getPref(KEPT, {}))[th]);   // offline, or the older part never came: the kept names if there are any, else what's held is all there is
};
/** The chat on screen keeps its names on this device, once all of it is in. Only a chat that is opened: the list draws every chat's names, and 200 others pushed this one out. */
export function keepNames(th) {
  onScreen = th;   // a chat opened before all of it is in is kept when its letters are worked out (cast): the page doesn't always draw the whole view again then
  if (!S.history || S.offline || S.boardStart || S.logStart) return;
  kept ||= getPref(KEPT, {}); const v = [...cast(th)]; if (!v.length) return; if (kept[th] && kept[th].join() === v.join()) return;
  delete kept[th]; kept[th] = v; for (const k of Object.keys(kept).slice(0, -KEEP)) delete kept[k];
  clearTimeout(keepSoon); keepSoon = setTimeout(() => { try { setPref(KEPT, kept); } catch (e) { /* no storage: this page only */ } }, 1000);
}
function castSoFar(th) {
  const v = (kept ||= getPref(KEPT, {}))[th], names = new Map(Array.isArray(v) ? v : []);
  for (const a of [...(S.threads.get(th)?.posts || []).map(p => p.from), ...sessionsIn(th).map(s => s.name), ...threadPeople(th)]) if (codeName(a) && !names.has(a)) names.set(a, "an agent");
  return names;
}
function cast(th) {
  const d = S.threads.get(th), n = d ? d.posts.length : 0, c = CAST.get(th);
  const lv = liveIn(th), part = partOf(th);
  if (c && c.part === part && c.n === n && c.s === S.sessions.length && c.lv === lv && (!c.late || c.v === S.ver)) return c.names;   // past Z the labels read other threads' titles, so a big cast also keys on S.ver
  if (part) { const names = castSoFar(th); CAST.set(th, { n, s: S.sessions.length, lv, names, part }); return names; }
  // An heir (a fresh agent the starter hands the chat to after its agent said Done) carries on the same conversation: it is the same agent to the person (E12b),
  // so it takes the name of the one it took over from, and the cast counts the chain once.
  const heirOf = new Map(); for (const s of sessionsIn(th)) if (s.heirOf && s.heirOf !== s.name) heirOf.set(s.name, s.heirOf);
  const root = a => { for (let i = 0; i < 50 && heirOf.has(a); i++) a = heirOf.get(a); return a; };
  const first = new Map(), saw = (a, t) => { if (!codeName(a)) return; a = root(a); if (!(first.get(a) <= t)) first.set(a, t); };
  if (d) for (const p of d.posts) saw(p.from, p.t);
  for (const s of sessionsIn(th)) saw(s.name, s.start);
  for (const a of threadPeople(th)) if (codeName(a) && !first.has(root(a))) first.set(root(a), Infinity);   // running or queued here, nothing posted yet: after the ones already seen
  const order = [...first].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]), names = new Map();
  // Past Z an agent reads by where it lives, else two letters, never "Agent 30" (R-1110f-f). Not by the first words of what it was asked: they rarely name anything ("Agent on export line is in").
  const letters = i => (i < 26 ? "" : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + i % 26);
  const taken = new Set(), late = (a, i) => { const l = homeLabel(a, th); if (l && !taken.has(l)) { taken.add(l); return l; } return "Agent " + letters(i); };
  order.forEach((a, i) => names.set(a, order.length === 1 ? "the agent" : i < 26 ? "Agent " + letters(i) : late(a, i)));
  for (const a of heirOf.keys()) if (names.has(root(a))) names.set(a, names.get(root(a)));
  CAST.set(th, { n, s: S.sessions.length, lv, names, part, late: order.length > 26, v: S.ver });
  if (th === onScreen) keepNames(th);
  return names;
}
/** True while drawing inside one conversation (inConversation): the app look's hovers there name no code either (E10). */
export const inScope = () => HERE != null;
/** A step that is only the agent talking to its Hive (reading the board, posting, setting its status): nothing a person needs to read in the app look. */
export const ownStep = d => /^Running:\s*(?:cd\s+\S+\s*(?:&&|;)\s*)?(?:hive|h2|kb)\b/.test(String(d || ""));
// Only a word that reads as a file's name is said: a sum in inline code ("round(45*11/31,2))"), a pattern ("*.log") and a value ("96.5") have a slash or a dot too.
const stepFile = x => { const n = x.replace(/['"]/g, "").split("/").pop(); return /^[\p{L}\p{N}_.@+~-]*\.[A-Za-z]\w{0,9}$/u.test(n) ? n : ""; };
const INLINE = { node: /^(?:-\w*[ep]|--eval|--print|-)$/, python: /^(?:-\w*[cm]|-)$/, python3: /^(?:-\w*[cm]|-)$/, bash: /^-\w*c$/, sh: /^-\w*c$/ };   // what follows is code or a module, not a script
/**
 * A step in plain words for the app look: a shell command the agent gave no description for read "Running: cd ~/core; sed -n 296,345p away.py" in the
 * strip (a0ad9's re-check, friction-dash-review2). The command's first real word says what kind of work it is; a file it reads is named by its last
 * part. Anything not a bare command comes back as it was. The full command stays on hover where the developer look shows it.
 */
export function plainStep(d) {
  const m = /^Running:\s*([\s\S]*)$/.exec(String(d || "")); if (!m) return d;
  let c = m[1].trim().split(/\s*(?:&&|;|\|\|?|\n)\s*/).map(x => x.trim()).filter(x => x && !/^(?:cd|export|set|source|\.)\b/.test(x))[0] || "";
  c = c.replace(/^(?:\w+=\S*\s+)+/, "").replace(/^(?:(?:heavy|nice|time|env|sudo|setsid|nohup)(?:\s+--?\w[\w-]*)*\s+|timeout\s+\S+\s+)+/, "").replace(/^timeout\s+\S+\s+/, "");
  const w = c.match(/(?:[^\s"']|"[^"]*"?|'[^']*'?)+/g) || [], cmd = (w[0] || "").split("/").pop(), raw = w.slice(1), args = raw.map(x => x.replace(/[\d&]?[<>].*$/, "")).filter((x, i) => x && !/^-/.test(x) && !/[<>]$/.test(raw[i - 1] || ""));   // a redirect ("2>/dev/null", "> out.json", "< in.txt", "x.py>/dev/null") and its target are not a file the command works on
  const names = args.filter(x => !/^['"]/.test(x)).map(stepFile).filter(Boolean), file = names.at(-1) || "";
  // a write: "sed -i", or output sent into a file ("cat > x.py", "echo … >> notes.md"; not "2>/dev/null" or "&>" noise), reads as editing, not reading (a0ad9 #1)
  const bare = c.replace(/"[^"]*"?|'[^']*'?/g, q => /[\s<>]/.test(q) ? "''" : q), into = ((/(?:^|[^\d&>])1?>>?\s*([^\s&|;<>]+)/.exec(bare) || [])[1] || "").replace(/['"]/g, "");   // a > inside quotes is the text's own
  const target = into && !/^\/dev\//.test(into);
  if (/^(?:sed|cat|head|tail|awk|jq|echo|printf|tee|perl)$/.test(cmd) && (target || (cmd === "sed" || cmd === "perl") && /(?:^|\s)-\w*i/.test(bare) || cmd === "tee")) {
    const f = target ? stepFile(into) : file; return f ? `Editing ${f}` : "Editing files";
  }
  if (/^(?:sed|cat|head|tail|less|wc|awk|jq|diff|cmp|stat|file|xxd|od)$/.test(cmd)) return file ? `Reading ${file}` : "Reading files";
  if (/^(?:grep|rg|egrep|find|ls|tree|fd|du|locate)$/.test(cmd)) return "Looking through the files";
  if (cmd === "git") {
    // the subcommand is the first word after git's own options: "git -C ~/core commit" commits; -C and -c take a value
    let i = 1; while (i < w.length && /^-/.test(w[i])) i += /^-[Cc]$/.test(w[i]) ? 2 : 1;
    const sub = w[i] || "";
    return /^(?:commit|add|merge|rebase|cherry-pick|stash|revert|tag)$/.test(sub) ? "Saving the changes" : /^(?:push|pull|fetch|clone)$/.test(sub) ? "Syncing the code" : "Checking the history";
  }
  if (/^(?:pytest|npm|npx|node|python3?|bash|sh|make|cargo|go|deno)$/.test(cmd)) {
    if (/\btest|spec|drive_|check/i.test(c)) return "Running the tests";
    if (/shot|playwright|chrom/i.test(c)) return "Taking screenshots";
    const code = raw.findIndex(x => INLINE[cmd]?.test(x)), script = raw.findIndex(x => !/^['"-]/.test(x) && stepFile(x));
    return names.length && cmd !== "make" && !(code >= 0 && (script < 0 || code < script)) ? `Running ${names[0]}` : "Running a program";
  }
  if (/^(?:curl|wget)$/.test(cmd)) return "Fetching a page";
  if (cmd === "systemctl" || cmd === "journalctl") return /restart|start|stop|reload/.test(c) ? "Restarting a service" : "Checking a service";
  if (/^(?:kill|pkill|killall)$/.test(cmd)) return "Stopping a process";
  if (/^(?:ps|pgrep|top|free|uptime|lsof)$/.test(cmd)) return "Checking what's running";
  if (/^(?:rm|rmdir|shred)$/.test(cmd)) return "Removing files";
  if (/^(?:mkdir|cp|mv|ln|touch|chmod|tar|unzip|rsync)$/.test(cmd)) return "Moving files around";
  if (cmd === "sleep") return "Waiting";
  if (cmd === "gh") return "Checking GitHub";
  if (cmd === "h2" || cmd === "hive") return "Reading the board";
  if (cmd === "kb") return "Looking things up";
  return "Running a command";
}
// A title too long to say whole: its first words, cut at a word and never on a little word ("Fix the bug in's agent").
const titleName = t => { let w = t.split(/\s+/).slice(0, 4); while (w.length > 1 && /^(a|an|the|of|in|on|to|for|and|or|with|at|by|from|is|its)$/i.test(w.at(-1))) w.pop(); return w.join(" ").replace(/[\s,;:.\u2013\u2014-]+$/, ""); };
export function agentLabel(n) {
  if (!n || !S.app || !S.app.app) return n;
  if (simpleOn()) return plainName(n);
  if (n === "person") return "you";
  if (n === "passon") return "an automatic note";   // passon is a small program that hands posts on
  if (n === "starter") return "the Hive";   // a scheduled wake ("Asked by starter: Hop 13") is the Hive asking, and "starter" is a builder word
  if (isWarden(n)) return "the warden";
  if (!codeName(n)) return n;
  const here = HERE && cast(HERE).get(n); if (here) return here;
  return awayLabel(n) || (n[0] === "a" || isAgent(n) ? "an agent" : n);
}
// The Hive's own runs, and the one that looks after the machine, by what they do.
const BUILT = { keeper: "Hive upkeep", watchdog: "Hive watch", improver: "Self-improvement", starter: "the Hive", rootwarden: "the machine's admin" };
/** Whoever the log can name, as the app look says it in the middle of a sentence: "you", "Hive upkeep", "Project 66's agent", "an agent"; whoName is the same at the start of a
 *  line. A code never comes back, and a name nobody signed up with (a script, a timer, a job named by its number) is the Hive. The developer look keeps the name. */
export function whoWord(n) {
  if (!n || !S.app || !S.app.app) return n;
  n = String(n);
  if (n === "person") return "you";
  if (simpleOn()) return plainName(n);
  if (Object.hasOwn(BUILT, n)) return BUILT[n];
  if (n === "box" || n === "autobox") return "the machine";
  if (/^user \S/.test(n)) return n;   // another account on this computer ("user root", Now's Machine page): not the Hive
  if (n === "hives" || /^h\d$/.test(n)) return "other Hives";
  const guest = /^guest-(.+?)(?:-[a-z0-9]{3})?$/.exec(n); if (guest) return capFirst(guest[1].replace(/[-_]+/g, " "));
  if (!agentish(n) && !isWarden(n)) return "the Hive";
  const l = agentLabel(n); return l === n && /^[a-z][0-9a-f]{4,}$/.test(n) ? "an agent" : l;   // agentLabel names a + 4 hex only: an older agent (c716e) came back as its code
}
export const whoName = n => { const w = whoWord(n); return typeof w === "string" ? capFirst(w) : w; };
/** Outside its conversation an agent is "X's agent", and when X has had several agents, with the mark it has inside X ("UI design loop's agent B"),
 *  so two agents of one conversation never share a name on Now, Map hand-offs or a focus's agent list (round 1111a), and the name matches what the conversation calls it. */
function awayLabel(n) {
  let base = homeLabel(n); if (!base) return "";
  const th = agentThread(n), q = apart(base, th); if (q) base += " (" + q + ")";
  const names = cast(th); if (names.size < 2) return base;
  const c = names.get(n) || "", m = /^Agent ([A-Z]+)$/.exec(c);
  return m ? base + " " + m[1] : base;
}
// Two conversations can shorten to one name ("Phone call handling's agent" for ten of them, R-1111a-a): such a name takes what differs in its title, else its day.
let BASES = null, BASES_N = -1;
function apart(base, th) {
  if (BASES_N !== S.sessions.length) {
    BASES_N = S.sessions.length; BASES = new Map();
    const seen = new Set(); for (let i = S.sessions.length - 1; i >= 0; i--) { const t = S.sessions[i].thread; if (!t || seen.has(t)) continue; seen.add(t); const b = threadBase(t); if (b) (BASES.get(b) || BASES.set(b, []).get(b)).push(t); }
  }
  const ths = BASES.get(base); if (!ths || ths.length < 2 || !ths.includes(th)) return "";
  const rest = t => { const x = threadTitle(t) || "", i = x.indexOf(":"); return i > 0 && i < 40 ? titleName(x.slice(i + 1).trim().replace(/^(?:(?:a|an|the|of|in|on|to|for|and|or|with|at|by|from)\s+)+/i, "")) : ""; };
  const d = t => { const f = sessionsIn(t)[0]; return f && f.start ? new Date(f.start).toLocaleDateString(LOC, { month: "short", day: "numeric" }) : ""; };
  const lab = t => { const m = rest(t); return ths.some(o => o !== t && rest(o) === m) ? [m, d(t)].filter(Boolean).join(", ") : m || d(t); };
  const mine = lab(th), twins = ths.filter(t => lab(t) === mine);   // the same words on the same day: told apart by number
  return twins.length > 1 ? mine + (mine ? ", " : "") + "no. " + (twins.indexOf(th) + 1) : mine;
}
/** "X's agent" from the title of the thread an agent lives in; "" when that says nothing, or (skip) it is the conversation being read. */
function homeLabel(n, skip) { const th = agentThread(n); return th && th !== skip ? threadBase(th) : ""; }
/** "X's agent" for a conversation by its own title: apart() files each conversation under this, not under the base of whichever agent spoke there last (that agent may live elsewhere now). */
function threadBase(th) {
  const t = threadTitle(th);
  if (!t || t === "A conversation" || (t.match(/\b[a-vx-z][0-9a-f]{4}\b/g) || []).some(w => w[0] === "a" || isAgent(w))) return "";
  // "RSI lab: measure the hive and keep improving it" is "RSI lab's agent": the part before the colon names it, and a name cut in the middle read badly beside "'s agent".
  const head = /^Aside:/.test(t) ? "" : (t.match(/^([^:]{3,32}):\s/) || [])[1];
  const w = (head || (t.length <= 32 ? t : titleName(t))).replace(/[\s?!.,;:\u2026]+$/, "");
  return w + (/[^suiSUI]s$/.test(w) ? "' agent" : "'s agent");   // "RSI lab rules' agent", not "rules's"; "Hive status's agent" keeps its s   // "Do modules update?" is "Do modules update's agent", never "?'s agent"
}
/** An agent's two marks on its avatar: a8779 → 87, other names their first two letters. The app look shows no code there either (E10): the first letter of what agentLabel calls it ("Why is the sky…'s agent" → W). */
export function agentMono(n) {
  if (!/^[a-z][0-9a-f]{4,}$/.test(n)) return String(n).slice(0, 2);
  if (!S.app || !S.app.app) return n.slice(1, 3);
  const l = agentLabel(n), letter = /^Agent (\S+)$/.exec(l); if (letter) return letter[1];
  const c = l && l !== n && l !== "an agent" && l !== "the agent" ? (l.match(/[\p{L}\p{N}]/u) || [])[0] : "";
  return c ? c.toUpperCase() : "A";
}

/**
 * Agent codes inside a line of text, as agentLabel says them (the app look only; a known agent, or a + 4 hex with a digit, so "added" stays a word
 * and so does "c0ffe", which no agent is called).
 * A code that is part of something else stays as written: a path, a flag or a file name (a "/", "\", "=" or "-" before it, a "/", "\" or -_. and a
 * letter after it: tmp/a0f4b/x, --to=a0f4b, a6aea-mesh.png), a web address, and a `code span` that holds more than the code. A span that is only the
 * code reads as the agent, without its backticks.
 * unnamed: a Map the caller keeps for one piece of text of several lines (a summary). Two agents with no name of their own both read "an agent",
 * which says they are one: with the map the second is "another agent", the third "a third agent", in the order the lines name them.
 */
const CODE_IN = /(^|[^\w@/\\=-])((?:[Tt]he|[Aa]n)\s+agent\s+|[Aa]gent\s+)?@?([a-z][0-9a-f]{4})\b(?![-_.]\w|[/\\])/g, CODE_SKIP = /`([^`\n]+)`|\bhttps?:\/\/[^\s<>"'`]+/g, CODE_ONLY = /^\s*@?([a-z][0-9a-f]{4})\s*$/, CODE_TWICE = /(?<![\w@/\\=`-])(`?)@?([a-z][0-9a-f]{4})\1[ \t]+(?=(`?)@?\2\b(?![-_.]\w|[/\\]))/g;
const ONE_OF = /\b(?:another|other|new|this|that|each|one|same|second)\s+$/i;   // "another agent a7baf" keeps its words
const NTH = ["an agent", "another agent", "a third agent", "a fourth agent", "a fifth agent", "a sixth agent"];
export function labelCodes(text, unnamed) {
  if (!text || !S.app || !S.app.app) return text;
  text = plainFact(String(text));
  const say = (n, lead) => {
    if (!isAgent(n) && !(n[0] === "a" && /\d/.test(n))) return null;   // an agent the board knows, whatever letter its code starts with (older ones: w299e); else only a + 4 hex with a digit
    let l = agentLabel(n);
    if (l === n) return null;   // the label is the code itself (an agent of a code shape that has no label): left as written, not given a capital
    if (unnamed && l === "an agent") { if (!unnamed.has(n)) unnamed.set(n, NTH[unnamed.size] || "one more agent"); l = unnamed.get(n); }
    return lead ? capFirst(l) : l;
  };
  // lead: the code opens the text or a sentence of it, so its label takes a capital
  const lead = i => /(?:^\s*|[.!?]\s+|\n\s*)["'(\[*_“‘]*$/.test(text.slice(0, i));
  // "the agent a7baf's parts" says who twice once the code is a label ("the agent the agent's parts"): the words in front go, their capital stays
  const plain = (s, off) => s.replace(CODE_IN, (m, a, w, n, i) => { const l = say(n, lead(off + i + a.length)); return l == null ? m : a + (w && /^agent/.test(w) && ONE_OF.test(s.slice(0, i) + a) ? w + l : w && /^[TA]/.test(w) ? capFirst(l) : l); });
  text = text.replace(CODE_TWICE, (m, q, n) => (isAgent(n) || (n[0] === "a" && /\d/.test(n)) ? "" : m));   // "a1cbb a1cbb's parts" named one agent twice
  let out = "", at = 0;
  for (const m of text.matchAll(CODE_SKIP)) {
    const src = text.slice(at, m.index); out += plain(src, at);   // the word "agent" in front is looked for in the text itself: a label just written can end in it too
    const said = m[1] != null && !/\b(?:another|other|new|this|that|each|one|same|second)\s+agent\s+$/i.test(src) && /(?:\b(?:[Tt]he|[Aa]n)\s+)?\b[Aa]gent\s+$/.exec(src);
    const only = m[1] != null && CODE_ONLY.exec(m[1]), l = only ? say(only[1], lead(said ? m.index - said[0].length : m.index)) : null;
    if (l != null && said) out = out.slice(0, out.length - said[0].length);
    out += l == null ? m[0] : said && /^[TA]/.test(said[0]) ? capFirst(l) : l; at = m.index + m[0].length;
  }
  return out + plain(text.slice(at), at);
}
export const capFirst = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function tierOf(th) {
  const P = (S.live && S.live.priorities) || {}; th = th || "";
  if (P.set && P.set[th]) return P.set[th];
  for (const k of ["tier1", "tier2", "held"]) for (const w of P[k] || []) {
    if (w.endsWith("*") ? th.startsWith(w.slice(0, -1)) : th === w || th.startsWith(w + "-") || th.endsWith("-" + w) || th.includes("-" + w + "-")) return k;
  }
  return "other";
}
/** A priority list exists (kb/priorities.md): a fresh consumer Hive has none, and then tiers mean nothing to show. */
export const hasTiers = () => !!(S.live && S.live.priorities && S.live.priorities.tier1);
export const tierRank = th => ["tier1", "tier2", "other", "held"].indexOf(tierOf(th));

/** When a running agent began the summary it is writing itself now (dash.py summing), in ms, or 0. Meanwhile it takes no step and reads nothing sent to it. */
export const summing = a => (a && a.alive && a.summing ? a.summing * 1e3 : 0);
/** A running agent's state: {key: working|queue|quiet|stuck, text}. Same test as before. */
export function agentState(a) {
  const q = now() - (a.last ? a.last * 1e3 : 0);
  if (!a.alive) return { key: "stuck", text: "process gone" };
  if (q < 3 * MIN || summing(a)) return { key: "working", text: "working" };
  const since = a.last ? a.last * 1e3 : 0;
  let unseen = 0;
  for (let i = S.posts.length - 1; i >= 0; i--) { const p = S.posts[i]; if (p.t <= since) break; if (p.from !== a.name && (p.men.includes(a.name) || (a.thread && p.thread === a.thread))) unseen++; }
  const j = a.jobs || {}, more = unseen ? `, ${unseen} new post${unseen > 1 ? "s" : ""} when it returns` : "";
  if (j.running) return { key: "working", text: (j.running > 1 ? j.running + " jobs" : "job") + " running" + (j.queued ? `, ${j.queued} more queued` : "") + more };
  // Its helpers (subagents) at work are it at work: "Waiting its turn" over a panel of 7 running helpers told two stories (review-1204 item 3).
  const kids = liveHelpers().filter(r => r.agent === a.name).length;
  if (kids) return { key: "working", text: `${kids} helper${kids > 1 ? "s" : ""} working` + (j.queued ? `, ${j.queued > 1 ? j.queued + " jobs" : "a job"} in the queue` : "") + more };
  if (j.queued) return { key: "queue", text: `${j.queued > 1 ? j.queued + " jobs" : "job"} in the queue ${dur(j.waited * 1e3)}` + more };
  if (a.shells) return { key: "quiet", text: `waiting on ${a.shells > 1 ? a.shells + " jobs" : "a job"} it started` + more };   // the starter hands it new posts itself
  if (unseen) return { key: "stuck", text: `quiet ${dur(q)}, hasn't seen ${unseen} new post${unseen > 1 ? "s" : ""} for it` };
  return { key: "quiet", text: "quiet " + dur(q) + (S.app.app ? "" : ", no job in the queue") };
}
/** Why the starter stopped a run it will resume by itself (the "died" log event's why; "login" when its login needs signing in again, store.js login_rejected), in the starter's own words (core/starter.py WHY_WORDS). */
const RETRY_WORDS = { connection: "no connection to Claude", restart: "the machine restarted", stalled: "went silent with nothing running", other: "ended before it finished", budget: "reached its budget or turn limit", oom: "the machine ran out of memory and killed it", killed: "killed by a signal the starter didn't send", unseen: "ended mid-turn, most likely killed", login: "its login needs signing in again" };
export const retryWords = why => RETRY_WORDS[why] || RETRY_WORDS.other;
/** Whether a run is parked: it stopped at a usage limit, or broke off in a way the starter retries, and the starter will carry it on by itself. */
const parkedSess = s => !!(s && s.end && ((s.limited && S.limitedNow.has(s.session)) || (s.retry && S.diedNow.has(s.session))));
/** Any name's status: {key, label}. Cached per poll. */
export function agentStatus(n) {
  let v = S.stCache.get(n); if (v) return v;
  const L = S.running.get(n), s = S.lastSess[n];
  if (OUTSIDE.has(n)) v = { key: "outside", label: "" };
  else if (L) { const st = agentState(L); v = { key: st.key, label: st.text }; }
  else if (S.pending[n] && !parkedSess(s)) v = { key: "queued", label: "queued" };   // parked for a resume with a message queued for it: still stopped, the two rules below say how (threadRun)
  else if (!s) v = { key: "none", label: "hasn't run" };
  else if (S.killed[n] >= s.start) v = { key: "killed", label: "killed" };
  else if (s.replacedBy) v = { key: "ended", label: "replaced by " + s.replacedBy };
  else if (S.limitedNow.has(s.session)) v = { key: "limited", label: "stopped at a limit" };
  else if (s.retry && S.diedNow.has(s.session)) v = { key: "limited", label: "stopped, carries on by itself" };
  else if (s.exit && s.exit !== 143) v = { key: "failed", label: `failed (exit ${s.exit})` };
  else v = { key: "ended", label: "ended " + ago(sEnd(s)) };
  S.stCache.set(n, v); return v;
}
/** What an agent is on, in its own words (`hive me`) or, failing that, the first sentence of the post that started its last run.
 *  {text, at (ms), said: it set the line itself, before: the line predates its current run (said in an earlier one)} or null. */
export function agentOn(n) {
  const me = S.agentStatus[n], s = S.lastSess[n];
  if (me && me.text) return { text: me.text, at: me.at * 1e3, said: true, before: !!(s && S.running.get(n) && me.at * 1e3 < s.start - MIN) };
  // no `hive me` line (13% of the week's agents set one, 2026-11-24): the status bar this agent itself wrote in its run is its own summary of the work
  const own = s && S.threadStatus[s.thread || (S.byId[s.post] || {}).thread], ownLine = own && own.from === n && own.at * 1e3 >= s.start && own.text && own.text.split("\n").map(x => x.trim()).find(Boolean);
  if (ownLine) return { text: ownLine, at: own.at * 1e3, said: false, before: false, asked: "", bar: true };
  const p = s && S.byId[s.post]; if (!p) return null;
  // the brief's first sentence, kept on the post: mdPlain on every agent's brief at every read was 38 ms of the Agents page's 60 (2026-11-30)
  const dt = displayText(p), asked = p.onFor === dt ? p.onAsked : (p.onFor = dt, p.onAsked = firstSentence(dt));
  // these posts don't say what this one is on, so its thread's status bar does: a reply from another agent or rootwarden on a wake (often a result, "Rung done: ..."), a post meant for the agent an heir took over from, a person's question that names no work.
  // A first run's post is its brief (a status bar there can be another job's: a warden asked for a ruling in someone's thread), a person's instruction stays, and a system post (keeper, post-land check, release train) says what the run is for
  const notIt = p.from === "person" ? namesNoWork(dt) : s.heirOf || (s.resumed && (S.agents.has(p.from) || p.from === "rootwarden"));
  const bar = notIt && S.threadStatus[p.thread], line = bar && bar.text && bar.text.split("\n").map(x => x.trim()).find(Boolean);
  return { text: line || onWords(asked), asked, bar: !!line, at: s.start, said: false, before: false };
}

/** What the Now page's "Doing now" and the agent page's header say an agent is on: its own summary, never the command it is running
 *  (the person, 11081450f3e1 and 11081941703e). Its `hive me` line, else the first line of its conversation's status bar, else what its brief asks for.
 *  {text, at?, before?, own?} or null. */
export function agentSay(n, thread) {
  const on = agentOn(n);
  if (on && on.said) return { text: on.text, at: on.at, before: on.before, own: true };
  const bar = thread && S.threadStatus && S.threadStatus[thread], line = bar && bar.text && bar.text.split("\n").map(x => x.trim()).find(Boolean);
  return line ? { text: line } : on && on.text && !on.asked ? { text: on.text } : null;
}

// ---- the agent card: what an agent runs on. One list of rows, so a new harness or option adds a row here. ----
// E203g: a run asked for by its short word (--model opus, as a resumed run is) reads as the composer's menu does, not "opus".
// E459: no version is written here. With no pin, Claude Code picks what the word runs, so the word is named after the newest run asked for by it (ranAs), and is bare until one has run.
const MODEL_WORD = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", fable: "Fable" };
let ranOf = [], ran = {};
function ranAs(word) {
  const files = S.usage && S.usage.files, ss = S.sessions || []; if (!files || !Object.hasOwn(MODEL_WORD, word || "")) return null;
  if (ranOf[0] !== files || ranOf[1] !== ss || ranOf[2] !== ss.length) {
    ranOf = [files, ss, ss.length]; ran = {};
    for (let i = ss.length - 1; i >= 0; i--) {
      const s = ss[i], f = s.out && files[s.out], id = f && f.init && f.init.model;
      if (id && !s.provider && Object.hasOwn(MODEL_WORD, s.model || "") && !ran[s.model] && id.startsWith(`claude-${s.model}-`)) ran[s.model] = id;
    }
  }
  return ran[word] || null;
}
// config.json's model_ids can pin a word to a newer model than Claude Code's own (S.app.model_ids); the pin is what runs, so it names it.
export function modelName(id) { const pin = S.app && S.app.model_ids && Object.hasOwn(S.app.model_ids, id || "") ? S.app.model_ids[id] : ranAs(id) || id, m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/.exec(pin || ""); return m ? `${m[1][0].toUpperCase() + m[1].slice(1)} ${m[2]}${m[3] ? "." + m[3] : ""}` : MODEL_WORD[id] || id; }
export function loginName(path) { const l = ((S.live && S.live.logins) || []).find(x => x.path === path); return l ? l.name : path ? String(path).replace(/^.*\/\.claude-?/, "") || "main" : null; }
/** [{k, v, short, hint}] — short is the compact form used on Now cards. */
export function agentCard(n) {
  const ss = S.sessions.filter(s => s.name === n), s = ss[ss.length - 1]; if (!s) return [];
  const files = (S.usage && S.usage.files) || {}, init = (s.out && files[s.out] && files[s.out].init) || {};
  const L = S.running.get(n), asked = s.model, prov = s.provider || (asked && asked.includes(":") ? asked.split(":")[0] : null);
  const rows = [];
  const model = init.model ? modelName(init.model) : asked ? (prov ? asked.slice(prov.length + 1) : modelName(asked)) : "login default";
  rows.push({ k: "Model", v: model, short: model === "login default" ? "default model" : model,
    hint: (init.model ? `model id ${init.model}` : "") + (asked ? ` · asked for with --model ${asked}` : " · no --model given, so the login's default") });
  const h = s.harness || "claude-code", hn = { "claude-code": "Claude Code", codex: "Codex" }[h] || h, via = h === "claude-code" && prov && prov !== "codex";
  const harness = hn + (init.cc && h === "claude-code" ? " " + init.cc : "") + (via ? ` via ${prov}` : "");
  rows.push({ k: "Harness", v: harness, short: harness, hint: via ? `Claude Code pointed at the ${prov} API` : "the program the agent runs in" });
  const eff = s.effort || (L && L.effort);
  if (eff && !s.effort && L) s.effort = eff;
  const effText = eff || (L ? "not seen yet" : "not recorded");
  rows.push({ k: "Effort", v: effText, short: eff ? eff + " effort" : "effort " + effText,
    claude: h === "claude-code" && !prov, hint: eff ? "reasoning effort, as the harness reports it" : L ? "shows once it runs its first tool" : "this session's start didn't record an effort" });
  const acct = prov || loginName(s.login);
  if (acct) rows.push({ k: "Account", v: acct, short: acct, hint: prov ? "provider account" : "the Claude login it runs on" });
  if (init.fast === "on") rows.push({ k: "Fast mode", v: "on", short: "fast mode", hint: "" });
  if (init.perm && init.perm !== "bypassPermissions") rows.push({ k: "Permissions", v: init.perm, short: "permissions " + init.perm, hint: "" });
  return rows;
}

/** An agent's spend from its transcripts (S.agentCosts), or from the session logs when those say more: a running agent's newest
 *  turns since the last read, or a harness with no transcripts to read. stream: {c, t:[in, out, cache read, cache write]}.
 *  -> {usd, t, calls (null if unknown), m (model id -> usd), sub (usd of subagents), src} */
export function agentSpend(n, stream) {
  const A = S.agentCosts && S.agentCosts.by && S.agentCosts.by[n];
  if (A && A.usd >= stream.c) return { usd: A.usd, t: A.t, calls: A.calls, m: A.m, sub: A.sub, src: "transcripts" };
  return { usd: stream.c, t: stream.t, calls: A ? A.calls : null, m: stream.m || (A ? A.m : {}), sub: A ? A.sub : 0, src: "session logs" };
}

/** True until the first read of the transcripts has come back: session logs alone would show today's agents at $0.00 and a total a fraction of the real one. No h2-cost: at stays 0, refreshing false, and this is false. */
export const costsPending = () => !S.agentCosts || (!S.agentCosts.at && !!S.agentCosts.refreshing);

/** An agent's cost so far in USD over all its runs (agentSpend over its sessions' logs), or null if nothing is recorded. */
export function agentCost(n) {
  const files = (S.usage && S.usage.files) || {}, st = { c: 0, t: [0, 0, 0, 0], m: {} }; let seen = false;
  for (const x of S.sessions) if (x.name === n && x.out && files[x.out]) {
    const f = files[x.out]; seen = true; st.c += f.c || 0;
    for (let i = 0; i < 4; i++) st.t[i] += (f.t && f.t[i]) || 0;
    for (const k in f.m || {}) st.m[k] = (st.m[k] || 0) + f.m[k];
  }
  const A = S.agentCosts && S.agentCosts.by && S.agentCosts.by[n];
  return seen || A ? agentSpend(n, st).usd : null;
}

/** The helpers (subagents) agents started inside their own Claude Code or Codex run: the board never sees them and nobody can talk to
 *  one. liveHelpers(): the running ones, for the counts on every page (S.helpersLive). helpersOf(n): one agent's, newest first, over
 *  the last 7 days once loaded (S.helpers), else the running ones. */
export function liveHelpers() { return ((S.helpersLive && S.helpersLive.rows) || []).filter(r => r.state === "running"); }
export function helpersOf(n) {
  const rows = (S.helpers && S.helpers.rows) || (S.helpersLive && S.helpersLive.rows) || [];
  return rows.filter(r => r.agent === n).sort((a, b) => (b.start || "").localeCompare(a.start || ""));
}
/** Running helpers grouped by owner: Map name -> rows, oldest first (the order they started in). */
export function liveHelpersBy() {
  const m = new Map();
  for (const r of liveHelpers().sort((a, b) => (a.start || "").localeCompare(b.start || ""))) { if (!r.agent) continue; if (!m.has(r.agent)) m.set(r.agent, []); m.get(r.agent).push(r); }
  return m;
}
/** Running agentic processes no board agent owns (a tmux session, the starter's warm agent, a script under a service): grouped by
 *  what started them (r.by), oldest first. The person asked to see every live agentic process (thread 111919537629). */
export function liveLoose() {
  const m = new Map();
  for (const r of liveHelpers().filter(r => !r.agent).sort((a, b) => (a.start || "").localeCompare(b.start || ""))) { const k = r.by || "unknown"; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m].map(([by, rows]) => ({ by, rows }));
}

/** "Sonnet 5.5 · $1.91": an agent's model and cost so far in one short line, for lists of many agents. Cached until the sessions or usage change. */
let briefFor = [], briefs = new Map();
export function agentBrief(n) {
  const key = [S.sessions, S.sessions.length, S.usage && S.usage.files, S.agentCosts, S.live];
  if (key.some((k, i) => k !== briefFor[i])) { briefFor = key; briefs = new Map(); }
  if (!briefs.has(n)) {
    const m = (agentCard(n)[0] || {}).short, c = agentCost(n);
    briefs.set(n, [m, c != null ? money(c) : null].filter(Boolean).join(" · "));
  }
  return briefs.get(n);
}

// ---- hive stats, last window ----
export function hiveStats(from, to) {
  const P = S.posts.filter(p => p.t >= from && p.t <= to && !SYS.has(p.from));
  let a2a = 0; const lat = []; let asked = 0; const byAuthor = {};
  for (const p of S.posts) (byAuthor[p.from] ||= []).push(p.t);
  for (const p of P) {
    const ms = p.men.filter(m => isAgent(m) && m !== p.from);
    if (isAgent(p.from) && ms.length) a2a++;
    for (const m of ms) {
      asked++; const arr = byAuthor[m] || []; let lo = 0, hi = arr.length;
      while (lo < hi) { const x = (lo + hi) >> 1; if (arr[x] <= p.t) lo = x + 1; else hi = x; }
      if (lo < arr.length && arr[lo] - p.t < 6 * HOUR) lat.push(arr[lo] - p.t);
    }
  }
  const ss = S.sessions.filter(s => s.start >= from && s.start <= to), fresh = ss.filter(s => !s.resumed);
  const byAgents = fresh.filter(s => isAgent(s.from)).length, byYou = fresh.filter(s => OUTSIDE.has(s.from)).length;
  const th = {}; for (const p of P) if (isAgent(p.from)) (th[p.th] ||= new Set()).add(p.from);
  const tl = Object.values(th);
  const links = {}; for (const p of P) for (const m of p.men) if (isAgent(p.from) && isAgent(m) && m !== p.from) { (links[p.from] ||= new Set()).add(m); (links[m] ||= new Set()).add(p.from); }
  let hub = null, hubN = 0; for (const k in links) if (links[k].size > hubN) { hub = k; hubN = links[k].size; }
  const ended = S.sessions.filter(s => s.end && s.end >= from && s.end <= to);
  return { total: P.length, a2a, asked, answered: lat.length, lat: median(lat), fresh: fresh.length, byAgents, byYou, bySys: fresh.length - byAgents - byYou,
    threads: tl.length, multi: tl.filter(s => s.size > 1).length, hub, hubN,
    clean: ended.filter(s => s.exit === 0 || s.exit == null).length, stopped: ended.filter(s => s.exit === 143).length,
    failed: ended.filter(s => s.exit === 1 && !s.limited).length, limited: S.limited.filter(t => t >= from && t <= to).length };
}
/** Agent-hours per tier in a window. */
export function tierHours(from, to) {
  const hrs = { tier1: 0, tier2: 0, held: 0, other: 0 };
  for (const s of S.sessions) { const a = Math.max(s.start, from), b = Math.min(sEnd(s), to); if (b > a) hrs[tierOf(s.thread)] += b - a; }
  return hrs;
}

// ---- usage ----
export function spendSince(from) { let c = 0; const U = S.usage; if (!U) return 0; for (const f of Object.values(U.files)) for (const h in f.h) if (+h * 1e3 >= from) c += f.h[h]; return c; }
/** The tokens of that same work. The logs keep no hours for tokens, so a log's tokens are split the way its cost is: half its cost in the span, half its tokens
 *  (a log that cost nothing, by its hours). Exact, unless the log already had finished turns before `from`. */
export function toksSince(from) {
  let n = 0; const U = S.usage; if (!U) return 0;
  for (const f of Object.values(U.files)) {
    let c = 0, all = 0, hrs = 0; for (const h in f.h) { all++; if (+h * 1e3 >= from) { hrs++; c += f.h[h]; } }
    if (hrs) n += (f.t || []).reduce((a, x) => a + x, 0) * (f.c ? Math.min(1, c / f.c) : hrs / all);
  }
  return Math.round(n);
}
// A usage file is <name>-<MMDD>-<HHMMSS> in the machine's local time. Match by its out name, else by agent and start minute:second.
const outCache = new Map();
export function fileInfo(k) {
  let s = S.byOut[k] || outCache.get(k);
  if (!s) {
    const m = /^(.+)-\d{4}-\d{2}(\d{2})(\d{2})$/.exec(k);
    if (m) { for (let i = S.sessions.length - 1; i >= 0; i--) { const x = S.sessions[i], d = new Date(x.start); if (x.name === m[1] && d.getMinutes() === +m[2] && d.getSeconds() === +m[3]) { s = x; break; } } }
    if (s) outCache.set(k, s);
  }
  return { name: s ? s.name : k.split("-")[0], thread: s ? s.thread : null };
}
/** Is a session's own limit reading the newest we have? An account nobody runs on keeps its last session's figure for days, so the API's reading wins when it's newer. */
export function sessionNewer(l) { return !l.read_at || ((l.limits && l.limits.at) || 0) >= l.read_at || l.weekly == null; }
/** When a login's week resets (ms), from the same reading its share comes from; the other one only when that has passed or isn't there. Null: neither is ahead. */
export function weekReset(l, t = now()) {
  const a = l.limits && l.limits.seven_day && l.limits.seven_day.r, b = l.resets && l.resets.weekly;
  return (sessionNewer(l) ? [a, b] : [b, a]).map(r => (r ? r * 1e3 : 0)).find(r => r > t) ?? null;
}
/** A login's weekly share: the newest of the session logs' figure and the API reading. */
export function fresh7(l) { const w = l.limits && l.limits.seven_day; return w && sessionNewer(l) && w.r * 1e3 > now() ? w.u * 100 : l.weekly; }
export const weeklyStop = (l, U) => { const st = l.stop || {}; return st.weekly ?? st.global ?? (U && U.stop_pct) ?? 98; };
/** In use: an account the starter can still give new runs to (not paused, under its weekly stop line). */
/** A login's open 5-hour window, {v (percent used), r (its refill, ms)}: the newest of the session logs' figure and the API reading, as fresh7 is for the week; the other one when
 *  the newest has no open window. Null: none is open, or the plan has no 5-hour limit. */
export function fresh5(l, t = now()) {
  if (l.no_five_hour) return null;
  const w = l.limits && l.limits.five_hour, r5 = l.resets && l.resets.five_hour;
  const own = w && w.r * 1e3 > t ? { v: w.u * 100, r: w.r * 1e3 } : null, api = l.five != null && r5 && r5 * 1e3 > t ? { v: l.five, r: r5 * 1e3 } : null;
  return sessionNewer(l) ? own || api : api || own;
}
/** The login's own 5-hour stop line, when it has one and its 5-hour window is still open (the starter's pick_login skips it past that line too). */
export function fiveFull(l, t = now()) { const st = l.stop || {}, w = fresh5(l, t); return st.five_hour != null && !!w && w.v >= st.five_hour; }
/** When a login that only its 5-hour line holds has room again (ms): its refill. Null when it isn't at that line, or its week is used up too. */
export function fiveBack(l, U, t = now()) { const v = fresh7(l); return fiveFull(l, t) && (v == null || v < weeklyStop(l, U)) ? fresh5(l, t).r : null; }
export function inUse(l, U) { if (l.paused || fiveFull(l)) return false; const v = fresh7(l); return v == null || v < weeklyStop(l, U); }
/** The one answer to "is the Hive held at a usage limit?": {why: "limit"|"paused", until} or null. The starter's hold (S.live.limit_until, while it lasts)
 *  or every Claude login past its line / paused; with a Codex login, a key or a fallback chain (setup.other, setup.fallback) agents still start, so nothing is held. Every banner, pill
 *  and strip line reads this (shell.js hiveStopped, comms.js hasRoom), so two of them can't disagree. */
export function limitStop() {
  const su = (S.app && S.app.setup) || {}; if (su.other || su.fallback) return null;   // a Codex login, a key or a fallback chain: runs still start
  const out = signedOut(), all = ((S.usage && S.usage.logins) || (S.live && S.live.logins) || []).filter(l => !out.has(l.name)), hold = S.live && S.live.limit_until;   // a signed-out account has no room to give; with none signed in it's signInFirst's to say
  if (hold && hold * 1e3 > now()) return { why: "limit", until: hold * 1e3 };
  if (all.length && !all.some(l => inUse(l, S.usage))) {
    const r = all.filter(l => !l.paused).map(l => { const five = fiveBack(l, S.usage); return five ? five - now() : runway(l, S.usage).toReset; }).filter(x => x != null).sort((a, b) => a - b)[0];
    // The person\'s own posts still start past the stop line, up to a real limit (starter.login_for, a fixed 100 that setup.person_stop reports): say so, so nothing claims "nothing starts".
    const line = su.person_stop ?? 100, own = all.some(l => !l.paused && (fresh7(l) == null || fresh7(l) < line));
    return { why: all.every(l => l.paused) ? "paused" : "limit", until: r != null && r > 0 ? now() + r : null, own };
  }
  return null;
}
/** When a run stopped at a usage limit carries on: {at, room, own}. own: the run's own reset (the limited event's resets, ms); hive: limitStop();
 *  scoped: that reset is a model's own share (the event's scope), not the login's.
 *  The Hive held: its banner's time, as the top bar says (the run may move to the first login with room), or the model's own reset when that is later
 *  (Fable's week outlasts the login's five hours). Else the run's own limit, while it lasts, holds it to its reset. own: true only for a model's own
 *  share with the Hive free, the one case a message that picks another model carries it on now. room only when nothing holds it. */
export function carryOn(own, hive, t = now(), scoped = false) {
  const mine = own && own > t ? own : null;
  if (hive) return { at: hive.until ? (scoped && mine ? Math.max(hive.until, mine) : hive.until) : null, room: false, own: false };
  if (mine) return { at: mine, room: false, own: !!scoped };
  return { at: null, room: true, own: false };
}
/** carryOn for name's last run while it is stopped at a usage limit, or null when it isn't (a run broken off and due a retry has no time to name).
 *  The receipt under a held message reads this, and the stand line the same fields, so the two never name different times (HA-16). */
export function parkedCarry(name) {
  const s = S.lastSess[name];
  return s && s.limited && S.limitedNow.has(s.session) ? carryOn(S.limitedUntil[s.session], limitStop(), now(), !!S.limitedScope[s.session]) : null;
}
/** A login's share of all the Claude capacity: what its plan gives a week, with Pro as 1. The person's ratio (2026-11-04): Ultra (Max 20x) is 10 Pros.
 * Max 5x is a guess at 5 until the person says. An unknown plan counts as 1. */
export const PLAN_WEIGHT = { Pro: 1, "Max 5x": 5, "Max 20x": 10, Ultra: 10 };
export const planWeight = l => PLAN_WEIGHT[l.plan] ?? 1;
/** Weekly use in percent as of t: 0 once the weekly reset has passed with no newer reading. null if never read. */
export function weekNow(l, t = now()) {
  const v = fresh7(l); if (v == null) return null;
  const w = l.limits && l.limits.seven_day; if (w && sessionNewer(l) && w.r * 1e3 > t) return v;
  const r = l.resets && l.resets.weekly; return r && r * 1e3 < t ? 0 : v;
}
/** All the Claude logins as one: capacity-weighted weekly use, sum(used × weight) / sum(weight). Paused logins and ones past their
 * stop line count at what they've used, since the person asked for used against available over every plan. A login never read is left out.
 * {pct, cap, parts:[{l, v, w}], unread:[names]} or null with no reading at all. */
export function totalUse(all, t = now()) {
  const parts = [], unread = [];
  for (const l of all || []) { const v = weekNow(l, t); if (v == null) unread.push(l.name); else parts.push({ l, v, w: planWeight(l) }); }
  const cap = parts.reduce((a, x) => a + x.w, 0); if (!cap) return null;
  return { pct: parts.reduce((a, x) => a + x.v * x.w, 0) / cap, cap, parts, unread };
}
/** The accounts in use now (signed in, not paused, under their weekly line) as one, weighted by plan like totalUse: what the hive can still run on.
 * five: the same for their 5-hour windows, {pct, r (ms, soonest refill)}, only when every one of them has one open: beside an account with room a full window stops nothing
 * (one at 100% next to two with no 5-hour limit read "5-hour left 0%", 2026-12-25). tight: the fullest window when only some have one open, {name, pct, r}. null when none is in use. */
export function activeUse(U, t = now()) {
  const ls = ((U && U.logins) || []).filter(l => ready(l, U)); if (!ls.length) return null;
  const tot = totalUse(ls, t), f5 = ls.map(l => ({ name: l.name, w: planWeight(l), ...fresh5(l, t) })).filter(x => x.r);
  const c5 = f5.length === ls.length ? f5.reduce((a, x) => a + x.w, 0) : 0, top = c5 ? null : f5.sort((a, b) => b.v - a.v)[0];
  return { ls, pct: tot ? tot.pct : 0, cap: tot ? tot.cap : ls.reduce((a, l) => a + planWeight(l), 0), parts: tot ? tot.parts : [],
    five: c5 ? { pct: f5.reduce((a, x) => a + x.v * x.w, 0) / c5, r: Math.min(...f5.map(x => x.r)) } : null, tight: top ? { name: top.name, pct: top.v, r: top.r } : null };
}
/** The Claude login whose sign-in ends soonest, when that is within a week (its credentials' own date, core/login_end.py): {name, ends (ms), only}, else null.
 * Past that date Claude turns the login down and its agents stop, so the app asks for the new sign-in while the Hive still works. */
export const endsSoon = (l, t = now()) => !!l.ends && !l.paused && l.ends * 1e3 > t && l.ends * 1e3 - t <= 7 * 864e5;
export function endingLogin(t = now()) {
  const all = (S.live && S.live.logins) || [], due = all.filter(l => endsSoon(l, t)).sort((a, b) => a.ends - b.ends)[0];
  return due ? { name: due.name, ends: due.ends * 1e3, only: all.length === 1 } : null;
}
/** Simple mode's figures: how much of the account with the most room is used, this week and in this 5 hours. {week, five}, each {used, back} or null; null with no reading at all. */
export function accountUse(t = now()) {
  const all = (S.usage && S.usage.logins) || (S.live && S.live.logins) || [], out = signedOut(), rank = l => fresh7(l) ?? 101;
  const l = [...all.filter(x => ready(x, S.usage))].sort((a, b) => rank(a) - rank(b))[0] || all.find(x => !out.has(x.name)) || all[0]; if (!l) return null;
  const v = fresh7(l), w5 = fresh5(l, t);
  const week = v == null ? null : { used: Math.round(v), back: weekReset(l, t) }, five = w5 ? { used: Math.round(w5.v), back: w5.r } : null;
  return week || five ? { week, five } : null;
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
/** Pace over the last 6 hours of a login's series: {rate per second, at}. */
export function usageProjection(series) {
  const pts = realReadings(series).filter(x => x[2] != null && x[0] * 1e3 > now() - 6 * HOUR); if (pts.length < 2) return null;
  const a = pts[0], b = pts[pts.length - 1]; if (b[0] - a[0] < 1800) return null;
  const rate = (b[2] - a[2]) / (b[0] - a[0]); return rate > 0 ? { rate, at: b[2] } : null;
}
/** Hours until a login reaches its weekly stop at the recent pace, and hours until it resets. */
export function runway(l, U) {
  const L = l.limits || {}, stop = weeklyStop(l, U), pr = usageProjection(l.series), gone = (L.seven_day && L.seven_day.r) || (l.resets && l.resets.weekly);
  const reset = weekReset(l) ?? (gone ? gone * 1e3 : null);
  const toStop = pr ? ((stop / 100 - pr.at) / pr.rate) * 1e3 : null;
  return { stop, toStop, toReset: reset ? reset - now() : null, before: toStop != null && reset != null && toStop < reset - now() };
}
/** The accounts that can't be used until someone signs in again. */
export const signedOut = () => new Set(((S.app && S.app.app && S.app.setup && S.app.setup.logins) || []).filter(x => !x.signed_in).map(x => x.name));
/** Whether new agents can start on an account now: it has room and is signed in. */
export const ready = (l, U) => inUse(l, U) && !signedOut().has(l.name);
/** Whether new agents wait for a sign-in: the only accounts with room are signed out, and there's no Codex login, key or fallback chain (as in limitStop). */
export function signInFirst(U) {
  const su = (S.app && S.app.setup) || {}, ls = (U && U.logins) || [];
  return !su.other && !su.fallback && ls.some(l => inUse(l, U)) && !ls.some(l => ready(l, U));
}
/** When an account's week ends: {at (ms), known}. Not known: it gave no reset, or that one has passed with no reading since; then a week on is the guess. */
function weekEnd(l, t) {
  const r = [l.limits && l.limits.seven_day && l.limits.seven_day.r, l.resets && l.resets.weekly].filter(Boolean).map(x => x * 1e3), next = weekReset(l, t);
  if (next) return { at: next, known: true };
  let at = r.length ? Math.max(...r) : t; while (at <= t) at += 7 * DAY;
  return { at, known: false };
}
/** How fast each account's week fills, paused ones too: its rise over the last 6 hours, or when none rose the week's average since it began (the line
 * the who command draws). {how: "6h" | "week", of: Map(account -> points an hour)}, or null when neither says anything yet. */
function weekPace(ls, t) {
  const pts = ls.map(l => realReadings(l.series).filter(x => x[2] != null && x[0] * 1e3 > t - 6 * HOUR)), ts = pts.flat().map(x => x[0]);
  const hours = ts.length ? (Math.max(...ts) - Math.min(...ts)) / 3600 : 0;   // one span for all, so a pause that moved the agents over doesn't count them twice
  const rise = p => { let up = p.length ? p[p.length - 1][2] - p[0][2] : 0; for (let i = 1; i < p.length; i++) if (p[i][2] < p[i - 1][2] - .03) up += p[i - 1][2] - p[i][2]; return Math.max(0, up) * 100; };   // a drop of over 3 points is a weekly reset, not less use
  const six = hours >= .5 ? pts.map(p => rise(p) / hours) : [];
  if (six.some(v => v > 0)) return { how: "6h", of: new Map(ls.map((l, i) => [l, six[i]])) };
  const week = ls.map(l => { const e = weekEnd(l, t), v = weekNow(l, t), h = e.known ? (t - e.at + 7 * DAY) / HOUR : 0; return v > 0 && h >= .5 ? v / h : 0; });
  return week.some(v => v > 0) ? { how: "week", of: new Map(ls.map((l, i) => [l, week[i]])) } : null;
}
/** When the accounts run out at this pace, each and all together. use: how they are used, {mode, order} (planUse, plans.js). The whole pace goes on: what the
 * agents of a paused or full account used, another one takes. "even": each account keeps its own pace and the emptiest takes theirs; "order": the
 * first with room takes all. Walked in steps to the last reset, where each account starts again at 0.
 * {how, per: Map(name -> row), all: row}. A row's is: "off" (paused, signed out or a stop line of 0), "used" (used up; at: its reset or null), "out" (at: when),
 * "left" (it lasts; left: the % unused at its reset, at), "unknown" (no pace, never read, or not read since its reset). Times in ms. */
export function forecast(U, use, t = now()) {
  const ls = (U && U.logins) || [], pace = weekPace(ls, t), away = signedOut(), order = use && use.mode === "order" ? use.order || [] : null, per = new Map();
  const ps = ls.map(l => { const e = weekEnd(l, t), w = planWeight(l), stop = weeklyStop(l, U);
    return { name: l.name, w, stop, v: weekNow(l, t), end: e.at, known: e.known, off: !!l.paused || away.has(l.name) || !(stop > 0), own: pace ? pace.of.get(l) * w : 0, left: null }; });
  const on = ps.filter(p => !p.off), read = on.filter(p => p.v != null), full = p => p.v >= p.stop, say = (p, row) => { if (!per.has(p.name)) per.set(p.name, row); };
  for (const p of ps) if (p.off) say(p, { is: "off" }); else if (p.v != null && full(p)) say(p, { is: "used", at: p.known ? p.end : null }); else if (!pace || p.v == null || !p.known) say(p, { is: "unknown" });
  const done = all => ({ how: pace && pace.how, per, all });
  if (!on.length) return done({ is: "off" });
  if (on.every(p => p.v != null && full(p))) return done({ is: "used", at: Math.min(...on.map(p => (p.known ? p.end : Infinity))) });
  if (!pace || !read.length) return done({ is: "unknown" });
  const rank = p => { const i = order.indexOf(p.name); return i < 0 ? order.length : i; }, last = Math.max(...read.map(p => p.end));
  for (let x = t; x < last;) {
    const live = read.filter(p => !full(p));
    if (!live.length) return done(on.length > read.length ? { is: "unknown" } : { is: "out", at: x });   // an account never read comes last, and nothing says how much it has
    const to = live.reduce((a, p) => ((order ? rank(p) - rank(a) || p.v - a.v : p.v - a.v) < 0 ? p : a)), stays = p => !order && live.includes(p);
    const more = ps.reduce((a, p) => a + (stays(p) ? 0 : p.own), 0), rate = new Map(live.map(p => [p, ((stays(p) ? p.own : 0) + (p === to ? more : 0)) / p.w / HOUR]));
    const step = Math.min(HOUR / 2, ...read.map(p => p.end - x), ...live.map(p => (rate.get(p) > 0 ? (p.stop - p.v) / rate.get(p) : Infinity)));
    x += step;
    for (const p of live) { p.v += rate.get(p) * step; if (p.v > p.stop - 1e-6) { p.v = p.stop; say(p, { is: "out", at: x }); } }
    for (const p of read) if (p.end <= x) { p.left ??= 100 - p.v; say(p, { is: "left", left: 100 - p.v, at: p.end }); p.v = 0; p.end += 7 * DAY; }
  }
  return done({ is: "left", left: read.reduce((a, p) => a + p.left * p.w, 0) / read.reduce((a, p) => a + p.w, 0), at: last });
}
/** When the hive runs out, for the top bar: forecast's overall answer as {at (ms from t), how: "6h"|"week"}; {at: null, lasts: true} when it lasts to the
 * resets; null with no account in use or no pace. */
export function runOut(U, t = now()) {
  if (!((U && U.logins) || []).some(l => inUse(l, U))) return null;
  const { all, how } = forecast(U, U.login_order, t);
  return all.is === "out" ? { at: all.at - t, how } : all.is === "left" ? { at: null, lasts: true } : null;
}
/** The next account to come in: the soonest weekly reset among the accounts that can use it, the used-up ones before one that still has room; one that only its 5-hour line holds comes back at that refill.
 * Not a paused one, a signed-out one, one whose line never lets it run, or a reset that has already passed with no new reading. {l, at, in, week (its weekly reset)}, or null. */
export function nextBack(U, t = now()) {
  const out = signedOut();
  return (U.logins || []).filter(l => !l.paused && !out.has(l.name) && weeklyStop(l, U) > 0).map(l => { const five = fiveBack(l, U, t), week = weekReset(l, t); return { l, week, at: five ?? week, full: !!five || weekNow(l, t) >= weeklyStop(l, U) }; }).filter(x => x.at != null).sort((a, b) => b.full - a.full || a.at - b.at).map(x => ({ ...x, in: x.at - t }))[0] || null;
}
// ---- conversations: what a thread is called, who is in it, what state it is in ----
const MENTIONS = /^(?:[ \t]*@[\w.-]+[,:]?[ \t]+)+/;
const SOURCE = /^\((?:from ([^,)\n]{1,80}), )?(web app|in Slack|via the box)(?:, replying to ".*?"|, (?:[^()\n]|\([^()\n]*\))*)?\)[ \t]*/;
const SOURCE_LABEL = { "web app": "Web", "in Slack": "Slack", "via the box": "Box" };
const GUEST_NOTE = /^\(outside guest via a shared live chat link\.[^)]*\)\s*/;
/** What the person typed, without the routing the server writes into the text ("@a7c31 ", "reply to message <id>: ").
 *  The board keeps the text as it is; this is for display only. */
// The developer route reads the board as it is: mentions, reply lines and thread ids stay.
// E12: the line the server puts before an edited message for the agent to read (dash.py person_post); the chat shows the version arrows instead.
export const EDIT_NOTE = /^(?:\(edited message [0-9a-f]+: [^\n]*\)\n)+/i;
// The note an edit carries for the agent; must match EDIT_NOTE in dash.py byte for byte, since the page signs it with the words.
export const editNote = v => `(edited message ${v}: this version replaces it. Answer it instead, as if that message and your answer to it were never sent; anything already done for it stays done, so don't redo it.)\n`;
const SAVED_LINE = /^[ \t]*(?:\*{1,2}|_)Saved to memory:\s*(.+?)\s*(?:\*{1,2}|_)[ \t.]*$\n?/gm;
// A saved answer's key (core/memory.py FIELD: "intake.ship-to: BC, Canada") is for agents. The app says what it is about.
const FACT_KEY = /\bintake\.(?:(experience|autonomy|ship-to)|product\.[a-z0-9][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?):[ \t]*/gi;
const FACT_SAYS = { experience: "Your experience", autonomy: "Who decides", "ship-to": "Where it ships" };
export const plainFact = t => (S.app && S.app.app && /\bintake\./i.test(t || "") ? String(t).replace(FACT_KEY, (m, k) => tr(k ? FACT_SAYS[k.toLowerCase()] : "What you asked for") + ": ") : t);
// The line a model switch posts ("Switching to opus (up from sonnet): why"). In simple view the names say nothing, so it says what happens.
const SWITCHED = /^\s*(?:@[\w.-]+\s+)?(?:Switching to|Next wake on) [\w.:-]+ \((up |down )?from [^)\n]+\):/;
const SWITCH_SAYS = { up: "A harder part comes next, so I'm switching to a slower, more careful AI for it.", down: "The next part is simpler, so I'm switching to a faster AI for it.", "": "I'm switching to another AI for the next part." };
const switchSaid = p => { const m = simpleOn() && p.from !== "person" && SWITCHED.exec(p.text || ""); return m ? tr(SWITCH_SAYS[(m[1] || "").trim()]) : null; };
/** The facts a reply saved to memory (E179): p.memory from `hive post`, else the lines displayText took out of an older post. */
export const savedFacts = p => (p.memory && p.memory.length ? p.memory : (displayText(p), p.saved || []));
export function displayText(p) {
  if (!S.app.app) return String(p.text || "");
  const moved = switchSaid(p); if (moved) return moved;   // not kept in p.disp: simple view can be turned off
  if (p.disp != null) return p.disp;
  // E203c: the dashboard's kill notice (dash.py kill_run) is for agents; the person pressed Stop, so the chat and its row say that in their words
  if (p.stopped && p.from === "dash") return (p.disp = "You stopped it. Send a message to carry on.");
  let t = String(p.text || "").replace(MENTIONS, "");
  t = t.replace(/^reply to message [0-9a-f]+:\s*/i, "");
  if (p.retry_of) return (p.disp = "Asked for another answer");   // E12: the chat hides it and shows the reply after it as the reply's newer version
  t = t.replace(EDIT_NOTE, "");
  // A shared live chat link's guest (dash.py LIVE_NOTE): the rules note is for the agent; the chat shows only the guest's words (the person, 120820428029)
  if (p.via === "limited" && /^guest-/.test(p.from || "")) t = t.replace(GUEST_NOTE, "");
  // Where the person wrote it: the server and the Slack door head the text with it for agents to read. In the app it's a badge (postSource).
  // Only on the person's own posts, so an agent quoting one keeps its words.
  const m = p.from === "person" && t.match(SOURCE);
  p.src = m ? { name: m[1] || null, how: SOURCE_LABEL[m[2]], said: m[0].trim().slice(1, -1) } : null;
  if (m) t = t.slice(m[0].length).replace(MENTIONS, "").replace(EDIT_NOTE, "");
  // An older post of only files carried "Attached: <their names>" as its text; the files show themselves, so it shows none.
  if (p.from === "person" && (p.files || []).length && t.trim() === "Attached: " + p.files.map(f => f.name).join(", ")) t = "";
  // Root's box posts a files-only send as "A file." or "N files." (the board needs words; box.js send): the file card says it, so no bubble (120517407c69)
  if (p.from === "person" && (p.files || []).length && /^(A file|\d+ files)\.$/.test(t.trim())) t = "";
  // answers picked in the panel and sent by the page: the bubble, the lists and every quote show the answers, not the questions again
  if (p.from === "person" && /My answers:/.test(p.text || "")) t = answersShown(p.text) || t;
  // an agent's "@person" on a line of its own words: the post already says "to you", so the bare handle is noise
  if (p.from !== "person") t = t.replace(/^([ \t]*)@person\b[,:]?[ \t]*/gm, "$1").replace(/[ \t]+@person[.!]?[ \t]*$/gm, "");
  // an ask id (k1812) means nothing to a person; the timer's note says "a request" instead
  if (p.from !== "person" && isScript(p.from)) t = t.replace(/\bk\d{4}\b/g, "a request");
  // E179: "*Saved to memory: …*" is a note under the reply (ui/message.js savedNote), not part of the message or its Copy.
  // `hive post` moves the lines into p.memory; an older post still has them in its text, so they come out here too.
  if (p.from !== "person" && /Saved to memory:/.test(t)) {
    const got = [], cut = t.replace(SAVED_LINE, (m, f) => (got.push(f.trim()), "")).replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "");
    if (got.length && cut.trim()) { t = cut; p.saved = got; }
  }
  return (p.disp = t);
}
// An agent's closing "Done: …" line is its reason for stopping, for the status bar and the log, not for the chat (the person, 110814274633).
// Hidden from the message, the side list's preview and Yours when other words remain; "View source" and the thread's status bar still have it.
// Blocked/Waiting/Needs the person stay. A line of @names after it (the "end your result post with @name" hand-back) goes with it (R25).
const DONE_LAST = /\n[ \t]*(?:\*\*)?Done:[^\n]*(?:\s*\n[ \t]*(?:@[\w.-]+[ \t,.]*)+)?(?=\s*$|\s*\n+[ \t]*(?:\*\*)?(?:Next|Measure):[^\n]*(?:\n[ \t]*(?:\*\*)?(?:Next|Measure):[^\n]*)*\s*$)/;
export const chatText = p => { const t = displayText(p); if (p.from === "person" || !DONE_LAST.test(t)) return t; const r = t.replace(DONE_LAST, "").replace(/\s+$/, ""); return r.trim() && !/^(?:[ \t]*@[\w.-]+[ \t,.]*)+$/.test(r) ? r : t; };
/** A person's send with ink (ink/snap.js: ink-<sheet>.json/.png and a "✎ …" line per sheet for the agent) in one short line for
 *  a list of conversations: what they typed, else "✎ Ink on a message" or "✎ Ink in 3 places". Null for any other post. */
const INK_FILE = /^ink-(.+)\.(?:json|png)$/;
export function inkSaid(p) {
  if (!p || p.from !== "person" || !(p.files || []).some(f => INK_FILE.test(f.name))) return null;
  const t = chatText(p).replace(/^✎ .*$\n?/gm, "").replace(/\s+$/, "");
  if (t.trim()) return t;
  const ids = [...new Set(p.files.map(f => (INK_FILE.exec(f.name) || [])[1]).filter(Boolean))];
  return ids.length > 1 ? `✎ Ink in ${ids.length} places` : "✎ Ink on " + (/^m-/.test(ids[0]) ? "a message" : /^f-/.test(ids[0]) ? "a file" : ids[0] === "board" ? "the whiteboard" : "a writing space");
}
/** What the person typed, for sending again: no reply line, no source head and no agent's name (that agent may have moved on, so the To chip decides). @new and the like stay, since the person often types them. On every route, unlike displayText. */
export function typedText(p) {
  let t = String(p.text || ""); const kept = [];
  const heads = () => { const m = t.match(MENTIONS); if (m) { t = t.slice(m[0].length); kept.push(...m[0].trim().split(/[\s,:]+/)); } };
  heads(); t = t.replace(/^reply to message [0-9a-f]+:\s*/i, "").replace(EDIT_NOTE, "");
  const m = t.match(SOURCE); if (m) t = t.slice(m[0].length).replace(EDIT_NOTE, "");
  heads();
  const say = simpleOn() ? [] : kept.filter(n => !/^@[a-z][0-9a-f]{4}$/.test(n) && n !== "@person");
  return (say.length ? say.join(" ") + " " : "") + t;
}
/** Where one of the person's posts was written, in the app: {name or null, how: "Web" | "Slack" | "Box", said: the words as on the board}, or null. */
export function postSource(p) {
  if (!S.app.app) return null;
  displayText(p);
  return p.src || null;
}
const HEX = /^[0-9a-f]{12}$/;
/** A thread's title: its name, the name the indexer gave a number thread, or in the app the start of its first message. */
/** A /btw side thread's main conversation (person_post names it btw-<main>-<4 hex>), or null. */
/** A side question's words without the @model the composer added at the end. */
export const btwText = t => String(t || "").replace(/(\s*@[a-z][\w-]*)+\s*$/i, "");
export const btwParent = th => {
  const m = (th || "").match(/^btw-(.+)-[0-9a-f]{4}$/);
  if (!m) return null;
  const d = S.threads.get(th), of = d && d.posts[0] && d.posts[0].side_of;   // root's box cuts the name; its post says it whole
  return typeof of === "string" && of.startsWith(m[1]) ? of : m[1];
};
/** The conversation a thread was started from, or null. The first post carries `parent` (hive post stamps the thread its agent
 * was woken in); older boards have none, so it falls back to the author's session at that moment: an agent that opens a thread
 * while running in another was sent from there (the person, 110601450d55: helpers' threads swamped the Chat list). */
export function threadParent(th) {
  const d = S.threads.get(th); if (!d || !d.posts.length) return null;
  if (d.parentN === d.posts.length && d.parentAt === S.sessions.length) return d.parent;
  if (d.parentN === -1 && d.parentV === S.ver && d.parentAt === S.sessions.length) return d.parent;   // an open session ends only in a log read, which moves S.ver: no rescan of every session per call until then (adeaf: ~90 ms opening a project chat)
  d.parentN = d.posts.length; d.parentAt = S.sessions.length; d.parentV = S.ver;
  const p = d.posts[0]; let par = p.parent || btwParent(th);
  if (!par && isAgent(p.from) && p.from !== "person") {
    let best = null;
    for (const s of sessionsOf(p.from)) if (s.thread && s.thread !== th && s.start <= p.t && p.t <= (s.end == null ? Infinity : s.end + 5000) && (!best || s.start > best.start)) best = s;
    par = best ? best.thread : null;
    if (best && best.end == null) d.parentN = -1;   // the session is still open: look again once it has ended
  }
  return d.parent = par && par !== th && S.threads.has(par) ? par : null;
}
/** Threads started from this one, oldest first. */
// The children of every thread are worked out together, once per read (S.ver) and thread count: asked once per row, a scan per call cost a whole list's worth each time.
let kidsBy = null, kidsAt = "";
export function threadChildren(th) {
  const at = S.ver + ":" + S.threads.size + ":" + S.sessions.length;
  if (!kidsBy || kidsAt !== at) { kidsBy = new Map(); kidsAt = at; for (const d of S.threads.values()) { const p = threadParent(d.name); if (p && p !== d.name) { if (!kidsBy.has(p)) kidsBy.set(p, []); kidsBy.get(p).push(d.name); } } }
  return [...(kidsBy.get(th) || [])];
}
// A slug read as words: first letter up, and the acronyms people write in capitals ("ui-test-loop" is "UI test loop", not "Ui test loop").
const ACRONYM = /\b(?:ui|ux|ai|rsi|pcb|fpga|adc|pll|gps|sbc|api|cli|llm|gpu|cpu|mcp|pdf|url|usb|kb|h[0-9])\b/gi;
const slugWords = th => (t => t[0].toUpperCase() + t.slice(1))(th.replace(/[-_]+/g, " ").replace(ACRONYM, m => m.toUpperCase()));
/** A chat's name reads like a sidebar label, one to three words ("Email", "HiFi boards"): a longer title an agent gave stays behind the indexer's short name (the person, 11301557c3fa). */
export const shortName = t => !!t && t.length <= 28 && t.trim().split(/\s+/).length <= 3;
function baseTitle(th) {
  const m = S.threadMeta && S.threadMeta[th], own = m && m.title;
  if (own && (m.titleBy !== "agent" || shortName(own))) return own;   // the person renamed it, or an agent gave it a short name
  if (btwParent(th)) { const d = S.threads.get(th), p = d && d.posts[0]; return "Aside: " + (p ? short(bareLinks(btwText(mdPlain(displayText(p))).split("\n")[0]), 60) : btwParent(th)); }
  const idx = S.threadNames[th];
  if (idx && shortName(idx)) return idx;
  if (own) return own;
  if (!HEX.test(th || "")) return (simpleOn() || S.app.app) && th ? ({ keeper: "Hive upkeep", watchdog: "Hive watch" }[th] || slugWords(th)) : th;   // "keeper" and "watchdog" are words only the builders use
  if (idx) return idx;
  if (!S.app.app) return th;
  const d = S.threads.get(th), p = d && d.posts[0];
  // a first message with no words (a picture only) left the chat with no name in the sidebar (the person, 113016492b23)
  return (p && short(bareLinks(mdPlain(displayText(p)).split("\n")[0]), 64).trim()) || "A conversation";
}
/** Two chats with the same name: the newest keeps it, older ones get " 2", " 3"... Only named chats count (a title cut from a first message isn't a name). Worked out once per change. */
let numKey = null, numbered = new Map();
function numberedNames() {
  const key = [S.ver, S.threadMeta, S.threadNames, S.threads.size, simpleOn(), S.app.app];   // baseTitle reads the last two
  if (numKey && key.every((k, i) => k === numKey[i])) return numbered;
  numKey = key; numbered = new Map();
  const groups = new Map();
  for (const th of new Set([...Object.keys(S.threadMeta || {}), ...Object.keys(S.threadNames || {})])) {
    const d = S.threads.get(th); if (!d || !d.posts.length) continue;
    const t = baseTitle(th), k = t.trim().toLowerCase(); if (!k) continue;
    (groups.get(k) || groups.set(k, []).get(k)).push([d.posts[0].t || 0, th, t]);
  }
  for (const g of groups.values()) if (g.length > 1) { g.sort((a, b) => b[0] - a[0]); g.forEach(([, th, t], i) => { if (i) numbered.set(th, t + " " + (i + 1)); }); }
  return numbered;
}
export function threadTitle(th) { return numberedNames().get(th) || baseTitle(th); }
/** The agent behind "@question" in the side search works here (dash.py, side_ask): an agent like any other in Agents, but its thread is no conversation, so no chat list holds it. */
export const SIDE_THREAD = "side";
/** Only the starter, keeper or box ever posted here, or it's the sidebar agent's. */
/** The hive's own upkeep conversations, as against the work: Agents leaves their runs out of the counts, Timeline folds their rows. */
export const HOUSE_THREADS = new Set(["thread-status", "keeper", "improve", "watchdog"]);
export const isSystemThread = d => !!d && (d.name === SIDE_THREAD || d.posts.every(p => SYS.has(p.from)));

// ---- how much of the board someone wants to see: Chat's For you, Updates and Agent comms ----
export const SHOW = { you: 1, updates: 2, comms: 4, ALL: 7 };   // bits: any of them can be on
const OPS = new Set(["watchdog", "memguard"]), HOUSE = new Set(["keeper", "improve", "watchdog"]);   // the hive looking after itself
/** A line starting "For you:" marks what an agent wants the person to know, do or answer (110401502e1a). */
export const FOR_YOU = /^\s*(?:[-*>]\s*)?(?:\*\*|__)?for you(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+)$/im;
/** The step a "For you:" line asks for, or "": one that says nothing is needed ("For you: nothing needed.") asks for none. As core/foryou.py NOTHING. */
const NO_STEP = /^\W*(?:nothing (?:is )?needed\b|no action\b|nothing to do\b|nothing\s*(?:[;:,.]|$))/i;
export const stepLine = p => { if (!p) return ""; if (p.step === undefined) { const m = FOR_YOU.exec(p.text || ""); p.step = m && !NO_STEP.test(m[1]) ? m[1].trim() : ""; } return p.step; };
const ANSWER_FOR = 24 * 3600 * 1000;
/** The person's latest post in the thread before p (set once per post as the thread grows). */
function askBefore(p) {
  const d = S.threads.get(p.th); if (!d) return null;
  if (d.askN !== d.posts.length) { let cur = d.askN ? d.posts[d.askN - 1].ask || null : null; for (let i = d.askN || 0; i < d.posts.length; i++) { const q = d.posts[i]; q.ask = cur; if (q.from === "person") cur = q; } d.askN = d.posts.length; }
  return p.ask || null;
}
/** An agent's answer to the person: it replies to their post, carries a "For you:" line, or is what the agent they named says back in the same thread within a day
 *  (agents answer in the thread without naming the person, so by mentions alone every answer was an Update: 110803115633). */
function answersPerson(p) {
  if (!isAgent(p.from)) return false;
  if (p.reply_to) { const q = S.byId[p.reply_to]; if (q && q.from === "person") return true; }
  if (FOR_YOU.test(p.text || "")) return true;
  const a = askBefore(p);
  return !!a && a.men.includes(p.from) && p.t - a.t < ANSWER_FOR;
}
/** A timer or checker posting under its own name (asks, progress, release-train, report-triage...), as against an agent, the person or another Hive.
 * What a script writes is for agents, so it is Agent comms, unless it names the person, replies to them or carries a "For you:" line. Any sender that
 * isn't known to be someone counts as a script: the lists of system senders here went stale and a new script's notes then landed in the person's chat
 * as Updates (the person, 11101818169f). The scripts that write for the person without naming them are listed (x-comment-finder: its daily list of X posts to answer, a732a 112319591b0f). */
const FOR_PERSON = new Set(["phone", "morning", "x-comment-finder"]);
export const isScript = n => !/^[a-z][0-9a-f]{4,5}$/.test(n) && !OUTSIDE.has(n) && !FOR_PERSON.has(n) && !/^hive-/.test(n) && !isAgent(n);
/** Which one a post is. For you: from or to the person, or an agent answering them. Updates: an agent or outsider saying how it's going. Agent comms: agents talking to each other, and the hive's own notices, a script's among them. */
export function postKind(p) {
  if (p.lv !== undefined) return p.lv;
  if (p.th === SIDE_THREAD) return p.lv = 0;
  if (p.from === "person" || p.men.includes("person") || p.stopped || pressedAnswers(p)) return p.lv = SHOW.you;   // E203c: the line saying the person stopped a run is theirs to see
  if (SYS.has(p.from) || OPS.has(p.from) || HOUSE.has(p.th) || jobNotice(p)) return p.lv = SHOW.comms;   // heavy's notice that a job ended, whoever it names (122820468aca named nobody and showed as a message)
  if (p.men.some(m => m !== p.from && !OUTSIDE.has(m))) return p.lv = SHOW.comms;
  // A note an agent leaves itself (heavy's "finished rc 0 (auto notify) @a1831", a remind) wakes that agent, not the person: behind the scenes, though
  // it lands in their chat (the person, 2026-12-16, post 121600562ca7: "these kinds of updates aka the scripts dont need to be sent to the user").
  if (p.men.length && p.men.every(m => m === p.from)) return p.lv = SHOW.comms;
  // A warden run the person goes on talking to (we406, thread 11241110ade5) answers them like any agent: its replies were Behind the scenes, so with that off
  // they were typed out as drafts and then vanished (the person, 11261959d0d0). Its rulings and notes to agents stay Behind the scenes.
  if (isWarden(p.from)) return p.lv = answersPerson(p) ? SHOW.you : SHOW.comms;
  if (isScript(p.from)) return FOR_YOU.test(p.text || "") || (p.reply_to && S.byId[p.reply_to]?.from === "person") ? SHOW.you : SHOW.comms;   // not kept in p.lv: a named agent is only known once its first start has loaded
  if (answersPerson(p)) return p.lv = SHOW.you;
  // A run that ended without posting has its last words relayed (via "relay"). When they answer a message behind the scenes (a warden's
  // reply to the agent), they are behind the scenes too, not an update for the person (the person, 11301615: "should be collapsed by default").
  if (p.via === "relay" && p.reply_to) { const q = S.byId[p.reply_to]; if (!q) return SHOW.updates; if (q !== p && postKind(q) === SHOW.comms) return p.lv = SHOW.comms; }
  return p.lv = SHOW.updates;
}
/** A finished job's own notice, posted in the agent's name (heavy: "heavy: `…` finished rc 0 (auto notify)"): not something the agent said. */
export const jobNotice = p => /^\s*(@[\w-]+[,:]?\s+)*heavy: `[\s\S]*?` finished rc -?\d+/.test(String(p.text || ""));
/** A machine's line to an agent: a job's own notice, or a reminder an agent set itself. With Behind the scenes off a conversation leaves these out whole,
 *  with no "1 message from Agent A" line in their place: they are not something anyone said (design round, 2026-12-23). */
export const machineLine = p => (p.from === "remind" || jobNotice(p)) && postKind(p) === SHOW.comms;
/** Every kind of post a thread has: a thread with none of what's on isn't listed. */
export function threadKinds(d) {
  if (btwParent(d.name)) return SHOW.updates;   // a side question is a process the hive runs, not the conversation: listed under Updates only (11041319bbd0)
  if (d.lvA !== S.agents.size) { d.lvN = 0; d.lvA = S.agents.size; }   // a newly known agent's posts stop counting as a script's
  if (d.lvN !== d.posts.length) { let v = d.lvN ? d.lv : 0; for (let i = d.lvN || 0; i < d.posts.length; i++) v |= postKind(d.posts[i]); d.lv = v; d.lvN = d.posts.length; }
  return d.lv;
}
/** The last word of each finished run that worked for the person (ranForPerson), in a thread they are part of. Agents report a result without naming the person, so For you needs these or it never shows the answer. */
// 16k sessions each walked back through their thread from its newest post cost 125 ms a call, and it ran on every post that arrived (a43dd's profile,
// 2026-11-30). Now a run's last word is kept on the session once its window has closed (a post after end + 5 s is in), until the agents known or the
// older board (S.history) change what it reads; the walk starts at the window's end, found by halving (a thread's posts are in board order, which is
// time order to within a writer's clock: the minute of slack covers that); and the whole set is kept per read. Callers must not change the set.
let closeSet = null, closeAt = "";
/** Run s's last word p is owed to the person: their post started the run, they wrote in the conversation while it was at work, or it is the agent their last
 *  message there started, back within a day (a helper's report woke it). Without this every run that ended in a conversation they once wrote in counted:
 *  more than half of Yours was agents reporting to each other (design round, 2026-12-22). */
function ranForPerson(s, p) {
  if (s.from === "person" || (s.post && S.byId[s.post]?.from === "person")) return true;
  const a = askBefore(p); if (!a) return false;
  return a.t >= s.start || (p.t - a.t < ANSWER_FOR && (S.woke[a.id] || []).some(w => w.name === s.name));
}
export function closingPosts() {
  const at = S.ver + ":" + S.sessions.length + ":" + S.agents.size + ":" + S.threads.size;
  if (closeSet && closeAt === at) return closeSet;
  const out = new Set(), key = (allPosts() ? "h" : "") + S.agents.size;
  for (const s of S.sessions) {
    const d = s.end && s.thread ? S.threads.get(s.thread) : null;
    if (!d || !(threadKinds(d) & SHOW.you)) continue;
    if (s.closeK === key) { if (s.closeId) out.add(s.closeId); continue; }
    const ps = d.posts, upto = s.end + 5000; let lo = 0, hi = ps.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ps[mid].t <= upto + 60000) lo = mid + 1; else hi = mid; }
    let id = null;
    for (let i = lo - 1; i >= 0 && ps[i].t >= s.start; i--) {
      const p = ps[i];
      if (p.from === s.name && p.t <= upto) { if (postKind(p) !== SHOW.comms && ranForPerson(s, p)) id = p.id; break; }
    }
    if (id) out.add(id);
    if (ps.length && ps[ps.length - 1].t > upto + 60000) { s.closeK = key; s.closeId = id; }   // its window is closed: nothing later can land in it
  }
  closeSet = out; closeAt = at; return out;
}
/** Everyone who took part in a thread: posted, ran, or is queued for it. Outside names first, then running, queued, the rest. */
export function threadPeople(th) {
  const d = S.threads.get(th), m = new Set(d ? d.who : []);
  for (const s of sessionsIn(th)) m.add(s.name);
  for (const a of (S.live ? S.live.agents : [])) if (a.thread === th && a.name) m.add(a.name);
  for (const p of (S.live ? S.live.pending : [])) if ((p.threads || []).includes(th)) m.add(p.name);
  const rank = n => (OUTSIDE.has(n) ? 0 : isRunning(n) ? 1 : S.pending[n] ? 2 : 3);
  return [...m].sort((a, b) => rank(a) - rank(b));
}
export const asksQuestion = p => { const lines = mdPlain(displayText(p)).trim().split("\n").filter(l => l.trim()); return /\?["')]*\s*$/.test(lines[lines.length - 1] || ""); };
/** Who the person has been talking to in a thread: the last agent that wrote to them, or that they named. */
export function partner(th) {
  const d = S.threads.get(th); if (!d) return null;
  for (let i = d.posts.length - 1; i >= 0; i--) {
    const p = d.posts[i];
    if (OUTSIDE.has(p.from)) { const a = p.men.find(isAgent); if (a) return a; }
    else if (isAgent(p.from) && p.men.includes("person")) return p.from;
  }
  return null;
}
// Running agents by thread, built once per /api/live reply rather than filtered per thread.
let rbt = { live: undefined, m: new Map() };
function runsByThread() {
  if (rbt.live === S.live) return rbt.m;
  const m = new Map(); for (const a of (S.live ? S.live.agents : [])) { const l = m.get(a.thread); if (l) l.push(a); else m.set(a.thread, [a]); }
  rbt = { live: S.live, m }; return m;
}
/**
 * What a thread's run is doing now, or how its last one broke, most urgent first: {key, label, who, ...}, or null when no agent is on it and its last
 * run ended well (or it never ran). The part of threadState that is about the run and not about the person: threadStand reads it apart, so an ask the
 * needs list doesn't count can't hide an agent that is working, stuck or failed under it.
 */
export function threadRun(th) {
  const run = runsByThread().get(th) || [], last = S.lastByThread[th];
  for (const a of run) { const st = agentState(a); if (st.key === "stuck") return { key: "stuck", label: "stuck: " + st.text, who: a.name }; }
  const busy = run.find(a => agentState(a).key === "working") || run[0];
  if (busy) { const st = agentState(busy); return { key: st.key, label: st.key === "working" ? "working" : st.text, who: busy.name, doing: busy.doing }; }
  // A message for a parked agent (stopped at a usage limit, or broken off and due a retry) sits in the starter's queue until that run carries on: the
  // starter starts nothing new for a name it is about to resume, resumes it once there is room (or the retry is due), and the run reads the queue
  // then (starter.py: "resume limit-stopped sessions first", and the queue loop skips a name in st["resume"]). So that conversation is still paused,
  // not about to start (HA-14: the person's two messages in two weeks that met this were read 73 minutes later, under "Waiting to start"; a retry
  // after a lost connection can be an hour away). ids: the messages the queue holds for it.
  // An agent is parked by its own last run, wherever that was (S.lastSess, not this conversation's last run): the queue is one per agent, so a
  // message written here for an agent whose paused run was in another conversation waits just the same. Reading the conversation's last run said
  // "Waiting to start" for it, with Carry on beside it (the review of HA-14).
  const qs = (S.live ? S.live.pending : []).filter(p => (p.threads || []).includes(th));
  const q = qs.find(p => !parkedSess(S.lastSess[p.name]));
  if (q) return { key: "queued", label: q.why === "memory" ? "waiting for memory" : "waiting to start", who: q.name, why: q.why };
  const paused = (s, ids) => (s.limited && S.limitedNow.has(s.session) ? { key: "limited", label: "stopped at a usage limit", who: s.name, t: s.end, until: S.limitedUntil[s.session] || null, scoped: !!S.limitedScope[s.session], ids }
    : { key: "limited", label: "stopped, carries on by itself", who: s.name, t: s.end, retry: s.retry, ids });
  // What is paused here: this conversation's own last run, then every agent the queue holds a message for (all of them parked, or q had one). The
  // one that holds a message of the person's leads, since that is the one their message waits on.
  const lp = parkedSess(last), own = lp ? qs.find(p => p.name === last.name) : null;
  const c = [...(lp ? [own ? paused(S.lastSess[last.name], own.ids || []) : paused(last, [])] : []), ...qs.filter(p => p !== own).map(p => paused(S.lastSess[p.name], p.ids || []))];
  if (c.length) return (c.length > 1 && c.find(x => heldForYou(th, x))) || c[0];
  if (last && last.end && last.exit && last.exit !== 143 && !last.limited) return { key: "failed", label: "stopped with an error", who: last.name, t: last.end };
  return null;
}
/**
 * Whether the starter holds a message of the person's for this conversation's paused run (run: threadRun's or threadState's answer). The queue holds
 * unread messages, so they are among the conversation's last: the look back is bounded.
 */
export function heldForYou(th, run) {
  const d = S.threads.get(th);
  if (!d || !run || run.key !== "limited" || !run.ids || !run.ids.length) return false;
  for (let i = d.posts.length - 1, n = 0; i >= 0 && n < 400; i--, n++) if (d.posts[i].from === "person" && run.ids.includes(d.posts[i].id)) return true;
  return false;
}
/** This For you line is over: closed by hand, or taken off the person's list by the core's judge (dash.py over_asks; ids come with /api/thread-meta). */
export const isOver = id => !!(S.over && S.over.has(id));
// Two asks for one act, by their words: three or more shared (numbers count), and 30% or more of the shorter's. Never when each names something the other doesn't
// (a name in capitals or a number): "sign in to JLCPCB" and "sign in to LCSC" share most words and are two acts.
const ACT_GLUE = /^(?:the|and|for|you|your|with|from|that|this|then|than|are|was|were|not|but|have|has|had|will|can|its|our|any|all|into|onto|out|off|who|what|when|where|which|there|their|them|they|here|reply|say|whether|tell)$/;   // a pattern, not a string of words: the language check reads those as words of the app
const actWords = t => new Set((String(t || "").toLowerCase().match(/[a-z][a-z0-9]{2,}|\d+/g) || []).filter(w => !ACT_GLUE.test(w)));
const actNames = t => (String(t || "").match(/\b(?:[A-Z]{2,}[a-z0-9]*|\d+)\b|(?<=[a-z0-9,;] )[A-Z][A-Za-z0-9]+/g) || []).map(w => w.toLowerCase());
// What a line asks: without how to answer it, and without its "by DATE, else ...". `hive post` asks every line for that clause since 26 December, so two questions with one date shared six words and
// read as one, and one question asked again with a new date named two numbers and read as two. The line itself when nothing else is left of it. As core/away.py matter and by_dates: change both.
const MON = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b", AP = "(?:am|pm|a\\.m\\.|p\\.m\\.)(?![a-z])", ZONE = "(?:z|utc|gmt|est|edt|et|local|cet|pst|pdt|toronto|vancouver)\\b";
const BY = /\b(?:by|before|no later than|deadline(?:\s+is)?|due(?!\s+to\b)(?:\s+(?:by|on|at))?)\b(?:\s|,|~|\b(?:about|around|roughly|approximately|approx|on|at|the|end|of|this|today|tonight|noon)\b)*(?=\d|tomorrow\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)/gi, BY_END = /[;!?\n]|\.(?=\s+[A-Z(]|\s*$)(?<!\b[ap]\.m\.)|\bor\b|\band\b|,\s+(?!\d)/;
const A_DAY = new RegExp(`\\b20\\d\\d-\\d\\d-\\d\\d(?:[T ]\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:\\+00:00|${ZONE}))?)?|\\b(?:\\d{1,2}\\s+${MON}|${MON}\\s+\\d{1,2}\\b(?!\\s*(?:h|hrs?|hours?|m|mins?|minutes?|d|days?|w|weeks?|x|%)\\b)(?![:\\d]))|(?<![\\d-])(?:1[0-2]|0?[1-9])-[0-3]\\d(?![\\d-])|\\btomorrow\\b`, "gi");
const A_CLOCK = new RegExp(`(?<![\\d:.])\\d{1,2}(?::\\d{2}(?::\\d{2})?(?:\\s*${AP})?|\\s*${AP})(?:\\s*${ZONE})?`, "gi");
const ELSE = /(?<!\bone)(?<!\bbody)(?<!thing)(?<!\bwhat)(?<!\bwho)[,;]?\s+(?:or\s+)?else,?\s+(.+?)(?=[.;!?](?:\s|$)|$)/i;
const HOW = /^\W*(?:may|can|could|should|shall) (?:i|we)\b|(?:\b(?:please|pick|choose|say|press|reply|answer|with|a|your)\s+)*\byes or (?:a )?no\b/gi;
/** The day an ask is wanted by, from its own words ("by December 30", "by 2026-12-30 17:00 UTC", "by tomorrow"): midnight at its start here, or null. at: when it was asked. */
export function dueDay(text, at = Date.now()) {
  const t = String(text || ""), from = new Date(at), y = from.getFullYear(), day = (Y, m, d) => new Date(Y, m, d).getTime();
  for (const [a, b] of byDates(t)) {
    const bit = t.slice(a, b), iso = /\b(20\d\d)-(\d\d)-(\d\d)/.exec(bit), md = /(\d{1,2})\s+([a-z]{3})[a-z]*|\b([a-z]{3})[a-z]*\s+(\d{1,2})\b(?!:)/gi, num = /(?<![\d-])(\d{1,2})-(\d\d)(?![\d-])/.exec(bit);
    if (iso) return day(+iso[1], iso[2] - 1, +iso[3]);
    let m = -1, d = 0; for (const x of bit.matchAll(md)) { m = MONTHS.indexOf((x[2] || x[3]).toLowerCase()); d = +(x[1] || x[4]); if (m >= 0) break; }
    if (m < 0 && num) { m = num[1] - 1; d = +num[2]; }
    if (m >= 0 && m < 12 && d >= 1 && d <= 31) return [y - 1, y, y + 1].map(Y => day(Y, m, d)).find(v => v >= at - 182 * 864e5);   // asked in December for January, or in January about December 30
    if (/\btomorrow\b/i.test(bit)) return day(y, from.getMonth(), from.getDate() + 1);
  }
  return null;
}
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function byDates(t) {
  const out = [], ends = (r, bit) => [...bit.matchAll(r)].map(x => x.index + x[0].length);
  for (const m of t.matchAll(BY)) {
    const from = m.index + m[0].length, to = from + t.slice(from).split(BY_END, 1)[0].slice(0, 40).length, bit = t.slice(from, t[to] === "." ? to + 1 : to);   // "3:30 p.m." keeps its last dot
    const days = ends(A_DAY, bit), clocks = ends(A_CLOCK, bit); if (days.length || clocks.length) out.push([m.index, from + (days.length ? Math.max(...days, ...clocks) : clocks[0])]);
  }
  return out;
}
/** A closed row's ask, starting at what happens (k5615): "Press Approve by December 30 to turn on comments" is "Turn on comments". The date goes only when the row says it at its right (dated).
 *  Any other line, "Press Approve if you want the copy" too, comes back as it is. */
export function askShort(text, dated = false) {
  const t = String(text || ""), p = /^\W*(?:please\s+)?press\s+\**approve\**\s+(?:(?:on|under) this (?:post|message)\s+)?/i.exec(t); if (!p) return t;
  const rest = t.slice(p[0].length), d = byDates(rest)[0], cut = d ? (rest.slice(0, d[0]).trimEnd() + rest.slice(d[1])).trimStart() : rest;
  const to = /^to\s+(?=[a-z])/i.exec(cut); if (!to) return t;
  if (d && !dated && !/^to\s/i.test(rest)) return t;   // "by December 30 to turn on ...", and no date at the right: the sentence keeps it
  const s = (dated ? cut : rest).slice(to[0].length); return s[0].toUpperCase() + s.slice(1);
}
const MATTER = new Map();   // line -> what it asks: the same few hundred lines are held against each other on every draw
export function matter(line) {
  const key = String(line || ""), had = MATTER.get(key); if (had !== undefined) return had;
  const m = ELSE.exec(key), rest = m ? key.slice(m.index + m[0].length) : ""; let ask = m ? key.slice(0, m.index) : key;
  const dates = byDates(ask); for (const [a, b] of dates.reverse()) ask = ask.slice(0, a) + " " + ask.slice(b);
  const cut = (dates.length ? `${ask} ${rest}` : key).replace(HOW, " "), out = /[a-z][a-z0-9]{2,}|\d+/i.test(cut) ? cut : key;
  if (key.length < 800) { if (MATTER.size > 4000) MATTER.clear(); MATTER.set(key, out); } return out;   // a whole post is held against a line too, seldom
}
/** Whether two asks are one question, so one row or one answer stands for both: three words or more shared and 30% of the shorter's, and neither names something (a part, a person, a number)
 *  where the other names something else. a, b: {text, from: who asked, yes: its `yes:` line, line: the text is that post's own For you line}. Of two such lines two words that are half of the shorter's do too, but another
 *  agent's has to share five, or nearly all of them: two agents asked in one chat, "May I delete the old compiler files?" and "May I delete my old network card files?", and the second left every
 *  list with the first one's yes (12261423f683). Never two approvals of different lines. As core/away.py restates and one_ask: change both. */
export function oneAsk(a, b) {
  if (a.yes && b.yes && a.yes !== b.yes) return false;
  const x = matter(a.text), y = matter(b.text), A = actWords(x), B = actWords(y), short = Math.min(A.size, B.size), both = a.line && b.line; let n = 0; for (const w of A) if (B.has(w)) n++;
  if (!(n >= 3 && n >= 0.3 * short || both && n >= 2 && n >= 0.5 * short) || otherNames(x, y, A, B)) return false;
  return !a.from || !b.from || a.from === b.from || n >= 5 || n > 0.6 * (A.size + B.size - n);
}
/** The same of two lines whose askers aren't known (a card's line, a summary's): their words alone decide. */
export const sameAct = (a, b) => oneAsk({ text: a }, { text: b });
/** An ask as oneAsk reads it: its words, with the agent and the `yes:` line of the post it stands on. ids: the posts it can stand on, the first by an agent counts. */
export const askOn = (ids, text) => { const p = ids.map(id => S.byId[id]).find(p => p && isAgent(p.from)); return p ? { text, from: p.from, yes: yesLine(p), line: text === stepLine(p) } : { text }; };
export const lineOf = p => ({ text: stepLine(p), from: p.from, yes: yesLine(p), line: true });
/** Each names something the other doesn't (a part, a person, a number): two steps, however alike they read. */
const otherNames = (a, b, A, B) => actNames(a).some(w => !B.has(w)) && actNames(b).some(w => !A.has(w));
/** The `yes:` lines of a text: what an Approve card offers, and what a press on it sends. */
const yesLines = t => [...String(t || "").matchAll(/^[ \t`>]*((?:yes, standing|withdraw standing|yes):[ \t]*.+)$/gim)].map(m => m[1].replace(/[`\s]+/g, " ").trim().toLowerCase());
export const yesLine = p => yesLines(p && p.text)[0] || "";
/** The person's own messages in a thread, oldest first, with what they pressed. Kept until a post arrives in it: this is read for every open ask on each redraw. */
const MINE = new WeakMap();
export function yoursIn(d) {
  if (!d) return []; const n = d.posts.length, end = d.posts[n - 1], c = MINE.get(d); if (c && c.n === n && c.end === end) return c.mine;
  const mine = d.posts.filter(p => p.from === "person" || pressedAnswers(p) || (p.from === "dash" && p.reply_to && DONE_NOTE.test(p.text || ""))); MINE.set(d, { n, end, mine }); return mine;
}
/** An agent's older For you line p gave way to its newer one q: q says nothing is needed, or asks for the same step again. Otherwise both stand: an agent asked for an Approve and two
 *  minutes later for some numbers, and the Approve was gone from every list (12231311ede6). As core/away.py. */
export const gaveWay = (p, q) => !EACH_STANDS.has(p.th) && (!stepLine(q) || oneAsk(lineOf(p), lineOf(q)));
/** Threads where no line stands for another: two sign-ins' lines differ only by name and date. As core/away.py. */
const EACH_STANDS = new Set(["sign-in-ends"]);
// Whether a message of the person's answers an ask. Any message after it used to count, so one about something else in the same chat took a live ask off every list (12231311ede6). Read
// narrowly: an ask left standing is folded by the look within minutes once it is settled (core/asklook.py), and nobody sees one that is hidden by mistake.
const QUESTION = /\?["')\]]*\s*$|^(?:how|what|why|where|when|who|which|whats|hows|can|could|do i|do we|does|did(?! (?:it|that|them)(?:\W*$|[.,;!]))|is|are|was|will|would|should|shall)\b/i;
const SAYS = /^(?:y|n|yes|yep|yeah|yup|no(?! (?:idea|clue|longer|worries))|nope|sure|sent|(?:all |already )?done|(?:i )?approved?|den(?:y|ied)|i did (?:it|that|them)|did (?:it|that|them)(?=\W*$|[.,;!])|do it|go(?=\W*$|\s+(?:ahead|for|with)\b)|(?:ok(?:ay)?|k)\W+(?:go|do|done|sent|yes|sure))\b/i, SAYS_SHORT = /^(?:ok(?:ay)?|k)\W*$|^(?:hold|stop|cancel|skip|wait|finished)\b/i;
const GO = /^(?:ok(?:ay)?|good|great|perfect|cool|fine|alright|sounds good|lgtm)\b[\s,.!]*(?:(?:good|great|perfect|fine|cool|yes|yeah|then|just|please|pls|you can)\b[\s,.!]*)*(?:do|go|publish|send|build|land|ship|merge|post|order|buy|use|keep|start|run|delete|install|add)\b/i;   // "OK good do that", "good, publish it"
const plainWords = t => String(t || "").toLowerCase().match(/[a-z0-9]+(?:['\u2019.][a-z0-9]+)*/g) || [];
/** What an agent's post asks of the person, or "": its For you step, or its question to them. */
const asksOf = p => { if (p.wants === undefined) p.wants = stepLine(p) || (p.men && p.men.includes("person") && asksQuestion(p) ? String(p.text || "") : ""); return isAgent(p.from) ? p.wants : ""; };
/** Whether a message's first sentence is mostly the ask's own words: three or more that carry meaning, and half of its own. */
const takesUp = (said, text) => { const A = actWords(said.split(/(?<=[.!?])\s/, 1)[0]), B = actWords(matter(text)); let n = 0; for (const w of A) if (B.has(w)) n++; return n >= 3 && 2 * n >= A.size; };
/** A message of the person's, read once: its words as one line, whether it asks something back, its `yes:` lines, and whether it can answer an ask at all (`tells`): a question back doesn't,
 *  nor does another card's `yes:` line. */
function heard(p) {
  const shown = displayText(p); if (p.heard && p.heard.shown === shown) return p.heard;
  const raw = shown.replace(/^reply to message [0-9a-f]+:\s*/i, "").replace(/^\s*(?:@[\w-]+[\s,:]*)+/, ""), said = raw.replace(/\s+/g, " ").trim(), words = plainWords(said), few = words.length <= 4, gave = yesLines(raw);
  const back = QUESTION.test(said) && (few || !SAYS.test(said));   // "done?" asks; "yes, and when is it ready?" answers
  return (p.heard = { shown, said, words, few, back, gave, tells: !back && words.length > 0 && (!gave.length || few || SAYS.test(gave[0].replace(/^[^:]*:\s*/, ""))) });   // "yes: do it" and "yes: yes he should" are a plain yes
}
/** Whether this message of the person's answers the ask {ids: the posts it stands on, text: its words, t: since when}. It does when it replies to one of them, repeats its `yes:` line, uses
 *  only the ask's own words ("leave them paused"), or opens with a yes, a no or a done; and their first message since the ask also when it says to go on ("OK good do that") or takes the ask up
 *  in its own words. All but the first two go to the newest ask before it, or to the ask of the post it replies to. A question back is no answer. As core/away.py for_yous: change both. */
export function answersAsk(p, { ids = [], text = "", t = 0 } = {}) {
  const its = ids.filter(Boolean), { said, words, few, back, gave, tells } = heard(p); if (!said) return false;
  if (p.reply_to && its.includes(p.reply_to) && !back) return true;
  // a press on Approve sends that card's line, and a word can be pasted from a sentence or a command: the answer to its own ask and to no other. "yes: do it" is a plain yes
  if (gave.length) { const whole = its.map(id => (S.byId[id] || {}).text || "").join("\n") + "\n" + text, own = yesLines(whole), line = whole.toLowerCase().replace(/[`\s]+/g, " ");
    if (gave.some(y => (s => own.some(o => o.startsWith(s)) || y.split(" ").length > 4 && line.includes(s))(y.slice(0, 80).replace(/[. ]+$/, "")))) return true; }
  if (!tells) return false;
  const ask = askOn(its, text), same = q => its.includes(q.id) || oneAsk(askOn([q.id], asksOf(q)), ask), others = m => { const q = m.reply_to && S.byId[m.reply_to]; return !!q && !!asksOf(q) && !same(q); };
  if (others(p)) return false;
  const d = S.threads.get(p.th) || { posts: [] }, first = () => !yoursIn(d).some(m => m.t > t && m.t < p.t && heard(m).tells && !others(m)), own = () => (h => words.every(w => h.has(w)))(new Set(plainWords(text)));
  if (!SAYS.test(said) && !(few && (SAYS_SHORT.test(said) || own())) && !((GO.test(said) || takesUp(said, text)) && first())) return false;
  // whose yes it is: the newest ask before it
  let i = d.posts.length - 1; while (i >= 0 && d.posts[i] !== p) i--;
  for (i--; i >= 0 && d.posts[i].t > t; i--) { const q = d.posts[i]; if (its.includes(q.id) || asksOf(q)) return same(q); }
  return true;
}
/** Whether a message of theirs since this post answers its For you step. Kept on the post: a long chat's messages are read once each, not on every draw. */
export function stepAnswered(p) {
  const mine = yoursIn(S.threads.get(p.th)), k = p.met || (p.met = { n: 0, yes: false });
  for (; !k.yes && k.n < mine.length; k.n++) k.yes = mine[k.n].t > p.t && answersAsk(mine[k.n], { ids: [p.id], text: stepLine(p), t: p.t });
  return k.yes;
}
/** A thread's state for the person, most urgent first: {key (a STATUS key), label, who, post}. */
export function threadState(th, read) {
  const d = S.threads.get(th); if (!d) return { key: "none", label: "" };
  const lastYou = d.lastYou || 0;   // kept by the store as posts arrive: scanning every post of every thread on each redraw froze the page
  let ask = null; for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > lastYou; i--) { const p = d.posts[i]; if (isAgent(p.from) && p.men.includes("person")) { ask = p; break; } }
  if (ask && isOver(ask.id)) ask = null;   // closed: the chat no longer waits on them for it
  if (ask && asksQuestion(ask)) return { key: "asks", label: "waiting for your answer", who: ask.from, post: ask };
  const run = threadRun(th); if (run) return run;
  if (ask && !(read && read(ask))) return { key: "foryou", label: "new reply for you", who: ask.from, post: ask };
  const last = S.lastByThread[th];
  return { key: "done", label: last ? "done" : "", who: last ? last.name : null };
}
// ---- where a conversation stands: its summary read against the needs list and what is happening now ----
// An agent ends its summary (`status`) with one state line: "Waiting: ...", "Done: ...", "Needs the person: ...", "Blocked: ...", "Told to stop: ...".
// The head used to show the summary's first line, which says what the conversation is about (its title says that already), and hid the state line.
const ST_RE = /^(?:(needs the person|blocked|told to stop)|(waiting|done)(?:\s*\([^)]{0,40}\))?):\s*(.*)$/i, ST_TAG = /\s*\(a[0-9a-f]{4,5}\)/g;
// "Waiting on others", the focus overview's word for it (comms.js FO_GROUPS): a bare "Waiting" can read as waiting on the person, which is "Needs you".
const ST_KIND = { "needs the person": ["asks", "Needs you"], blocked: ["stuck", "Blocked"], waiting: ["quiet", "Waiting on others"], done: ["done", "Done"], "told to stop": ["ended", "Stopped"] };
// "Waiting: your answer to question 4" waits on the person, never "on others" (122302574720; a quiz said it after every question, everyday E524)
// A quiz on a fresh Hive wrote "answer question 2 when you're ready" and "what element is Na?"; read on 17,697 real lines, nothing else changed its word.
const YOU_FIRST = /^(?:on |for )?(?:you|your|the person)\b|^(?:answer|type|give|send|pick|choose|say) (?:me )?(?:your|question)\b/i, YOU_READY = /\bwhen(?:ever)? you(?:['’]| a)re ready\b/i;
const onYouSaid = t => YOU_FIRST.test(t) || YOU_READY.test(t.split(/[,;.]/)[0]) || (t.endsWith("?") && !/[.;]/.test(t));
/** How long a summary's "Needs the person:" line counts as an open ask (needs.js NEEDS_FOR is this). */
export const ASK_FOR = 7 * DAY;
/**
 * A summary's text as {lines, about, state, last}. The one reader of a state line: the needs list (needs.js standLine) and the head (threadStand) both
 * use it, so they can't disagree about whether a summary asks.
 * state is the LAST non-blank line when it starts with a state label and a colon (Waiting and Done may carry a short bracket first, "Waiting (11-26): ...",
 * HA-28d; an ask may not, as needs_you.py counts only "Needs the person:") ({kind, key, word, tail, line, full}), or null: a label further up is a
 * note the agent wrote on the way, not where the conversation stands. tail is the line's words without the label and without the agent's name tag
 * ("(a1b2c)"); line is the line as written; full and last are it without the tag. about is every other line.
 */
export function stRead(text) {
  const lines = String(text || "").split("\n").map(l => l.trim()).filter(Boolean), at = lines.length - 1;
  const last = at < 0 ? "" : lines[at].replace(ST_TAG, "").trim(), m = ST_RE.exec(last);
  if (!m) return { lines, about: lines, state: null, last };
  const kind = (m[1] || m[2]).toLowerCase(), [key, word] = ST_KIND[kind], tail = m[3].trim(), onYou = kind === "waiting" && onYouSaid(tail);
  return { lines, about: lines.slice(0, at), state: { kind, key, word: onYou ? "Your turn" : word, onYou, tail, line: lines[at], full: last }, last };
}
/**
 * HA-28d: the newest finished result a summary's lines hold, for the head's second fact (threadStand's detail), or "". Agents write a Done line (or
 * "Done by 11-25:", or a "Done:" heading over bullets, whose last bullet is the newest) above the line they are waiting on; the head showed only
 * the summary's last line, so in 4 of the 5 misses of reading 20261128-2040 the finished result was on the lines behind a click. Without a Done
 * line, the newest line with a figure of a result (a percentage, dB, "12/12", "3 of 10", tests, passed, verified). Line 0 is what the conversation
 * is about, which the title says, so it is never the result. about: stRead's about lines, oldest first.
 */
const RES_DONE = /^(?:[-*•]\s*)?done\b[^:]{0,24}:\s*(.*)$/i, RES_BULLET = /^[-*•]\s/;
const RES_FIG = /\d\s*(?:%|dB\b)|\b\d+\s*\/\s*\d+\b(?!\s*[-/]\d)|\b\d+ of \d+\b|\b\d+\s+tests?\b|\b(?:passed|verified|confirmed)\b/i;
export function stResult(about) {
  for (let i = about.length - 1; i >= 1; i--) {
    const m = RES_DONE.exec(about[i]); if (!m) continue;
    if (m[1].trim()) return about[i];
    const b = about.slice(i + 1).filter(l => RES_BULLET.test(l)); if (b.length) return b.at(-1);
  }
  for (let i = about.length - 1; i >= 1; i--) if (RES_FIG.test(about[i])) return about[i];
  return "";
}
/**
 * HA-24: the jobs a conversation's head shows, each with the newest line it wrote (dash.py job_lines, /api/live "joblines"). A job belongs to the
 * conversation it was started for: a background shell's run says it; a heavy lane's agent is placed by its live run, else its last one. Below them,
 * while the summary's state line says Waiting or Blocked, the jobs of what that line names: a conversation (12 hex) or an agent (its code), so a
 * conversation waiting on another one's job sees that job move (the person asked "how's it coming" where the answer was only in the other one).
 * A job younger than JOB_AFTER seconds is left out, whatever its kind: every command an agent runs has a task file while it runs, and heavy runs its
 * screenshot and test jobs in lanes; under a minute it is a step of the run, which the steps already show; past that it is a job to watch.
 * [{agent, kind, cmd, since, line, at, th, there}] newest first; there: true for a job of a conversation this one waits on.
 */
export const JOB_AFTER = 60;   // was 8 s: a screenshot run or a test came and went in the head every few seconds, a row that showed and vanished (friction-dash, 11-25)
export function jobsFor(th) {
  const J = (S.live && S.live.joblines) || []; if (!J.length || !th) return [];
  const t = now() / 1e3, runs = (S.live && S.live.agents) || [];
  const home = j => j.thread || (runs.find(a => a.name === j.agent) || {}).thread || (S.lastSess[j.agent] || {}).thread || null;
  // Every kind waits its minute: heavy's lanes (slot16, quick0) are the usual screenshot and test jobs, and showed at once (a0ad9's re-check)
  const shown = J.filter(j => !j.since || t - j.since >= JOB_AFTER).map(j => ({ ...j, th: home(j) }));
  const here = shown.filter(j => j.th === th);
  const r = S.threadStatus && S.threadStatus[th], st = r ? stRead(r.text).state : null, refs = new Set(), who = new Set();
  if (st && (st.key === "quiet" || st.key === "stuck")) {
    for (const m of st.full.matchAll(/(?<![0-9a-f])[0-9a-f]{12}(?![0-9a-f])/g)) if (m[0] !== th) refs.add(m[0]);
    for (const m of st.full.matchAll(/(?<![\w])a[0-9a-f]{4}(?![\w])/g)) who.add(m[0]);
  }
  const there = shown.filter(j => j.th !== th && (refs.has(j.th) || who.has(j.agent))).map(j => ({ ...j, there: true }));
  const by = (a, b) => (b.at || b.since || 0) - (a.at || a.since || 0);
  return [...here.sort(by), ...there.sort(by)];
}
const RUN_WORD = { working: "Working", quiet: "Working quietly", queue: "Waiting its turn", queued: "Waiting to start" };   // "Waiting to start", not "Starting": at the cap on agents at once it can wait a long while, and Agents and the guide call it that
const NOW_BAD = new Set(["stuck", "failed", "limited"]);   // what a conversation without a summary still stands on: its run broke or paused
// A conversation that is on the needs list but out of the count (needs.js waitOf): the head's word, why it isn't counted, and its label as a second fact.
const OFF_COUNT = { later: ["Later", "You put this off", "Later"], older: ["Asked earlier", "In Stuff to address", "Asked earlier"], moot: ["Not needed", "You said it isn't needed", "Not needed"], aside: ["Folded", "It looked like it isn't yours to do now", "Folded"] };
// An entry that asks nothing (an unread reply written for the person, needs.js "foryou") is not "asked": past its time it reads "For you".
const OFF_FORYOU = ["For you", "In Stuff to address", "Earlier"];
const sameWords = (a, b) => String(a || "").replace(/\s+/g, " ").trim() === String(b || "").replace(/\s+/g, " ").trim();
// What the starter starts a fresh agent for (starter.py SPAWN): "@new", a harness or a model's name.
export const SPAWN_WORDS = new Set(["new", "claude", "codex", "free", "opus", "sonnet", "haiku", "fable", "astra"]);
// A message that is only "stop" (starter.py is_stop: what the web app put before the person's words left out, unless it came through a door (`via`);
// then the names and the punctuation taken out, and the whole of it): the starter ends the conversation's runs for it, and what it starts after is
// no pick-up of this message, so "Not picked up" would be a false alarm.
// Who wrote last, for case 7: an agent by its name; the person as "You"; any other sender (the starter, asks, boxwatch, a door) is the Hive's own
// machinery, whose name is a builder word ("Asks wrote last").
const lastWriter = (n, Name) => n === "person" ? "You" : isAgent(n) || codeName(n) || isWarden(n) ? Name(n) : "The Hive";
const STOP_RE = /^(all |everyone )?stop( it| now| all( of)?( this| that)?| everything| everyone)?$/;
const WEB_PREFIX = /^(?:@[\w-]+\s+)*(?:reply to message [0-9a-f]+:\s*)?/, WEB_HEAD = /^\((?:from [^,()]+, )?web app(?:, simple mode: [^()]*? whether it can be undone)?\)/;
const isStop = p => {
  if (!p || p.from !== "person") return false;
  let t = String(p.text || "");
  if (!p.via) { const pre = t.match(WEB_PREFIX)[0].length, head = t.slice(pre).match(WEB_HEAD); t = t.slice(pre + (head ? head[0].length : 0)); }
  return STOP_RE.test(t.replace(/(?<![\p{L}\p{N}_.])@[a-z0-9][a-z0-9_-]*/giu, " ").replace(/[^\p{L}\p{N}_\s]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase());
};
/**
 * Where a conversation stands, for its head: {key (a STATUS key), word, text, also, why, dup, more, lines, at, from, since, running, bare}, or null when it
 * has no message at all (every conversation with one stands somewhere: with no summary, no place on the needs list and no agent on it, on who wrote
 * last, HA-21). word + text is the one line to read and also a second, quieter fact; why is set when the
 * conversation is on the needs list but out of the count ("You put this off"), for the places that show no second fact (a phone's line under the title);
 * more is every summary line that text doesn't already say in full; since counts the messages after the summary; bare means there is no summary, only
 * the list's entry or what its run is doing.
 *
 * waits is the conversation's own entry on the needs list (needs.js: {where: "now"|"older"|"later"|"moot", text, src, st}) or null: waitOf for a row in a
 * list, headWait for the top of the open conversation, which has an ask the count keeps next in line as "now" too. It says "Needs you" exactly when that
 * entry is "now", in the list's words (for a run that broke: "Failed" or "Stuck", which says what to do about it), so a row, the rail's group and the
 * badge can't disagree, and the top never reads Working over an open ask. Read alone, a summary got it wrong both ways (the board on 2026-11-16: of 8 summaries
 * ending "Needs the person:", 2 were answered, put off or dropped and not in the count, and 2 counted conversations had a newer summary saying Done or
 * Waiting).
 * After that, what is true now leads: a summary is a note from when it was written, and an agent that started or failed since then is newer than it.
 */
export function threadStand(th, read, waits) {
  if (!th) return null;
  const r = S.threadStatus && S.threadStatus[th], has = !!(r && String(r.text || "").trim()), live = threadState(th, read);
  // cur: what is happening in it now. threadState puts a message that asks the person above the run under it, and the list is the one place that
  // decides what waits on the person: when the list counts that ask, rule 1 says so; when it doesn't (a system conversation, one the simple look
  // keeps off the list because the person never wrote in it, an ask that was put off or said not needed), the run under it is where the
  // conversation stands, so an agent at work there still reads Working, and one that broke Stuck or Failed.
  const cur = (live.key === "asks" && threadRun(th)) || live;
  // Neither a summary nor a place on the list: it still stands somewhere while an agent is on it, stopped answering, failed or paused at a limit
  // (HA-11: a row in the conversation list says that, so the top of the chat it opens says it too), and after that on who wrote last (case 7,
  // HA-21). An ask or a new reply the list doesn't have is not said here, for the reason above. Only a conversation with no message has no stand.
  const d = S.threads.get(th);
  if (!has && !waits && !RUN_WORD[cur.key] && !NOW_BAD.has(cur.key) && !(d && d.posts.length)) return null;
  const at = has ? (r.at || 0) * 1e3 : 0, sr = stRead(has ? r.text : ""), b = sr.state;
  // a summary opens with what the conversation is about, which its title says already: that line is a second fact only when it is the whole summary.
  // The second fact is the newest finished result the summary holds, else its last line (HA-28d: the result sat behind a click).
  const first = sr.about[0] || "", detail = sr.about.length > 1 ? stResult(sr.about) || sr.about.at(-1) : "", only = sr.about.at(-1) || "";
  const Name = n => { const l = (n && agentLabel(n)) || "the agent"; return codeName(l) ? l : capFirst(l); };
  // since: the messages after the summary. you: the person's own last message after it (the store's lastYou also counts the mail box and the other Hives,
  // which are not the person answering). back: an agent's last message after that.
  let since = 0, you = null, back = null;
  if (d && has) for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > at; i--) { const p = d.posts[i]; since++; if (!you) { if (p.from === "person") you = p; else if (!back && isAgent(p.from)) back = p; } }
  // used: the summary line that text is (a state line's words after its label count as that line)
  // dup: the second fact is one of the lines in more (or the summary's ask, re-worded), so the open summary doesn't say it twice
  const out = (key, word, text, also, used, why = "") => {
    const more = sr.lines.filter(l => l !== used); also = also && also !== text && also !== used ? also : "";
    // The app look says an agent by what it is on, never by its code (E10), and a summary is written by agents who name each other by code: its
    // words are said here through labelCodes, so the row, its hover, the top of the chat and the title's menu all get them the same way. The
    // comparisons above are on the words as written.
    // One map of the agents with no name of their own for the whole stand, filled in the order it is read: the line the row and the top show, the
    // second fact, then the rest of the summary. So "an agent" and "another agent" are the same two agents in each of those places.
    const un = new Map(), say = l => labelCodes(l, un), t = say(text || ""), a = say(also), m = more.map(say);
    return { key, word, text: t, also: a, why, dup: !!also && (more.includes(also) || /^Asked: /.test(also)), more: m, lines: sr.lines.map(say), at, from: has ? r.from : "", since, running: !!RUN_WORD[cur.key], bare: !has };
  };
  const asked = !!b && b.key === "asks";
  // trouble: the list has it because its run broke, and the run is still broken (the list and the head read the same threadState, so they agree)
  const counted = !!waits && waits.where === "now", trouble = waits && waits.st && (waits.st.key === "failed" || waits.st.key === "stuck") && live.key === waits.st.key ? live.key : "";
  const wtext = waits ? String(waits.text || "").trim() : "", wsay = String((waits && waits.say) || "").trim() || wtext, foryou = !!(waits && waits.st && waits.st.key === "foryou");
  const off = waits && !counted ? (waits.where === "older" && foryou ? OFF_FORYOU : OFF_COUNT[waits.where] || OFF_COUNT.older) : null;
  // an entry out of the count, as the second fact: its words, or (a run that broke says its own words already) why it isn't counted. A row the list
  // built from a message ("A0001 asks: ...") says who and what by itself, so it follows "Earlier: ", not a second "asked".
  const offAlso = off ? (wtext && !trouble ? `${waits.where === "older" && waits.src === "live" ? "Earlier" : off[2]}: ${wsay}` : off[1]) : "";
  // 1. the count has it as something to answer or read: the list's words lead, whatever the summary says
  if (counted && !trouble) {
    const text = wsay || (asked && b.tail) || `${Name(live.who)} waits for your answer`, same = asked && sameWords(wtext || text, b.tail);   // same: by the row's own words, since its plain sentence never repeats the bar's
    // the summary's own ask, when it words it differently, is the second fact; else its state line (a newer Done or Waiting), else what it is on.
    // HA-28m: under an ask the summary doesn't hold (a link to approve), a Waiting line gave way to nothing: the head read "Needs you · <link> ·
    // Waiting: ..." and the summary's Done line (built, reviewed) never showed (case 16 of reading 20261128-2040, 0 of 3 readers in run 1). So under
    // a Waiting line the newest finished result is the second fact when there is one; the Waiting line stays in the open summary.
    const res = sr.about.length > 1 ? stResult(sr.about) : "";
    return out("asks", "Needs you", text, asked ? (same || !b.tail ? detail : `Asked: ${b.tail}`) : b ? (b.kind === "waiting" && res ? res : b.line) : detail, same ? b.line : undefined);
  }
  // 2. an agent stopped answering
  if (cur.key === "stuck") return out("stuck", "Stuck", String(cur.label || "").replace(/^stuck:\s*/, "") || `${Name(cur.who)} stopped answering`, offAlso || (b ? b.line : detail));
  // 3. an agent is on it now: the list doesn't count a conversation an agent is working in, so an ask in the summary is the second fact
  if (RUN_WORD[cur.key]) {
    // A run that began before the summary wrote it on the way and is still going; one that began after it came back to the conversation.
    const run = (runsByThread().get(th) || []).find(a => a.name === cur.who), began = run && run.since ? run.since * 1e3 : 0;
    // Queued: the run hasn't begun, so there is no "carrying on" to say. When the agent it waits for is at work in another conversation (the box
    // above the composer says it is working), that is why it waits; else the word stands alone. "Waiting to start · about to carry on from the
    // summary · Done: …" said three states at once (a0ad9's re-check, friction-dash-review2).
    const busyElse = cur.key === "queued" && cur.who && (S.live ? S.live.agents : []).some(a => a.name === cur.who && a.thread !== th);
    // Busy elsewhere, nothing here is about to start: the usual case is a lead whose helper finished and wrote its result to it (the starter holds
    // posts for a running agent until its run ends, starter.py "posts waiting for a running agent are no extra run"). "Waiting to start" on five
    // finished helpers read as five stuck agents (the person, fusion lab 2026-12-15).
    const w = busyElse ? "Waiting on others" : cur.key === "queued" && cur.why === "memory" ? "Waiting for memory" : RUN_WORD[cur.key], again = cur.key === "queued" ? (busyElse ? `${Name(cur.who)} reads this when it finishes what it's on` : "") : !began ? "on it now" : began > at ? "on it again since the summary" : "still on it after the summary";
    // A summary that says Done, and only agents have written since: an agent's message queued for a busy one doesn't undo it (design round 12230233e752:
    // a finished redesign headed "Waiting on others"). Who reads it when is the second fact.
    if (busyElse && b && b.kind === "done" && !you) return out(b.key, b.word, b.tail || only, offAlso || again, b.line);
    // Nothing written yet: when this run began is the one fact there is (the line under it names the agent and its step). One still waiting to
    // start has no fact to add, so its word stands alone.
    if (!has) return out(cur.key, w, cur.key === "queued" ? again : began ? `this run started ${ago(began)}` : "on it now", offAlso);   // "started 56m ago" didn't say what started (review-1204 item 4)
    // HA-28j: queued under its own ask, with nothing else to say (no reply, not busy elsewhere): the ask is the text and the newest finished result
    // the second fact. "Waiting to start · Asked: …" alone hid the result the conversation had reached (cases 6 and 8 of reading 20261128-2040).
    if (asked && !you && !again && b.tail) return out(cur.key, w, `Asked: ${b.tail}`, offAlso || detail, b.line);
    if (asked) return out(cur.key, w, you ? "carrying on after your reply" : again, offAlso || (b.tail ? `Asked: ${b.tail}` : detail));
    // "Waiting: on my test run" from an agent that is running is its own note of what it is on; Done, Blocked and Told to stop are from before this run
    if (b && b.kind === "waiting") return b.tail ? out(cur.key, w, b.tail, offAlso || detail, b.line) : out(cur.key, w, only, offAlso, only);
    // A Done, Blocked or Told to stop line is from before this run: it stays in the open summary, not beside the word that says it runs now
    if (b) return out(cur.key, w, again, offAlso);
    // a summary with no state line, queued for an agent at work elsewhere: why it waits leads, the summary's first line under it (friction-dash said
    // "Waiting to start · <summary>" beside a strip saying that agent was working)
    if (busyElse) return out(cur.key, w, again, offAlso || first);
    return out(cur.key, w, first, offAlso || detail, first);
  }
  // 4. the last run ended badly: the list has it, or it happened after the summary was written, so the summary can't know
  //    (with no summary there is nothing older than it to weigh it against)
  // wrote: the starter holds a message of the person's for the paused run (one written since it stopped, or just before, that it never got to).
  // Nobody reads it until there is room again and the run carries on, and nothing else on the page said so (HA-14), so the line says the message
  // is not lost. A summary can't know of it either, so this leads whatever the summary's age. The same after a lost connection: the message
  // waits for the retry: the starter starts nothing for a name it is about to resume, so a message does not wake it sooner either.
  const wrote = heldForYou(th, cur);
  if ((cur.key === "failed" && (trouble === "failed" || !has || (cur.t || 0) > at)) || (cur.key === "limited" && (!has || (cur.t || 0) > at || wrote))) {
    // a state line written after the failure is the newer word and follows it; else why the count doesn't have it, else the summary's state
    const simple = simpleOn(), also = b && at > (cur.t || 0) ? b.line : offAlso || (b ? b.line : detail);
    // when: the run's own reset (a model's own share, days away) or the Hive's, as the strip says (carryOn, HA-15); with neither, no time to name
    const co = !cur.retry && cur.key === "limited" ? carryOn(cur.until, limitStop(), now(), cur.scoped) : null;
    const on = (co && co.at ? `it carries on by itself after ${stamp(co.at)}` : "it carries on by itself") + (wrote ? " and reads your message then" : "");
    return cur.key === "limited" ? out("limited", "Paused", simple ? `taking a break; ${on}` : cur.retry ? `stopped (${retryWords(cur.retry)}) ${ago(cur.t)}; ${on}` : `stopped at a usage limit ${ago(cur.t)}; ${on}`, also)
      : out("failed", "Failed", simple ? "ran into a problem; a message makes it try again" : `stopped with an error ${ago(cur.t)}; a message wakes it to try again`, also);
  }
  // The person stopped it after the summary was written: an older "Done: ..." line is about an earlier task, so it would read as if this one finished.
  const end = d && d.posts.at(-1);
  if (end && end.stopped && end.from === "dash" && end.t > at) return out("ended", "Stopped", `You stopped it ${ago(end.t)}`, offAlso);
  // 5. on the list but out of the count: put off, said not needed, or old enough to sit in Stuff to address
  if (off) {
    // a line that waits on the person says so in the list's word (122302574720)
    if (b && !asked && !b.onYou) return b.tail ? out(b.key, b.word, b.tail, offAlso, b.line) : out(b.key, b.word, only, offAlso, only);
    const text = wsay || (asked ? b.tail : "");
    return out("quiet", off[0], text, off[1], asked && sameWords(wtext || text, b.tail) ? b.line : undefined, off[1]);
  }
  // 6. not on the list: the summary's state line is the newest word. One that asks is no longer open: the person answered, it was dropped as obsolete,
  //    it is over a week old, or (the simple look) the list doesn't read summaries.
  if (asked || (b && b.onYou && you)) {
    if (you) {
      // what happened to the reply: an agent wrote back, or a run began after it and wrote nothing, or nothing at all
      const last = S.lastByThread[th], ran = !!(last && (last.start || 0) > you.t);
      const then = back ? `${Name(back.from)} wrote back ${ago(back.t)}` : ran ? `${Name(last.name)} picked it up and has written nothing back yet` : "not picked up yet";
      return out("quiet", "You replied", then, asked && b.tail ? `Asked: ${b.tail}` : detail);
    }
    // "earlier" only when it is: a summary written within the week asks now, whatever the reason the count doesn't have it
    const word = now() - at < ASK_FOR ? "Asked" : "Asked earlier";
    return b.tail ? out("quiet", word, b.tail, detail, b.line) : out("quiet", word, only, "", only);
  }
  if (b) return b.tail ? out(b.key, b.word, b.tail, detail, b.line) : out(b.key, b.word, only, "", only);
  if (has) return out("done", "Quiet", first, detail, first);
  // 7. nothing written about it, not on the list, no agent on it and none that broke: it stands on who wrote last and when, the one fact there is
  //    (HA-21: on the board of 2026-11-17, 15 of 55 rows of the list said nothing at all, and so did the top of the conversation each opened).
  const lp = d && d.posts.at(-1); if (!lp) return null;
  if (lp.stopped && lp.from === "dash") return out("ended", "Stopped", `You stopped it ${ago(lp.t)}`);   // E203c: the person pressed Stop, and nothing has been written since
  // a page's edit notice (dash.py, tagged page:edit) is written as the person but asks nobody, so nobody was meant to pick it up
  if ((lp.from !== "person" && !pressedAnswers(lp)) || (lp.tags || []).includes("page:edit")) {
    // E203n: a chat the person wrote in, where an agent has the last word and no agent is on it, is a finished chat: say so in plain words.
    // Not "Done": nobody said the work is done (HA-21).
    const by = lastWriter(lp.from, Name), agent = isAgent(lp.from) || codeName(lp.from) || isWarden(lp.from);
    if (agent && d.posts.some(p => p.from === "person" && !(p.tags || []).includes("page:edit"))) return out("done", "Replied", `${ago(lp.t)}, from ${agentLabel(lp.from) || "the agent"}`);
    return out("done", "Quiet", `${by} wrote last, ${ago(lp.t)}`);
  }
  // The person wrote last. Someone else signed in to this Hive is named, as their message's own head names them (message.js).
  const src = postSource(lp), me = S.app && S.app.signer, who = src && src.how === "Web" && src.name && me && src.name !== me ? src.name : "You";
  const said = `${who} wrote last, ${ago(lp.t)}`;
  // took: the run that read it. One the message itself started or woke, else one that began in this conversation after it, else the newest run of
  // an agent it names. A start is stamped by the starter and a message by whoever wrote it, so a start up to two seconds before it still counts.
  const last = S.lastByThread[th], after = s => !!s && (s.start || 0) >= lp.t - 2000, named = lp.men.map(m => S.lastSess[m]).filter(Boolean);
  const took = (S.woke[lp.id] || []).at(-1) || (after(last) ? last : null) || named.find(after) || null;
  if (took) { const n = agentLabel(took.name); return out("done", "Quiet", `${said}; ${n && n !== "you" ? n : "the agent"} picked it up and ${took.end ? "wrote" : "has written"} nothing back${took.end ? "" : " yet"}`); }
  // "Not picked up" is a claim that nothing read the message, so it is made only when that is known:
  //   - the whole log is held (S.logStart 0): with only its last day, a start further back is not here to be found;
  //   - no run was going when it was written: a message reaches a running agent between its steps, and no start says so;
  //   - it asks for an agent of this Hive, or a new one: "@hives" and names this Hive never ran start nothing here, and "stop" ends runs;
  //   - the starter has had three minutes: a start is logged seconds after the message, and the page reads the log a moment later still.
  //   (the two clocks again: a run that ended up to two seconds before the message may still have read it)
  const going = s => !!s && (s.start || 0) < lp.t && (!s.end || s.end > lp.t - 2000);
  const mine = lp.men.every(m => isAgent(m) || SPAWN_WORDS.has(m));
  if (S.logStart === 0 && now() - lp.t > 3 * MIN && mine && !isStop(lp) && !going(last) && !named.some(going)
      && !(S.sessions || []).some(s => s.thread === th && going(s)))   // any run in it, not only the newest: an older one may still be at work (only rows that reach here pay this)
    return out("nobody", "Not picked up", said);
  // it asks for a new agent and the starter still has its three minutes: the message says "Starting an agent…" (message.js delivery), so the head does not say Quiet
  if (now() - lp.t <= 3 * MIN && lp.men.some(m => SPAWN_WORDS.has(m)) && !isStop(lp)) return out("nobody", "Starting", said);
  return out("done", "Quiet", said);
}
export { DAY, HOUR };
