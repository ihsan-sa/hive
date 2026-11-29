// Look A's Hive page (dash-rethink frames p05a-p05e, thread 11281131e5a7): Working, History, Usage and Machine, each at #now/<tab>.
// Drawn by views/now.js in the app look only; the classic look and the developer route keep their pages. CSS: css/hive-a.css.
import { h } from "../core/dom.js";
import { S, SYS, can, jget, post, loadApp } from "../core/store.js";
import { threadTitle, agentCard, displayText, labelCodes, plainStep, weekNow, sessionNewer, liveHelpersBy } from "../core/model.js";
import { now, dur, clock, dayName, firstSentence, plural, fix, LOC, DAY, MIN } from "../core/format.js";
import { href, agentHref, threadHref } from "../core/router.js";
import { railSay } from "../core/foci.js";
import { button, waiting } from "../ui/kit.js";
import { killButton } from "../actions.js";
import { hiveStopped } from "../ui/shell.js";
import { loadTiers, allPaused, pauseAll, resumeAll, PAUSE_SAYS } from "../ui/worktiers.js";
import { nowSay, askedLine, onWords, forYouRows } from "./now.js";

const TABS = [["working", "Working"], ["history", "History"], ["usage", "Usage"], ["machine", "Machine"]];
export const tabOf = arg => (TABS.some(x => x[0] === arg) ? arg : "working");
const V = { open: null, span: "day", more: 0, ctx: null };   // open: the agent whose card is up

export function closeCard() { if (!V.open) return false; V.open = null; V.ctx && V.ctx.update(); return true; }
export function leaveHive() { V.open = null; V.more = 0; }

// One read per address: kept for `every` ms, asked again on the next draw after that (the live poll redraws the page).
const R = {};
function read(url, every, ctx) {
  const r = R[url] || (R[url] = { at: 0, data: null, failed: false, busy: false });
  if (!r.busy && Date.now() - r.at >= every) {
    r.busy = true;
    jget(url).then(v => { r.data = v; r.failed = false; }, () => { r.failed = true; }).finally(() => { r.at = Date.now(); r.busy = false; ctx.update(); });
  }
  return r;
}

const talk = th => (th ? h("a", { class: "hv-talk", href: threadHref(th) }, threadTitle(th)) : null);

// ---- Working ----
/** The line an agent is known by: what it says it is on, else who asked, else its conversation. */
function doingOf(a) {
  const say = nowSay(a), task = S.byId[a.post];
  if (say) { const [lead, text] = onWords(say); return { lead: say.own && lead !== "on " ? lead : "", text: labelCodes(text), say }; }
  return { lead: "", text: askedLine(task, a.from) || (a.thread ? threadTitle(a.thread) : "Working"), say: null };
}
const modelOf = a => { const m = (agentCard(a.name)[0] || {}).short; return m || null; };

function runList() {
  const t = now(), waits = new Set(forYouRows(t).map(r => r.key));
  const isWorking = a => a.alive && t - (a.last || 0) * 1e3 < 3 * MIN, group = a => (isWorking(a) ? 0 : a.alive ? 1 : 2);
  // The same order the page always had: waiting on the person first, then working (longest up first), quiet (least quiet first), gone.
  const rows = [...S.live.agents].sort((a, b) => (waits.has(b.thread) - waits.has(a.thread)) || group(a) - group(b) || (group(a) ? (b.last || 0) - (a.last || 0) : (a.since || 0) - (b.since || 0)) || String(a.name).localeCompare(String(b.name)));
  return { rows, waits, t };
}

function pauseRow(ctx) {
  const stop = hiveStopped(), mayTier = can("tier");
  if (mayTier) loadTiers(ctx.update);
  const held = mayTier && !stop && allPaused();
  const row = (say, control, title) => h("div", { class: "hv-pause", "data-key": "pause" }, say ? h("span", { title: title || null }, say) : null, control);
  if (held) return row("All work is paused", button("Resume", () => resumeAll(ctx.update), { cls: "hv-btn hv-resume" }), PAUSE_SAYS);
  if (stop && stop.why === "off") return row("The Hive is paused", can("config") ? button("Resume", async () => { await post("/api/starter", { do: "start" }); await new Promise(r => setTimeout(r, 4000)); await loadApp(); ctx.update(); }, { cls: "hv-btn hv-resume" }) : null);
  if (stop) return row("New agents wait for the usage limit" + (stop.until ? " until " + clock(stop.until) : ""), button("Usage", null, { cls: "hv-btn", href: href("now", "usage") }));
  return mayTier ? row(null, button("Pause", () => pauseAll(ctx.update), { cls: "hv-btn hv-pauseb", title: PAUSE_SAYS })) : null;
}

