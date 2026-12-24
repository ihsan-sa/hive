// Helpers (subagents): what an agent starts inside its own Claude Code or Codex run. The board never sees one and nobody can message one,
// so a helper is always marked as one (the word, a harness mark, a tree line, lighter type) and never shares an agent's count.
// Design: designs/subagents-ui (NOTES.md), asked for by the person in thread 111919537629. CSS: css/helpers.css (.sa-).
import { h, s } from "../core/dom.js";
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
/** How long it ran, or has been running. */
export const took = r => { const a = T(r.start), b = r.state === "running" ? now() : T(r.end); return a && b && b >= a ? b - a : null; };
// Under a minute it reads "40s", not dur's "under a minute": that is wider than the 72 px timer column and pushed a landscape phone's Now page 28 px sideways (drive_app_empty_land, 2026-11-23).
export const tookText = r => { const v = took(r); return v == null ? "–" : v < 1000 ? "<1s" : v < 59500 ? Math.round(v / 1000) + "s" : dur(v); };
export const hModel = r => (r.model ? modelName(r.model) : r.harness === "codex" ? "Codex" : "–");
export const modeWord = r => (r.mode === "foreground" ? "owner waits" : r.mode === "background" ? "background" : r.mode || "–");
const modeLong = r => (r.mode === "foreground" ? `${r.agent} waited for it to finish` : r.mode === "background" ? `${r.agent} kept working while it ran` : r.mode === "process" ? "a program of its own (claude -p, codex exec, a session), not a helper inside a run" : "not recorded");
export const costText = r => (r.usd != null ? money(r.usd) : r.harness === "codex" ? "–" : "–");
const costTitle = r => (r.usd == null && r.harness === "codex" ? "Codex doesn't report what a helper cost" : null);
export const helperKey = r => `${r.harness}:${r.id}`;
const STATE = { running: "running", done: "done", stopped: "stopped" };

