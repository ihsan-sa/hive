// What the agents of a chat were told before they started, what they then decided without asking, and where a check stopped them (the person, 12-21: "i have no
// insight or view into how many rules are actually being fed to the models etc, vs where just their judgement comes in"). core/told.py does the counting.
// The counts come with the chat's side panel (chatside.js); the lines themselves are fetched when a fold is opened. The facts about the person are counted, never listed.
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { go } from "../core/router.js";
import { mdPlain } from "../core/format.js";
import { agentLabel } from "../core/model.js";
import { prefill } from "../ui/composer.js";
import { button } from "../ui/kit.js";

const AGAIN = 6e4, HELD = new Map(), LINES = new Map(), OPEN = new Set();
const KINDS = [["limit", "hard limit", "hard limits"], ["rule", "rule on how to act", "rules on how to act"], ["how", "line on how things work here", "lines on how things work here"], ["", "line not sorted yet", "lines not sorted yet"]];
const FROM = { page: "From the page every agent starts with", memory: "From the agents' memory list", wake: "From the message that started it" };
const PLACE = { page: "the page every agent starts with", memory: "the agents' memory list", wake: "the message that starts an agent" };
const BY = { "cc-cite-hook": "The check on posts", "cc-prewait-hook": "The check on waiting", "cc-github-deny-hook": "The GitHub block list", "cc-listen-hook": "The check for new messages", end: "The check at the end of a turn" };

// The check at the end of a turn writes to the agent, in the Hive's own words ("This conversation is in no focus"). The panel says what was missing instead.
const MISSING = [[/is in no focus/, "The chat wasn't in a project yet."], [/is in the focus/, "The project's summary was out of date."], [/open asks/, "Something you asked for was still open."], [/wait on the person/, "Something here was still waiting for you."],
  [/without posting|only say what you will do/, "It hadn't answered yet."], [/background shell/, "A command of its own was still running."], [/first words as a title/, "The chat had no proper title yet."], [/status bar|last line/i, "It hadn't said where the work stands."]];
const stopText = x => { const m = x.by === "end" && MISSING.find(([re]) => re.test(x.text)); return m ? h("span", null, m[1]) : h("span", { "data-content": "" }, mdPlain(x.text)); };

const some = (n, one, many) => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
const nOf = (a, k) => ((a.told || {})[k] || {}).n || 0;
const late = (x, y) => (Date.parse(y.at) || 0) - (Date.parse(x.at) || 0);

/** The counts for a chat: asked for when it is first drawn and again when it has a new message, once a minute at most.
 *  A read that fails leaves what was there, says so (`failed`) and is tried again after a minute, for as long as the panel shows this chat. */
function counts(th, redraw) {
  const n = ((S.threads.get(th) || {}).posts || []).length, was = HELD.get(th);
  if (was && (was.busy || Date.now() - was.at < AGAIN || (was.data && was.n === n))) return was;
  const now = { data: was ? was.data : null, failed: !!(was && was.failed), n, at: Date.now(), busy: true }; HELD.set(th, now);
  // When the server's own read fails it hands out its last copy, marked `failed`, with the time that copy was read (`at`, 0 when it has none). n = -1: what came isn't new, so a later draw asks again.
  const got = d => { now.failed = !d || !!d.failed; if (!now.failed || (d && d.at)) now.data = d; if (now.failed || d.old) now.n = -1; };
  const not = e => { if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) { now.data = null; now.failed = false; } else { now.failed = true; now.n = -1; } };   // refused (the open dash answers 404): this page has nothing to show
  // Only a failed read sets a timer. `old` must not: the server calls every copy over a minute old that, so each open chat would be read once a minute for good.
  const again = () => { if (document.hidden) document.addEventListener("visibilitychange", again, { once: true }); else { now.at = 0; redraw(); } };
  jget("/api/told?thread=" + encodeURIComponent(th)).then(got).catch(not).then(() => { now.busy = false; if (now.failed) setTimeout(again, AGAIN); if (now.data || now.failed || was) redraw(); });
  return now;
}
/** The lines one agent was given. */
function linesOf(th, name, redraw) {
  const k = th + "|" + name; let l = LINES.get(k); if (l) return l;
  LINES.set(k, l = { rows: null, failed: false });
  jget("/api/told?thread=" + encodeURIComponent(th) + "&rows=" + encodeURIComponent(name)).then(d => { l.rows = (d && d.rows) || []; }, () => { l.failed = true; }).then(redraw);
  return l;
}

