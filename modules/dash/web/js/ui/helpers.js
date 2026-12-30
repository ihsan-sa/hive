// Helpers (subagents): what an agent starts inside its own Claude Code or Codex run. The board never sees one and nobody can message one,
// so a helper is always marked as one (the word, a harness mark, a tree line, lighter type) and never shares an agent's count.
// Design: designs/subagents-ui (NOTES.md), asked for by the person in thread 111919537629. CSS: css/helpers.css (.sa-).
import { h, join, s, tr } from "../core/dom.js";
import { S } from "../core/store.js";
import { agentCost, agentLabel, modelName, sEnd } from "../core/model.js";
import { ago, dur, int, money, now, plural, stamp, MIN } from "../core/format.js";
import { agentHref, href, threadHref } from "../core/router.js";
import { focusById, focusName, focusOf, loadFoci } from "../core/foci.js";
import { button } from "./kit.js";
import { lookA } from "./looka.js";
import { agentRef, copyButton, threadRef } from "./refs.js";

export const HX = { "claude-code": ["cc", "Claude Code"], codex: ["cx", "Codex"] };
const T = v => (v ? Date.parse(v) : null);
/** How long it ran, or has been running. A script's runs are one row: how long they took together, as of the last read. */
export const took = r => { if (r.ms != null && (r.runs > 1 || r.state !== "running")) return r.ms; const a = T(r.start), b = r.state === "running" ? now() : T(r.end); return a && b && b >= a ? b - a : null; };
// Under a minute it reads "40s", not dur's "under a minute": that is wider than the 72 px timer column and pushed a landscape phone's Now page 28 px sideways (drive_app_empty_land, 2026-11-23).
export const tookText = r => { const v = took(r); return v == null ? "–" : v < 1000 ? "<1s" : v < 59500 ? Math.round(v / 1000) + "s" : dur(v); };
export const hModel = r => (r.model ? modelName(r.model) : r.harness === "codex" ? "Codex" : "–");
/** Whether its owner waits for it: only a subagent has that. What else a helper can be is its kind (kindWord). */
export const modeWord = r => (r.mode === "foreground" ? "owner waits" : r.mode === "background" ? "background" : "–");
const modeLong = r => (r.mode === "foreground" ? `${r.agent} waited for it to finish` : r.mode === "background" ? `${r.agent} kept working while it ran` : "not recorded");
export const costText = r => (r.usd != null ? money(r.usd) : r.harness === "codex" ? "–" : "–");
const costTitle = r => (r.usd == null && r.harness === "codex" ? "Codex doesn't report what a helper cost" : null);
export const helperKey = r => `${r.harness}:${r.id}`;
const STATE = { running: "running", done: "done", stopped: "stopped", failed: "failed", ended: "ended" };   // ended: a process that is over, and nobody was told how it went

