// Agents: every agent that has ever run, one row each, in the order they were spawned. Search, filter and sort happen here in the
// browser, from what the store already holds; the name opens the agent's panel with all its numbers. Cost and tokens: agentSpend.
import { h } from "../core/dom.js";
import { S, OUTSIDE, getPref, loadAgentCosts, loadHelpers, setPref } from "../core/store.js";
import { HOUSE_THREADS, agentOn, agentSpend, agentStatus, costsPending, isRunning, labelCodes, loginName, modelName, sEnd, sEndAt, threadTitle } from "../core/model.js";
import { hereTimes } from "../core/localtime.js";
import { ago, dur, money, now, plural, short, stamp, toks, int } from "../core/format.js";
import { exact } from "../ui/when.js";
import { metrics } from "../templates.js";
import { button, empty, waiting, input, pageHeader, seg, stats, toolbar, pageNav, infoButton, figPending } from "../ui/kit.js";
import { heldRoom } from "../core/room.js";
import { lookA } from "../ui/looka.js";
import { agentAvatar, agentRef, threadRef } from "../ui/refs.js";
import { helperFold, callsText, costText, costWhy, fromLine, helperCount, helperKey, helperState, helperWho, hModel, kindWord, openHelper, ownerOf, runsWord, taskOf, took, tookText } from "../ui/helpers.js";

const STATUS = [["all", "Any status"], ["running", "Running"], ["queued", "Waiting to start"], ["ended", "Ended"], ["killed", "Killed"], ["limited", "Stopped at a limit"], ["failed", "Failed"]];
const BY = [["all", "Started by anyone"], ["person", "Started by a person"], ["agent", "Started by an agent"], ["system", "Started by the Hive"]];
const SINCE = [["all", "Any time"], ["1", "Last 24 hours"], ["7", "Last 7 days"], ["30", "Last 30 days"]];
const pageFor = () => (matchMedia("(max-width: 640px)").matches ? 18 : 200), DAY = 864e5;   // R48: a phone opens on a short list; a phone row is about 110 px
let PAGE = pageFor();   // R73: crossing 640 px changes it (the listener below)
const L = { hOpen: new Set(), q: "", house: false, status: "all", by: "all", since: "all", model: "all", account: "all", limit: PAGE, sig: "", dataKey: "", all: [], shown: [] };
const pctOf = (a, b) => b ? Math.round(100 * a / b) + "%" : "0%";
const app = () => !!S.app.app;
const APP_COLS = ["name", "status", "spawned", "thread", "on", "model", "lastSeen", "usd"];   // the app look starts with these; the developer look has every column but Account and Runs (R-1110c-b: Last active and Cost fit at 1440)
const colsOn = () => { const c = getPref("agents.cols", null); return new Set(Array.isArray(c) && c.length ? c : app() ? APP_COLS : COLS.map(x => x.k).filter(k => k !== "account" && k !== "runs")); };
const sort = () => getPref("agents.sort", { k: "spawned", d: -1 });

// Housekeeping runs: the hive looking after itself (status-bar refreshes, keeper and improve rounds, watchdog trips, phone-call starts). Folded by default so the runs on someone's work show; one click brings them back.
const HOUSE_FROM = new Set(["status-timer", "phone", "watchdog"]);
const isHouse = a => { const p = S.byId[a.first.post]; return HOUSE_THREADS.has(a.first.thread) || !!p && (HOUSE_FROM.has(p.from) || /^\W*(@\w+\s+)?keeper round/i.test(String(p.text || ""))); };
const statusOf = n => { const k = agentStatus(n).key; return isRunning(n) ? "running" : k; };
const whoKind = f => (!f || f === "anon" ? "system" : OUTSIDE.has(f) ? "person" : S.agents.has(f) ? "agent" : "system");