/** The body of the "How the agent worked" section, or null while there is nothing to say. time, jump: chatside.js's; redraw draws the panel again. */
export function toldList(th, { time, jump, redraw }) {
  const c = can("config") ? counts(th, redraw) : null, d = (c && c.data) || {}, as = d.agents || []; if (!c || (!as.length && !c.failed)) return null;
  if (!as.length) return h("div", { class: "cs-told" }, h("p", { class: "cs-from", "data-key": "failed" }, h("span", null, "Couldn't load these."), " ", button("Try again", () => { c.at = 0; redraw(); }, { kind: "quiet", size: "s", busy: c.busy })));
  // A fold is remembered here: the panel is drawn again with every new message. The click is remembered at once, the toggle event comes a task later (kit.js section).
  const fold = (key, sum, body) => { const k = th + "|" + key, on = OPEN.has(k);
    return h("details", { class: "cs-fold", "data-key": "f:" + key, open: on ? "" : null, ontoggle: (e, n) => { if (e.target !== n) return; if (n.open) OPEN.add(k); else OPEN.delete(k); if (n.open && n.childElementCount < 2) redraw(); } },
      h("summary", { onclick: (e, n) => { if (n.parentNode.open) OPEN.delete(k); else OPEN.add(k); } }, sum), on ? h("div", { class: "cs-in-fold" }, body()) : null); };
  const topic = (t, says) => [h("b", null, t), " ", h("span", { class: "cs-n" }, says)];
  const gave = (r, l) => some(r, "rule", "rules") + ", " + some(l, "hard limit", "hard limits");

  const lines = (a, k) => {
    const l = linesOf(th, a.name, redraw);
    if (l.failed) return h("p", { class: "cs-from" }, h("span", null, "Couldn't load these."), " ", button("Try again", () => { LINES.delete(th + "|" + a.name); redraw(); }, { kind: "quiet", size: "s" }));
    if (!l.rows) return h("p", { class: "cs-from" }, "Loading…");
    return Object.keys(FROM).map(src => {
      const rs = l.rows.filter(r => r.k === k && r.src === src); if (!rs.length) return null;
      return [h("h4", { class: "cs-from", "data-key": "h:" + src }, FROM[src]), h("ul", { class: "cs-rules", "data-key": "u:" + src }, rs.map((r, i) => h("li", { "data-key": src + i }, h("span", { "data-content": "" }, mdPlain(r.t)),
        k === "limit" ? null : [" ", button("Change this", () => { go("comms", "~new"); prefill(null, `Change this rule agents are given, so it leaves more to their judgement: “${mdPlain(r.t)}” (it's in ${PLACE[src]})`); },
          { kind: "quiet", size: "s", cls: "cs-ch", title: "Start a chat about changing this. Nothing is sent until you press Send." })])))];
    });
  };
  const given = a => [h("p", { class: "cs-from", "data-key": "all" }, some(a.told.words || 0, "word", "words") + " in all" + (nOf(a, "you") ? ", with " + some(nOf(a, "you"), "fact", "facts") + " about you" : "")),
    ...KINDS.filter(([k]) => nOf(a, k)).map(([k, one, many]) => fold(a.name + ":" + (k || "other"), h("span", null, some(nOf(a, k), one, many)), () => lines(a, k)))];

  const many = as.length > 1, top = k => Math.max(...as.map(a => nOf(a, k))), out = [], inner = [];
  if (top("rule") || top("limit")) inner.push(fold("told", topic("Told at the start", (many ? "up to " : "") + gave(top("rule"), top("limit"))), () => many
    ? [...as.map(a => fold("a:" + a.name, [h("span", null, agentLabel(a.name)), " ", h("span", { class: "cs-n" }, gave(nOf(a, "rule"), nOf(a, "limit")))], () => given(a))),
      d.more ? h("p", { class: "cs-from", "data-key": "more" }, "And " + some(d.more, "earlier agent", "earlier agents")) : null]
    : given(as[0])));
  const own = as.flatMap(a => a.decided || []).sort(late), held = as.flatMap(a => a.stopped || []).sort(late);
  if (own.length) out.push(fold("own", topic("Decided without asking", some(own.length, "thing", "things")), () => h("ul", { class: "cs-list" }, own.map((x, i) => h("li", { "data-key": "d:" + x.post + i },
    S.byId[x.post] ? h("button", { type: "button", class: "cs-t cs-go", title: "Show this message in the conversation", "data-content": "", onclick: () => jump(x.post) }, mdPlain(x.text)) : h("span", { class: "cs-t", "data-content": "" }, mdPlain(x.text)),
    " ", time(Date.parse(x.at)))))));
  if (held.length) inner.push(fold("stopped", topic("Stopped by a check", some(held.length, "time", "times")), () => h("ul", { class: "cs-list" }, held.map((x, i) => h("li", { "data-key": "s:" + x.at + i },
    h("span", { class: "cs-t" }, h("b", null, BY[x.by] || "A check"), " ", stopText(x)), " ", time(Date.parse(x.at)))))));
  // The rules and the checks are one closed row: beside a dinner recipe, "33 rules, 3 hard limits" told a newcomer nothing (E487).
  if (inner.length) out.push(fold("guide", h("b", null, "Rules and checks"), () => inner));
  // The newest read failed: what is above still shows, with when it was read. No button: the server waits 30 s after a failed read, so a press would change nothing.
  if (out.length && c.failed) out.push(h("p", { class: "cs-from", "data-key": "failed" }, h("span", null, "Couldn't refresh, so this shows what it read last. It keeps trying."), d.at ? [" ", h("span", null, "Last checked"), " ", time(d.at * 1000)] : null));
  return out.length ? h("div", { class: "cs-told" }, out) : null;
}
