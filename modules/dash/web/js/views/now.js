// Now: what each agent is doing. Template: overview.
import { h, lit } from "../core/dom.js";
import { S, SYS } from "../core/store.js";
import { threadTitle, agentLabel, capFirst, labelCodes, agentOn, agentSay, agentState, isRunning, hiveStats, tierHours, agentThread, spendSince, sEnd, hasTiers, activeUse, limitStop, liveHelpersBy, liveLoose } from "../core/model.js";
import { needsKnown, needsN } from "../core/needs.js";
import { now, ago, dur, clock, money, pct, plural, firstSentence, short, HOUR, DAY, MIN, fix } from "../core/format.js";
import { hereTimes } from "../core/localtime.js";
import { TIERS, status } from "../core/status.js";
import { threadHref, agentHref, href } from "../core/router.js";
import { overview, cols } from "../templates.js";
import { pageHeader, section, tally, stats, list, share, empty, waiting, button, statusDot, statusWord, pageNav } from "../ui/kit.js";
import { agentRef, threadRef } from "../ui/refs.js";
import { table } from "../ui/table.js";
import { agentCard as cardRows, displayText } from "../core/model.js";
import { killButton } from "../actions.js";
import { railSay } from "../core/foci.js";
import { chart } from "../ui/chart.js";
import { signInWords } from "../ui/shell.js";
import { armInterrupt } from "../ui/composer.js";
import { cloudGroup, helperKids, helperChip, looseGroup, orphanGroup, ownerEnded, showHelpers, showSwitch } from "../ui/helpers.js";
import { lookA } from "../ui/looka.js";
import { hivePage, closeCard, leaveHive, leaveEmbed, embDeck, hiveTitle, retryHive } from "./hive-a.js";

const V = {};

const tag = (tone, text, title) => statusWord(tone, text, title, "pg-t");
const TONE = { working: "good", queue: "warn", stuck: "bad", quiet: "quiet" };

// "Doing now" is the agent's own summary of its work (the person, 11081450f3e1: "its self written summary", not its tool call):
// its `hive me` line, else the first line of its conversation's status bar, else what its brief asks for. The raw last step stays in the hover.
// A line from before this run sits beside "working" (a0ad9's review, 112503361aba: "working" beside "was on … · 2.5h"): the conversation's
// status bar, when it was written in this run, says what the run is on; else the old line stays, led "before this run:" (onWords).
export const nowSay = a => {
  const say = agentSay(a.name, a.thread); if (!say) return say;
  const s = S.lastSess[a.name], bar = say.before && s && a.thread && S.threadStatus && S.threadStatus[a.thread];
  const line = bar && bar.at * 1e3 >= s.start && bar.text && bar.text.split("\n").map(x => x.trim()).find(Boolean);
  return line ? { text: plainCommits(line) } : { ...say, text: plainCommits(say.text) };
};

// Commit ids read as a count (a0ad9's review: "third pass on 0b3a004, e837fd5, 1979235"): a run of 7-40 hex ids, one of them with a letter
// and a digit, is "3 commits", one is "a commit"; "commit 0b3a004" is "a commit". 12 hex is a post id, which scrub() takes out; a word, a code
// of 5 or a number alone stays.
const HEX = "(?:[0-9a-f]{7,11}|[0-9a-f]{13,40})(?![\\w-])";
// "core 6f400f5" (the board's most common lead, a0ad9 re-check 112504460309) is "a core commit", not "core a commit"; so is "dash".
const COMMITS = new RegExp(`(?<![\\w#/.-])((?:([Cc]ore|[Dd]ash)\\s+)?(?:(?:[Cc]ommits?|[Cc]ommit ids?)\\s+)?)${HEX}(?:(?:\\s*,\\s*|\\s*,?\\s+and\\s+|\\s*[+/]\\s*)${HEX})*`, "g");
export const plainCommits = s => String(s || "").replace(COMMITS, (m, lead, repo) => {
  const ids = m.slice(lead.length).match(/[0-9a-f]{7,40}/g) || [];
  if (!ids.some(x => /[a-f]/.test(x) && /\d/.test(x))) return m;
  const r = (repo || "").toLowerCase(), one = r === "core" ? "a core commit" : r === "dash" ? "a dash commit" : "a commit";   // whole, so the language tables find them
  const w = ids.length > 1 ? ids.length + (r ? " " + r : "") + " commits" : one;
  return /^[CD]/.test(lead) ? capFirst(w) : w;
});