/** The marks: its harness (cc, or cx with a dashed edge), its kind, and its state as a shape and a word. */
export const hx = r => { const [k, say] = HX[r.harness] || ["?", r.harness || "unknown"]; return h("span", { class: "sa-hx", "data-h": r.harness === "codex" ? "codex" : null, title: say }, k); };
/** What it is (the person, 122313461bf1): a subagent inside its owner's run, a program of its own by its command (claude -p, codex exec), a session in Claude's cloud, or a workflow. */
export const kindWord = r => (r.kind === "process" ? r.type || "process" : r.kind === "cloud" || r.kind === "workflow" ? r.kind : "subagent");
export const helperTag = r => h("span", { class: "sa-tag" }, kindWord(r));
/** Which of its kind, or null: a subagent's own type (web-fetch). The other kinds have one type each, and the mark says it. */
export const typeWord = r => (kindWord(r) === "subagent" && r.type) || null;
/** The type as text. It is a name, so it skips the language tables, where the type "Plan" would come out as the word plan. */
const typeName = r => { const t = typeWord(r); return t && document.createTextNode(t); };
export const typeOf = r => { const t = typeName(r); return t && h("span", { class: "sa-type" }, t); };
/** The type as el's title, set after h(), which would look it up. */
const typeTitle = (el, r) => { const t = typeWord(r); if (t) el.setAttribute("title", t); return el; };
/** A list's first cell. Its kind comes before its type: a narrow column cuts the type, never the mark. */
export const helperWho = r => typeTitle(h("span", { class: "sa-who" }, hx(r), helperTag(r), typeOf(r)), r);
/** How many runs of its script the row is ("12 runs"), or null for one. */
export const runsWord = r => (r.runs > 1 ? plural(r.runs, "run") : null);
/** What it has done so far: a subagent's model calls, a workflow's agents (each of those is a row of its own), a script's runs. null when none is known. */
const callsWord = r => (r.calls ? plural(r.calls, r.kind === "workflow" ? "agent" : "call") : runsWord(r));
/** The Calls figure in a list. A workflow's own number is its agents, so it isn't one. */
export const callsText = r => (r.calls != null && r.kind !== "workflow" ? int(r.calls) : "–");
/** Its cost on hover: only a subagent's is read, and it is part of its owner's. */
export const costWhy = r => (r.kind === "process" ? "a separate process's cost isn't read" : r.kind === "cloud" ? "a cloud session's cost isn't read" : r.kind === "workflow" ? "each of its agents has its own cost" : costTitle(r));
const nested = r => (r.depth || 1) > 1;
/** A sentence of the app's own with a name or a link in it at {}: the words go through the language table whole, since a language may put them on either side of the name, and the name never does. */
const around = (words, x) => { const [a, b = ""] = tr(words).split("{}"), e = h("span", { class: "sa-from", "data-content": "" }); e.append(a, x, b); return e; };
/** The name of what it was started from: the script a process came from (batch.py), the claude or codex another one runs in, or what ran one no agent owns. null when that is its owner's own run, or a helper without a name. */
export function fromName(r) {
  if (r.via) return r.via;
  if (!nested(r)) return r.agent ? null : agentLabel(r.by) || null;
  const up = r.kind === "process" && ((S.helpersLive && S.helpersLive.rows) || []).find(x => x.id === r.parent);
  return up ? kindWord(up) : r.up || null;   // its parent can be over and off the list before it
}
/** "from batch.py" or "from another subagent", or null when it is simply its owner's. */
export function fromLine(r) {
  const x = fromName(r);
  return x ? around("from {}", x) : nested(r) ? h("span", { class: "sa-from" }, r.kind === "process" ? "from another program" : "from another subagent") : null;
}
/** A cloud session's state is only as new as the last look at it (core cloud.py), so one that says running says when that was. */
const checkedWords = r => (r.kind === "cloud" && r.state === "running" ? (r.checked ? "checked " + ago(T(r.checked)) : "not checked yet") : null);
/** What stands beside its task in a list: what it was started from, how many runs it is, how new a cloud session's state is, and where it runs. null when none of them says anything. */
const aside = (r, { on = true, owner = false } = {}) => { const xs = [owner && r.agent ? around("for {}", agentRef(r.agent, { dot: false })) : null, fromLine(r), runsWord(r), checkedWords(r), on ? runsOn(r) : null].filter(Boolean); return xs.length ? join(xs, " · ") : null; };
/** Who started it: its owner agent, else what ran it ("tmux session h2build", "starter"). */
export const ownerOf = r => (r.agent ? agentRef(r.agent, { dot: false }) : h("span", { class: "sa-by", title: "Not started by an agent on the board" }, agentLabel(r.by) || "–"));
const cutOff = r => r.state === "stopped" && r.kind !== "cloud";   // a cloud session outlives its owner's; one that is stopped was stopped
export const helperState = r => h("span", { class: "sa-st", "data-s": STATE[r.state] || "done", title: cutOff(r) ? "Its owner's session ended before it reported" : null }, STATE[r.state] || r.state || "–");

/** "· 14 helpers", to ride after an agent count. onClick makes the figure a button. Null at 0, so nothing changes when no helper runs. */
export function helperCount(n, { onClick, after, title } = {}) {
  if (!n) return null;
  const fig = [h("b", null, int(n)), n === 1 ? " helper" : " helpers"];
  return h("span", { class: "sa-count" }, onClick ? h("button", { type: "button", onclick: onClick, title: title || null }, fig) : fig, after || null);
}