/** One record per agent, from one pass over sessions and one over posts. Rebuilt when the data changes. The Hive page's totals read it too (agentRows). */
export const agentRows = () => gather();
function gather() {
  const key = `${S.ver}|${S.uver}`;
  if (L.dataKey === key) return L.all;
  L.dataKey = key;
  const t = now(), A = new Map(), files = (S.usage && S.usage.files) || {};
  for (const s of S.sessions) {
    let a = A.get(s.name);
    if (!a) A.set(s.name, a = { name: s.name, first: s, last: s, runs: 0, ran: 0, c: 0, t: [0, 0, 0, 0], m: {}, turns: 0, tools: 0, posts: 0, spawned: 0 });
    a.last = s; a.runs++; a.ran += Math.max(0, sEnd(s) - s.start);
    if (!s.resumed && s.from && s.from !== s.name) { const by = A.get(s.from); if (by) by.spawned++; }
    const f = s.out && files[s.out]; if (!f) continue;
    a.c += f.c; a.turns += f.turns || 0;
    for (let i = 0; i < 4; i++) a.t[i] += f.t[i];
    for (const k in f.m) a.m[k] = (a.m[k] || 0) + f.m[k];
    for (const k in f.tools) a.tools += f.tools[k];
  }
  for (const p of S.posts) { const a = A.get(p.from); if (a) { a.posts++; a.lastPost = p.t; } }
  L.all = [...A.values()].map(a => {
    const x = agentSpend(a.name, { c: a.c, t: a.t, m: a.m }), s = a.last, init = (s.out && files[s.out] && files[s.out].init) || {};
    const prov = s.provider || (s.model && s.model.includes(":") ? s.model.split(":")[0] : null);
    const model = init.model ? modelName(init.model) : s.model ? (prov ? s.model.slice(prov.length + 1) : modelName(s.model)) : "default";
    const lastSeen = Math.max(sEndAt(s, t), a.lastPost || 0), account = prov || loginName(s.login) || "–";
    const status = statusOf(a.name), from = a.first.from, thread = a.first.thread;
    const on = agentOn(a.name);
    return { ...a, house: isHouse(a), spend: x, usd: x.usd, tok: x.t[0] + x.t[1] + x.t[2] + x.t[3], calls: x.calls, model, account, status, from, thread, lastSeen, on,
      when: a.first.start, lc: [a.name, thread, threadTitle(thread), from, model, account, status, s.effort, s.harness, on ? on.text : ""].join(" ").toLowerCase() };
  });
  return L.all;
}