// The "asked" line in the app look (design 1125 §7): the person's own ask in their words, an agent's as who asked, with no brief to wade through.
// A path reads as its file name ("~/projects/x/fetch.py" is "fetch.py"); a line that is only a path goes.
export const plainPaths = s => String(s || "").replace(/(\b[a-z]+:\/\/\S+)|(?<![\w:\/.])(?:~\/|\/)(?:[\w.@+-]+\/)*([\w@+-][\w.@+-]*)|(?<![\w:\/.])(?:[\w.@+-]+\/)+([\w@+-]+\.[a-z0-9]{1,6})\b/gi, (m, u, a, b) => u || a || b);   // a link stays whole
export function askedLine(task, from) {
  if (!task) return null;
  const who = from || task.from;
  if (who && who !== "person") return `${capFirst(agentLabel(who))} asked it`;   // whole, so the language tables put the name into the reader's language too
  const words = plainPaths(labelCodes(hereTimes(firstSentence(displayText(task)), task.t))).trim();
  return words && !/^[\w.@+-]+\.\w+$/.test(words) ? `You asked: ${words}` : null;
}

// The lead-in before an agent's own line: "on …" now, "before this run: …" from an earlier run (it read "was on …", beside "working"). A line that is a stop reason doesn't follow "was on"
// ("was on Done with the clean-up", ad748 1125032072ba): a Done line reads "last finished: the clean-up"; a Waiting or Blocked word goes.
export function onWords(say) {
  const t = String(say.text || "").trim(), done = /^(?:done|finished)\b\s*(?::\s*|with\s+|-\s+)?/i.exec(t);
  if (done && t.length > done[0].length) return ["last finished: ", t.slice(done[0].length)];
  const why = /^(?:waiting|blocked|needs the person|told to stop)\s*:\s*(?:on\s+)?/i.exec(t);
  return [say.before ? "before this run: " : "on ", why && t.length > why[0].length ? t.slice(why[0].length) : t];
}

// Look A: the State column holds one line, so "job in the queue 4m" reads "queued 4m" ("2 jobs…" reads "2 queued 23m"); the hover keeps the whole sentence.
const shortHead = t => lookA() ? t.replace(/^(?:(\d+) jobs|job) in the queue /, (m, n) => (n ? n + " " : "") + "queued ") : t;

// Running agents as rows, not cards: one line to scan, the same columns all the way down, however many there are.
// An agent whose conversation waits on the person says so, and sorts first.
function agentRows(run, states, t, waits, hp, update) {   // hp: helpers() below; their rows sit under their agent's, in the agent's columns
  return table({ caption: "Running agents", cls: "nowtbl now-tg", rows: run, key: a => a.name, sub: a => (hp.show ? helperKids(a.name, hp.by.get(a.name), { update }) : null),
    rowAttrs: a => { const st = states.get(a.name); return { "data-tone": status(st.key).tone, "data-attn": st.key === "stuck" ? "" : null, "data-state": waits.has(a.thread) ? "asks" : st.key }; },
    columns: [
      { label: "Agent", lead: true, cls: "nt-a", width: "minmax(8rem,16rem)", render: a => [agentRef(a.name), hp.show ? null : helperChip((hp.by.get(a.name) || []).length)] },
      { label: "Conversation", cls: "nt-th", width: "minmax(6rem,15rem)", render: a => threadRef(a.thread) },
      { label: "State", cls: "nt-st", width: lookA() ? "max-content" : "minmax(5rem,6.5rem)", render: a => { const st = states.get(a.name), head = shortHead(st.text.split(", ")[0]); return h("span", { title: [head !== st.text ? st.text : null, status(st.key).hint].filter(Boolean).join("\n") || null }, waits.has(a.thread) ? tag("info", "waits on you") : tag(TONE[st.key], head)); } },   // the narrow column says the first part ("2 jobs running"); the rest is in the hover, where seven wrapped lines were (R-1111a-e)
      { label: "Model", cls: "nt-md meta now-model", render: a => (cardRows(a.name)[0] || {}).short || "–" },   // kept quiet, but kept: the person asked for the model here (11062230cb09); design 1125 §7 tags it now-model
      { label: "Doing now", cls: "nt-do", clip: true, render: a => {   // the spare width goes here, where the words are, not to the gap after State (1110h)
        const task = S.byId[a.post], say = nowSay(a);   // what it says it is on, in its own words; the command it happens to be running is only in the hover (the person, 11081450f3e1)
        const asked = askedLine(task, a.from);
        return h("div", { title: [say && say.own ? `Its own words, said ${ago(say.at)}${say.before ? ", before this run" : ""}` : null, a.doing ? "Last step: " + a.doing : null].filter(Boolean).join("\n") || null },
          say ? h("div", { class: "nt-now" + (say.own ? " nt-on" : "") }, ...(([lead, text]) => [say.own ? h("span", { class: "meta" }, lead) : null, railSay(labelCodes(text), 200)])(onWords(say)), say.own ? h("span", { class: "meta" }, " · " + ago(say.at).replace(/ ago$/, "")) : null) : null,
          asked ? h("div", { class: say ? "nt-ask meta" : "nt-now", title: task.text }, asked) : say || lookA() ? null : h("span", { class: "muted" }, "–"));   // look A: an empty cell, not a dash
      } },
      { label: "Up", num: true, cls: "meta", render: a => dur(t - a.since * 1e3) },
      { label: h("span", { class: "vh" }, "Actions"), cls: "nt-x", render: a => [waits.has(a.thread) ? button("Answer", null, { size: "s", kind: "primary", href: threadHref(a.thread), cls: "now-answer" }) : null, a.alive ? h("span", { class: "now-stop" }, killButton(a.name)) : null] },
    ] });
}