// ---- Where a job or a helper runs (post 1223134789cf): its computer, GPU or CPU (the person's words, post 12232154caf2), and its project if it has one ----
// dash.py says them on each row (job_lines, Jobs, Subagents.where). What a row doesn't say isn't drawn.
const CHIP = { gpu: "GPU", cpu: "CPU", wait: "waiting for the GPU" };   // "wait": in heavy's line for the GPU (dash.py Chips)
const WAITS = { gpu: CHIP.wait, cpu: "waiting for the CPU" };   // a job on another computer (far_lines) can also wait there, or be on one that is off
/** A job still in the queue, for runsOn in a list that says it waits: the one it is in line for (post 1223215415a4). The GPU has a line of its own (chip "wait"); the other line is for the CPU. */
export const inLine = r => ({ ...r, chip: r.chip === "wait" ? "gpu" : "cpu" });
const threadOf = r => r.agent_thread || (((S.live && S.live.agents) || []).find(a => a.name === r.agent) || S.lastSess[r.agent] || {}).thread || null;
/** Its project as {name, id}, or null: its folder's, else its conversation's, else the one its command names, which can be only where its script is kept. One that is no focus goes by its folder's name. */
export function projectOf(r, th) {
  if ((!r.machine && r.kind !== "cloud") || r.project === undefined) return null;   // a server from before these rows, or a row whose project this sign-in may not see: null alone means it has none of its own
  loadFoci();   // the projects' names; read at most every 20 s, and a store emit when they change
  const at = r.project ? null : focusById(focusOf(th || threadOf(r)));
  const own = r.project || (at || !S.foci ? null : r.named), f = at || focusById(own);   // until the projects are read, the command's isn't said: its conversation may have one
  const dir = own && (S.app.app ? own.replace(/-a[0-9a-f]{4}$/, "") : own);   // a folder's name can end in an agent's code, which the app look doesn't say
  return f ? { name: focusName(f), id: f.id } : dir ? { name: dir, id: null } : null;
}
const brief = (t, n = 40) => (t.length <= n ? t : t.slice(0, n + 1).replace(/\s+\S*$/, "").replace(/[\s,;:.\u2013\u2014-]+$/, "").slice(0, n) + "…");   // a long project name, cut at a word: whole it took three lines under each job
/** "workshop · GPU · Optics rig", whole on hover, or null (a cloud session has no computer of ours: its project alone). The computer and the project are names, so they stay out of the language table. computer: false leaves the computer out, for a list under its name. */
export function runsOn(r, th, { project = true, computer = true } = {}) {
  if (!r.machine && r.kind !== "cloud") return null;
  const p = project ? projectOf(r, th) : null, name = t => h("span", { "data-content": "" }, t);
  const on = r.off ? "offline" : r.waits ? WAITS[r.chip] || "waiting its turn" : CHIP[r.chip];
  const says = [computer && r.machine && name(r.machine), on, p && name(brief(p.name))].filter(Boolean); if (!says.length) return null;
  return h("span", { class: "ron", title: [computer && r.machine, on, p && p.name].filter(Boolean).join(" · ") }, says.map((x, i) => (i ? [" · ", x] : x)));
}

// ---- Now: helper rows under the agent that owns them (or under "Still finishing for an agent that has ended") ----
/** Is the Now page showing helper rows? Remembered per device; on unless turned off. */
const SHOW_KEY = "now.helpers";
export const showHelpers = () => { try { return localStorage.getItem(SHOW_KEY) !== "0"; } catch (e) { return true; } };
export function showSwitch(onChange) {
  const box = h("input", { class: "switch", type: "checkbox", checked: showHelpers() || null, onchange: e => { try { localStorage.setItem(SHOW_KEY, e.target.checked ? "1" : "0"); } catch (x) { /* no storage */ } onChange(); } });
  return h("label", { class: "sa-show", title: "Helpers are what an agent starts inside its own run. You can't message one." }, box, "Show helpers");
}
/** "3 helpers": the chip an agent row keeps when helper rows are hidden. */
export const helperChip = n => (n ? h("span", { class: "sa-chip", title: plural(n, "helper") + " working for it" }, plural(n, "helper")) : null);

