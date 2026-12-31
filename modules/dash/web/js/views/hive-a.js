// Look A's Hive page (dash-rethink frames p05a-p05e, thread 11281131e5a7): Working, History, Agents, Usage and Machine, each at #now/<tab>.
// Agents holds three pages drawn inside it: Lineage (the map), Timeline and All agents, at #now/lineage, #now/timeline and #now/all-agents.
// One address per page (rung 7a, drive_looka_routes): the Working tab links to #now and the Agents tab to the page open in it; #now/working
// and #now/agents still open, but no link uses them.
// Drawn by views/now.js in the app look only; the classic look and the developer route keep their pages. CSS: css/hive-a.css.
import { h, lit, titled, tr } from "../core/dom.js";
import { S, SYS, OUTSIDE, can, getPref, setPref, jget, post, loadApp, loadAgentCosts, loadHelpers, olderMissing } from "../core/store.js";
import { threadTitle, agentCard, displayText, labelCodes, whoWord, whoName, plainStep, liveHelpersBy, liveHelpers, liveLoose, helpersOf, costsPending, modelName, sEnd, spendSince, toksSince, fileInfo } from "../core/model.js";
import { helperFold, helperKey, alsoRunning, inLine, runsOn } from "../ui/helpers.js";
import { now, ago, dur, clock, dayName, firstSentence, mdPlain, plural, fix, money, toks, int, LOC, DAY, MIN } from "../core/format.js";
import { hereTimes } from "../core/localtime.js";
import { needsKinds, needsKnown, needsHref } from "../core/needs.js";
import { href, agentHref, threadHref } from "../core/router.js";
import { railSay, focusOf, focusName, focusById, trackOf } from "../core/foci.js";
import { button, waiting, figPending, icon, staleNote, seg } from "../ui/kit.js";
import { chart } from "../ui/chart.js";
import { usageGraph } from "../ui/usagegraph.js";
import { killButton, askStopLine } from "../actions.js";
import { loginRow, leftAnswer, runsLine, says, providerRow } from "./usage.js";
import { planChoice } from "../ui/plans.js";
import { hiveStopped } from "../ui/shell.js";
import { laPhone } from "../ui/looka.js";
import { loadTiers, allPaused, pauseAll, resumeAll, PAUSE_SAYS, pauseOf, askPause } from "../ui/worktiers.js";
import { nowSay, askedLine, onWords, forYouRows } from "./now.js";
import agentsView, { agentRows } from "./agents.js";
import meshView from "./mesh.js";
import timelineView from "./timeline.js";

const TABS = [["working", "Working"], ["history", "History"], ["agents", "Agents"], ["usage", "Usage"], ["machine", "Machine"]];
// The Agents tab's own pages: [address, name, the view drawn inside the tab].
const SUBS = [["lineage", "Lineage", meshView], ["timeline", "Timeline", timelineView], ["all-agents", "All agents", agentsView]];
export const tabOf = arg => (TABS.some(x => x[0] === arg) ? arg : SUBS.some(x => x[0] === arg) ? "agents" : "working");
const V = { openAt: 0, open: null, span: "day", earlier: false, more: 0, ctx: null, sub: "lineage", emb: null };   // open: the agent whose card is up; sub: the Agents page last open; emb: the view drawn inside it now

export function closeCard() { if (V.emb && V.emb.escape && V.emb.escape()) return true; if (!V.open) return false; V.open = null; V.ctx && V.ctx.update(); return true; }
export const leaveEmbed = () => embed(null, null);   // the classic look draws no Agents tab, so a switch of look leaves its page
export function leaveHive() { V.open = null; V.earlier = false; V.more = 0; M.n = 25; embed(null, null); }
/** Enters the view drawn inside the Agents tab and leaves the one before, as the router does for a page of its own (its live feed, its timers). */
function embed(view, ctx) {
  if (V.emb === view) return;
  clearInterval(V.pt); V.pt = 0;
  if (V.emb && V.emb.leave) V.emb.leave();
  V.emb = view;
  if (view && view.enter) view.enter(ctx);
  if (view && view.poll) { view.poll.run(ctx); V.pt = setInterval(() => { if (!document.hidden) view.poll.run(ctx); }, view.poll.every); }   // its own reads, as the router runs them for a page of its own
}
/** The deck controls of the page drawn inside the Agents tab (deck/control.js asks the open view for them). */
export const embDeck = () => V.emb && V.emb.deck;
/** The Agents tab's page name, for the window title. */
export const hiveTitle = arg => { const t = tabOf(arg); return t === "agents" ? (SUBS.find(x => x[0] === (SUBS.some(x => x[0] === arg) ? arg : V.sub)) || [])[1] : (TABS.find(x => x[0] === t) || [])[1]; };
function agentsTab(ctx) {
  const [id, , view] = SUBS.find(x => x[0] === V.sub);
  embed(view, ctx);
  return [h("nav", { class: "hv-subs", "aria-label": "Agents", "data-key": "subs" }, SUBS.map(([k, label]) => h("a", { href: href("now", k), "data-key": k, "aria-current": k === id ? "page" : null }, label))),
    h("div", { class: "hv-embed", "data-sub": id, "data-key": "emb:" + id }, view.render(ctx))];
}