/** Developer Now: what needs the owner first. Stuck or dead agents, logins at their limit, queue waits over an hour, posts waiting. One row each. */
function needsYou(run, states, waiting, L) {
  const rows = [];
  for (const a of run) if (states.get(a.name).key === "stuck") rows.push({ sev: 0, tone: "bad", head: a.name, text: states.get(a.name).text, href: agentHref(a.name), act: "Open" });
  for (const l of (S.usage && S.usage.logins) || []) if (l.paused) rows.push({ sev: 1, tone: "warn", head: (l.name || "A login") + " is paused", text: "new agents won't start on it", href: lookA() ? href("now", "usage") : href("usage"), act: "Open Usage" });
  const lim = limitStop();   // one answer for every usage-limit message (core/model.js)
  if (lim && lim.until) rows.push({ sev: 1, tone: "warn", head: "Starts held for the usage limit", text: "until " + clock(lim.until), href: lookA() ? href("now", "usage") : href("usage"), act: "Open Usage" });
  for (const a of run) { const j = a.jobs || {}; if (j.queued && !j.running && j.waited > 3600) rows.push({ sev: 2, tone: "warn", head: a.name, text: `waiting ${dur(j.waited * 1e3)} for a job slot`, href: agentHref(a.name), act: "Open" }); }
  if (waiting.length) rows.push({ sev: 3, tone: "quiet", head: plural(waiting.length, "post") + " waiting", text: "for an agent to start: " + waiting.slice(0, 4).map(p => p.name).join(", ") + (waiting.length > 4 ? "…" : ""), href: href("comms"), act: "Chat" });
  rows.sort((a, b) => a.sev - b.sev);
  if (!rows.length) return null;
  return section({ title: "Needs attention", key: "needs", note: "machine trouble only you can clear; what agents ask you is on the home" }, h("ul", { class: "nd-list" }, rows.map((r, i) => h("li", { "data-tone": r.tone, "data-key": r.head + i },
    statusDot(r.tone === "bad" ? "stuck" : "limited"), h("b", null, r.head), h("span", { class: "meta", title: r.text }, r.text), h("a", { href: r.href, class: "nd-act" }, r.act)))));
}