const OPEN = new Set();   // owners whose "N more helpers" is open, so a poll's redraw keeps it open
const COUNTS = { subagent: ["subagent"], cloud: ["in the cloud", "in the cloud"], workflow: ["workflow"], process: ["process", "processes"], "claude session": ["claude session"], "warm agent": ["warm agent"] };
/** What the rest are, each a piece of its own so the language tables can read it: "5 general-purpose", "2 subagents", "1 in the cloud". A subagent's type and a command are names, so they stay out of the tables. */
const byType = rows => { const m = new Map(); for (const r of rows) { const k = typeWord(r) || kindWord(r); m.set(k, (m.get(k) || 0) + 1); }
  return join([...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => (COUNTS[k] ? plural(v, ...COUNTS[k]) : document.createTextNode(`${v} ${k}`))), ", "); };
const chev = () => s("svg", { viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "aria-hidden": "true" }, s("path", { d: "M3 4.5l3 3 3-3" }));
// Its task is what it was told (an agent's prompt, "Read ~/BUILD.md and do it."): content, so it skips the language table, where a
// pattern ("Read X") would turn half of it (E111b). The starter's warm agent's line is the app's own words (core subagents.py), so it goes through.
/** A helper started by a pipe has no task line; the records say "task on stdin, in <folder>", which tells a reader nothing (design check 12-30, A11). The hover keeps it. */
export const taskOf = r => (/^task on stdin\b/.test(r.desc || "") ? "" : r.desc || "");
const said = r => !!taskOf(r) && r.type !== "warm agent";
const task = r => (said(r) ? document.createTextNode(r.desc) : taskOf(r) || "(no task given)");
/** The task link: its title set after h(), which would look a title up in the table. */
const taskLink = r => { const a = h("a", { class: "sa-desc", href: "#", title: said(r) ? null : r.desc || null, onclick: e => { e.preventDefault(); openHelper(r); } }, task(r)); if (said(r)) a.setAttribute("title", r.desc); return a; };
const what = r => h("span", { class: "sa-what" }, hx(r), helperTag(r), typeOf(r), taskLink(r), fromLine(r));
/** One running helper as a row. dev: the developer table's cells (who, what it is doing, time); else the app table's (who, mode, model, calls, time). */
function kid(r, dev) {
  // no calls yet: "starting" only in its first two minutes; a process's calls are never counted (a tmux session 25 days up isn't starting, ad748)
  const calls = r.calls ? `${callsWord(r)} so far` : runsWord(r) || (kindWord(r) !== "subagent" || (took(r) || 0) > 2 * MIN ? "running" : "starting");
  const line = () => join([hModel(r), modeWord(r), callsWord(r)].filter(x => x && x !== "–"), " · "), on = join([checkedWords(r), runsOn(r)].filter(Boolean), " · ");
  return h("li", { class: "sa-kid", "data-depth": (r.depth || 1) > 1 ? "2" : null, "data-key": helperKey(r) }, what(r),
    dev ? h("span", { class: "sa-k-model sa-meta", title: calls }, line()) : [h("span", { class: "sa-k-mode sa-meta" }, lookA() && modeWord(r) === "–" ? null : modeWord(r)), h("span", { class: "sa-k-model sa-meta" }, lookA() && hModel(r) === "–" ? null : hModel(r)), h("span", { class: "sa-k-st sa-meta" }, calls)],
    h("span", { class: "sa-k-line" }, line()), h("span", { class: "sa-time" }, tookText(r)), h("span", { class: "sa-k-end" }),
    on ? h("span", { class: "sa-k-on" }, on) : null);
}
/** An owner's running helpers, three shown and the rest behind "N more helpers · 5 general-purpose, 1 web-fetch". */
export function helperKids(owner, rows, { dev, update } = {}) {
  if (!rows || !rows.length) return null;
  const open = OPEN.has(owner) || rows.length <= 4, shown = open ? rows : rows.slice(0, 3), rest = rows.slice(3);
  return h("ul", { class: "sa-kids", "aria-label": `${plural(rows.length, "helper")} working for ${owner}` }, shown.map(r => kid(r, dev)),
    rows.length > 4 ? h("li", null, h("button", { class: "sa-more", type: "button", "aria-expanded": String(open), onclick: () => { open ? OPEN.delete(owner) : OPEN.add(owner); update && update(); } },
      chev(), open ? "Show fewer helpers" : [plural(rest.length, "more helper"), " · ", byType(rest)])) : null);
}
const byLine = g => h("p", { class: "sa-owner", "data-key": "by-" + g.by }, h("span", { class: "sa-by" }, agentLabel(g.by)));
const ownerLine = g => { const seen = ownerEnded(g.owner);
  return h("p", { class: "sa-owner", "data-key": "own-" + g.owner }, agentRef(g.owner), h("span", { class: "sa-meta" }, seen ? "ended " + ago(seen) : "ended"), g.rows[0].agent_thread ? threadRef(g.rows[0].agent_thread) : null); };