// One read per address: kept for `every` ms, asked again on the next draw after that (the live poll redraws the page).
// Each visit to a Hive address asks its tab's reads again, as each visit to a classic page does, so a failed refresh shows when the tab opens.
// (#progress and #ledger both land on History: the visit counts even when the tab doesn't change.)
addEventListener("hashchange", () => { if (/^#now(\/|$)/.test(location.hash) && V.ctx) { V.openAt = Date.now(); V.ctx.update(); } });
const R = {};
function read(url, every, ctx) {
  const r = R[url] || (R[url] = { at: 0, data: null, failed: false, busy: false });
  if (!r.busy && (Date.now() - r.at >= every || r.at < V.openAt)) {
    r.busy = true;
    jget(url).then(v => { r.data = v; r.failed = false; }, () => { r.failed = true; }).finally(() => { r.at = Date.now(); r.busy = false; ctx.update(); });
  }
  return r;
}
/** Asks the reads that failed again now, and the page inside the Agents tab its own: app.js calls it soon after a failed read and when the Hive is back, so a "couldn't refresh" note goes within about 10 s of the reads working. */
export function retryHive(ctx) {
  for (const r of Object.values(R)) if (r.failed) r.at = 0;
  if (V.emb) { if (V.emb.poll) V.emb.poll.run(ctx); if (V.emb.back) V.emb.back(ctx); }
  ctx.update();
}

const talk = th => (th ? h("a", { class: "hv-talk", href: threadHref(th) }, titled(threadTitle(th))) : null);

// ---- Working ----
/** The line an agent is known by: what it says it is on in this run, else who asked, else its conversation. A line it wrote before this run is
 *  old work beside a working dot (a4e94, 122702182358), and an agent with no line of its own had
 *  the conversation's status, the same words on every agent in it (12270417ee58): in both cases the row gives the conversation's name and keeps the line in the hover. */
function doingOf(a) {
  const say = nowSay(a), task = S.byId[a.post];
  if (say && (!say.own || say.before) && a.thread) return { lead: "", text: threadTitle(a.thread), say: null, was: say, chat: true };
  if (say) { const [lead, text] = onWords(say); return { lead: say.own && lead !== "on " ? lead : "", text: labelCodes(text), say }; }
  const by = askedLine(task, a.from);
  return { lead: "", text: by || (a.thread ? threadTitle(a.thread) : "Working"), say: null, chat: !by && !!a.thread };   // chat: the line is the conversation's name, so the small line under it doesn't say it again
}
/** A step's words: the app's own ("Reading files", "Editing notes.md") are looked up in the reader's language; a line the agent wrote is drawn as written. */
const APP_STEP = /^(?:(?:Reading|Editing|Writing) \S+\.\w{1,10}$|Using the \S+ skill$|Delegating: )/;
const stepWords = (x, say = s => s) => { const s = plainStep(x); return s === x && !APP_STEP.test(x) ? lit(say(s)) : say(s); };
/** The first sentence of what was asked, as it was written. */
const askWords = a => { const t = hereTimes(firstSentence(a.ask || "")); return t ? lit(labelCodes(t)) : "An ask"; };
/** Under a conversation's name: what the agent said before this run, marked as that, else its last step. The hover had both, and a phone has no hover (design check 12-30, A4). */
function wasLine(d, a) {
  if (!d.chat) return null;
  const own = d.was && d.was.own, text = own ? labelCodes(d.was.text) : a.doing ? plainStep(a.doing) : "";
  return text ? h("div", { class: "hv-sub hv-was" }, own ? [h("span", null, "Before this run"), ": "] : null, h("span", { "data-content": "" }, own ? lit(text) : stepWords(a.doing))) : null;
}
const modelOf = a => { const m = (agentCard(a.name)[0] || {}).short; return m || null; };

function runList() {
  const t = now(), waits = new Map(forYouRows(t).map(r => [r.key, r.t]));
  const isWorking = a => a.alive && t - (a.last || 0) * 1e3 < 3 * MIN, group = a => (isWorking(a) ? 0 : a.alive ? 1 : 2);
  // The same order the page always had: waiting on the person first, then working (longest up first), quiet (least quiet first), gone.
  const rows = [...S.live.agents].sort((a, b) => (waits.has(b.thread) - waits.has(a.thread)) || group(a) - group(b) || (group(a) ? (b.last || 0) - (a.last || 0) : (a.since || 0) - (b.since || 0)) || String(a.name).localeCompare(String(b.name)));
  return { rows, waits, t };
}

function pauseRow(ctx) {
  const stop = hiveStopped(), mayTier = can("tier");
  if (mayTier) loadTiers(ctx.update);
  const held = mayTier && !stop && allPaused();
  // One line over the agents: how many run, and Pause beside it. The totals are on the Usage tab (design round 12-22, change 3).
  const running = S.live.agents.filter(a => a.alive).length, nh = liveHelpers().length;
  const count = running || nh ? h("span", { class: "hv-run", "data-key": "run", "data-n": String(running) }, h("b", null, `${int(running)} running`), nh ? [" · ", h("span", null, plural(nh, "helper"))] : null) : null;
  const row = (say, control, title) => h("div", { class: "hv-pause", "data-key": "pause" }, h("div", { class: "hv-stand" }, count, say ? h("span", { class: "hv-say", title: title || null }, say) : null), control);
  if (held) return row("All work is paused", button("Resume", () => resumeAll(ctx.update), { cls: "hv-btn hv-resume" }), PAUSE_SAYS);
  if (stop && stop.why === "off") return row("The Hive is paused", can("config") ? button("Resume", async () => { await post("/api/starter", { do: "start" }); await new Promise(r => setTimeout(r, 4000)); await loadApp(); ctx.update(); }, { cls: "hv-btn hv-resume" }) : null);
  if (stop) return row("New agents wait for the usage limit" + (stop.until ? " until " + clock(stop.until) : ""), button("Usage", null, { cls: "hv-btn", href: href("now", "usage") }));
  return mayTier ? row(null, button("Pause", () => pauseAll(ctx.update), { cls: "hv-btn hv-pauseb", title: PAUSE_SAYS })) : count ? row(null, null) : null;
}

function agentLi(a, { waits, t }, helpers, ctx, also) {
  const d = doingOf(a), asks = waits.has(a.thread), model = modelOf(a), kids = runKids(a, helpers);
  const open = () => { V.open = V.open === a.name ? null : a.name; ctx.update(); };
  const tone = !a.alive ? "gone" : t - (a.last || 0) * 1e3 < 3 * MIN ? "working" : "quiet";
  const task = S.byId[a.post], asked = askedLine(task, a.from);
  return h("li", { class: "hv-agent", "data-key": a.name, "data-name": a.name, "data-state": asks ? "asks" : tone, "data-open": V.open === a.name ? "" : null,
    onclick: e => { if (!e.target.closest("a, button")) open(); } },
    h("span", { class: "hv-mark", "data-tone": tone, role: "img", "aria-label": tone === "gone" ? "Its process is gone" : tone === "quiet" ? "Quiet" : "Working" }),
    h("div", { class: "hv-main" },
      h("button", { type: "button", class: "hv-title", "aria-expanded": String(V.open === a.name),
        // Each line is put into the reader's language on its own: the four joined together match no line in the language files.
        title: [d.was ? `${d.was.own ? `${tr("Before this run")}, ${tr(ago(d.was.at))}` : tr("The conversation's status")}: ${labelCodes(d.was.text)}` : null,
          d.say && d.say.own ? [tr("Its own words"), tr(ago(d.say.at)), d.say.before ? tr("before this run") : null].filter(Boolean).join(", ") : null,
          asked && (d.say || d.was) ? tr(asked) : null, a.doing ? tr("Last step: " + a.doing) : null].filter(Boolean).join("\n") || null, onclick: open },
        d.lead ? h("span", { class: "hv-lead" }, d.lead) : null, d.say ? lit(railSay(d.text, 200)) : d.chat ? titled(d.text) : d.text),
      wasLine(d, a),
      h("div", { class: "hv-sub" }, h("span", { class: "hv-who" }, a.name),
        a.thread && !d.chat ? [" · in ", talk(a.thread)] : null,
        model ? h("span", { class: "meta now-model" }, " · ", model) : null,   // the person asked for the model in the list (11062230cb09)
        also && also.length ? " · also on " + also.join(", ") : null,
        asks ? h("span", { class: "hv-asks" }, waits.get(a.thread) < (a.since || 0) * 1e3 ? " · an older question here is still open" : " · waiting for you") : null,   // it runs, so an ask from before this run isn't what it is stopped on
        tone === "gone" ? " · process gone" : null)),
    h("span", { class: "hv-up" }, dur(t - a.since * 1e3)),
    h("span", { class: "hv-acts" }, asks ? button("Answer", null, { cls: "hv-btn hv-primary now-answer", href: threadHref(a.thread) }) : null,
      a.alive ? h("span", { class: "now-stop" }, stopWord(a.name)) : null),
    // its helpers under it, one short line (the person, 11301457268e "have helpers appear here", 113017015603 "this looks very bad"): running ones listed, this run's ended ones a click away
    kids.length ? h("div", { class: "hv-kids" }, helperFold(a.name, kids, { update: ctx.update })) : null);
}
/** This run's helpers: the running ones, and those that ended since the agent started (from the full list, loaded once a minute while Working is open). */
function runKids(a, live) {
  const out = new Map((live.get(a.name) || []).map(r => [helperKey(r), r])), from = (a.since || 0) * 1e3;
  for (const r of helpersOf(a.name)) { const k = helperKey(r); if (!out.has(k) && Date.parse(r.start || 0) >= from) out.set(k, r); }
  return [...out.values()];
}
/** The Stop the frames draw, with the word; the same confirm window as everywhere (actions.js killButton). */
function stopWord(name) {
  const b = killButton(name, name); if (!b) return null;
  b.classList.add("hv-btn", "hv-stop"); b.removeAttribute("data-size"); b.setAttribute("data-kind", "word");
  b.replaceChildren(tr("Stop"));
  return b;
}

/** Pause or resume one project from its heading here (the person, 121219517005 "should be possible to pause projects from here"): the same dialog as its project page. */
function projPause(fid, ctx) {
  const pz = fid ? pauseOf("focus", fid) : null; if (!pz) return null;
  const name = focusName(fid);
  return button(pz.held ? "Resume" : "Pause…", () => askPause("focus", fid, null, ctx.update), { cls: "hv-btn hv-ppause", title: pz.held ? `Let agents start on ${name} again` : `Pause ${name}: nothing new starts in it until you resume it` });
}

// Agents grouped by the work, not by the chat they were started in (the person, 113015135e2a): each under the project, then the track, it has put
// itself on (focus track F ID --join), else the track or project of its conversation. One on several tracks shows under each of them (R-1205-f),
// counted once in each project; "also on" names its tracks in other projects.
function placesOf(a) {
  const fs = (S.foci && S.foci.agent_tracks && S.foci.agent_tracks[a.name]) || [];
  const named = fs.map(k => { const [f, id] = k.split("/"), t = ((focusById(f) || {}).tracks || []).find(x => x.id === id); return t && focusById(f) ? { key: k, focus: f, name: t.name || id } : null; }).filter(Boolean);
  if (!named.length && a.thread) { const t = trackOf(a.thread); if (t && focusById(t.focus)) named.push(t); }
  if (!named.length) { const f = a.thread ? focusOf(a.thread) : null; return [{ focus: f && focusById(f) ? f : null, track: null, also: [] }]; }
  return named.map(t => ({ focus: t.focus, track: t, also: named.filter(x => x.focus !== t.focus).map(x => x.name) }));
}
function groups(L) {
  const P = new Map();
  for (const a of L.rows) {
    const counted = new Set(), w = L.waits.has(a.thread);
    for (const pl of placesOf(a)) {
      const pk = pl.focus || "", tk = pl.track ? pl.track.key : "";
      if (!P.has(pk)) P.set(pk, { focus: pl.focus, tracks: new Map(), asks: 0, n: 0 });
      const g = P.get(pk);
      if (!counted.has(pk)) { counted.add(pk); g.n++; g.asks += w; }
      if (!g.tracks.has(tk)) g.tracks.set(tk, { track: pl.track, rows: [], asks: 0 });
      const tr = g.tracks.get(tk); tr.rows.push({ a, also: pl.also }); tr.asks += w;
    }
  }
  // projects with an agent waiting on the person first, then the busiest; agents on no project last. Inside one, the same for its tracks, after the agents on none, which stand right under the project's name with no heading
  // (a big quiet track sat above the one waiting on the person: drive_hive_a); the rows in a track keep runList's order, waiting first.
  return [...P.values()].sort((x, y) => (!x.focus - !y.focus) || (y.asks > 0) - (x.asks > 0) || y.n - x.n)
    .map(g => ({ ...g, tracks: [...g.tracks.values()].sort((x, y) => (!y.track - !x.track) || (y.asks > 0) - (x.asks > 0) || y.rows.length - x.rows.length) }));
}
/** What runs with no agent of this page above it, for Also running: processes no board agent started, and the running helpers of an agent that isn't up now. */
function runAlso(L, helpers) {
  const up = new Set(L.rows.map(x => x.a ? x.a.name : x.name));
  return [...liveLoose().flatMap(g => g.rows), ...[...helpers].filter(([n]) => !up.has(n)).flatMap(([, rs]) => rs)];
}
function working(ctx) {
  if (Date.now() - M.helpAt > 60000) { M.helpAt = Date.now(); loadHelpers(false); }
  const L = runList(), helpers = liveHelpersBy();
  if (!L.rows.length) return [pauseRow(ctx), h("p", { class: "hv-none" }, "No agents are working right now."), alsoRunning(runAlso(L, helpers))];
  // On a phone each track shows its first FOLD agents (and every one waiting on the person, who come first) and a Show N more:
  // 28 running agents at 144 px a row made the Working tab 5635 px tall at 390 (Dec 3 nightly, drive_sweep_390_live, over its 5000)
  const phone = laPhone();   // the one phone width the CSS uses too (700 px, looka.js PHONE; design-pass-1221 #4)
  const list = (rs, key) => {
    const cut = phone && !M.wide.has(key) ? Math.max(FOLD, rs.filter(r => L.waits.has(r.a.thread)).length) : rs.length, hid = rs.length - cut;
    const fold = phone && rs.length > FOLD && (hid > 0 || M.wide.has(key))
      ? h("button", { type: "button", class: "btn hv-btn hv-fold", "aria-expanded": String(hid <= 0), onclick: () => { M.wide.has(key) ? M.wide.delete(key) : M.wide.add(key); ctx.update(); } }, hid > 0 ? `Show ${hid} more` : "Show fewer")
      : null;
    return [h("ul", { class: "hv-agents" }, (hid > 0 ? rs.slice(0, cut) : rs).map(r => agentLi(r.a, L, helpers, ctx, r.also))), fold];
  };
  return [pauseRow(ctx), h("div", { class: "hv-groups", "aria-label": "Running agents, by project and track" }, groups(L).map(g =>
    h("section", { class: "hv-proj", "data-key": "p:" + (g.focus || "") },
      h("h2", { class: "hv-proj-h" }, g.focus ? h("a", { href: href("focus", g.focus) }, lit(focusName(g.focus))) : "Not on a project", h("span", { class: "hv-n" }, plural(g.n, "agent")), projPause(g.focus, ctx)),
      g.tracks.map(t => t.track
        ? h("div", { class: "hv-track", "data-key": "t:" + t.track.key }, h("h3", { class: "hv-track-h" }, t.track.name), list(t.rows, (g.focus || "") + "|" + t.track.key))
        : h("div", { class: "hv-track", "data-key": "t:", "data-loose": "" }, list(t.rows, (g.focus || "") + "|")))))), alsoRunning(runAlso(L, helpers))];
}

// ---- Usage: the totals, and Show more under them (the person, 11300902d88f; they stood over the Working list until 12-22): every agent's numbers and who started whom ----
// One record per agent comes from the Agents page (agentRows): cost and tokens from the transcripts, at API list prices. Those are whole agents:
// what was spent today or this week is doneSince().
const M = { open: false, sort: "new", span: "day", n: 25, costAt: 0, helpAt: 0, wide: new Set() };
const FOLD = 5;   // agents a track shows on a phone before its Show N more (working)
const dayStart = t => new Date(t).setHours(0, 0, 0, 0);
/** What the work finished today and this week cost: the one figure behind every "today" and "this week" cost on Usage, so the page never says two
 *  (the person, 12232137d6bf: the Cost figure had its own, the agents started today, which left out what older ones did). null while the logs are still being read. */
const doneSince = t => (S.usage && S.usage.files && !S.usage.scanning ? { Today: spendSince(dayStart(t)), "This week": spendSince(weekStart(t)) } : null);
const toggle = (label, on, flip, cls) => h("button", { type: "button", class: "btn hv-btn " + cls, "aria-expanded": String(on), onclick: flip }, label);
const pick = (key, v, label, ctx) => h("button", { type: "button", "aria-pressed": String(M[key] === v), onclick: () => { M[key] = v; M.n = 25; ctx.update(); } }, label);
function fresh() {   // the transcripts' figures: once, then again only while they're being counted or Show more is open
  const t = Date.now(), gap = !S.agentCosts ? 0 : costsPending() ? 15000 : M.open ? 60000 : Infinity;
  if (t - M.costAt > gap) { M.costAt = t; loadAgentCosts(); }
  if (M.open && t - M.helpAt > 60000) { M.helpAt = t; loadHelpers(false); }
}
// The rows and what's summed from them, rebuilt at most every 30 s (the board changes every few seconds), or at once when history, costs or usage figures arrive.
const C = { at: 0, key: "", rows: [], d: null };
function rows() {
  const t = Date.now(), key = [!!S.history, olderMissing(), !!S.usage, S.agentCosts && S.agentCosts.at, costsPending()].join("|");
  if (key !== C.key || t - C.at > 30000) { C.key = key; C.at = t; C.rows = agentRows(); C.d = null; }
  return C.rows;
}
function derived(all, t) {
  if (C.d && C.d.sort === M.sort && C.d.day === dayStart(t)) return C.d;
  const spans = [["Today", dayStart(t)], ["This week", weekStart(t)], ["All time", 0]].map(([k, from]) => {
    const xs = all.filter(a => a.when >= from), runs = S.sessions.filter(s => s.start >= from);
    const ran = S.sessions.reduce((a, s) => a + Math.max(0, sEnd(s) - Math.max(s.start, from)), 0);
    return { k, from, n: xs.length, runs: runs.length, ran, ...(from ? null : { tok: xs.reduce((a, x) => a + x.tok, 0), usd: xs.reduce((a, x) => a + x.usd, 0) }) };
  });
  const by = {}; for (const a of all) for (const k in a.spend.m || {}) { const m = modelName(k) || k; by[m] = (by[m] || 0) + a.spend.m[k]; }
  const models = Object.entries(by).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const list = all.filter(a => !a.house).sort(M.sort === "cost" ? (a, b) => b.usd - a.usd : M.sort === "time" ? (a, b) => b.ran - a.ran : (a, b) => b.when - a.when);
  return (C.d = { sort: M.sort, day: dayStart(t), spans, models, list });
}
const fig = (key, label, value, note) => h("div", { class: "hv-fig", "data-key": key }, h("span", { class: "hv-figl" }, label), h("b", null, value), h("span", { class: "hv-fign" }, note || "\u00a0"));

function totals(ctx, done) {
  fresh();
  const all = rows(), t = now(), day = dayStart(t), wk = weekStart(t), pend = costsPending(), old = !S.history || olderMissing();   // the total since the start needs the older part too
  const sum = f => all.reduce((a, x) => a + f(x), 0);
  const usd = sum(a => a.usd), tok = sum(a => a.tok), today = all.filter(a => a.when >= day);
  return h("section", { class: "hv-stats", "aria-label": "Totals", "data-key": "stats" },
    h("div", { class: "hv-figs" },
      fig("n", "Agents", old ? figPending() : int(all.length), old ? null : `${int(today.length)} today · ${int(all.filter(a => a.when >= wk).length)} this week`),
      fig("tok", "Tokens", pend || old ? figPending() : toks(tok), "all agents, all time"),
      fig("usd", "Cost", pend || old ? figPending() : money(usd), pend || old ? null : [done && [`${money(done.Today)} today`, " · "], "API prices, not billed"])),
    toggle(M.open ? "Show less" : "Show more", M.open, () => { M.open = !M.open; M.n = 25; ctx.update(); }, "hv-morebtn"));
}

function more(ctx, done) {
  if (!M.open) return null;
  const all = rows(), t = now(), old = !S.history || olderMissing(), pend = costsPending() || old, wait = "…";
  const cost = a => (pend ? wait : a.usd || a.tok ? money(a.usd) : "–");
  // By when: agents and runs started, time spent working in it. Tokens and cost of Today and This week are the work finished in them, as the line above says it;
  // All time is the agents' own sums.
  const spent = r => (r.from ? (done ? [toks(toksSince(r.from)), money(done[r.k])] : [wait, wait]) : pend ? [wait, wait] : [toks(r.tok), money(r.usd)]);
  const { spans, models: ms, list } = derived(all, t), models = pend ? [] : ms, top = models.length ? models[0][1] : 0, mTot = models.reduce((a, x) => a + x[1], 0);
  const nHouse = all.length - list.length;
  return h("div", { class: "hv-more-body", "data-key": "more" },
    h("section", { class: "hv-sec", "data-key": "spans" }, h("h3", null, "By when"),
      h("div", { class: "hv-scroll" }, h("table", { class: "hv-tab hv-spans" }, h("thead", null, h("tr", null, ["", "Agents", "Runs", "Time", "Tokens", "Cost"].map((x, i) => h("th", { scope: "col", class: i ? "num" : null }, x)))),
        h("tbody", null, spans.map(r => h("tr", { "data-key": r.k }, h("th", { scope: "row" }, r.k), h("td", { class: "num" }, old ? wait : int(r.n)), h("td", { class: "num" }, old ? wait : int(r.runs)),
          h("td", { class: "num" }, old ? wait : r.ran ? dur(r.ran) : "–"), spent(r).map(x => h("td", { class: "num" }, x))))))),
      h("p", { class: "hv-note" }, "Agents counts the agents started in the span. Tokens and cost count all the work finished in it, also by agents that started earlier, at API list prices; nobody is billed this. Time adds up every run, so two agents at once count twice.")),
    pend ? h("section", { class: "hv-sec", "data-key": "models" }, h("h3", null, "Cost by model"), h("p", { class: "hv-none" }, "Counting…"))
    : models.length ? h("section", { class: "hv-sec", "data-key": "models" }, h("h3", null, "Cost by model"),
      h("ul", { class: "hv-models" }, models.slice(0, 8).map(([m, v]) => h("li", { "data-key": "m:" + m }, h("span", { class: "hv-mname" }, m),
        h("span", { class: "hv-mbar", "aria-hidden": "true" }, h("i", { style: `width:${Math.max(1, Math.round(100 * v / top))}%` })),
        h("span", { class: "num" }, money(v)), h("span", { class: "hv-mpc num" }, Math.round(100 * v / mTot) + "%"))))) : null,
    h("section", { class: "hv-sec", "data-key": "every" },
      h("div", { class: "hv-sechead" }, h("h3", null, "Every agent"), h("span", { class: "hv-grow" }),
        h("div", { class: "hv-span", role: "group", "aria-label": "Sort by" }, pick("sort", "new", "Newest", ctx), pick("sort", "cost", "Cost", ctx), pick("sort", "time", "Time", ctx))),
      h("div", { class: "hv-scroll" }, h("table", { class: "hv-tab hv-every" },
        h("thead", null, h("tr", null, ["Agent", "Started", "By", "Model", "Runs", "Time", "Tokens", "Cost"].map((x, i) => h("th", { scope: "col", class: i > 3 ? "num" : null,
          "aria-sort": (M.sort === "new" && i === 1) || (M.sort === "time" && i === 5) || (M.sort === "cost" && i === 7) ? "descending" : null }, x)))),
        h("tbody", null, list.slice(0, M.n).map(a => h("tr", { "data-key": "a:" + a.name, "data-name": a.name },
          h("th", { scope: "row" }, h("a", { href: agentHref(a.name), title: codeTip(a.name) }, whoName(a.name)), a.status === "running" ? h("span", { class: "hv-dot", role: "img", "aria-label": "running", title: "Running" }) : null),
          h("td", null, a.when >= dayStart(t) ? clock(a.when) : dayName(a.when)), h("td", null, byWord(a.from)), h("td", null, a.model),
          h("td", { class: "num" }, int(a.runs)), h("td", { class: "num" }, a.ran ? dur(a.ran) : "–"), h("td", { class: "num" }, pend ? "…" : a.tok ? toks(a.tok) : "–"), h("td", { class: "num" }, cost(a))))))),
      h("div", { class: "hv-row" }, list.length > M.n ? button(`Show ${int(Math.min(25, list.length - M.n))} more`, () => { M.n += 25; ctx.update(); }, { cls: "hv-btn" }) : null,
        h("a", { class: "hv-more", href: href("now", "all-agents") }, `All ${int(all.length)} in All agents`),
        nHouse ? h("span", { class: "hv-note" }, `${plural(nHouse, "housekeeping run")} left out here`) : null)));
}
const byWord = f => (!f || f === "anon" || SYS.has(f) ? "the Hive" : whoWord(f));

// The app look names an agent by what it is on ("Project 66's agent"; whoName in core/model.js); its code stays in the hover. Elsewhere the code is the name.
const codeTip = n => (S.app && S.app.app ? String(n) : null);
const byLink = n => h("a", { class: "hv-by", href: agentHref(n), title: codeTip(n) }, whoName(n));

// ---- The agent card ----
function card(ctx) {
  const a = V.open && S.live.agents.find(x => x.name === V.open);
  if (!a) { V.open = null; return null; }
  const d = doingOf(a), rows = [["Conversation", talk(a.thread) || "None"], ["Doing", d.chat ? null : d.say ? [d.lead, lit(d.text)] : d.text], ["Model", modelOf(a)], ["Running for", dur(now() - a.since * 1e3)]].filter(r => r[1]);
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
        steps.length ? h("ol", null, steps.map(x => h("li", null, h("time", null, x.t ? clock(x.t * 1e3) : ""), h("span", { title: x.x }, stepWords(x.x, labelCodes)))))
          : h("p", { class: "hv-none" }, r.failed ? "Couldn't read its steps. It keeps trying." : r.data ? "No steps yet." : "Reading…")),
      a.alive && can("stop") ? h("div", null, stopWord(a.name)) : null));
}