/** Developer Now, the two tables: running (newest first) and waiting for the job queue (longest first). */
const MORE = { work: false, queue: false };
function devTables(run, states, t, ctx, hp) {
  const own = a => { const on = agentOn(a.name); return on && on.said ? on : null; };
  const doing = a => { const task = S.byId[a.post], say = nowSay(a); return say ? lit(railSay(say.text, 200)) : task ? "Asked by " + hereTimes(firstSentence(displayText(task)), task.t) : "–"; };
  const title = a => { const task = S.byId[a.post], me = own(a); return [me ? `On: ${me.text} (said ${ago(me.at)})` : null, a.doing ? "Last step: " + a.doing : null, task ? "Asked by " + (a.from || "") + ": " + hereTimes(firstSentence(displayText(task)), task.t) : null].filter(Boolean).join("\n") || null; };
  const wl = (a, b) => ((b.jobs || {}).waited || 0) - ((a.jobs || {}).waited || 0);
  const working = run.filter(a => states.get(a.name).key !== "queue").sort((a, b) => (a.since || 0) - (b.since || 0) || String(a.name).localeCompare(String(b.name)));
  const queued = run.filter(a => states.get(a.name).key === "queue").sort((a, b) => wl(a, b) || String(a.name).localeCompare(String(b.name)));
  const w = table({ caption: "Working", cls: "nowtbl", rows: MORE.work ? working : working.slice(0, 7), key: a => a.name,
    sub: a => (hp.show ? helperKids(a.name, hp.by.get(a.name), { dev: true, update: ctx.update }) : null), columns: [
    { label: "Agent", lead: true, cls: "nt-a", render: a => [agentRef(a.name), hp.show ? null : helperChip((hp.by.get(a.name) || []).length)] }, { label: "Thread", cls: "nt-th", render: a => threadRef(a.thread) },
    { label: "Doing now", cls: "nt-do clip", render: a => h("div", { class: "nt-now", title: title(a) }, doing(a)) },
    { label: "Up", num: true, cls: "meta", render: a => dur(t - a.since * 1e3) },
    { label: h("span", { class: "vh" }, "Actions"), cls: "nt-x", render: a => [a.alive && a.thread ? button("Interrupt", () => armInterrupt(a.thread, a.name), { size: "s", kind: "quiet", icon: "pause", title: "Open its conversation ready to interrupt it" }) : null, a.alive ? killButton(a.name) : null] }] });
  const band = a => { const m = ((a.jobs || {}).waited || 0) / 60; return m > 60 ? "long" : m >= 20 ? "mid" : "short"; };
  const bands = ["long", "mid", "short"].map(k => ({ k, n: queued.filter(a => band(a) === k).length })), BAND = { long: "over 1 h, also in Needs attention", mid: "20 to 60 min", short: "under 20 min" };
  const bar = h("div", { class: "nd-queue-bar", role: "img", "aria-label": bands.map(x => `${x.n} ${BAND[x.k]}`).join(", ") }, bands.filter(x => x.n).map(x => h("i", { "data-band": x.k, style: `flex:${x.n}`, title: `${x.n}: ${BAND[x.k]}` })));
  const legend = h("div", { class: "meta nd-queue-key" }, bands.map(x => h("span", { "data-band": x.k }, h("i", { "data-band": x.k }), `${x.n} ${BAND[x.k]}`)));
  const q = table({ caption: "In the job queue", cls: "nowtbl", rows: MORE.queue ? queued : queued.slice(0, 3), key: a => a.name, columns: [
    { label: "Agent", lead: true, cls: "nt-a", render: a => agentRef(a.name) }, { label: "Thread", cls: "nt-th", render: a => threadRef(a.thread) },
    { label: "Jobs", cls: "meta", render: a => String((a.jobs || {}).queued || 0) },
    { label: "Waited", num: true, render: a => h("span", { class: (a.jobs || {}).waited > 3600 ? "nt-long" : "meta" }, dur(((a.jobs || {}).waited || 0) * 1e3)) }] });
  return cols(
    section({ title: "Working", note: `${working.length}: agents running right now, longest first`, info: "Agents that are in the middle of a turn." }, working.length ? [w, working.length > 7 && !MORE.work ? h("div", { class: "lr-more" }, button(`Show ${working.length - 7} more`, () => { MORE.work = true; ctx.update(); }, { kind: "quiet", size: "s" })) : null] : empty("None."),
      hp.show ? orphanGroup(hp.orphans, { dev: true, update: ctx.update }) : null, hp.show ? cloudGroup(hp.clouds, { dev: true, update: ctx.update }) : null, hp.show ? looseGroup(hp.loose, { dev: true, update: ctx.update }) : null),
    section({ title: "In the job queue", note: `${queued.length}: heavy jobs waiting their turn` }, queued.length ? [bar, legend, q, queued.length > 3 && !MORE.queue ? h("div", { class: "lr-more" }, button(`Show all ${queued.length}`, () => { MORE.queue = true; ctx.update(); }, { kind: "quiet", size: "s" })) : null] : empty("None.")));
}