function agentLi(a, { waits, t }, helpers, ctx) {
  const d = doingOf(a), asks = waits.has(a.thread), model = modelOf(a), n = (helpers.get(a.name) || []).length;
  const open = () => { V.open = V.open === a.name ? null : a.name; ctx.update(); };
  const tone = !a.alive ? "gone" : t - (a.last || 0) * 1e3 < 3 * MIN ? "working" : "quiet";
  const task = S.byId[a.post], asked = askedLine(task, a.from);
  return h("li", { class: "hv-agent", "data-key": a.name, "data-name": a.name, "data-state": asks ? "asks" : tone, "data-open": V.open === a.name ? "" : null,
    onclick: e => { if (!e.target.closest("a, button")) open(); } },
    h("span", { class: "hv-mark", "data-tone": tone, role: "img", "aria-label": tone === "gone" ? "Its process is gone" : tone === "quiet" ? "Quiet" : "Working" }),
    h("div", { class: "hv-main" },
      h("button", { type: "button", class: "hv-title", "aria-expanded": String(V.open === a.name),
        title: [d.say && d.say.own ? "Its own words" : null, asked && d.say ? asked : null, a.doing ? "Last step: " + a.doing : null].filter(Boolean).join("\n") || null, onclick: open },
        d.lead ? h("span", { class: "hv-lead" }, d.lead) : null, ...(d.say ? [].concat(railSay(d.text, 200)) : [d.text])),
      h("div", { class: "hv-sub" }, h("span", { class: "hv-who" }, a.name),
        a.thread ? [" · in ", talk(a.thread)] : null,
        model ? h("span", { class: "meta now-model" }, " · " + model) : null,   // the person asked for the model in the list (11062230cb09)
        n ? " · " + plural(n, "helper") : null,
        asks ? h("span", { class: "hv-asks" }, " · waits on you") : null,
        tone === "gone" ? " · process gone" : null)),
    h("span", { class: "hv-up" }, dur(t - a.since * 1e3)),
    h("span", { class: "hv-acts" }, asks ? button("Answer", null, { cls: "hv-btn hv-primary now-answer", href: threadHref(a.thread) }) : null,
      a.alive ? h("span", { class: "now-stop" }, stopWord(a.name)) : null));
}
/** The Stop the frames draw, with the word; the same confirm window as everywhere (actions.js killButton). */
function stopWord(name) {
  const b = killButton(name); if (!b) return null;
  b.classList.add("hv-btn", "hv-stop"); b.removeAttribute("data-size"); b.setAttribute("data-kind", "word");
  b.replaceChildren("Stop");
  return b;
}

function working(ctx) {
  const L = runList(), helpers = liveHelpersBy();
  return [pauseRow(ctx), L.rows.length ? h("ul", { class: "hv-agents", "aria-label": "Running agents" }, L.rows.map(a => agentLi(a, L, helpers, ctx)))
    : h("p", { class: "hv-none" }, "No agents are working right now.")];
}