// ---- History: how each run ended, newest first ----
const dayKey = t => new Date(t).toDateString();
const longDay = t => new Date(t).toLocaleDateString(LOC, { weekday: "long", month: "short", day: "numeric" });
const weekStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const PAGE = 60, FIRST = 30, FIRST_PHONE = 20, PAGE_PHONE = 24;   // closed, the list is the newest day's (or week's) latest FIRST runs; "Earlier" opens the rest, PAGE at a time (PAGE_PHONE on a phone: 60 opened at once ran History to about 4,000 px at 390, design-pass-1221 #3)
// On a phone a run's end line wraps to about 130 px, so 30 of them made History (#ledger and #progress land here) 5029 px tall at 390
// on a busy day (Dec 21 nightly, drive_sweep_390_live, over its 5000): there it shows FIRST_PHONE, and the rest of the day is under Earlier.
// Re-weighed Dec 21 once the line stopped wrapping (about 55 px a row): 12 rows drew History 2020 px at 390, so 20 rows land near 2,500, under the sweep's 3500 mark
function history(ctx) {
  const t = now(), week = V.span === "week";
  const ends = S.posts.filter(p => p.reason && !SYS.has(p.from) && p.from !== "person").reverse();   // reason: the Done:/Waiting: line a run ends on
  const head = p => (week ? (weekStart(p.t) === weekStart(t) ? "This week" : weekStart(p.t) === weekStart(weekStart(t) - DAY) ? "Last week" : "Week of " + dayName(weekStart(p.t)))
    : dayKey(p.t) === dayKey(t) ? "Today" : dayKey(p.t) === dayKey(new Date(t).setHours(0, 0, 0, 0) - 1) ? "Yesterday" : longDay(p.t));
  const phone = laPhone();   // the CSS's phone width, not a second one (design-pass-1221 #4)
  let first = 0; while (first < Math.min(phone ? FIRST_PHONE : FIRST, ends.length) && head(ends[first]) === head(ends[0])) first++;
  const grouped = list => { const gs = []; for (const p of list) { const k = head(p); if (!gs.length || gs[gs.length - 1].k !== k) gs.push({ k, rows: [] }); gs[gs.length - 1].rows.push(p); } return gs; };
  const to = first + (phone ? PAGE_PHONE : PAGE) * (V.more + 1), recent = grouped(ends.slice(0, first)), older = V.earlier ? grouped(ends.slice(first, to)) : [];
  const line = p => { const s = hereTimes(String(p.reason || "").replace(/^done:\s*/i, "") || firstSentence(displayText(p)), p.t); return s.charAt(0).toUpperCase() + s.slice(1); };
  const pick = (v, label) => h("button", { type: "button", "aria-pressed": String(V.span === v), onclick: () => { V.span = v; V.earlier = false; V.more = 0; ctx.update(); } }, label);
  const day = (g, key, titled) => h("section", { class: "hv-day", "data-key": key + g.k }, titled ? h("h3", null, g.k) : null, h("ul", null, g.rows.map(p => {
    const text = labelCodes(mdPlain(line(p)));
    return h("li", { "data-key": p.id || p.t + p.from },
      h("time", { title: dayName(p.t) + " " + clock(p.t) }, week ? new Date(p.t).toLocaleDateString(LOC, { weekday: "short" }) : clock(p.t)),
      h("span", { class: "hv-line" }, h("a", { class: "hv-result", href: threadHref(p.th) }, lit(text)), " · ", talk(p.th)),
      phone ? h("span", { class: "hv-by" }, whoName(p.from)) : byLink(p.from));   // on a phone the row is one target, its chat: two under each other left a short one 34 px (drive_phone_targets)
  })));
  return [h("div", { class: "hv-span", role: "group", "aria-label": "Group by", "data-key": "span" }, pick("day", "Day"), pick("week", "Week")),
    recent.map(g => day(g, "d:", true)),
    ends.length > first ? h("div", { "data-key": "earlier" }, toggle([icon("chevron-right"), "Earlier", ` · ${int(ends.length - first)}`], V.earlier, () => { V.earlier = !V.earlier; V.more = 0; ctx.update(); }, "hv-earlier")) : null,
    older.map(g => day(g, "e:", !recent.some(r => r.k === g.k))),   // the rest of the newest day goes on without a second heading
    V.earlier && ends.length > to ? h("div", { "data-key": "showearlier" }, button("Show earlier", () => { V.more++; ctx.update(); }, { cls: "hv-btn" })) : null,
    ends.length ? null : h("p", { class: "hv-none" }, "No finished work yet.")];
}