/** Addressed to the person, no reply yet, last 3 days: one row per thread. For the TV tile; the page itself leaves this to Chat. */
export function forYouRows(t = now()) {
  const lastYou = {}; for (const p of S.posts) if (p.from === "person" || p.from === "box") lastYou[p.th] = p.t;
  const fy = {}; for (const p of S.posts) if (p.t > t - 3 * DAY && p.men.includes("person") && p.t > (lastYou[p.th] || 0)) fy[p.th] = p;
  return Object.values(fy).sort((a, b) => b.t - a.t).map(p => ({ key: p.th, href: threadHref(p.th), title: threadTitle(p.th), sub: p.from, meta: ago(p.t), t: p.t, text: firstSentence(p.text) }));
}

/** Agents working together, last 24 hours: the figures for stats(). */
export function hiveFigures(t = now()) {
  const hs = hiveStats(t - DAY, t);
  return [
    { label: "Agents talking to agents", value: pct(hs.a2a, hs.total), note: `${hs.a2a} of ${hs.total} posts mention another agent` },
    { label: "Time to answer a mention", value: hs.lat == null ? "–" : dur(hs.lat), note: `median; ${pct(hs.answered, hs.asked)} of ${hs.asked} mentions answered within 6h` },
    { label: "New agents started by agents", value: pct(hs.byAgents, hs.fresh), note: `${hs.byAgents} by agents, ${hs.byYou} by ${S.app.app ? "you" : "you or the box"}, ${hs.bySys} by ${S.app.app ? "the Hive itself" : "the keeper or starter"}` },
    { label: S.app.app ? "Conversations with 2+ agents" : "Threads with 2+ agents", value: `${hs.multi} of ${hs.threads}`, note: (S.app.app ? "conversations" : "threads") + " where more than one agent posted" },
    { label: S.app.app ? "Talks with most agents" : "Best connected", value: hs.hub ? agentLabel(hs.hub) : "–", note: hs.hub ? `talked with ${hs.hubN} other agents` + (agentThread(hs.hub) && !S.app.app ? `, on ${agentThread(hs.hub)}` : "") : "no agent-to-agent mentions" },
    { label: "Session ends", value: hs.failed ? `${hs.failed} errored` : `${hs.clean} finished`, tone: hs.failed ? "bad" : null, note: `${hs.clean} finished, ${hs.stopped} stopped by a signal, ${hs.failed} errored; ${hs.limited} usage-limit stops` },
  ];
}

/** Agents running at once and posts per hour. 15-minute buckets, aligned so they hold still between polls. */
export function activityCharts(t = now()) {
  const span = Math.max(6, Math.min(48, Math.ceil((t - (S.posts[0] ? S.posts[0].t : t)) / HOUR))), q = HOUR / 4;
  const start = Math.floor((t - span * HOUR) / q) * q, N = span * 4;
  const conc = new Array(N).fill(0), bars = new Array(span).fill(0), hStart = Math.floor((t - span * HOUR) / HOUR) * HOUR;
  for (const s of S.sessions) { const b = sEnd(s); if (b < start) continue; const i0 = Math.max(0, Math.floor((s.start - start) / q)), i1 = Math.min(N - 1, Math.floor((b - start) / q)); for (let i = i0; i <= i1; i++) conc[i]++; }
  for (const p of S.posts) if (p.t >= hStart && !SYS.has(p.from)) bars[Math.min(span - 1, Math.floor((p.t - hStart) / HOUR))]++;
  return [
    chart({ title: "Agents running at once", note: `last ${span} hours`, series: [conc], kind: "step", start, step: q, fmt: v => `${v} running` }),
    chart({ title: "Board posts per hour", note: `last ${span} hours`, series: [bars], kind: "bar", start: hStart, step: HOUR, fmt: v => plural(v, "post") }),
  ];
}

const APP_TIER = { tier1: "Top priority", tier2: "Next", held: "Kept going", other: "Everything else" };   // the app look says it in plain words
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const nWord = n => WORDS[n] || String(n);

/** The running helpers as Now draws them: by owner, the owners Now has a row for, the rest (owner ended), and the sentence under the title.
 *  A helper never adds to the agent count: "5 agents" stays the board's agents, and the helpers get their own figure (the person, 11192003afac). */