/** Now: the agentic processes no board agent started (a tmux session, the starter's warm agent, a script under a service), under what started each. */
export function looseGroup(groups, { dev, update } = {}) {
  if (!groups.length) return null;
  const n = groups.reduce((a, g) => a + g.rows.length, 0);
  return h("section", { class: "sa-orph", "data-key": "sa-loose" }, h("h2", { class: "sa-orph-h" }, "Also running, not started by an agent ",
    h("span", null, `${plural(n, "process", "processes")} · Claude Code or Codex run by a session or program outside the board`)),
    groups.map(g => [byLine(g), h("div", { class: "sa-orph-l" }, helperKids(g.by, g.rows, { dev, update }))]));
}
/** When an agent's last session ended (ms), or null if it never did or isn't known. */
export const ownerEnded = n => { const x = S.lastSess && S.lastSess[n]; return x && x.end ? sEnd(x) : null; };
/** Running helpers whose owner is not running: their own quiet group, since nobody waits on their reports. */
export function orphanGroup(groups, { dev, update } = {}) {
  if (!groups.length) return null;
  const n = groups.reduce((a, g) => a + g.rows.length, 0);
  return h("section", { class: "sa-orph", "data-key": "sa-orph" }, h("h2", { class: "sa-orph-h" }, "Still finishing for an agent that has ended ",
    h("span", null, `${plural(n, "helper")} · ${n === 1 ? "it ends" : "they end"} on its own, and ${n === 1 ? "its report goes" : "their reports go"} nowhere`)),
    groups.map(g => [ownerLine(g), h("div", { class: "sa-orph-l" }, helperKids(g.owner, g.rows, { dev, update }))]));
}
/** Running cloud sessions with no row above to sit under: their owner has ended, or no agent started them. Neither of the two groups fits one: it
 *  goes on without its owner, its answer waits on claude.ai, and it is no process on our computers. */
export function cloudGroup(groups, { dev, update } = {}) {
  if (!groups.length) return null;
  return h("section", { class: "sa-orph", "data-key": "sa-cloud" }, h("h2", { class: "sa-orph-h" }, "Running in Claude's cloud ", h("span", null, plural(groups.reduce((a, g) => a + g.rows.length, 0), "helper"))),
    groups.map(g => [g.owner ? ownerLine(g) : byLine(g), h("div", { class: "sa-orph-l" }, helperKids(g.owner || g.by, g.rows, { dev, update }))]));
}