const size = gib => (gib >= 1024 ? fix(gib / 1024, 1) + " TB" : Math.round(gib) + " GB");
// ---- Usage: what's left of the week, each account, and what the work cost ----
const F = { usage: false, machine: false, jobs: false, history: false, owed: false, helpAt: 0 };   // each tab's own Show more
const fold = (key, ctx) => toggle(F[key] ? "Show less" : "Show more", F[key], () => { F[key] = !F[key]; ctx.update(); }, "hv-morebtn");
/** One account's state word, read from the same figures its bar draws (as on the classic Usage page). */
function acctWord(r) {
  const w = r.gauges.find(g => g.label === "Weekly"), f = r.gauges.find(g => g.label === "5-hour");
  const full = g => g && g.pct != null && g.pct >= (g.stop ?? 100);
  if (r.state.key === "out") return ["bad", "signed out"];
  if (r.state.key === "paused") return ["quiet", "paused"];
  if (full(w)) return ["bad", "at the stop line"];
  if (full(f)) return ["warn", "5-hour full"];
  if (r.state.key === "atstop") return ["warn", "at its stop line"];
  return ["good", "in use"];
}
const GAUGE = { Weekly: "Week", "5-hour": "5 hours" };
/** "Week 28% · 5 hours 10% used": the figures over it say what is left, so the row says these are used (design check 12-30, A7). */
const gaugeText = gs => { const s = gs.map(g => `${GAUGE[g.label] || g.label} ${g.value}`).join(" · "); return s.endsWith("%") ? [s.slice(0, -1), "% used"] : s; };   // in two parts: both have their words in the language files
function loginLi(U, l, t) {
  const r = loginRow(U, l, t), [tone, word] = acctWord(r), w = r.gauges.find(g => g.label === "Weekly") || {};
  const pc = w.pct == null ? null : Math.max(0, Math.min(100, w.pct)), stop = w.stop != null && w.stop < 100 ? w.stop : null;
  // the row's note carries what the classic row's lines carry: the week's reset, the 5-hour window's, and a held model's wait (person, 2026-11-06 and 2026-11-16)
  const f = r.gauges.find(g => g.label === "5-hour"), rs = g => g && (g.lines || []).find(x => typeof x === "string");
  const line = [...(w.lines || []), f && rs(f) ? "5 hours " + rs(f) : null,
    ...r.gauges.filter(g => g.model && (g.held || g.pct >= 90)).map(g => `${g.label} ${rs(g) || ""}`.trim() + (g.held ? `; ${g.label} agents wait, other models keep working` : ""))].filter(Boolean);
  return h("li", { "data-key": "l:" + l.name, "data-dim": r.dim ? "" : null },
    h("div", { class: "hv-loginrow" }, h("span", { class: "hv-login" }, l.name || "Claude"), r.tag ? h("span", { class: "hv-plan" }, r.tag) : null,
      h("span", { class: "hv-uword", "data-tone": tone }, word), h("span", { class: "hv-grow" }),
      h("span", { class: "hv-reset" }, gaugeText(r.gauges))),
    h("div", { class: "hv-bar", ...(pc == null ? {} : { role: "meter", "aria-label": (l.name || "Claude") + " weekly use", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pc)) }),   // no figure (signed out, or not read yet): an empty bar, not a meter with no value; the words beside it say why
      title: pc == null ? null : Math.round(pc) + "% of the week used" + (stop != null ? `, new agents stop at ${stop}%` : "") },
      h("i", { style: `width:${pc || 0}%` }), stop != null ? h("u", { style: `left:${stop}%` }) : null),
    line.length || (r.actions || []).some(Boolean) ? h("div", { class: "hv-urow" }, h("div", null, h("div", { class: "hv-note" }, line.flatMap((x, i) => (i ? [" · ", x] : [x]))), runsLine(r, word) ? h("div", { class: "hv-note" }, runsLine(r, word)) : null), h("span", { class: "hv-grow" }), ...(r.actions || []).filter(Boolean)) : null);
}
/** This week's spend by model, conversation and agent, from the usage files' hourly figures. */
function weekSpend(U, from) {
  const by = { m: {}, th: {}, a: {} }, add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  for (const [k, f] of Object.entries(U.files || {})) {
    let c = 0; for (const x in f.h || {}) if (+x * 1e3 >= from) c += f.h[x];
    if (!c) continue;
    const i = fileInfo(k); add(by.a, i.name, c); if (i.thread) add(by.th, i.thread, c);
    for (const x in f.mh || {}) if (+x * 1e3 >= from) for (const m in f.mh[x]) add(by.m, modelName(m) || m, f.mh[x][m]);
  }
  const top = (o, n) => Object.entries(o).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
  return { m: top(by.m, 8), th: top(by.th, 6), a: top(by.a, 6) };
}
const bars = (key, rs, name) => { const top = rs.length ? rs[0][1] : 0; return h("ul", { class: "hv-models hv-spend", "data-key": key }, rs.map(([k, v]) => h("li", { "data-key": key + ":" + k },
  h("span", { class: "hv-mname" }, name ? name(k) : k), h("span", { class: "hv-mbar", "aria-hidden": "true" }, h("i", { style: `width:${Math.max(1, Math.round(100 * v / top))}%` })), h("span", { class: "num" }, money(v))))); };