let COST_DATA = true;
// On a phone a row stacks (R10 1, like ui/table.js): avatar, name and status on the first line, what it is on under them, then one labelled line per other column.
// R63: between the phone and the width the default columns need (1012 px, so a 1075 px window), rows stack too; a table there needed its own scrollbar beside the page's.
// Look A's sidebar and page padding take more, so there the default columns fit from a 1243 px window, its scrollbar counted (with the sidebar hidden, sooner: tableFits measures it).
const STACK_BELOW = "(max-width: 1074px)", STACK_BELOW_A = "(max-width: 1242px)", stackQ = () => lookA() ? STACK_BELOW_A : STACK_BELOW;
const phoneRank = c => c.k === "name" ? 0 : c.k === "status" ? 1 : c.k === "on" ? 2 : 3;
const PHONE_BARE = new Set(["name", "status", "on"]);   // these stand on their own lines on a phone; the rest carry their column's name
const phoneName = a => { const av = agentAvatar(a.name, { size: "s" }); av.tabIndex = -1; av.setAttribute("aria-hidden", "true"); return [av, agentRef(a.name, { dot: false })]; };   // the avatar carries the status shape
const COLS = [
  { k: "name", label: "Agent", cls: "ag-n", get: a => a.name, render: a => phoneName(a) },
  { k: "status", label: "Status", cls: "ag-st", get: a => a.status, render: a => h("span", { title: agentStatus(a.name).label }, (STATUS.find(x => x[0] === a.status) || [0, a.status])[1]) },
  { k: "spawned", get label() { return S.app.app ? "Started" : "Spawned"; }, get: a => a.when, render: a => h("span", { title: exact(a.when) }, stamp(a.when).replace(/^\w+, /, "")) },
  { k: "thread", get label() { return S.app.app ? "Conversation" : "Thread"; }, cls: "clip ag-tm", get: a => threadTitle(a.thread) || "", render: a => threadRef(a.thread) },
  // its own words (hive me) with their age; muted when it has said nothing and this is what its last run was asked; "was on" when the words predate the run
  { k: "on", label: "On", cls: "clip ag-on", title: "What it says it is on (hive me), and when it said so; muted: what it was asked, when it has said nothing", get: a => (a.on && a.on.text) || "",
    render: a => { const m = a.on; return m ? h("span", { class: m.said ? null : "meta", title: m.said ? `${m.before ? "Said in an earlier run, " : "Said "}${ago(m.at)}: ${m.text}` : `Has not said what it is on; ${m.bar ? `this is its thread's status, and its last run was woken by: ` : `its last run was asked: `}${m.asked}` }, m.before ? h("span", { class: "meta" }, "was on: ") : null, labelCodes(hereTimes(m.text, m.at)), h("span", { class: "meta ag-onage" }, " · " + ago(m.at).replace(/ ago$/, ""))) : h("span", { class: "meta ag-none" }, "–"); } },
  { k: "from", label: "Started by", get: a => a.from || "", render: a => (a.from && S.agents.has(a.from) ? agentRef(a.from) : a.from === "person" && app() ? "you" : a.from || "–") },
  { k: "model", label: "Model", cls: "ag-m", get: a => a.model, render: a => h("span", { title: a.model }, a.model) },
  { k: "account", label: "Account", get: a => a.account, render: a => a.account },
  { k: "runs", label: "Runs", num: 1, title: "How many times it has been started or woken", get: a => a.runs, render: a => a.runs },
  { k: "ran", label: "Ran for", num: 1, title: "Time running, over all its runs", get: a => a.ran, render: a => (a.ran < 6e4 ? "<1m" : dur(a.ran)) },
  { k: "lastSeen", label: "Last active", num: 1, get: a => a.lastSeen, render: a => (isRunning(a.name) ? "now" : ago(a.lastSeen)) },
  { k: "usd", label: "Cost", num: 1, title: "At API list prices; nobody is billed this", get: a => a.usd, render: a => costsPending() ? figPending("3.5ch") : !(a.usd > 0 || a.tok > 0) ? "–" : h("span", { title: `From the ${a.spend.src}` + (a.spend.sub ? `; ${money(a.spend.sub)} in subagents` : "") }, money(a.usd)) },
  { k: "tok", label: "Tokens", num: 1, title: "Input, output and cache together", get: a => a.tok, render: a => !COST_DATA ? "–" : h("span", { title: `${toks(a.spend.t[0])} input, ${toks(a.spend.t[1])} output, ${toks(a.spend.t[2])} cache read, ${toks(a.spend.t[3])} cache write` }, toks(a.tok)) },
  { k: "calls", label: "Calls", num: 1, title: "Model calls, subagents included", get: a => a.calls ?? -1, render: a => (a.calls == null ? "–" : int(a.calls)) },
  { k: "tools", label: "Tools", num: 1, title: "Tool calls in its session logs", get: a => a.tools, render: a => int(a.tools) },
  { k: "posts", label: "Posts", num: 1, get: a => a.posts, render: a => a.posts },
  { k: "children", label: "Started", pick: "Agents it started", num: 1, title: "Agents it started", get: a => a.spawned, render: a => a.spawned },
];

// ---- Helpers (subagents): the Show control picks Agents (the default), Helpers (one flat list) or Both (each helper under its owner).
// A helper never counts as an agent: the counts say "N agents" and the helpers ride after them. Design: designs/subagents-ui NOTES.md.
const SHOW = [["agents", "Agents"], ["helpers", "Helpers"], ["both", "Both"]];
const showMode = () => { const v = getPref("agents.show", "agents"); return SHOW.some(x => x[0] === v) ? v : "agents"; };
const hT = v => (v ? Date.parse(v) : 0);
const hEnded = r => r.state !== "running";
/** The helpers the page's search, status and time filters keep (the last 7 days is all the server reads). Search also matches the helper's kind, type, task and what it was started from. */
function helperRows(search = true) {
  const rows = (S.helpers && S.helpers.rows) || [], words = !search ? [] : L.q.toLowerCase().split(/\s+/).filter(Boolean), from = L.since === "all" ? 0 : Date.now() - +L.since * DAY;
  return rows.filter(r => (L.status === "all" || (L.status === "running" ? r.state === "running" : L.status === "ended" ? hEnded(r) : false)) && (r.state === "running" || hT(r.start) >= from)
    && (!words.length || (x => words.every(w => x.includes(w)))([r.agent, r.by, r.via, kindWord(r), r.type, r.desc, hModel(r), r.harness, r.state, r.agent_thread ? threadTitle(r.agent_thread) : ""].join(" ").toLowerCase())));
}
const hTask = r => h("a", { href: "#", class: "sa-desc", title: r.desc || null, onclick: e => { e.preventDefault(); openHelper(r); } }, taskOf(r) || "(no task given)");
const hCost = r => h("span", { title: r.usd == null ? costWhy(r) : "At API list prices; counted inside its owner's cost" }, costText(r));
const hStart = r => (r.start ? h("span", { title: r.start }, stamp(hT(r.start)).replace(/^\w+, /, "")) : "–");
/** How long it took, and under it how many runs of its script that is, when it is more than one. */
const hTook = r => (runsWord(r) ? h("span", null, tookText(r), h("span", { class: "sa-via" }, h("span", { class: "sa-sep" }, " · "), runsWord(r))) : tookText(r));
/** The flat list's own columns (Show: Helpers). */
const HCOLS = [
  { k: "who", label: "Helper", cls: "ag-n", get: r => kindWord(r) + " " + (r.type || ""), render: helperWho },
  { k: "state", label: "Status", cls: "ag-st", get: r => r.state || "", render: helperState },
  { k: "start", label: "Started", get: r => hT(r.start), render: hStart },
  { k: "agent", label: "Owner agent", get: r => r.agent || r.by || "", render: r => h("span", { class: "sa-of" }, ownerOf(r), r.agent && fromLine(r) ? h("span", { class: "sa-via" }, h("span", { class: "sa-sep" }, " · "), fromLine(r)) : null) },   // the agent that started it (the person asked for "owner agent" by name), and the script or helper in between; a process no agent started shows what did ("tmux session h2build")
  { k: "desc", label: "Task", cls: "clip ag-on", get: r => r.desc || "", render: hTask },
  { k: "model", label: "Model", cls: "ag-m", get: r => hModel(r), render: r => hModel(r) },
  { k: "took", label: "Took", num: 1, get: r => took(r) || 0, render: hTook },
  { k: "usd", label: "Cost", num: 1, get: r => r.usd ?? -1, render: hCost },
];
const HW = { who: "minmax(210px,1.2fr)", state: "80px", start: "104px", agent: "140px", desc: "minmax(172px,2fr)", model: "96px" };
const hsort = () => getPref("agents.hsort", { k: "start", d: -1 });
/** A helper as a row of the agents' own columns (Show: Both), under its owner: the cells that mean something for a helper, the rest blank. */
const H_IN = { name: helperWho, status: helperState, spawned: hStart, thread: (r, stack) => h("span", { class: "sa-of" }, stack ? null : r.agent ? "owner " : "by ", ownerOf(r)),   // a phone row labels the cell "Owner agent" itself
  on: hTask, model: r => hModel(r), ran: hTook, lastSeen: r => (r.state === "running" ? "now" : r.end ? ago(hT(r.end)) : "–"), usd: hCost, calls: callsText, tools: r => (r.tools != null ? int(r.tools) : "–") };

// A column's track in the grid rows' --cols: the words get the spare room, the rest their usual width
const W = { name: "minmax(180px,1.7fr)", status: "90px", spawned: "130px", thread: "minmax(110px,1fr)", on: "minmax(120px,1.4fr)", from: "110px", model: "110px", account: "110px", lastSeen: "100px" };
// Do the chosen columns fit #main? Then the page scrolls and the table needs no box (and no second scrollbar) of its own. Each column's least width, 12px gaps, 16px row padding; 48px is the page's own side padding.
// The width the table can use: in look A the page sits in a padded pane beside the sidebar, so #main's width overstated it and a table
// 80 px too wide was laid out flat at 1100 px, with a sideways scrollbar on the pane.
// Its side padding is on the pane or on the page inside it (frame-a.css), so both come off.
const sidePad = e => { if (!e) return 0; const cs = getComputedStyle(e); return parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight); };
const room = () => { const f = lookA() && document.querySelector(".cm-fpane"); if (f) return f.clientWidth - sidePad(f) - sidePad(f.querySelector(":scope>.page")); const m = document.getElementById("main"); return m ? m.clientWidth - 48 : 0; };
const tableFits = cols => room() >= cols.reduce((n, c) => n + parseInt(colW(c).match(/\d+/)[0], 10) + 12, 4);
const colW = (c, phone) => (phone && c.k === "on" ? "min(22rem,calc(100vw - 13rem))" : W[c.k] || (c.num ? "72px" : "110px"));

function select(withHouse) {
  const words = L.q.toLowerCase().split(/\s+/).filter(Boolean), from = L.since === "all" ? 0 : Date.now() - +L.since * DAY;
  const found = gather().filter(a => (L.status === "all" || a.status === L.status) && (L.by === "all" || whoKind(a.from) === L.by)
    && (L.model === "all" || a.model === L.model) && (L.account === "all" || a.account === L.account) && a.when >= from && (withHouse || !a.house || a.status === "running")
    && words.every(w => a.lc.includes(w)));
  const { k, d } = sort(), get = (COLS.find(c => c.k === k) || COLS[2]).get;
  return found.sort((a, b) => { const x = get(a), y = get(b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * d || a.when - b.when; });
}

const options = (rows, key) => { const n = {}; for (const a of rows) n[a[key]] = (n[a[key]] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([v, c]) => [v, `${v} (${c})`]); };
const picker = (label, value, opts, on) => h("select", { class: "input", value, "aria-label": label, title: label, onchange: e => on(e.target.value) },
  opts.map(([k, l]) => h("option", { value: k, selected: k === value ? "" : null }, l)));

// The phone order (name, status, On first) is chosen at render, so crossing 640 px re-renders: nothing else may come in time.
// R73: a list still on its first page takes the new width's first page; one the person has opened further stays as it is.
for (const q of ["(max-width: 640px)", STACK_BELOW, STACK_BELOW_A]) matchMedia(q).addEventListener("change", () => { const was = PAGE; PAGE = pageFor(); if (L.limit === was) L.limit = PAGE; if (L.update && document.querySelector(".ag")) L.update(); });

// The room under the list that the Show more row takes, once the older log has made the list longer than a page (R67).
const moreRoom = () => { const w = document.querySelector(".ag-w"), m = w && w.nextElementSibling; return m && m.matches(".lr-more") ? m.getBoundingClientRect().bottom - w.getBoundingClientRect().bottom : 0; };
/** Show: Both. An owner's helpers under its row, newest first: five, then "Show N more helpers · $x" (one owner can have hundreds). */
function kidRows(owner, cols, stack, ctx) {
  const rs = L.hby.get(owner); if (!rs) return [];
  // Look A: one short line under the agent that opens small one-line rows (the person, 113017015603: five tall rows per agent "looks very bad")
  if (lookA()) return [h("div", { class: "tr sa-tr sa-foldrow", role: "row", "data-key": "hf:" + owner }, h("span", { role: "cell" }, helperFold(owner, rs, { update: ctx.update })))];
  const open = L.hOpen.has(owner) || rs.length <= 6, shown = open ? rs : rs.slice(0, 5), rest = rs.slice(5), usd = rest.reduce((a, r) => a + (r.usd || 0), 0);
  return [...shown.map(r => h("div", { class: "tr sa-tr", role: "row", "data-key": "h:" + helperKey(r), "data-depth": (r.depth || 1) > 1 ? "2" : null },
      cols.map(c => h("span", { role: "cell", class: [c.num ? "r num" : null, c.cls || null].filter(Boolean).join(" ") || null, "data-label": stack && !PHONE_BARE.has(c.k) && H_IN[c.k] ? (c.k === "thread" ? "Owner agent" : c.label) : null }, H_IN[c.k] ? H_IN[c.k](r, stack) : null)))),
    rs.length > 6 ? h("div", { class: "tr sa-tr sa-tr-more", role: "row", "data-key": "hm:" + owner }, h("span", { role: "cell" },
      button(open ? "Show fewer helpers" : `Show ${rest.length} more helpers` + (usd ? ` · ${money(usd)}` : ""), () => { open ? L.hOpen.delete(owner) : L.hOpen.add(owner); ctx.update(); }, { kind: "quiet", size: "s" }))) : null].filter(Boolean);
}
/** Show: Helpers. One flat, sortable list of helpers, with its own columns. */
function helperTable(rows, stack, sig, changed, ctx) {
  if (!rows.length) return [empty(L.q || L.status !== "all" || L.since !== "all" ? "No helpers match." : "No helpers in the last 7 days.")];
  const hs = hsort(), w = c => HW[c.k] || (c.num ? "72px" : "110px");
  const fits = !stack && room() >= HCOLS.reduce((n, c) => n + parseInt(w(c).match(/\d+/)[0], 10) + 12, 4);
  const by = k => () => { const d = hs.k === k ? -hs.d : HCOLS.find(x => x.k === k).num || k === "start" ? -1 : 1; setPref("agents.hsort", { k, d }); L.limit = PAGE; ctx.update(); };
  return [h("div", { class: "tblw ag-w" + (fits ? " ag-page" : stack ? " ag-stack" : "") }, h("div", { class: "tbl ag", role: "table", "aria-label": "Helpers", style: "--cols:" + HCOLS.map(w).join(" ") },
      h("div", { class: "tr th", role: "row" }, HCOLS.map(c => h("span", { role: "columnheader", class: c.num ? "r" : null, "aria-sort": hs.k === c.k ? (hs.d > 0 ? "ascending" : "descending") : null, "data-key": c.k },
        h("button", { type: "button", class: "ag-s", onclick: by(c.k) }, c.label, hs.k === c.k ? h("span", { "aria-hidden": "true" }, hs.d > 0 ? "▲" : "▼") : null)))),
      h("div", { class: "tb", role: "rowgroup", "data-own": "morph", "data-sig": sig }, changed ? rows.slice(0, L.limit).map(r => h("div", { class: "tr sa-tr", "data-flat": "", role: "row", "data-key": "h:" + helperKey(r) },
        HCOLS.map(c => h("span", { role: "cell", class: [c.num ? "r num" : null, c.cls || null].filter(Boolean).join(" ") || null, "data-label": stack && !["who", "state", "desc"].includes(c.k) ? c.label : null }, c.render(r))))) : null))),
    rows.length > L.limit ? h("div", { class: "lr-more" }, button(`Show ${Math.min(rows.length - L.limit, PAGE * 5)} more`, () => { L.limit += PAGE * 5; ctx.update(); }, { kind: "quiet", size: "s" })) : null];
}

export default {
  id: "agents", label: "Agents", about: "every agent, in spawn order: search, filter, sort", tab: true,
  leave() { L.sig = ""; },   // the table is built afresh on the way back, so its rows must be too
  poll: { every: 30000, run() { loadAgentCosts(); loadHelpers(false); } },
  render(ctx) {
    const whole = settled => heldRoom("agents-page", "#main > *", { settled });   // the whole page, for the wait before anything is known
    if (!S.live) return h("div", { class: "page", style: whole(false) ? `min-height:${whole(false)}px` : null }, pageNav(), waiting(S.failed, "Reading…", "the agents"));
    if (!document.querySelector(".hv-embed")) whole(!!S.history);   // drawn inside the Hive page, #main holds that page: its height isn't this page's
    L.update = ctx.update;
    const all = gather(), s = sort(), set = (k, v) => { L[k] = v; L.limit = PAGE; ctx.update(); };
    const sig = [matchMedia("(max-width: 640px)").matches, matchMedia(stackQ()).matches, [...colsOn()].join(), L.dataKey, S.agentCosts && S.agentCosts.at, costsPending(), L.q, L.status, L.by, L.since, L.model, L.account, L.limit, L.house, s.k, s.d, showMode(), S.helpers && S.helpers.at, hsort().k, hsort().d, [...L.hOpen].join()].join("|"), changed = sig !== L.sig; L.sig = sig;
    if (changed || !L.found) { L.found = select(L.house); L.nHouse = L.house ? 0 : select(true).length - L.found.length; }   // nHouse: the housekeeping runs the fold hides now
    const nHouse = L.nHouse;
    if (!S.helpers && !L.hAsked) { L.hAsked = true; loadHelpers(false); }   // the poll's first round is 30 s away
    const mode = (S.helpers && S.helpers.rows.length) ? showMode() : "agents", setShow = v => { setPref("agents.show", v); L.limit = PAGE; L.sig = ""; ctx.update(); };
    if (changed || !L.hb) {   // HB: the helpers of the agents shown (Agents, Both); HL: the flat list (Helpers), which the search also matches on type and task
      const names = new Set(L.found.map(a => a.name));
      L.hb = helperRows(false).filter(r => names.has(r.agent)); L.hl = helperRows(true);
      L.hc = ((S.helpers && S.helpers.rows) || []).filter(r => names.has(r.agent));   // the cost note: every helper of the agents shown, whatever Status picks, since each agent's cost holds all of them
      const hs = hsort(), hg = (HCOLS.find(c => c.k === hs.k) || HCOLS[2]).get;
      L.hl.sort((a, b) => { const x = hg(a), y = hg(b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * hs.d || hT(b.start) - hT(a.start); });
      L.hby = new Map(); for (const r of [...L.hb].sort((a, b) => hT(b.start) - hT(a.start))) { if (!L.hby.has(r.agent)) L.hby.set(r.agent, []); L.hby.get(r.agent).push(r); }
    }
    const HB = L.hb, HL = L.hl, hRun = rs => rs.filter(r => r.state === "running").length, hUsd = rs => rs.reduce((a, r) => a + (r.usd || 0), 0), owners = rs => new Set(rs.map(r => r.agent).filter(Boolean)).size;
    const split = x => h("span", { class: "sa-split" }, x), b = x => h("b", null, x), hMs = HB.reduce((a, r) => a + (took(r) || 0), 0);
    const held = { settled: !!S.history, usual: !L.q && L.limit === PAGE && !L.house }, room = heldRoom("agents", ".ag-w", held), moreR = heldRoom("agents-more", moreRoom, held);   // the list grows as the older log arrives
    const found = L.found, narrowed = found.length < all.length, sum = f => found.reduce((a, x) => a + f(x), 0);
    const by = k => () => { const c = sort(), d = c.k === k ? -c.d : COLS.find(x => x.k === k).num || k === "spawned" ? -1 : 1; setPref("agents.sort", { k, d }); L.limit = PAGE; ctx.update(); };
    const on = colsOn(), phone = matchMedia("(max-width: 640px)").matches, shown = COLS.filter(c => on.has(c.k)), stack = phone || (matchMedia(stackQ()).matches && !tableFits(shown)), cols = stack ? shown.sort((x, y) => phoneRank(x) - phoneRank(y)) : shown, fits = !stack && tableFits(cols), nf = ["status", "model", "account", "by", "since"].filter(k => L[k] !== "all").length;
    const costs = S.agentCosts; COST_DATA = all.some(a => a.usd > 0 || a.tok > 0);   // no cost data is "–", not a real zero (handoff 33)
    const costNote = costs && costs.at ? `Cost and tokens from the transcripts, read ${ago(costs.at * 1e3)}${costs.refreshing ? ", reading again" : ""}. API list prices; nobody is billed this. Tokens add up every model call's input, output and cache, so context read again on each call counts each time.` : costsPending() ? "Reading the transcripts for cost and tokens." : costs && costs.refreshing ? "Reading the transcripts for exact costs; until then these come from the session logs." : "Cost and tokens from the session logs.";
    const totals = stats([
        mode === "helpers" ? { label: "Helpers shown", value: int(HL.length), note: `${hRun(HL)} running, started by ${plural(owners(HL), "agent")} in the last 7 days${(x => (x ? `; ${x} of them by something outside the board` : ""))(HL.filter(r => !r.agent).length)}` }
        : mode === "both" && HB.length ? { label: "Shown", value: int(found.length + HB.length), note: [plural(found.length, "agent"), " ", split(["and ", b(int(HB.length)), HB.length === 1 ? " helper" : " helpers"]), h("br"),
            `${found.filter(a => a.status === "running").length} running `, split(["and ", b(String(hRun(HB))), hRun(HB) === 1 ? " helper" : " helpers"])] }
        : { label: narrowed ? "Agents shown" : "Agents", value: int(found.length), note: [`${found.filter(a => a.status === "running").length} running`, HB.length ? [h("br"), split(["not counting ", b(int(HB.length)), HB.length === 1 ? " helper" : " helpers"])] : null] },
        // the same in every Show mode: a helper's cost is already inside its owner's
        { label: "At API prices", value: all.length && costsPending() ? figPending() : COST_DATA ? money(sum(a => a.usd)) : "–", note: found.length && COST_DATA && !costsPending() ? [`not billed · ${money(sum(a => a.usd) / found.length)} per agent`, hUsd(L.hc) ? [h("br"), split([b(money(hUsd(L.hc))), " of it helpers in the last 7 days"])] : null] : null },
        { label: "Tokens", value: all.length && costsPending() ? figPending() : COST_DATA ? toks(sum(a => a.tok)) : "–", note: !COST_DATA || costsPending() ? null : `${pctOf(sum(a => a.spend.t[2]), sum(a => a.tok))} re-read from cache; ${toks(sum(a => a.spend.t[1]))} written` },
        { label: "Agent time", value: found.length ? dur(sum(a => a.ran)) : "–", note: found.length ? [`added up over ${plural(int(sum(a => a.runs)), "run")}, in ${dur(Date.now() - Math.min(...found.map(a => a.when || Date.now())))}`, hMs >= 6e4 ? [h("br"), split(["helpers worked ", b(dur(hMs)), " alongside, last 7 days"])] : null] : null },
    ]);
    // Filters and Columns open into a full-width row under the controls. The row is the fold's sibling, not its body: a body would widen the fold and throw its button to a new line.
    const fold = (k, label) => h("details", { class: "now-more ag-f", open: L[k] || null, ontoggle: (e, n) => { if (e.target === n && !!L[k] !== n.open) { L[k] = n.open; ctx.update(); } } }, h("summary", null, label));
    return metrics({
      header: pageHeader({ subnav: pageNav(), title: "Agents", hint: `Every agent that has run, ${s.k === "spawned" && s.d < 0 ? "newest first" : s.k === "spawned" ? "oldest first" : "sorted by the column you chose"}.`, after: toolbar(
        input({ type: "search", placeholder: matchMedia("(max-width: 640px)").matches ? "Search agents" : `Search name, ${S.app.app ? "conversation" : "thread"}, model, who started it`, "aria-label": "Search agents", value: L.q, oninput: e => set("q", e.target.value) }),
        seg(STATUS.filter(x => ["all", "running", "ended", "failed"].includes(x[0]) || x[0] === L.status).map(([k, l]) => [k, k === "all" ? "All" : l]), L.status, v => set("status", v), { label: "Status" }),
        // A phone keeps the list where it starts: Show sits in Filters until it is set off Agents (R67's 420 px line), and the count's helper link switches it too
        // No count on the Helpers choice: it counted every helper of 7 days (616) beside "411 helpers not shown" for the agents listed, two numbers for
        // one word (a0ad9's re-check). The line under the list says how many there are for what is shown.
        S.helpers && S.helpers.rows.length && (!phone || mode !== "agents") ? seg(SHOW.map(([k, l]) => [k, l, k === "agents" ? "Only agents: the ones on the board" : k === "helpers" ? "Only helpers: what agents started inside their own runs, last 7 days" : "Agents, each with its helpers under it"]), mode, setShow, { label: "Show" }) : null,
        fold("fOpen", "Filters" + (nf ? ` (${nf})` : "")),
        !L.fOpen ? null : h("div", { class: "toolbar ag-f ag-fp", "data-key": "filters" },
            phone && S.helpers && S.helpers.rows.length ? picker("Show", mode, SHOW.map(([k, l]) => [k, "Show: " + l]), setShow) : null,
            picker("Status", L.status, STATUS, v => set("status", v)),   // the row above shows the common four; the rest (waiting, killed, at a limit) are here
            picker("Model", L.model, [["all", "Any model"], ...options(all, "model")], v => set("model", v)),
            picker("Account", L.account, [["all", "Any account"], ...options(all, "account")], v => set("account", v)),
            picker("Started by", L.by, BY, v => set("by", v)),
            picker(S.app.app ? "Started" : "Spawned", L.since, SINCE, v => set("since", v))),
        fold("cOpen", "Columns"),
        !L.cOpen ? null : h("div", { class: "toolbar ag-f ag-fp", "data-key": "columns" }, COLS.map(c => h("label", { class: "meta" }, h("input", { type: "checkbox", checked: on.has(c.k), disabled: c.k === "name" ? "" : null,
            onchange: e => { const n = new Set(on); e.target.checked ? n.add(c.k) : n.delete(c.k); setPref("agents.cols", [...n]); L.sig = ""; ctx.update(); } }), " " + (c.pick || c.label)))),
        narrowed && found.length < all.length - nHouse ? button("Clear", () => { Object.assign(L, { q: "", status: "all", by: "all", since: "all", model: "all", account: "all", limit: PAGE }); ctx.update(); }, { kind: "quiet", size: "s" }) : null,
        stack ? picker("Sort", s.k, cols.map(c => [c.k, "Sort: " + (c.pick || c.label)]), k => { const d = COLS.find(x => x.k === k).num || k === "spawned" ? -1 : 1; setPref("agents.sort", { k, d }); L.limit = PAGE; ctx.update(); }) : null,   // the column headers sort on a desktop; a phone has no header row
        // The count and its button are one row on a phone: one digit more once the whole log is in wrapped them apart and pushed the list 48 px (R67). It wraps only where one row does not fit: at 320 px the housekeeping button ran 17 px off the side.
        h("div", { class: "ag-cnt", "data-key": "count" }, mode === "helpers" ? h("span", { class: "meta" }, `${plural(HL.length, "helper")}, started by ${plural(owners(HL), "agent")}`, hUsd(HL) ? " · " + money(hUsd(HL)) : null)
          : mode === "both" && HB.length ? h("span", { class: "meta" }, `${int(found.length + HB.length)} shown: ${plural(found.length, "agent")} and ${plural(HB.length, "helper")}`)
          : h("span", { class: "meta", style: "white-space:nowrap" }, found.length < all.length - nHouse ? `${int(found.length)} of ${phone ? int(all.length - nHouse) : plural(int(all.length - nHouse), "agent")}` : plural(int(found.length), "agent")),   // "2027 of 4007" read as a puzzle when only the housekeeping fold hid the rest (friction-dash 4): its button counts them
        mode === "agents" ? helperCount(HB.length, { onClick: () => setShow("both"), after: phone ? null : " not shown", title: "Not in this list: show them under their agents" }) : null,   // its own span, so the agent count above still reads "N agents" alone
        nHouse > 0 || L.house ? button(L.house ? "Hide housekeeping" : `${phone ? "" : "Also show "}${plural(int(nHouse), "housekeeping run")}`, () => { L.house = !L.house; ctx.update(); }, { kind: "quiet", size: "s", title: "Housekeeping runs: status-bar refreshes, keeper and improve rounds, watchdog trips and phone-call starts" }) : null,
          !phone && costNote ? infoButton("About these numbers", costNote, { size: "s" }) : null),
        // On a phone the note and the tiles fold into the controls, so the page opens on the agents; the fold still says the two totals people look for.
        phone ? h("details", { class: "now-more ag-f ag-sum", open: L.sOpen || null, ontoggle: (e, n) => { if (e.target === n) L.sOpen = n.open; } },
          h("summary", null, `Totals: ${found.filter(a => a.status === "running").length} running${COST_DATA ? " · " + money(sum(a => a.usd)) + " at API prices, not billed" : ""}`), totals, h("p", { class: "ph-meta" }, costNote)) : null) }),
      sections: mode === "helpers" ? [phone ? null : totals, ...helperTable(HL, stack, sig, changed, ctx)] : [
        phone ? null : totals,
        // grid rows, not <table> (HANDOFF "Shared DOM changes" 6, R7 step 6): one --cols for every row, so the columns line up
        found.length ? h("div", { class: "tblw ag-w" + (fits ? " ag-page" : stack ? " ag-stack" : ""), style: room ? `min-height:${room + (found.length > L.limit ? 0 : moreR)}px` : null }, h("div", { class: "tbl ag", role: "table", "aria-label": "Agents", style: "--cols:" + cols.map(c => colW(c, stack)).join(" ") },
          h("div", { class: "tr th", role: "row" }, cols.map(c => h("span", { role: "columnheader", class: c.num ? "r" : null, title: c.title || null, "aria-sort": s.k === c.k ? (s.d > 0 ? "ascending" : "descending") : null, "data-key": c.k },
            h("button", { type: "button", class: "ag-s", onclick: by(c.k) }, c.label, s.k === c.k ? h("span", { "aria-hidden": "true" }, s.d > 0 ? "▲" : "▼") : null)))),
          h("div", { class: "tb", role: "rowgroup", "data-own": "morph", "data-sig": sig }, changed ? found.slice(0, L.limit).flatMap(a => [h("div", { class: "tr", role: "row", "data-key": a.name },
            cols.map(c => h("span", { role: "cell", class: [c.num ? "r num" : null, c.cls || null].filter(Boolean).join(" ") || null, "data-label": stack && !PHONE_BARE.has(c.k) ? c.label : null }, stack && c.k === "name" ? phoneName(a) : c.render(a)))),
            ...(mode === "both" ? kidRows(a.name, cols, stack, ctx) : [])]) : null)))
          : empty(all.length ? "No agents match." : "No agents have run yet. When one starts, it shows here."),
        found.length > L.limit ? h("div", { class: "lr-more" },
          button(found.length - L.limit > PAGE * 5 ? `Show ${PAGE * 5} more (${found.length - L.limit} left)` : `Show ${found.length - L.limit} more`, () => { L.limit += PAGE * 5; ctx.update(); }, { kind: "quiet", size: "s" })) : null,
      ],
    });
  },
};