// ---- An agent's page: its helpers, newest first ----
const LI_HEAD = ["Status", "Kind", "Task", "Model", "Mode", "Took", "Calls", "Cost"];
const LIST_OPEN = new Set();
export function helperList(owner, rows, { update } = {}) {
  const open = LIST_OPEN.has(owner) || rows.length <= 8, shown = open ? rows : rows.slice(0, 6), rest = rows.slice(6);
  const restUsd = rest.reduce((a, r) => a + (r.usd || 0), 0);
  return h("div", { class: "sa-lw" }, h("div", { class: "sa-list", role: "table", "aria-label": "Helpers" },
    h("div", { class: "sa-li", "data-head": "", role: "row" }, LI_HEAD.map((l, i) => h("span", { role: "columnheader", class: i >= 5 ? "num" : null }, l)),
      shown.some(r => aside(r)) ? h("span", { class: "vh", role: "columnheader" }, "Where it came from") : null),
    shown.map(r => h("div", { class: "sa-li", role: "row", "data-depth": (r.depth || 1) > 1 ? "2" : null, "data-key": helperKey(r) },
      h("span", { class: "sa-l-st", role: "cell" }, helperState(r)),
      h("span", { class: "sa-l-type", role: "cell" }, helperWho(r)),
      h("span", { class: "sa-task", role: "cell" }, taskLink(r)),
      h("span", { class: "sa-l-line", role: "cell" }, join([kindWord(r), typeName(r), hModel(r), tookText(r)].filter(x => x && x !== "–"), "\u00a0· ")),
      h("span", { class: "sa-l-model sa-meta", role: "cell" }, hModel(r)), h("span", { class: "sa-l-mode sa-meta", role: "cell" }, modeWord(r)),
      h("span", { class: "sa-l-took num", role: "cell" }, tookText(r)), h("span", { class: "sa-l-calls num", role: "cell" }, callsText(r)),
      h("span", { class: "sa-l-cost num", role: "cell", title: costWhy(r) }, costText(r)),
      aside(r) ? h("span", { class: "sa-l-on", role: "cell" }, aside(r)) : null))),
    rows.length > 8 ? h("div", { class: "lr-more" }, button(open ? "Show fewer" : [`Show ${rest.length} more`, restUsd ? ` · ${money(restUsd)}` : null], () => { open ? LIST_OPEN.delete(owner) : LIST_OPEN.add(owner); update && update(); }, { kind: "quiet", size: "s" })) : null);
}