// The graph over a day or a week, kept as the person left it: work done by plan, and how full each plan's week is.
const UG_SPANS = [["day", "Day"], ["week", "Week"]];
function graphSec(U, ctx, t) {
  const k = getPref("usage.span", "week") === "day" ? "day" : "week", g = usageGraph(U, k === "day" ? DAY : 7 * DAY, ctx.update, t);
  return h("section", { class: "hv-sec", "data-key": "u:graph" },
    h("div", { class: "hv-sechead" }, h("h3", null, "Usage over time"), g ? seg(UG_SPANS, k, v => { setPref("usage.span", v); ctx.update(); }, { label: "How far back" }) : null),
    g || h("p", { class: "hv-none" }, "No history yet: it fills in as the accounts are read."));
}
function usage(ctx) {
  const U = S.usage, t = now(), done = doneSince(t);
  const sums = [h("section", { class: "hv-sec", "data-key": "u:totals" }, h("h3", null, "Totals"), totals(ctx, done)), more(ctx, done)];
  if (!U) return [waiting(S.usageFailed, "Reading…", "usage", "usage"), ...sums];
  const A = leftAnswer(U, t), logins = U.logins || [], wk = weekStart(t);
  const provs = Object.keys(U.providers || {}).filter(k => !k.startsWith("_")).map(k => providerRow(k, U.providers[k], U.providers._checked));
  const out = [
    A.told ? null : h("p", { class: "hv-answer", "data-key": "u:lead", "data-tone": A.tone }, says(A.lines)),   // the figures give the run-out and the next reset (the person asked for them, 110401065a04): the sentence is for what they can't say
    A.figures.length ? h("div", { class: "hv-figs", "data-key": "u:figs" }, A.figures.slice(0, 4).map((f, i) => fig("u" + i, f.label, f.value, f.note))) : null,
    h("section", { class: "hv-sec", "data-key": "u:logins" }, h("h3", null, logins.length > 1 ? "Accounts" : "Account"),
      logins.length ? h("ul", { class: "hv-logins", "aria-label": "Each account's week" }, logins.map(l => loginLi(U, l, t))) : h("p", { class: "hv-none" }, "No Claude account yet. Sign in under Settings.")),
    graphSec(U, ctx, t),
    (c => c ? h("section", { class: "hv-sec", "data-key": "u:plans" }, h("h3", null, "How your plans are used"), c) : null)(planChoice(U, ctx.update)),
    h("section", { class: "hv-sec hv-stats", "data-key": "u:spent" }, done && Object.keys(U.files).length ? h("p", { class: "hv-note" }, `Work done: ${money(done.Today)} today, ${money(done["This week"])} since Monday, at API list prices. The plans cost the same whatever this says.`) : null, fold("usage", ctx))];
  if (F.usage) {
    const W = weekSpend(U, wk);
    out.push(h("div", { class: "hv-more-body", "data-key": "u:more" },
      W.m.length ? h("section", { class: "hv-sec", "data-key": "u:models" }, h("h3", null, "Cost by model this week"), bars("um", W.m)) : null,
      W.th.length ? h("section", { class: "hv-sec", "data-key": "u:th" }, h("h3", null, "Costliest conversations this week"), bars("ut", W.th, th => talk(th))) : null,
      W.a.length ? h("section", { class: "hv-sec", "data-key": "u:a" }, h("h3", null, "Costliest agents this week"), bars("ua", W.a, n => h("a", { href: agentHref(n), title: codeTip(n) }, whoName(n)))) : null,
      provs.length ? h("section", { class: "hv-sec", "data-key": "u:prov" }, h("h3", null, "Other providers"), h("ul", { class: "hv-logins" }, provs.map(p => h("li", { "data-key": "p:" + p.name },
        h("div", { class: "hv-loginrow" }, h("span", { class: "hv-login" }, p.name), p.tag ? h("span", { class: "hv-plan" }, p.tag) : null, h("span", { class: "hv-grow" }),
          h("span", { class: "hv-reset" }, p.message || (p.gauges || []).map(g => `${g.label} ${g.value}${g.unit ? " " + g.unit : ""}`).join(" · "))),
        ...(p.gauges || []).filter(g => g.held).map(g => h("p", { class: "hv-note" }, `${g.label} ${g.lines[0] || ""}`.trim() + `; ${g.model} agents wait, other models keep working`)),
        p.agents ? h("p", { class: "hv-note" }, p.agents) : null,
        (p.actions || []).length ? h("div", { class: "hv-urow" }, h("span", { class: "hv-grow" }), ...p.actions) : null)))) : null,
      can("config") ? h("div", { class: "hv-row", "data-key": "u:stop" }, h("span", { class: "hv-note" }, `New agents stop at ${U.stop_pct ?? 100}% of an account's week unless it has its own line.`), button("Change", () => askStopLine(U), { cls: "hv-btn" })) : null));
  }
  return [...out, ...sums];
}