// ---- The agent card ----
function card(ctx) {
  const a = V.open && S.live.agents.find(x => x.name === V.open);
  if (!a) { V.open = null; return null; }
  const d = doingOf(a), rows = [["Conversation", talk(a.thread) || "None"], ["Doing", d.lead + d.text], ["Model", modelOf(a)], ["Running for", dur(now() - a.since * 1e3)]].filter(r => r[1]);
  const r = read("/api/agent?name=" + encodeURIComponent(a.name), 5000, ctx);
  const steps = (Array.isArray(r.data) ? r.data : []).filter(x => x.k === "tool" && x.x).slice(-6);
  return h("aside", { class: "hv-card", "data-key": "card:" + a.name, "aria-label": "Agent " + a.name },
    h("header", null, h("div", { class: "hv-cardid" }, h("b", null, a.name), h("span", { class: "hv-cardstate" }, !a.alive ? "process gone" : now() - (a.last || 0) * 1e3 < 3 * MIN ? "working" : "quiet")),
      h("span", { class: "hv-grow" }),
      button("Open full width", null, { kind: "icon", icon: "expand", cls: "hv-ic hv-full", href: agentHref(a.name) }),
      button("Close", () => closeCard(), { kind: "icon", icon: "close", cls: "hv-ic hv-close" })),
    h("div", { class: "hv-cardbody" },
      h("dl", null, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])),
      h("section", null, h("h3", null, "Last steps"),
        steps.length ? h("ol", null, steps.map(x => h("li", null, h("time", null, x.t ? clock(x.t * 1e3) : ""), h("span", { title: x.x }, labelCodes(plainStep(x.x))))))
          : h("p", { class: "hv-none" }, r.failed ? "Couldn't read its steps. It keeps trying." : r.data ? "No steps yet." : "Reading…")),
      a.alive && can("stop") ? h("div", null, stopWord(a.name)) : null));
}

// ---- History: how each run ended, newest first ----
const dayKey = t => new Date(t).toDateString();
const longDay = t => new Date(t).toLocaleDateString(LOC, { weekday: "long", month: "short", day: "numeric" });
const weekStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const PAGE = 60;
function history(ctx) {
  const t = now(), week = V.span === "week";
  const ends = S.posts.filter(p => p.reason && !SYS.has(p.from) && p.from !== "person").reverse();   // reason: the Done:/Waiting: line a run ends on
  const head = p => (week ? (weekStart(p.t) === weekStart(t) ? "This week" : weekStart(p.t) === weekStart(weekStart(t) - DAY) ? "Last week" : "Week of " + dayName(weekStart(p.t)))
    : dayKey(p.t) === dayKey(t) ? "Today" : dayKey(p.t) === dayKey(new Date(t).setHours(0, 0, 0, 0) - 1) ? "Yesterday" : longDay(p.t));
  const groups = [];
  for (const p of ends.slice(0, PAGE * (V.more + 1))) { const k = head(p); if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, rows: [] }); groups[groups.length - 1].rows.push(p); }
  const line = p => { const s = String(p.reason || "").replace(/^done:\s*/i, "") || firstSentence(displayText(p)); return s.charAt(0).toUpperCase() + s.slice(1); };
  const pick = (v, label) => h("button", { type: "button", "aria-pressed": String(V.span === v), onclick: () => { V.span = v; V.more = 0; ctx.update(); } }, label);
  return [h("div", { class: "hv-span", role: "group", "aria-label": "Group by", "data-key": "span" }, pick("day", "Day"), pick("week", "Week")),
    groups.map(g => h("section", { class: "hv-day", "data-key": "d:" + g.k }, h("h3", null, g.k), h("ul", null, g.rows.map(p => {
      const text = labelCodes(line(p));
      return h("li", { "data-key": p.id || p.t + p.from },
        h("time", { title: dayName(p.t) + " " + clock(p.t) }, week ? new Date(p.t).toLocaleDateString(LOC, { weekday: "short" }) : clock(p.t)),
        h("span", { class: "hv-line" }, h("a", { class: "hv-result", href: threadHref(p.th) }, text), " · ", talk(p.th)),
        h("a", { class: "hv-by", href: agentHref(p.from) }, p.from));
    })))),
    ends.length > PAGE * (V.more + 1) ? h("div", null, button("Show earlier", () => { V.more++; ctx.update(); }, { cls: "hv-btn" })) : null,
    ends.length ? null : h("p", { class: "hv-none" }, "No finished work yet.")];
}