function helpers(run) {
  const by = liveHelpersBy(), names = new Set(run.map(a => a.name)), up = run.filter(a => a.alive).length;
  const nested = [...by].filter(([n]) => names.has(n)), ended = [...by].filter(([n]) => !names.has(n)).map(([owner, rows]) => ({ owner, rows })), none = liveLoose();
  const inCloud = r => r.kind === "cloud", only = (gs, f) => gs.map(g => ({ ...g, rows: g.rows.filter(f) })).filter(g => g.rows.length);
  const orphans = only(ended, r => !inCloud(r)), loose = only(none, r => !inCloud(r)), clouds = [...only(ended, inCloud), ...only(none, inCloud)];   // a cloud session goes on without an owner, so it is neither finishing for one nor a process of ours
  const n = nested.reduce((a, [, r]) => a + r.length, 0), o = orphans.reduce((a, g) => a + g.rows.length, 0), k = nested.length;
  const fig = x => h("b", null, plural(x, "helper"));
  const whom = k === 1 && up <= 1 ? "for it" : k >= up && k > 1 ? "for all of them" : `for ${nWord(k).toLowerCase()} of them`;
  const end = orphans.length === 1 ? ownerEnded(orphans[0].owner) : null;
  const gone = o ? (orphans.length === 1 ? `${o === 1 ? "is" : "are"} finishing for ${agentLabel(orphans[0].owner)}, which has ended${end ? " (" + ago(end) + ")" : ""}` : `${o === 1 ? "is" : "are"} finishing for agents that have ended`) : null;
  const d = !n && !o && !up ? dayRuns(now()) : null, dh = d && d.hd ? d.hd.done + d.hd.stopped + (d.hd.ended || 0) : 0;
  const c = clouds.reduce((a, g) => a + g.rows.length, 0), away = c ? [fig(c), ` ${c === 1 ? "is" : "are"} running in Claude's cloud.`] : null;
  const sub = !n && !o ? (dh && !c ? `${plural(d.done, "agent")} and ${plural(dh, "helper")} finished in the last 24 hours.` : null) : n ? [fig(n), ` ${n === 1 ? "is" : "are"} working ${whom}`, o ? [", and ", h("b", null, String(o)), " " + gone] : null, "."] : [fig(o), " " + gone + "."];
  const l = loose.reduce((a, g) => a + g.rows.length, 0);   // agentic processes no board agent started: their own clause, never in the helper figure
  const also = l ? [h("b", null, plural(l, "process", "processes")), ` not started by an agent ${l === 1 ? "is" : "are"} also running.`] : null;
  const says = [sub, away, also].filter(Boolean).flatMap((x, i) => (i ? [" ", x] : [x]));
  return { by, orphans, clouds, loose, n, o, c, l, sub: says.length ? says : null, idle: !!dh && !c, show: showHelpers() };   // idle: nothing runs, but helpers ran today (the title says "Nothing is running.")
}

/** Today, for the consumer look: sessions finished, hours of agent work, and what's left of the week (links to Usage). */
function dayRuns(t) {   // the last 24 hours of agents' runs: time worked and runs that ended cleanly; hd: the same for helpers (dash.py subagents_day)
  let ms = 0, done = 0;
  for (const s of S.sessions) { const a = Math.max(s.start, t - DAY), b = Math.min(sEnd(s), t); if (b > a) ms += b - a; if (s.end && s.end >= t - DAY && s.end <= t && s.exit === 0) done++; }
  return { ms, done, hd: (S.helpersLive && S.helpersLive.day) || null };
}
function todayCard(t) {
  const { ms: ams, done: adone, hd } = dayRuns(t), hn = hd ? hd.done : 0, hms = hd ? hd.ms : 0, ms = ams + hms, done = adone + hn;   // the label is neutral, so the total leads and the helpers' share follows (designs/subagents-ui NOTES rule 2)
  const split = x => h("span", { class: "sa-split" }, x);
  const act = S.usage ? activeUse(S.usage, t) : null;
  const read = act && act.parts.length, left = read ? Math.max(0, 100 - Math.round(act.pct)) + "%" : "–";   // an account with no reading yet is not 100% left
  return section({ title: "Today", note: "last 24 hours" }, h("div", { class: "card now-today" }, stats([
    { label: "Finished", value: String(done), note: hn ? [plural(adone, "agent"), " ", split(["and ", h("b", null, String(hn)), hn === 1 ? " helper" : " helpers"]), " ended cleanly"] : plural(done, "run") + " ended cleanly" },
    { label: "Hours of work", value: fix((ms / HOUR), 1) + "h", note: hms ? ["agent time, all agents", h("br"), split([h("b", null, fix(hms / HOUR, 1) + "h"), " of it helpers"])] : "agent time, all agents" },
    { label: "Week left", value: read ? h("a", { href: lookA() ? href("now", "usage") : href("usage") }, left) : left, note: read ? (hd && (hn || hms) ? "of your weekly use, helpers included" : "of your weekly use") : "not read yet" },
  ])));
}