/** The marks: its harness (cc, or cx with a dashed edge), the word "helper" (or "helper's helper"), and its state as a shape and a word. */
export const hx = r => { const [k, say] = HX[r.harness] || ["?", r.harness || "unknown"]; return h("span", { class: "sa-hx", "data-h": r.harness === "codex" ? "codex" : null, title: say }, k); };
export const helperTag = r => h("span", { class: "sa-tag" }, (r.depth || 1) > 1 ? "helper's helper" : r.agent || r.kind !== "process" ? "helper" : "process");   // a process no agent owns isn't anyone's helper
/** Who started it: its owner agent, else what ran it ("tmux session h2build", "starter"). */
export const ownerOf = r => (r.agent ? agentRef(r.agent, { dot: false }) : h("span", { class: "sa-by", title: "Not started by an agent on the board" }, agentLabel(r.by) || "–"));
export const helperState = r => h("span", { class: "sa-st", "data-s": STATE[r.state] || "done", title: r.state === "stopped" ? "Its owner's session ended before it reported" : null }, STATE[r.state] || r.state || "–");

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
  if (!r.machine || r.project === undefined) return null;   // a server from before these rows, or a row whose project this sign-in may not see: null alone means it has none of its own
  loadFoci();   // the projects' names; read at most every 20 s, and a store emit when they change
  const at = r.project ? null : focusById(focusOf(th || threadOf(r)));
  const own = r.project || (at || !S.foci ? null : r.named), f = at || focusById(own);   // until the projects are read, the command's isn't said: its conversation may have one
  const dir = own && (S.app.app ? own.replace(/-a[0-9a-f]{4}$/, "") : own);   // a folder's name can end in an agent's code, which the app look doesn't say
  return f ? { name: focusName(f), id: f.id } : dir ? { name: dir, id: null } : null;
}
const brief = (t, n = 40) => (t.length <= n ? t : t.slice(0, n + 1).replace(/\s+\S*$/, "").replace(/[\s,;:.\u2013\u2014-]+$/, "").slice(0, n) + "…");   // a long project name, cut at a word: whole it took three lines under each job
/** "workshop · GPU · Optics rig", whole on hover, or null. The computer and the project are names, so they stay out of the language table. computer: false leaves the computer out, for a list under its name. */
export function runsOn(r, th, { project = true, computer = true } = {}) {
  if (!r.machine) return null;
  const p = project ? projectOf(r, th) : null, name = t => h("span", { "data-content": "" }, t);
  const on = r.off ? "offline" : r.waits ? WAITS[r.chip] || "waiting its turn" : CHIP[r.chip];
  const says = [computer && name(r.machine), on, p && name(brief(p.name))].filter(Boolean); if (!says.length) return null;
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
const byType = rows => { const m = new Map(); for (const r of rows) m.set(r.type || "helper", (m.get(r.type || "helper") || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(", "); };
const chev = () => s("svg", { viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "aria-hidden": "true" }, s("path", { d: "M3 4.5l3 3 3-3" }));
// Its task is what it was told (an agent's prompt, "Read ~/BUILD.md and do it."): content, so it skips the language table, where a
// pattern ("Read X") would turn half of it (E111b). The starter's warm agent's line is the app's own words (core subagents.py), so it goes through.
const said = r => !!r.desc && r.type !== "warm agent";
const task = r => (said(r) ? document.createTextNode(r.desc) : r.desc || "(no task given)");
/** The task link: its title set after h(), which would look a title up in the table. */
const taskLink = r => { const a = h("a", { class: "sa-desc", href: "#", title: said(r) ? null : r.desc || null, onclick: e => { e.preventDefault(); openHelper(r); } }, task(r)); if (said(r)) a.setAttribute("title", r.desc); return a; };
const what = r => h("span", { class: "sa-what" }, hx(r), helperTag(r), h("span", { class: "sa-type" }, r.type || "helper"), taskLink(r));
/** One running helper as a row. dev: the developer table's cells (who, what it is doing, time); else the app table's (who, mode, model, calls, time). */
function kid(r, dev) {
  // no calls yet: "starting" only in its first two minutes; a process's calls are never counted (a tmux session 25 days up isn't starting, ad748)
  const calls = r.calls ? `${plural(r.calls, "call")} so far` : r.mode === "process" || (took(r) || 0) > 2 * MIN ? "running" : "starting";
  const line = [hModel(r), modeWord(r), r.calls ? plural(r.calls, "call") : null].filter(x => x && x !== "–").join(" · ");
  return h("li", { class: "sa-kid", "data-depth": (r.depth || 1) > 1 ? "2" : null, "data-key": helperKey(r) }, what(r),
    dev ? h("span", { class: "sa-k-model sa-meta", title: calls }, line) : [h("span", { class: "sa-k-mode sa-meta" }, lookA() && r.mode === "process" ? null : modeWord(r)), h("span", { class: "sa-k-model sa-meta" }, lookA() && hModel(r) === "–" ? null : hModel(r)), h("span", { class: "sa-k-st sa-meta" }, calls)],
    h("span", { class: "sa-k-line" }, line), h("span", { class: "sa-time" }, tookText(r)), h("span", { class: "sa-k-end" }),
    r.machine ? h("span", { class: "sa-k-on" }, runsOn(r)) : null);
}
/** An owner's running helpers, three shown and the rest behind "N more helpers · 5 general-purpose, 1 web-fetch". */
export function helperKids(owner, rows, { dev, update } = {}) {
  if (!rows || !rows.length) return null;
  const open = OPEN.has(owner) || rows.length <= 4, shown = open ? rows : rows.slice(0, 3), rest = rows.slice(3);
  return h("ul", { class: "sa-kids", "aria-label": `${plural(rows.length, "helper")} working for ${owner}` }, shown.map(r => kid(r, dev)),
    rows.length > 4 ? h("li", null, h("button", { class: "sa-more", type: "button", "aria-expanded": String(open), onclick: () => { open ? OPEN.delete(owner) : OPEN.add(owner); update && update(); } },
      chev(), open ? "Show fewer helpers" : `${plural(rest.length, "more helper")} · ${byType(rest)}`)) : null);
}
/** Now: the agentic processes no board agent started (a tmux session, the starter's warm agent, a script under a service), under what started each. */
export function looseGroup(groups, { dev, update } = {}) {
  if (!groups.length) return null;
  const n = groups.reduce((a, g) => a + g.rows.length, 0);
  return h("section", { class: "sa-orph", "data-key": "sa-loose" }, h("h2", { class: "sa-orph-h" }, "Also running, not started by an agent ",
    h("span", null, `${plural(n, "process", "processes")} · Claude Code or Codex run by a session or program outside the board`)),
    groups.map(g => [h("p", { class: "sa-owner", "data-key": "by-" + g.by }, h("span", { class: "sa-by" }, agentLabel(g.by))), h("div", { class: "sa-orph-l" }, helperKids(g.by, g.rows, { dev, update }))]));
}
/** When an agent's last session ended (ms), or null if it never did or isn't known. */
export const ownerEnded = n => { const x = S.lastSess && S.lastSess[n]; return x && x.end ? sEnd(x) : null; };
/** Running helpers whose owner is not running: their own quiet group, since nobody waits on their reports. */
export function orphanGroup(groups, { dev, update } = {}) {
  if (!groups.length) return null;
  const n = groups.reduce((a, g) => a + g.rows.length, 0);
  return h("section", { class: "sa-orph", "data-key": "sa-orph" }, h("h2", { class: "sa-orph-h" }, "Still finishing for an agent that has ended ",
    h("span", null, `${plural(n, "helper")} · ${n === 1 ? "it ends" : "they end"} on its own, and ${n === 1 ? "its report goes" : "their reports go"} nowhere`)),
    groups.map(g => { const seen = ownerEnded(g.owner);
      return [h("p", { class: "sa-owner", "data-key": "own-" + g.owner }, agentRef(g.owner), h("span", { class: "sa-meta" }, seen ? "ended " + ago(seen) : "ended"), g.rows[0].agent_thread ? threadRef(g.rows[0].agent_thread) : null),
        h("div", { class: "sa-orph-l" }, helperKids(g.owner, g.rows, { dev, update }))]; }));
}

// ---- An agent's page: its helpers, newest first ----
const LI_HEAD = ["Status", "Type", "Task", "Model", "Mode", "Took", "Calls", "Cost"];
const LIST_OPEN = new Set();
export function helperList(owner, rows, { update } = {}) {
  const open = LIST_OPEN.has(owner) || rows.length <= 8, shown = open ? rows : rows.slice(0, 6), rest = rows.slice(6);
  const restUsd = rest.reduce((a, r) => a + (r.usd || 0), 0);
  return h("div", null, h("div", { class: "sa-list", role: "table", "aria-label": "Helpers" },
    h("div", { class: "sa-li", "data-head": "", role: "row" }, LI_HEAD.map((l, i) => h("span", { role: "columnheader", class: i >= 5 ? "num" : null }, l)),
      shown.some(r => r.machine) ? h("span", { class: "vh", role: "columnheader" }, "Runs on") : null),
    shown.map(r => h("div", { class: "sa-li", role: "row", "data-depth": (r.depth || 1) > 1 ? "2" : null, "data-key": helperKey(r) },
      h("span", { class: "sa-l-st", role: "cell" }, helperState(r)),
      h("span", { class: "sa-l-type", role: "cell" }, h("span", { class: "sa-who" }, hx(r), h("span", { class: "sa-type" }, r.type || "helper"))),
      h("span", { class: "sa-task", role: "cell" }, (r.depth || 1) > 1 ? helperTag(r) : null, taskLink(r)),
      h("span", { class: "sa-l-line", role: "cell" }, [r.type, hModel(r), modeWord(r), tookText(r)].filter(Boolean).join(" · ")),
      h("span", { class: "sa-l-model sa-meta", role: "cell" }, hModel(r)), h("span", { class: "sa-l-mode sa-meta", role: "cell" }, modeWord(r)),
      h("span", { class: "sa-l-took num", role: "cell" }, tookText(r)), h("span", { class: "sa-l-calls num", role: "cell" }, r.calls != null ? int(r.calls) : "–"),
      h("span", { class: "sa-l-cost num", role: "cell", title: costTitle(r) }, costText(r)),
      r.machine ? h("span", { class: "sa-l-on", role: "cell" }, runsOn(r)) : null))),
    rows.length > 8 ? h("div", { class: "lr-more" }, button(open ? "Show fewer" : `Show ${rest.length} more` + (restUsd ? ` · ${money(restUsd)}` : ""), () => { open ? LIST_OPEN.delete(owner) : LIST_OPEN.add(owner); update && update(); }, { kind: "quiet", size: "s" })) : null);
}

// ---- One helper: a drawer (a sheet on a phone). Not a page: a helper only makes sense beside its owner. ----
export function openHelper(r) {
  document.querySelector("dialog.sa-drawer")?.close();
  const ownUsd = agentCost(r.agent);
  const dl = rows => h("dl", { class: "sa-dl" }, rows.filter(Boolean).map(([k, v, small]) => [h("dt", null, k), h("dd", null, v, small ? h("small", null, small) : null)]));
  const own = !!r.agent, pj = projectOf(r);   // a process no board agent started has no owner to open or write to
  const dlg = h("dialog", { class: "sa-drawer", "aria-label": (own ? "Helper: " : "Process: ") + (r.desc || r.type || "") },
    h("div", { class: "sa-drawer-b" }, hx(r), helperTag(r), r.type || "helper", button("Close", () => dlg.close(), { kind: "quiet", size: "s" })),
    h("div", { class: "sa-drawer-in" },
      h("div", null, h("h2", null, task(r)), h("p", { class: "sa-line" }, helperState(r), h("span", { class: "meta" }, r.state === "running" ? `started ${ago(T(r.start))}` : r.end ? `ended ${ago(T(r.end))}` : ""))),
      h("div", { class: "sa-cant" }, s("svg", { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "aria-hidden": "true" }, s("circle", { cx: 8, cy: 8, r: 6.5 }), s("path", { d: "M8 7v4M8 4.8v.2" })),
        own ? [h("p", { style: "margin:0" }, r.kind === "process" ? `You can't message this process. ${r.agent} started it and reads what it prints. To change what it does, write to ${r.agent}.` : `You can't message a helper. It works for ${r.agent}, inside ${r.agent}'s own run, and reports only to it. To change what it does, write to ${r.agent}.`),
          h("div", { class: "btn-row" }, button("Open " + r.agent, () => dlg.close(), { size: "s", href: agentHref(r.agent) }), r.agent_thread ? button("Open conversation", () => dlg.close(), { size: "s", kind: "quiet", href: threadHref(r.agent_thread) }) : null)]
        : h("p", { style: "margin:0" }, `No agent on the board started this, so there is nobody to write to about it. ${agentLabel(r.by) || "Something outside the board"} runs it.`)),
      h("div", null, h("h3", { class: "sa-h3" }, "Where it came from"), dl([
        own ? ["Owner agent", agentRef(r.agent)] : ["Started by", agentLabel(r.by) || "–"],
        (r.depth || 1) > 1 ? ["Started by", own ? (r.kind === "process" ? "another program " + r.agent + " runs" : "another helper of " + r.agent) : "another agentic process"] : null,
        own && r.kind === "process" && r.by ? ["Run through", agentLabel(r.by)] : null,
        r.cwd ? ["Folder", h("code", null, r.cwd)] : null,
        r.pid ? ["Process", "pid " + r.pid] : null,
        r.machine ? ["Computer", runsOn(r, null, { project: false })] : null,
        pj ? ["Project", h(pj.id ? "a" : "span", { href: pj.id ? href("focus", pj.id) : null, "data-content": "" }, pj.name)] : null,
        r.agent_thread ? [S.app.app ? "Conversation" : "Thread", threadRef(r.agent_thread)] : null])),
      h("div", null, h("h3", { class: "sa-h3" }, "The run"), dl([
        ["Harness", (HX[r.harness] || [0, r.harness])[1]],
        ["Type", r.type || "–"],
        ["Model", hModel(r), r.model && hModel(r) !== r.model ? r.model : null],
        ["Mode", modeWord(r), modeLong(r)],
        ["Started", r.start ? stamp(T(r.start)) : "–"],
        ["Ended", r.state === "running" ? "still running" : r.end ? stamp(T(r.end)) : "–", r.state === "stopped" ? "its owner's session ended before it reported" : null],
        ["Took", tookText(r)],
        ["Work", [r.calls != null ? plural(r.calls, "model call") : null, r.tools != null ? plural(r.tools, "tool call") : null, r.out_tokens ? int(r.out_tokens) + " output tokens" : null].filter(Boolean).join(", ") || "–"],
        ["Cost", h("span", { title: costTitle(r) }, costText(r)), r.usd != null ? `at API list prices; counted inside ${r.agent}'s ${ownUsd ? money(ownUsd) : "cost"}` : r.kind === "process" ? "a separate process's cost isn't read" : costTitle(r)]])),
      r.file ? h("div", null, h("h3", { class: "sa-h3" }, "Transcript"), h("code", { class: "sa-path" }, r.file),
        h("p", { class: "meta" }, "Helpers don't stream to the board; this file is its whole run."), copyButton(r.file)) : null));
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
      h("span", { class: "sa-ftask" }, said(r) ? null : h("span", { class: "sa-type" }, r.type || "helper"), taskLink(r)),
      h("span", { class: "sa-fon" }, r.state === "running" ? runsOn(r) : null),
      h("span", { class: "sa-fage" }, r.state === "running" ? tookText(r) : lastAt(r) ? ago(lastAt(r)) : "–"),
      h("span", { class: "sa-fusd", title: costTitle(r) }, r.usd != null ? money(r.usd) : null)))) : null,
    more > 0 ? h("p", { class: "sa-fmore" }, `and ${plural(more, "older helper")}`) : null);
}
/** Look A, Working: agentic processes no board agent started (a script's claude -p, the warm agent, a tmux session), one line each:
 *  what started it, its task, model, how long it has run. groups: liveLoose(). The person, 11301706e536: "these should be shown in the working page also". */
export function alsoRunning(groups) {
  const rows = groups.flatMap(g => g.rows); if (!rows.length) return null;
  return h("section", { class: "sa-also", "aria-label": "Also running" }, h("h2", { class: "sa-also-h" }, "Also running", h("span", { class: "sa-also-n" }, plural(rows.length, "process", "processes"))),
    h("ul", { class: "sa-frows" }, rows.map(r => h("li", { class: "sa-frow", "data-key": helperKey(r), "data-s": "running" },
      h("span", { class: "sa-fst" }, agentLabel(r.by) || "outside the board"),
      h("span", { class: "sa-ftask" }, said(r) ? null : h("span", { class: "sa-type" }, r.type || "process"), taskLink(r)),
      h("span", { class: "sa-fon" }, runsOn(r)),
      h("span", { class: "sa-fage" }, [r.model ? hModel(r) : null, tookText(r)].filter(Boolean).join(" · ")),
      h("span", { class: "sa-fusd" })))));
}