// ---- One helper: a drawer (a sheet on a phone). Not a page: a helper only makes sense beside its owner. ----
/** Whether you can write to it, and to whom instead, a sentence each so the language tables can read them. Only a cloud session takes a message, on claude.ai. */
function reach(r) {
  const a = r.agent, tell = a ? `To change what it does, write to ${a}.` : null;
  const says = r.kind === "cloud" ? ["This runs in Claude's cloud, not on your computers.", r.url ? "You can open it on claude.ai, signed in to the plan it runs on." : null, tell]
    : !a ? [r.state === "ended" ? "No agent on the board started this, so there is nobody to write to about it." : `No agent on the board started this, so there is nobody to write to about it. ${agentLabel(r.by) || "Something outside the board"} runs it.`]
    : r.kind === "process" ? ["You can't message this process.", `${a} started it and reads what it prints.`, tell]
    : r.kind === "workflow" ? ["You can't message a workflow.", `It is a script ${a} runs, and it starts agents of its own.`, tell]
    : ["You can't message a helper.", `It works for ${a}, inside ${a}'s own run, and reports only to it.`, tell];
  return join(says.filter(Boolean), " ");
}
export function openHelper(r) {
  document.querySelector("dialog.sa-drawer")?.close();
  const ownUsd = agentCost(r.agent), cloud = r.kind === "cloud", sub = kindWord(r) === "subagent", by = agentLabel(r.by);
  const dl = rows => h("dl", { class: "sa-dl" }, rows.filter(Boolean).map(([k, v, small]) => [h("dt", null, k), h("dd", null, v, small ? h("small", null, small) : null)]));
  const own = !!r.agent, pj = projectOf(r);   // a process no board agent started has no owner to open or write to
  const work = [r.calls != null ? plural(r.calls, r.kind === "workflow" ? "agent" : "model call") : runsWord(r), r.tools != null ? plural(r.tools, "tool call") : null, r.out_tokens ? int(r.out_tokens) + " output tokens" : null].filter(Boolean);
  const dlg = h("dialog", { class: "sa-drawer", "aria-label": (own || cloud ? "Helper: " : "Process: ") + (r.desc || r.type || "") },
    h("div", { class: "sa-drawer-b" }, hx(r), helperTag(r), typeOf(r), button("Close", () => dlg.close(), { kind: "quiet", size: "s" })),
    h("div", { class: "sa-drawer-in" },
      h("div", null, h("h2", null, task(r)), h("p", { class: "sa-line" }, helperState(r), h("span", { class: "meta" }, r.state === "running" ? `started ${ago(T(r.start))}` : !r.end ? "" : r.state === "ended" ? ago(T(r.end)) : `ended ${ago(T(r.end))}`))),
      h("div", { class: "sa-cant" }, s("svg", { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "aria-hidden": "true" }, s("circle", { cx: 8, cy: 8, r: 6.5 }), s("path", { d: "M8 7v4M8 4.8v.2" })),
        h("p", { style: "margin:0" }, reach(r)),
        own || r.url ? h("div", { class: "btn-row" }, r.url ? h("a", { class: "btn", "data-size": "s", href: r.url, target: "_blank", rel: "noopener noreferrer" }, "Open on claude.ai") : null,
          own ? button("Open " + r.agent, () => dlg.close(), { size: "s", href: agentHref(r.agent) }) : null, r.agent_thread && !r.url ? button("Open conversation", () => dlg.close(), { size: "s", kind: "quiet", href: threadHref(r.agent_thread) }) : null) : null),
      h("div", null, h("h3", { class: "sa-h3" }, "Where it came from"), dl([
        own ? ["Owner agent", agentRef(r.agent)] : ["Started by", by || "–"],
        nested(r) ? ["Started by", own ? (r.kind === "process" ? "another program " + r.agent + " runs" : "another helper of " + r.agent) : "another agentic process"] : null,
        r.via && r.via.replace(/\.\w+$/, "") !== by ? ["Run through", h("span", { "data-content": "" }, r.via)] : null,   // the warm agent is by "starter", through starter.py: named once
        r.cwd ? [cloud ? "Uploaded from" : "Folder", h("code", null, r.cwd)] : null,
        r.pid && r.state === "running" ? ["Process", "pid " + r.pid] : null,   // a pid is used again once it is over
        cloud && r.login ? ["Plan", h("span", { "data-content": "" }, r.login)] : null,   // the one to be signed in to on claude.ai
        cloud ? ["Computer", "Claude's cloud"] : r.machine ? ["Computer", runsOn(r, null, { project: false })] : null,
        pj ? ["Project", h(pj.id ? "a" : "span", { href: pj.id ? href("focus", pj.id) : null, "data-content": "" }, pj.name)] : null,
        r.agent_thread ? [S.app.app ? "Conversation" : "Thread", threadRef(r.agent_thread)] : null])),
      h("div", null, h("h3", { class: "sa-h3" }, "The run"), dl([
        ["Harness", (HX[r.harness] || [0, r.harness])[1]],
        typeWord(r) ? ["Subagent type", typeName(r)] : null,
        ["Model", hModel(r), r.model && hModel(r) !== r.model ? r.model : null],
        sub ? ["Mode", modeWord(r), modeLong(r)] : null,
        ["Started", r.start ? stamp(T(r.start)) : "–"],
        ["Ended", r.state === "running" ? "still running" : r.end ? stamp(T(r.end)) : "–", cutOff(r) ? "its owner's session ended before it reported" : null],
        cloud && r.state === "running" ? ["Last checked", r.checked ? ago(T(r.checked)) : "not checked yet", "it may have finished since"] : null,
        ["Took", tookText(r)],
        ["Work", work.length ? join(work, ", ") : "–"],
        ["Cost", h("span", { title: costWhy(r) }, costText(r)), r.usd != null ? `at API list prices; counted inside ${r.agent}'s ${ownUsd ? money(ownUsd) : "cost"}` : costWhy(r)]])),
      r.file ? h("div", null, h("h3", { class: "sa-h3" }, "Transcript"), h("code", { class: "sa-path" }, r.file),
        h("p", { class: "meta" }, r.kind === "workflow" ? "Its script, what it logged and what it returned." : "Helpers don't stream to the board; this file is its whole run."), copyButton(r.file)) : null));
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });   // a click on the backdrop
  document.body.append(dlg); dlg.showModal();
}