// ---- Machine: how busy the computer is, the big jobs, and what root was asked ----
const sizeMb = mb => (mb >= 1024 ? fix(mb / 1024, mb >= 10240 ? 0 : 1) + " GB" : Math.round(mb) + " MB");
/** The lead: is the computer busy, and what do the waiting jobs wait for (as the classic page says, views/jobs.js headline). Each part is a sentence of its own, translated on its own. */
function machineSay(J) {
  const T = J.machine || {}, M = T.mem || {}, b = T.busy || {}, cpu = Math.max(0, Math.round(100 - (b.idle || 0) - (b.iowait || 0)));
  if (!M.MemTotal) return null;
  const free = sizeMb(M.MemAvailable), q = J.queued || [], card = q.filter(r => r.chip === "wait").length, gpus = T.gpus || [];
  const held = (J.running || []).length ? (J.gates || []).filter(g => !g.ok) : [], stuck = held.length ? q.length - card : 0;   // the gates hold a job back only while another one runs, and never one for the GPU
  const busy = b.iowait >= 30 ? "The computer is busy: programs wait for the disk. Agents may be slow."
    : cpu >= 90 || M.MemAvailable < 2000 ? `The computer is busy: ${cpu}% CPU, ${free} of memory free. Agents may be slow.`
    : T.load >= T.cpus * 1.5 ? "The computer is busy: more is running than it has cores for. Agents may be slow." : null;
  const wait = n => plural(n, "job") + (n === 1 ? " waits" : " wait");
  const gpu = card ? `${wait(card)} for the GPU.` : gpus.length && gpus.every(g => g.util >= 90) ? "The GPU is busy." : null;
  const rest = !stuck ? null : held.some(g => /memory/.test(g.what)) ? `${wait(stuck)} for memory.` : `${wait(stuck)} for the CPU.`;
  const room = busy || rest ? null : gpu ? "The rest of the computer has room." : `The computer has room: ${cpu}% CPU in use, ${free} of memory free.`;
  return { cpu, tone: busy || rest ? "warn" : null, says: [busy, gpu, rest, room].filter(Boolean) };
}
/** A job's command, short: no timeout or memory wrapper, file names without their folders. */
const shortCmd = c => { if (!c) return ""; let w = String(c).trim().split(/\s+/);
  // drop the wrappers (heavy/timeout/env…), their flags (heavy's --notify takes a word) and VAR=value pairs, so the row starts with the program that actually runs
  for (let i = 0; i < 8 && w.length > 1; i++) {
    if (/^(timeout|heavy|nice|ionice|setsid|nohup|env)$/.test(w[0])) w.shift();
    else if (w[0] === "--notify" && w.length > 2) w.splice(0, 2);
    else if (/^(-\S*|\d+[smh]?)$/.test(w[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w.shift();
    else break; }
  if (w.join(" ").length < 4) w = String(c).trim().split(/\s+/);   // stripping left almost nothing: show it whole rather than a bare letter
  const s = w.map(x => (x.includes("/") ? x.split("/").filter(Boolean).pop() || x : x)).join(" "); return s.length > 90 ? s.slice(0, 89) + "…" : s; };
const OUTCOME = { reply: "Replied", no_reply: "No reply", empty_reply: "Empty reply", reply_refused: "Reply refused", reply_withheld_size: "Reply withheld (size)",
  reply_withheld_credential_shape: "Reply withheld (looked like a credential)", did_not_start: "Did not start" };
const OUT_TONE = { reply: "good", did_not_start: "bad" };
const whenAt = ms => (dayKey(ms) === dayKey(now()) ? clock(ms) : dayName(ms));
// Each computer's CPU, memory, GPU and disk over time (machine_usage.py writes a row a minute). One small chart a figure, all 0 to 100%,
// so two computers compare by eye. A figure a computer doesn't report has no chart.
const MU_SPANS = [["hour", "Hour"], ["day", "Day"], ["week", "Week"]], MU = { span: "day" };
const pc = v => Math.round(v) + "%";
function usageGraphs(ctx) {
  const got = read("/api/machine-usage?span=" + MU.span, 30000, ctx), D = got.data, ms = ((D && D.machines) || []).filter(m => m.series && Object.values(m.series).some(Boolean));
  if (!D && !got.failed) return h("section", { class: "hv-sec", "data-key": "m:usage" }, h("h3", null, "Usage over time"), waiting(false, "Reading…", "the graphs", "machine"));
  const note = (m, k) => { const r = m.now || {}, of = (a, b, f = sizeMb) => (r[a] != null && r[b] ? `${f(r[a])} of ${f(r[b])}` : "");
    return k === "cpu" ? (r.cpu == null ? "" : pc(r.cpu)) : k === "mem" ? of("mem", "mem_total") : k === "disk" ? of("disk", "disk_total", mb => size(mb / 1024))
      : [r.gpu == null ? "" : pc(r.gpu), of("gmem", "gmem_total")].filter(Boolean).join(", "); };   // not over this computer's own graphs: the list at the top has its live figures
  const late = m => m.at && now() - m.at * 1e3 > 5 * MIN;
  return h("section", { class: "hv-sec", "data-key": "m:usage" },
    h("div", { class: "hv-sechead" }, h("h3", null, "Usage over time"), seg(MU_SPANS, MU.span, v => { MU.span = v; ctx.update(); }, { label: "How far back" })),
    ms.length ? ms.map(m => h("div", { class: "hv-mu", "data-key": "mu:" + m.name },
      ms.length > 1 || late(m) ? h("p", { class: "hv-mun" }, h("b", null, m.name), m.here ? h("span", null, "this computer") : null, late(m) ? h("span", { "data-tone": "warn" }, "last reading " + ago(m.at * 1e3)) : null) : null,
      h("div", { class: "hv-mug" }, [["cpu", "CPU"], ["mem", "Memory"], ["gpu", "GPU"], ["disk", "Disk"]].filter(([k]) => m.series[k]).map(([k, label]) =>
        h("div", { "data-key": k }, chart({ title: label, note: late(m) || m.here ? "" : note(m, k), series: [m.series[k]], kind: "step", start: m.start * 1e3, step: D.step * 1e3, max: 100, top: "100%", height: 72, fmt: pc }))))))
      : h("p", { class: "hv-none" }, got.failed ? "Couldn't read the graphs. It keeps trying." : "No readings yet. The graphs start within a couple of minutes."));
}
// Which computers are up and what runs on them (machines.py). A page about one computer doesn't need the list.
const MC = new Set(), MC_WORD = { up: "Online", down: "Offline", unknown: "Not known" }, MC_MARK = { up: "running", down: "failed", unknown: "idle" };   // MC: computers whose whole list of services is open
function computers(ctx, J) {
  const got = read("/api/machines", 30000, ctx), D = got.data, ms = (D && D.machines) || [];
  if (D ? ms.length < 2 : got.failed) return null;
  if (!D) return h("section", { class: "hv-sec", "data-key": "m:comps" }, h("h3", null, "Computers"), waiting(false, "Reading…", "the computers", "machine"));
  const job = (r, m) => [h("span", { class: "hv-cmd" }, r.what || r.id), r.by ? byLink(r.by) : null, r.since ? h("span", { class: "hv-cq" }, `started ${ago(r.since * 1e3)}`) : null, runsOn({ ...r, agent: r.by, machine: m.label }, r.thread, { computer: false })];
  const jobs = (m, q) => { const off = m.state !== "up", run = q.running || [], wait = q.queued || [], last = q.last;
    return [run.length ? run.map(r => h("p", { "data-key": "r" + r.id }, h("span", { class: "hv-cq" }, off ? "Was running" : "Running"), job(r, m))) : off || q.late || !q.at ? null : h("p", { "data-key": "none" }, "Nothing is running on it."),
      wait.length ? h("p", { "data-key": "wait" }, plural(wait.length, "job") + " waiting for it") : null,
      q.stale ? h("p", { "data-key": "stale" }, "Couldn't check its jobs just now.") : q.late && !off ? h("p", { "data-key": "late", "data-tone": "warn" }, `Its job runner last answered ${ago(q.at * 1e3)}, so it may not take jobs.`) : null,
      last && !run.length ? h("p", { "data-key": "last" }, h("span", { class: "hv-cq" }, `Last job, ${ago(last.ended * 1e3)}`), h("span", { class: "hv-cmd" }, last.what || last.id), last.status && last.status !== "done" ? h("span", { class: "hv-cq", "data-tone": "warn" }, last.status) : null) : null]; };
  const services = m => { const all = m.services, open = MC.has(m.name), xs = open ? all : all.slice(0, 8), short = s => (s.startsWith(m.name + "-") ? s.slice(m.name.length + 1) : s);
    return !all.length ? h("p", { "data-key": "none" }, "Nothing is running on it.") : h("p", { class: "hv-svcs", "data-key": "svc" }, h("span", { class: "hv-cq" }, "Running"),
      xs.map(s => h("span", { "data-key": s.name, title: s.mem ? sizeMb(s.mem) : null }, short(s.name), s.cpu >= 0.05 ? h("i", null, `${fix(s.cpu, 1)} cores`) : null)),
      all.length > 8 ? h("button", { type: "button", class: "hv-svcmore", "aria-expanded": String(open), onclick: () => { MC[open ? "delete" : "add"](m.name); ctx.update(); } }, open ? "Show fewer" : `${all.length - 8} more`) : null); };
  const own = () => { const r = (J.running || []).length, q = (J.queued || []).length; return h("p", { "data-key": "own" }, (r ? plural(r, "big job") + " running" : "No big jobs running") + (q ? `, ${q} waiting` : "")); };
  return h("section", { class: "hv-sec", "data-key": "m:comps" }, h("h3", null, "Computers"),
    h("ul", { class: "hv-comps" }, ms.map(m => h("li", { "data-key": "c:" + m.name, "data-mark": m.state === "down" && !m.always ? "idle" : MC_MARK[m.state] || "idle" },
      h("span", { class: "hv-umark", "aria-hidden": "true" }), h("b", null, m.label),
      h("span", { class: "hv-cst" }, h("span", null, MC_WORD[m.state] || MC_WORD.unknown), m.here ? h("span", { class: "hv-cq" }, "this computer") : m.seen ? h("span", { class: "hv-cq" }, `${m.state === "up" ? "answered" : "last answered"} ${ago(m.seen * 1e3)}`) : null),
      h("div", { class: "hv-cw" }, m.here ? own() : [m.jobs ? jobs(m, m.jobs) : null, m.services ? services(m) : null])))));
}
function machine(ctx) {
  if (!can("read")) return h("p", { class: "hv-none" }, "This sign-in can't see the machine.");
  const jobs = read("/api/jobs", 10000, ctx), root = read("/api/rootwarden", 15000, ctx);
  read("/api/machines", 30000, ctx); read("/api/machine-usage?span=" + MU.span, 30000, ctx);   // asked for along with the first two, not once those have landed (computers, usageGraphs)
  if (!jobs.data && !root.data) return waiting(jobs.failed && root.failed, "Reading…", "the machine", "machine");
  const J = jobs.data || {}, T = J.machine || {}, mem = T.mem, disks = T.disks || [], say = machineSay(J), ts = now() / 1e3;
  const rows = [];
  if (say) rows.push(["CPU", `${say.cpu}% in use` + (T.cpus ? ` of ${T.cpus} cores` : "")]);
  if (mem && mem.MemTotal) rows.push(["Memory", `${size((mem.MemTotal - mem.MemAvailable) / 1024)} of ${size(mem.MemTotal / 1024)} in use`]);
  // A disk named by a path (a scratch mount) reads as "Temporary files" in the app, as classic does (jobs.js).
  const diskName = d => (disks.length < 2 || d.name === "home" ? "Disk" : S.app.app && /^[/~]/.test(d.name) ? "Temporary files" : "Disk " + d.name);
  for (const d of disks) rows.push([diskName(d), `${size(d.used)} of ${size(d.total)} in use`]);
  for (const g of T.gpus || []) rows.push([(T.gpus.length > 1 ? "GPU " : "GPU"), `${g.util}% busy, ${sizeMb(g.mem)} of ${sizeMb(g.total)} memory` + (T.gpus.length > 1 && g.name ? ` (${g.name})` : "")]);
  const run = J.running || [], queued = J.queued || [];
  // a job: a live dot (green, breathing = running; hollow = waiting its turn), who, what, how long, and where it runs under what
  const jobLi = (r, wait) => h("li", { "data-key": "j:" + r.agent + r.since + (r.lane || ""), "data-mark": wait ? "waiting" : "running" },
    h("span", { class: "hv-umark", role: "img", "aria-label": wait ? "Waiting" : "Running" }),
    byLink(r.agent), h("span", { class: "hv-cmd", title: r.cmd || null }, shortCmd(r.cmd) || "a job"),
    h("span", { class: "hv-up", title: (wait ? "waiting for " : "running for ") + dur((ts - r.since) * 1e3) }, ts - r.since < 60 ? "<1m" : dur((ts - r.since) * 1e3)),
    r.machine ? h("span", { class: "hv-on" }, runsOn(wait ? inLine(r) : r)) : null);
  // a busy day has forty jobs: the first few of each part show, the headings count them all, and one tap opens the rest
  const few = (xs, n) => (xs.length <= n + 2 ? xs : xs.slice(0, n)), runFew = few(run, 8), waitFew = few(queued, 4), allJobs = run.length + queued.length;
  const jobGroup = (key, label, xs, first, wait) => xs.length ? [h("li", { class: "hv-jgh", "data-key": key, "aria-hidden": "true" }, h("span", null, label), h("span", { class: "hv-jn" }, String(xs.length))),
    (F.jobs ? xs : first).map(r => jobLi(r, wait))] : null;
  const moreJobs = runFew.length + waitFew.length < allJobs ? h("div", { class: "hv-row", "data-key": "m:alljobs" },
    toggle(F.jobs ? "Show fewer" : `Show all ${allJobs}`, F.jobs, () => { F.jobs = !F.jobs; ctx.update(); }, "hv-morebtn")) : null;
  const R = (root.data && root.data.status) || {}, live = R.running || [], done = (R.jobs || []).slice().sort((a, b) => Date.parse(b.end || b.start || "") - Date.parse(a.end || a.start || ""));
  const reqLi = (j, running) => { const at = Date.parse(j.start || ""), o = OUTCOME[j.outcome] || (j.outcome ? String(j.outcome).replace(/_/g, " ") : "Finished");
    return h("li", { "data-key": "r:" + (j.job || j.start) },
      h("time", null, Number.isFinite(at) ? whenAt(at) : ""), h("span", { class: "hv-uword", "data-tone": running ? null : OUT_TONE[j.outcome] || "warn" }, running ? "Working on it" : o),
      h("span", { class: "hv-line" }, j.thread ? talk(j.thread) : "No conversation")); };
  const units = (root.data && root.data.units) || [];
  const since = s => { const m = /(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC/.exec(s || ""); return m ? Date.parse(`${m[1]}T${m[2]}Z`) : null; };
  const mark = u => (u.state === "failed" || (u.result && u.result !== "success") ? "failed" : u.sub === "running" ? "running" : "idle");
  const outside = J.outside || [];
  return [stale("m:stale", jobs, root), say ? h("p", { class: "hv-answer", "data-key": "m:lead", "data-tone": say.tone }, say.says.map((x, i) => [i ? " " : null, h("span", null, x)])) : null,
    rows.length ? h("dl", { class: "hv-facts", "data-key": "m:facts" }, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])) : jobs.failed ? h("p", { class: "hv-none" }, "Couldn't read the machine. It keeps trying.") : waiting(false, "Reading…", "the machine", "machine"),   // root's list can land first: the figures still wait in their shape (R53/R65)
    computers(ctx, J), usageGraphs(ctx),
    jobs.data ? h("section", { class: "hv-sec", "data-key": "m:jobs" }, h("h3", null, "Big jobs"),
      allJobs ? [h("ul", { class: "hv-jobs hv-bigjobs" }, jobGroup("jg:run", "Running", run, runFew, false), jobGroup("jg:wait", "Waiting", queued, waitFew, true)), moreJobs]
        : h("p", { class: "hv-none" }, "No big jobs are running or waiting.")) : null,
    h("div", { class: "hv-row", "data-key": "m:fold" }, fold("machine", ctx)),
    F.machine ? h("div", { class: "hv-more-body", "data-key": "m:more" },
      root.data ? h("section", { class: "hv-sec", "data-key": "m:root" }, h("h3", null, "What root was asked"),
        live.length || done.length ? h("ul", { class: "hv-reqs" }, live.map(j => reqLi(j, true)), done.slice(0, 8).map(j => reqLi(j, false)))
          : h("p", { class: "hv-none" }, "Nobody has asked root for anything yet.")) : null,
      units.length ? h("section", { class: "hv-root" }, h("h3", null, "Root's services"), h("ul", null, units.map(u => {
        const m = mark(u), at = since(u.since);
        return h("li", { "data-key": u.name, "data-mark": m },
          h("span", { class: "hv-umark", role: "img", "aria-label": m === "failed" ? "Failed" : m === "running" ? "Running" : "Idle" }),
          h("span", { class: "hv-unit" }, u.name.replace(/\.service$/, "")),
          h("span", { class: "hv-ustate" }, m),   // the mark's own word: systemd's "dead" for a job that is only between runs read as broken
          h("span", { class: "hv-since" }, at ? "since " + whenAt(at) : ""));
      }))) : null,
      h("section", { class: "hv-sec", "data-key": "m:out" }, h("h3", null, "Other work on the computer"),
        outside.length ? h("ul", { class: "hv-jobs" }, outside.map(o => h("li", { "data-key": "o:" + o.who + (o.chip || "") },
          o.agent ? byLink(o.who) : h("span", { class: "hv-by" }, whoName(o.who)), h("span", { class: "hv-cmd", title: o.cmd || null }, shortCmd(o.cmd) || plural(o.procs || 0, "process", "processes")),
          h("span", { class: "hv-up" }, `${fix(o.cores || 0, 1)} cores · ${sizeMb(o.mem || 0)}`),
          o.machine ? h("span", { class: "hv-on" }, runsOn({ ...o, agent: o.agent ? o.who : null })) : null))) : h("p", { class: "hv-none" }, "Nothing else is busy."))) : null];
}

const STALE = "Couldn't refresh, so this shows what it read last. It keeps trying.";
/** A refresh that failed after a good read: said above what the tab read last, as the classic pages say it (rootwarden.js, ledger.js). */
const stale = (key, ...rs) => (rs.some(r => r && r.failed && r.data) ? h("div", { "data-key": key }, staleNote(STALE)) : null);
// ---- History: who started whom, what's still owed, how runs ended ----
const ASK = { open: "no agent yet", owned: "with an agent", held: "on hold", person: "may need you" };
const GRADE = { delivered: "done", partial: "partly done", nothing: "not done", silent: "posted nothing", quiet: "no reply needed", not_asked: "not counted", not_run: "hit a usage limit" };
const isoAt = s => { const x = Date.parse(s || ""); return Number.isFinite(x) ? x : null; };
function owed(ctx) {
  const P = read("/api/progress", 60000, ctx), V = P.data;
  if (!V) return P.failed ? null : h("p", { class: "hv-none", "data-key": "h:owed" }, "Reading the asks…");
  const asks = (V.asks || []).filter(a => ASK[a.status]), n = k => asks.filter(a => a.status === k).length;
  const c = (V.outcomes && V.outcomes.counts) || {}, graded = (c.delivered || 0) + (c.partial || 0) + (c.nothing || 0) + (c.silent || 0);
  const list = asks.slice().sort((a, b) => (b.status === "person") - (a.status === "person") || (b.status === "open") - (a.status === "open") || (isoAt(b.when) || 0) - (isoAt(a.when) || 0)), some = F.owed ? list : list.slice(0, 6);
  // "Waiting for you" is the count Home shows, with the same list behind it; an ask only marked for the person here may be long settled
  const mine = needsKnown() ? h("a", { href: needsHref() }, int(needsKinds().blocked)) : "\u2013";
  return h("section", { class: "hv-sec", "data-key": "h:owed" }, h("h3", null, "What you asked for"),
    h("div", { class: "hv-figs" }, fig("h1", "Not done yet", int(asks.length), `${int(n("owned"))} with an agent, ${int(n("held"))} on hold`),
      fig("h2", "Waiting for you", mine, n("person") ? `${int(n("person"))} below may need you` : null), fig("h3", "No agent yet", int(n("open"))),
      graded ? fig("h4", "Did what was asked", Math.round(100 * (c.delivered || 0) / graded) + "%", `of ${plural(graded, "run")} in the last day`) : null),
    list.length ? h("ul", { class: "hv-owed" }, some.map(a => h("li", { "data-key": "a:" + a.id },
      h("span", { class: "hv-line" }, h(a.thread ? "a" : "span", { class: "hv-askt", href: a.thread ? threadHref(a.thread) : null, title: a.ask || null }, askWords(a)), a.thread ? [" · ", talk(a.thread)] : null),
      h("span", { class: "hv-uword", "data-tone": a.status === "person" ? "warn" : a.status === "open" ? "bad" : null }, ASK[a.status])))) : null,
    list.length > 6 ? toggle(F.owed ? "Show less" : `Show all ${int(list.length)}`, F.owed, () => { F.owed = !F.owed; ctx.update(); }, "hv-morebtn hv-owedall") : null);
}
function historyTab(ctx) {
  fresh();
  if (Date.now() - F.helpAt > 60000) { F.helpAt = Date.now(); loadHelpers(false); }
  const L = read("/api/ledger?limit=40", 30000, ctx);   // read with the fold shut too, so the old Ledger address (#ledger opens this tab) says when its refresh fails
  const out = [stale("h:stale", R["/api/progress"], L), owed(ctx),   // who started whom is the Agents tab's Lineage map now (person, 1130162004e1)
    h("section", { class: "hv-sec", "data-key": "h:ends" }, h("h3", null, "How each run ended"), history(ctx)),
    h("div", { class: "hv-row", "data-key": "h:fold" }, fold("history", ctx))];
  if (F.history) {
    const P = R["/api/progress"] || {}, rec = ((P.data && P.data.outcomes && P.data.outcomes.recent) || []).slice(0, 20);
    out.push(h("div", { class: "hv-more-body", "data-key": "h:more" },
      rec.length ? h("section", { class: "hv-sec", "data-key": "h:graded" }, h("h3", null, "What the latest runs got done"), h("ul", { class: "hv-reqs" }, rec.map(r => { const at = isoAt(r.ended);
        return h("li", { "data-key": "g:" + r.name + r.ended }, h("time", null, at ? whenAt(at) : ""), h("span", { class: "hv-uword", "data-tone": r.grade === "delivered" ? "good" : r.grade === "partial" ? "warn" : r.grade === "nothing" || r.grade === "silent" ? "bad" : null }, GRADE[r.grade] || r.grade),
          h("span", { class: "hv-line" }, h("a", { href: agentHref(r.name), title: codeTip(r.name) }, whoName(r.name)), r.why ? " · " + labelCodes(hereTimes(firstSentence(r.why))) : null)); }))) : null,
      h("section", { class: "hv-sec", "data-key": "h:ledger" }, h("h3", null, "Latest steps"),
        L.data && (L.data.rows || []).length ? h("ul", { class: "hv-reqs" }, L.data.rows.slice().sort((a, b) => b[0] - a[0]).map(([ts, a, th, , , x, d], i) => h("li", { "data-key": "s:" + ts + a + i },
          h("time", null, clock(ts * 1e3)), byLink(a), h("span", { class: "hv-line", title: d || null }, stepWords(x || d || "", labelCodes))))) : h("p", { class: "hv-none" }, L.failed ? "Couldn't read the steps." : L.data ? "No steps yet." : "Reading…"))));
  }
  return out;
}

const BODY = { working, history: historyTab, agents: agentsTab, usage, machine };
export function hivePage(ctx) {
  V.ctx = ctx;
  const tab = tabOf(ctx.arg);
  if (tab !== "working") V.open = null;
  if (tab !== "agents") embed(null, null);
  else if (SUBS.some(x => x[0] === ctx.arg)) V.sub = ctx.arg;
  const aside = V.open ? card(ctx) : null;
  return h("div", { class: "page la-hive", "data-width": "hive", "data-tab": tab, "data-sub": tab === "agents" ? V.sub : null, "data-card": aside ? "" : null },
    h("div", { class: "hv-col" },
      h("header", { class: "hv-head" }, h("h1", null, "Hive"),
        h("nav", { "aria-label": "Hive" }, TABS.map(([id, label]) => h("a", { href: id === "working" ? href("now") : href("now", id === "agents" ? V.sub : id), "aria-current": id === tab ? "page" : null }, label)))),
      h("div", { class: "hv-body", "data-key": "body:" + tab + (tab === "agents" ? ":" + V.sub : "") }, tab !== "working" ? h("h2", { class: "vh" }, TABS.find(x => x[0] === tab)[1] + (tab === "agents" ? ": " + SUBS.find(x => x[0] === V.sub)[1] : "")) : null, S.live ? BODY[tab](ctx) : waiting(S.failed, "Reading the board…", "the board"))),
    aside);
}