// ---- Usage: each Claude login's week ----
const weekday = t => new Date(t).toLocaleDateString(LOC, { weekday: "long" }) + " " + clock(t);
function usage(ctx) {
  if (!S.usage) return waiting(false, "Reading…", "usage");
  const logins = S.usage.logins || [], t = now();
  return [logins.length ? h("ul", { class: "hv-logins", "aria-label": "Weekly use by login" }, logins.map(l => {
    const used = weekNow(l, t), w = l.limits && l.limits.seven_day;
    const reset = w && sessionNewer(l) && w.r * 1e3 > t ? w.r * 1e3 : l.resets && l.resets.weekly && l.resets.weekly * 1e3 > t ? l.resets.weekly * 1e3 : null;
    const pc = used == null ? null : Math.round(Math.min(100, Math.max(0, used)));
    return h("li", { "data-key": "l:" + l.name },
      h("div", { class: "hv-loginrow" }, h("span", { class: "hv-login" }, l.name || "Claude"), h("span", { class: "hv-plan" }, [l.plan, l.paused ? "paused" : null].filter(Boolean).join(" · ")),
        h("span", { class: "hv-grow" }), h("span", { class: "hv-reset" }, used == null ? "Not read yet" : reset ? "Resets " + weekday(reset) : "")),
      h("div", { class: "hv-bar", role: "meter", "aria-label": (l.name || "Claude") + " weekly use", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": pc == null ? null : String(pc),
        title: pc == null ? null : pc + "% of the week used" }, h("i", { style: `width:${pc || 0}%` })));
  })) : h("p", { class: "hv-none" }, "No logins to show."),
    h("div", null, h("a", { class: "hv-more", href: href("usage") }, "All usage"))];
}

// ---- Machine ----
const size = gib => (gib >= 1024 ? fix(gib / 1024, 1) + " TB" : Math.round(gib) + " GB");
function machine(ctx) {
  if (!can("read")) return h("p", { class: "hv-none" }, "This sign-in can't see the machine.");
  const jobs = read("/api/jobs", 10000, ctx), root = read("/api/rootwarden", 15000, ctx);
  if (!jobs.data && !root.data) return waiting(jobs.failed && root.failed, "Reading…", "the machine");
  const machine = (jobs.data && jobs.data.machine) || {}, mem = machine.mem, disks = machine.disks || [];
  const rows = [];
  if (mem && mem.MemTotal) rows.push(["Memory", `${size((mem.MemTotal - mem.MemAvailable) / 1024)} of ${size(mem.MemTotal / 1024)} in use`]);
  for (const d of disks) rows.push([disks.length > 1 && d.name !== "home" ? "Disk " + d.name : "Disk", `${size(d.used)} of ${size(d.total)} in use`]);
  const units = (root.data && root.data.units) || [];
  const since = s => { const m = /(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC/.exec(s || ""); return m ? Date.parse(`${m[1]}T${m[2]}Z`) : null; };
  const mark = u => (u.state === "failed" || (u.result && u.result !== "success") ? "failed" : u.sub === "running" ? "running" : "idle");
  return [rows.length ? h("dl", { class: "hv-facts" }, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])) : h("p", { class: "hv-none" }, jobs.failed ? "Couldn't read the machine. It keeps trying." : "Reading…"),
    units.length ? h("section", { class: "hv-root" }, h("h3", null, "Root jobs"), h("ul", null, units.map(u => {
      const m = mark(u), at = since(u.since);
      return h("li", { "data-key": u.name, "data-mark": m },
        h("span", { class: "hv-umark", role: "img", "aria-label": m === "failed" ? "Failed" : m === "running" ? "Running" : "Idle" }),
        h("span", { class: "hv-unit" }, u.name.replace(/\.service$/, "")),
        h("span", { class: "hv-ustate" }, m),   // the mark's own word: systemd's "dead" for a job that is only between runs read as broken (live check, 11-29)
        h("span", { class: "hv-since" }, at ? "since " + (dayKey(at) === dayKey(now()) ? clock(at) : dayName(at)) : ""));
    }))) : null];
}

const BODY = { working, history, usage, machine };
export function hivePage(ctx) {
  V.ctx = ctx;
  const tab = tabOf(ctx.arg);
  if (tab !== "working") V.open = null;
  const aside = V.open ? card(ctx) : null;
  return h("div", { class: "page la-hive", "data-width": "hive", "data-tab": tab, "data-card": aside ? "" : null },
    h("div", { class: "hv-col" },
      h("header", { class: "hv-head" }, h("h1", null, "Hive"),
        h("nav", { "aria-label": "Hive" }, TABS.map(([id, label]) => h("a", { href: href("now", id), "aria-current": id === tab ? "page" : null }, label)))),
      h("div", { class: "hv-body", "data-key": "body:" + tab }, S.live ? BODY[tab](ctx) : waiting(S.failed, "Reading the board…", "the board"))),
    aside);
}