// ---- Look A: an agent's helpers as one short line under it (the person, 113017003c56 and 113017015603: "show the helpers under agents", then "this looks very bad" of five tall rows each) ----
const FOLD = new Set();   // owners whose helper line is open, so a poll's redraw keeps it open
const FOLD_MAX = 12;
const lastAt = r => T(r.end) || T(r.start) || 0;
/** "↳ 4 helpers · 1 running · $1.70 · last 20h ago", a button that opens small one-line rows. Running helpers always show; the ended ones open on a click. */
export function helperFold(owner, rows, { update } = {}) {
  if (!rows || !rows.length) return null;
  const rs = rows.slice().sort((a, b) => (b.state === "running") - (a.state === "running") || lastAt(b) - lastAt(a));
  const run = rs.filter(r => r.state === "running"), ended = rs.filter(r => r.state !== "running"), open = FOLD.has(owner) && ended.length > 0;
  const usd = rs.reduce((a, r) => a + (r.usd || 0), 0), last = ended.length ? Math.max(...ended.map(lastAt)) : 0;
  const words = [plural(rs.length, "helper"), run.length ? `${run.length} running` : null, usd >= 0.005 ? money(usd) : null, !run.length && last ? "last " + ago(last) : null].filter(Boolean).join(" · ");
  const shown = open ? rs.slice(0, Math.max(FOLD_MAX, run.length)) : run, more = open ? rs.length - shown.length : 0;
  const head = ended.length
    ? h("button", { type: "button", class: "sa-fhead", "aria-expanded": String(open), onclick: e => { e.stopPropagation(); open ? FOLD.delete(owner) : FOLD.add(owner); update && update(); } }, h("span", { class: "sa-farr", "aria-hidden": "true" }, "↳"), words, chev())
    : h("span", { class: "sa-fhead" }, h("span", { class: "sa-farr", "aria-hidden": "true" }, "↳"), words);
  return h("div", { class: "sa-fold", "data-open": open ? "" : null, "data-key": "fold:" + owner }, head,
    shown.length ? h("ul", { class: "sa-frows", "aria-label": `Helpers of ${agentLabel(owner) || owner}` }, shown.map(r => h("li", { class: "sa-frow", "data-key": helperKey(r), "data-s": STATE[r.state] || "done" },
      h("span", { class: "sa-fst" }, STATE[r.state] || r.state || "done"),
      typeTitle(h("span", { class: "sa-fk" }, kindWord(r)), r),
      h("span", { class: "sa-ftask" }, r.desc ? null : typeOf(r), taskLink(r)),
      h("span", { class: "sa-fon" }, aside(r, { on: r.state === "running" })),
      h("span", { class: "sa-fage" }, r.state === "running" ? tookText(r) : lastAt(r) ? ago(lastAt(r)) : "–"),
      h("span", { class: "sa-fusd", title: costWhy(r) }, r.usd != null ? money(r.usd) : null)))) : null,
    more > 0 ? h("p", { class: "sa-fmore" }, `and ${plural(more, "older helper")}`) : null);
}
/** Look A, Working: what runs without an agent on this page above it, one line each: its kind, its task, what started it, model, how long it has run.
 *  Agentic processes no board agent started (a script's claude -p, the warm agent, a tmux session), and the helpers of an agent that isn't running now
 *  (a cloud session goes on after its owner stops). The person, 11301706e536: "these should be shown in the working page also". */
export function alsoRunning(rows) {
  if (!rows.length) return null;
  return h("section", { class: "sa-also", "aria-label": "Also running" }, h("h2", { class: "sa-also-h" }, "Also running", h("span", { class: "sa-also-n" }, rows.every(r => r.kind === "process") ? plural(rows.length, "process", "processes") : plural(rows.length, "helper"))),
    h("ul", { class: "sa-frows" }, rows.map(r => h("li", { class: "sa-frow", "data-key": helperKey(r), "data-s": "running" },
      typeTitle(h("span", { class: "sa-fk" }, kindWord(r)), r),
      h("span", { class: "sa-ftask" }, r.desc ? null : typeOf(r), taskLink(r)),
      h("span", { class: "sa-fon" }, aside(r, { owner: true })),
      h("span", { class: "sa-fage" }, [r.model ? hModel(r) : null, tookText(r)].filter(Boolean).join(" · "))))));
}