// The app in look A has its own Hive page (views/hive-a.js); the classic look and the developer route keep this one.
const newHive = () => lookA() && !!(S.app && S.app.app);

export default {
  id: "now", label: () => (newHive() ? "Hive" : S.app.app ? "Agents" : "Now"), about: "what each agent is doing", tab: true,
  escape() { if (!document.querySelector("dialog[open]")) closeCard(); },   // Escape on the Stop window shuts that window only
  leave() { leaveHive(); },
  back(ctx) { if (newHive()) retryHive(ctx); },
  get deck() { return newHive() ? embDeck() : undefined; },   // the Agents tab's Lineage and Timeline keep their deck controls
  title(arg) { return newHive() ? hiveTitle(arg) : null; },
  render(ctx) {
    if (newHive()) return hivePage(ctx);
    leaveEmbed();
    const L = S.live, t = now();
    if (!L) return h("div", { class: "page" }, pageNav(), waiting(S.failed, "Reading the board…", "the board"));

    // Working agents keep a fixed order (longest up first), so a new turn doesn't move a card. The rest follow, least quiet first; gone processes last.
    const isWorking = a => a.alive && t - (a.last || 0) * 1e3 < 3 * MIN, group = a => (isWorking(a) ? 0 : a.alive ? 1 : 2);
    const waits = S.app.app ? new Set(forYouRows(t).map(r => r.key)) : new Set();
    const run = [...L.agents].sort((a, b) => (waits.has(b.thread) - waits.has(a.thread)) || group(a) - group(b) || (group(a) ? (b.last || 0) - (a.last || 0) : (a.since || 0) - (b.since || 0)) || String(a.name).localeCompare(String(b.name)));
    const states = new Map(run.map(a => [a.name, agentState(a)]));
    const count = k => run.filter(a => states.get(a.name).key === k).length;
    const active = run.filter(isWorking).length, threads = new Set(run.map(a => a.thread)).size;
    const queuedPosts = L.pending.filter(p => !isRunning(p.name));
    const lastHour = S.posts.filter(p => p.t > t - HOUR && !SYS.has(p.from)).length;

    if (S.app.app) {
      const stuckN = count("stuck"), sign = signInWords(), stopped = !!limitStop();
      // A kicker only when it names something real (the Nov 8 handoff §6, R54): a count of what waits on the person, the same count as Chat's badge.
      const need = needsKnown() ? needsN() : 0;
      const state = stopped || sign ? { tone: "bad", text: "Stopped" } : need ? { tone: "info", text: `${need} ${need === 1 ? "waits" : "wait"} on you` } : stuckN ? { tone: "info", text: `${stuckN} stuck` } : null;
      const hp = helpers(run);
      const up = run.filter(a => a.alive), upThreads = new Set(up.map(a => a.thread)).size;   // a gone process isn't working: the same count as the top bar's
      const one = upThreads === 1 ? threadTitle(up[0].thread) : `${nWord(upThreads).toLowerCase()} conversations`;
      const title = up.length ? `${nWord(up.length)} ${up.length === 1 ? "agent is" : "agents are"} working on ${one}.` : hp.idle ? "Nothing is running." : "No agents are working right now.";
      const lead = sign ? sign : stopped ? `New agents wait for the usage limit${limitStop().own ? " (your own messages still start one)" : ""}${limitStop().until ? " until " + clock(limitStop().until) : ""}.`
        : stuckN ? `${nWord(stuckN)} ${stuckN === 1 ? "agent has" : "agents have"} stopped moving.` : null;
      const header = pageHeader({ state, title, lead, subnav: pageNav(), sub: hp.sub, actions: hp.n || hp.o || hp.c || hp.l ? showSwitch(ctx.update) : null });
      const main = [run.length ? section({}, agentRows(run, states, t, waits, hp, ctx.update)) : null, hp.show ? orphanGroup(hp.orphans, { update: ctx.update }) : null, hp.show ? cloudGroup(hp.clouds, { update: ctx.update }) : null, hp.show ? looseGroup(hp.loose, { update: ctx.update }) : null];   // the header already says nobody is working: no "None." box under it
      const hrs = tierHours(t - DAY, t), tot = Object.values(hrs).reduce((a, b) => a + b, 0) || 1;
      const more = h("details", { class: "now-more", open: V.more || null, ontoggle: (e, n) => { if (e.target === n) V.more = n.open; } }, h("summary", null, "Hive activity, last 24 hours"),
        h("p", { class: "meta" }, [`${plural(lastHour, "post")} in the last hour`, queuedPosts.length ? `${queuedPosts.length} waiting to start` : null, S.usage ? `${money(spendSince(t - DAY))} of work in 24h, at list prices` : null].filter(Boolean).join(" · ")),
        section({ title: "Agents working together", note: "last 24 hours" }, stats(hiveFigures(t))),
        cols(...activityCharts(t)),   // "Agents at work" would draw the same line as "running at once": one chart, not two
        hasTiers() ? section({ title: "Where the agent hours went", note: "against your priority list, last 24 hours" },
          share(TIERS.map(x => ({ key: x.key, label: S.app.app ? APP_TIER[x.key] || x.label : x.label, tone: x.tone, value: hrs[x.key], text: `${fix((hrs[x.key] / HOUR), 1)}h (${Math.round((100 * hrs[x.key]) / tot)}%)` })))) : null);
      return overview({ header, main: main.filter(Boolean), after: [todayCard(t), more] });
    }

    const metaBits = [
      L.jobs && (!S.app.app || L.jobs.running || L.jobs.queued) ? `Machine: ${L.jobs.running} jobs running, ${L.jobs.queued} queued` : null,
      queuedPosts.length ? `${queuedPosts.length} waiting to start` : null,
      limitStop() && limitStop().until ? `starts held for the usage limit until ${clock(limitStop().until)}` : null];
    const hp = helpers(run);
    const header = pageHeader({ subnav: pageNav(), sub: hp.sub, actions: hp.n || hp.o || hp.c || hp.l ? showSwitch(ctx.update) : null,
      title: run.length ? `${plural(run.length, "agent")} on ${plural(threads, S.app.app ? "conversation" : "thread")}` : S.app.app ? "No agents are working right now" : "Nobody is running right now",
      after: run.length ? h("div", { class: "nd-head" }, h("span", { class: "meta" }, [
        `${active} active`, count("working") - active > 0 || !S.app.app ? `${count("working") - active} on a job` : null,
        !S.app.app || count("queue") ? `${count("queue")} queued` : null, `${count("stuck")} stuck`].filter(Boolean).join(" · ")),
        h("span", { class: "meta nd-head-r" }, [...metaBits, `${plural(lastHour, "post")} in the last hour`, S.usage ? `${money(spendSince(t - DAY))} in 24h` : null].filter(Boolean).join(" · "))) : null,
      meta: run.length ? null : metaBits,   // R-1110c-b: with agents running they ride the one line above
    });

    const hive = section({ title: "Agents working together", note: "last 24 hours" }, stats(hiveFigures(t).map(f => ({ ...f, title: f.note, note: null }))));
    const charts = cols(...activityCharts(t));

    const hrs = tierHours(t - DAY, t), tot = Object.values(hrs).reduce((a, b) => a + b, 0) || 1;
    const tiers = section({ title: "Where the agent hours went", note: "against your priority list, last 24 hours" },
      share(TIERS.map(x => ({ key: x.key, label: S.app.app ? APP_TIER[x.key] || x.label : x.label, tone: x.tone, value: hrs[x.key], text: `${fix((hrs[x.key] / HOUR), 1)}h (${Math.round((100 * hrs[x.key]) / tot)}%)` }))));

    return overview({ header, main: [needsYou(run, states, queuedPosts, L), run.length || hp.o ? devTables(run, states, t, ctx, hp) : null].filter(Boolean), after: [hive, charts, hasTiers() ? tiers : null] });
  },
};
