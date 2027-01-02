// Work tiers (core/tiers.py; the person, 111311199053): each focus, thread and timer sits in a tier; a tier can be paused and has a
// stop point. Settings > Work tiers changes them through /api/work-tiers; a focus card and a thread's bar show a chip from the same read.
// State is in plain words and never a usage figure (a9179's review, rung WT-1): Running, Paused until Thu 9:00, Off, Stopped: …
import { h, tr } from "../core/dom.js";
import { LOC } from "../core/format.js";
import { status as st } from "../core/status.js";
import { S, can, jget, post } from "../core/store.js";
import { focusById, focusName, focusOf } from "../core/foci.js";
import { threadTitle } from "../core/model.js";
import { clock, dayName, ago } from "../core/format.js";
import { section, block, blocks, button, field, fieldErr, input, invalid, statusLabel, waiting } from "./kit.js";
import { act, isBusy } from "./activity.js";
import { confirm } from "./dialog.js";
import { lookA } from "./looka.js";

const T = { data: null, err: null, at: 0, p: null, again: 0, fails: 0, say: null, name: "", rename: {}, open: {}, logOpen: false, sel: new Set(), last: null };
const READ_EVERY = 30e3;

/** Read /api/work-tiers (at most every 30 s unless forced); `done` redraws. Everyone who asked while a read was out is told when it lands. A first
 *  read that failed (a busy or restarting server) is tried again after 2 s, 4 s, 8 s, then every 30 s: nothing else would redraw the page (J18). */
const waitingFor = new Set(), TRIES = 3;
export function loadTiers(done, force) {
  if (done) waitingFor.add(done);
  if (!force && (T.p || T.again || Date.now() - T.at < READ_EVERY)) { if (!T.p && !T.again) waitingFor.delete(done); return T.p; }
  clearTimeout(T.again); T.again = 0;
  T.p = jget("/api/work-tiers").then(v => { T.data = v; T.err = null; T.fails = 0; }, e => { T.err = e.message; T.fails++; if (e.status === 401 || e.status === 403) T.fails = Infinity; }).finally(() => {
    T.at = Date.now(); T.p = null;
    const tell = [...waitingFor];
    if (!T.data && T.fails < Infinity) T.again = setTimeout(() => { T.again = 0; loadTiers(null, true); }, T.fails > TRIES ? READ_EVERY : 1e3 * 2 ** T.fails);
    else waitingFor.clear();
    for (const f of tell) f();
  });
  return T.p;
}
/** True while the first read is out, or is being tried again: what is paused isn't known yet, so no page says a run is about to start. */
export const tiersUnread = () => !T.data && !!(T.p || T.again) && T.fails <= TRIES;

const tiers = () => (T.data && T.data.tiers) || [];
const OFF = "off";
const whenText = u => { const d = new Date(u * 1e3), days = (d - Date.now()) / 864e5; return days < 6 ? d.toLocaleDateString(LOC, { weekday: "short" }) + " " + clock(d) : dayName(d) + " " + clock(d); };
/** Paused by its own usage level, not by hand: it runs again by itself, and Resume only lets it run past the level until usage drops. */
const autoPaused = t => !!(t && t.paused && t.paused.auto === "usage");
const AUTO_HINT = "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under";
/** [status key, words]: a tier's state in plain words, no figures. */
export function tierState(t) {
  if (!t) return ["none", ""];
  if (String(t.id) === OFF || t.state === "off") return ["killed", "Off"];
  const p = t.paused;
  if (autoPaused(t)) return ["paused", "Paused by usage"];   // core/tiers.py usage_levels: lifts by itself once usage is back under (design pass 1218 #1)
  if (p && p.until) return p.until * 1e3 > Date.now() ? ["paused", "Paused until " + whenText(p.until)] : ["inuse", "Running"];
  if (p) return ["paused", "Paused until you resume it"];
  if (/stop point/.test(t.state || "")) return ["atstop", "Stopped: reached its weekly limit"];
  return ["inuse", "Running"];
}
const STATE_HINT = { inuse: "new work in this tier can start", paused: "nothing new in this tier starts until the pause ends; running work pauses gently or stops now, as the pause says", atstop: "the week's usage is past this tier's stop point; it runs again when the week resets", killed: "this tier never starts anything" };
const levelText = t => [t.pause_at != null ? `pauses gently at ${t.pause_at}%` : "", t.stop_at != null ? `stops now at ${t.stop_at}%` : ""].filter(Boolean).join(" and ");
// The stop itself is in the head's own menu ("Stops at"), so this line says only what that menu doesn't.
const stopText = t => String(t.id) === OFF ? "Nothing in it runs." : levelText(t) ? `It ${levelText(t)} of the week's usage, and runs again once usage is back under.` : null;

/** The tier a focus or thread sits in, as the page shows it: thread placement (exact, else the longest glob), else its focus, else the default. */
// fnmatch.fnmatchcase, as core/tiers.py matches: * any run, ? one character, [seq] and [!seq] one of (or none of) a set
const isGlob = g => /[*?[]/.test(g);
const glob = g => { let r = "", i = 0;
  while (i < g.length) { const c = g[i++];
    if (c === "*") r += ".*"; else if (c === "?") r += ".";
    else if (c === "[") { let j = i; if (g[j] === "!") j++; if (g[j] === "]") j++; while (j < g.length && g[j] !== "]") j++;
      if (j >= g.length) r += "\\["; else { let seq = g.slice(i, j).replace(/[\\\]]/g, "\\$&"); if (seq[0] === "!") seq = "^" + seq.slice(1); else if (seq[0] === "^") seq = "\\" + seq; r += "[" + seq + "]"; i = j + 1; } }
    else r += c.replace(/[.+^${}()|\\\]\/]/g, "\\$&"); }
  try { return new RegExp("^" + r + "$", "s"); } catch { return /^(?!)/; } };
export function tierOfFocus(fid) {
  const ts = tiers(); return ts.find(t => ((t.holds || {}).focus || []).includes(fid)) || ts.find(t => t.default) || null;
}
/** The thread placement that decides a conversation's tier, as [placement, tier], or null when it follows its focus. */
function placementOf(th) {
  const pl = tiers().flatMap(t => ((t.holds || {}).thread || []).map(g => [g, t]));
  return pl.find(([g]) => g === th) || pl.filter(([g]) => isGlob(g) && glob(g).test(th)).sort((a, b) => b[0].length - a[0].length)[0] || null;
}
export function tierOfThread(th, fid) {
  const hit = placementOf(th);
  return hit ? hit[1] : fid ? tierOfFocus(fid) : tiers().find(t => t.default) || null;
}

// Where Settings shows the work tiers: look A has them on its Accounts page, at that page's one address (rung 7a, drive_looka_routes).
const tiersAt = () => document.documentElement.dataset.look === "a" ? "#settings/accounts" : "#settings/work-tiers";

/** A small chip: the tier's name, and its state when that isn't Running. `title` says what it means. */
export function tierChip(t, { key } = {}) {
  if (!t) return null;
  const [k, words] = tierState(t), run = words === "Running";
  return h("span", { class: "chip tier-chip", "data-key": key || "tier", "data-tone": run ? null : st(k).tone, title: `In the ${t.name} work tier: ${words}. Change it in Settings, Work tiers.` },
    h("a", { href: tiersAt() }, t.name), run ? null : h("span", { class: "tier-chip-s" }, " · " + words));
}
/** Worth a chip: in a tier other than the default, or a tier that isn't running (a9179's review, 11131156d47e). */
const notable = t => t && (!t.default || tierState(t)[1] !== "Running");
/** On a focus card, only when its tier is notable. */
export const focusTierChip = fid => { const t = T.data ? tierOfFocus(fid) : null; return notable(t) ? tierChip(t, { key: "tier-" + fid }) : null; };
/** On a thread's bar: when its tier isn't running, or it sits apart from its focus (that is news even in the default tier). */
export function threadTierChip(th, fid) {
  if (!T.data) return null;
  const t = tierOfThread(th, fid), f = fid ? tierOfFocus(fid) : null;
  if (!t) return null;
  const apart = f ? t.id !== f.id : !t.default, held = tierState(t)[1] !== "Running";
  return apart || held ? tierChip(t, { key: "tier-thread" }) : null;
}

/** For the Settings nav dot: "Extra is paused" for one, "4 tiers paused" for more (their names run together read as one garbled name), else null. */
export function pausedTiers() {
  const held = tiers().filter(t => String(t.id) !== OFF && ["paused", "atstop"].includes(tierState(t)[0]));
  return held.length ? held.length === 1 ? held[0].name + " is paused" : `${held.length} tiers paused` : null;
}

// ---- Settings > Work tiers ----
// saved: runs only once the change is in (a new tier's or a rename's typed name is cleared then, not when the press starts, so a refusal
// keeps it in the box). A second press while the first is on its way is dropped by act, and leaves the tiers as they are.
/** A project went off or paused, and the server named other projects' conversations filed in it (r.also): they stopped too, which nobody saw for five days in
 *  2026-12 (hive-meta R138f). Say so, and let the person keep any of them: a ticked one gets a tier of its own. from: the tier the project was in. */
function askKeep(r, from, done) {
  const also = [...new Map(((r && r.also) || []).map(x => [x.thread, x])).values()]; if (!also.length) return;
  const runs = t => t && String(t.id) !== OFF && tierState(t)[0] !== "paused", to = [tiers().find(t => String(t.id) === String(from)), tiers().find(t => t.default), ...tiers()].find(runs), keep = new Set();
  const row = x => h("label", { class: "opt" }, h("input", { type: "checkbox", name: "keep", value: x.thread, onchange: e => { if (e.target.checked) keep.add(x); else keep.delete(x); } }),
    h("b", null, x.project), h("span", { class: "meta" }, threadTitle(x.thread) || x.thread));
  const list = also.map(x => to ? row(x) : h("p", null, x.project));
  confirm({ title: "Other work stops with it", ok: "Done", notice: true, body: [to ? "These jobs are filed in it too. Tick any that should keep going." : "These jobs are filed in it too.", ...list], onOk: async () => {
    if (!keep.size) return;
    const what = `Kept going: ${[...keep].map(x => x.project).join(", ")}.`;
    const d = await act("tiers-keep", what, async () => { let last; for (const x of keep) last = await post("/api/work-tiers", { op: "set", what: "thread:" + x.thread, tier: String(to.id) }); return last; }, done, what);
    if (d && d.tiers) { T.data = d; T.at = Date.now(); } done && done();
  } });
}
async function change(op, body, done, what, saved) {
  T.say = null;
  try { const r = await act("tiers-" + op, what || "Changing work tiers", () => post("/api/work-tiers", { op, ...body }), done); if (r === false) return; T.data = r; if (op === "pause") askKeep(r, null, done); T.at = Date.now(); T.say = what ? { text: what, tone: "good" } : null; if (saved) saved(); }
  catch (e) { T.say = { text: `Nothing changed: ${e.message}`, tone: "bad" }; }
  done();
}

// Pause choices: a time it lifts by itself, or until resumed.
const nextAt = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.getTime() / 1e3; };
const nextMonday = () => { const d = new Date(), n = ((8 - d.getDay()) % 7) || 7; return nextAt(n, 9); };
const PAUSES = [["3h", "For 3 hours", () => Math.round(Date.now() / 1e3 + 3 * 3600)], ["tom", "Until tomorrow 9:00", () => nextAt(1, 9)], ["mon", "Until Monday 9:00", nextMonday], ["none", "Until I resume it", () => null]];
const weekShare = v => (v == null ? "No stop" : `${v}% of the week`);
const STOPS = cur => [["none", weekShare(null)], ...[...new Set([95, 90, 85, 80, 70, 60, 50, 40, 30, ...(typeof cur === "number" ? [cur] : [])])].sort((a, b) => b - a).map(v => [String(v), weekShare(v)])];   // a stop set from the command line (65) shows as itself
const stopOpts = (cur, on) => STOPS(cur).map(([v, l]) => h("option", { value: v, selected: on && lvlVal(cur) === v ? "" : null }, l));
const stopMenu = (attrs, opts) => h("label", { class: "tier-stop" }, h("span", { class: "tier-stop-l" }, "Stops at"), h("select", { class: "input", disabled: isBusy("tiers-stop") || isBusy("tiers-limit") || null, ...attrs }, opts));
// Usage levels (core/tiers.py levels; the starter checks every few seconds): past the gentle one the tier pauses gently, past the hard one it stops now,
// and once usage is back under, the pause lifts by itself. A Resume you press holds until usage next drops under that level.
const LEVELS = (pre, cur) => [["none", pre === "pause gently" ? "No usage level to pause gently" : "No usage level to stop now"],
  ...[...new Set([95, 90, 85, 80, 70, 60, 50, 40, 30, ...(typeof cur === "number" ? [cur] : [])])].sort((a, b) => b - a).map(v => [String(v), `${pre[0].toUpperCase() + pre.slice(1)} at ${v}% of the week`])];   // a level set from the command line shows as itself
const lvlVal = v => (v == null ? "none" : String(v));
// The gentle level sits under the hard one (design pass 1218 #2): a gentle pick at or above the hard level, or a hard pick at or under the gentle one,
// isn't offered. The level a tier already has always shows, so one set from the command line still reads as itself.
const levelFits = (t, k, v) => { if (v === "none" || lvlVal(t[k]) === v) return true; const o = k === "pause_at" ? t.stop_at : t.pause_at; return typeof o !== "number" || (k === "pause_at" ? +v < o : +v > o); };

const KIND = { get focus() { return lookA() ? "Project" : "Focus"; }, thread: "Thread", job: "Timer" };
// Moving many at once (the person, 11160903a362): tick rows (Shift picks a run of them) and move them from the bar at the top, or drag a row
// (or, when it is ticked, every ticked row) onto another tier. A batch is one POST per item in turn, as the server takes one change a call.
const splitKey = k => { const i = k.indexOf(":"); return [k.slice(0, i), k.slice(i + 1)]; };
const labelOf = k => { const [kind, x] = splitKey(k); return kind === "focus" ? (focusById(x) ? focusName(x) : x) : x; };
const holderOf = k => { const [kind, x] = splitKey(k); return tiers().find(t => ((t.holds || {})[kind] || []).includes(x)) || null; };
const allKeys = () => tiers().flatMap(t => ["focus", "thread", "job"].flatMap(kind => ((t.holds || {})[kind] || []).map(x => `${kind}:${x}`)));
async function moveMany(keys, to, done) {
  const un = to === "_unset", tt = tiers().find(z => String(z.id) === to), dest = tt ? tt.name : to;
  const todo = keys.filter(k => un ? !k.startsWith("focus:") : String((holderOf(k) || {}).id) !== to);
  if (!todo.length) return;
  const one = todo.length === 1 ? labelOf(todo[0]) : null, what = one ? (un ? `${one} follows ${todo[0].startsWith("thread:") ? (lookA() ? "its project" : "its focus") : "the default tier"} now.` : `Moved ${one} to ${dest}.`)
    : un ? (lookA() ? `${todo.length} now follow their project or the default tier.` : `${todo.length} now follow their focus or the default tier.`) : `Moved ${todo.length} to ${dest}.`;
  let n = 0; const also = [], from = (holderOf(todo[0]) || {}).id; T.say = null;
  try {
    const r = await act("tiers-set", one ? what : `Moving ${todo.length}`, async () => { let last; for (const k of todo) { last = await post("/api/work-tiers", un ? { op: "unset", what: k } : { op: "set", what: k, tier: to }); also.push(...(last.also || [])); n++; } return last; }, done, what);
    if (r === false) return;
    T.data = r; T.at = Date.now(); T.say = { text: what, tone: "good" }; todo.forEach(k => T.sel.delete(k)); askKeep({ also }, from, done);
  } catch (e) { T.say = { text: n ? `Moved ${n} of ${todo.length}, then stopped: ${e.message}` : `Nothing changed: ${e.message}`, tone: "bad" }; loadTiers(done, true); }
  done();
}
const TD = { keys: null, el: null }, TD_TYPE = "text/x-h2-tier";
const dropMark = el => { if (TD.el && TD.el !== el) TD.el.removeAttribute("data-drop"); TD.el = el; };
const isTier = e => TD.keys && e.dataTransfer && [...(e.dataTransfer.types || [])].includes(TD_TYPE);
const dropZone = (id, done) => ({
  ondragover: (e, el) => { if (!isTier(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; dropMark(el); el.setAttribute("data-drop", "in"); },
  ondragleave: (e, el) => { if (!el.contains(e.relatedTarget)) { el.removeAttribute("data-drop"); if (TD.el === el) TD.el = null; } },
  ondrop: (e, el) => { if (!isTier(e)) return; e.preventDefault(); const keys = TD.keys; TD.keys = null; dropMark(null); el.removeAttribute("data-drop"); moveMany(keys, id, done); } });

function pick(key, e, el, done) {
  const on = e.target.checked, ks = [...el.closest(".tier-items").querySelectorAll("li.tier-it")].map(li => li.getAttribute("data-key"));
  const a = ks.indexOf(T.last), b = ks.indexOf(key);
  (e.shiftKey && a >= 0 && b >= 0 ? ks.slice(Math.min(a, b), Math.max(a, b) + 1) : [key]).forEach(k => on ? T.sel.add(k) : T.sel.delete(k));
  T.last = key; done();
}
function itemRow(kind, x, t, done) {
  const name = kind === "focus" ? focusName(x) : x, label = kind === "focus" && !focusById(x) ? x : name, key = `${kind}:${x}`, on = T.sel.has(key);
  return h("li", { class: "lr tier-it", "data-key": key, "data-on": on ? "" : null, draggable: "true", title: "Drag onto another tier to move it",
      ondragstart: e => { if (e.target.closest && e.target.closest("select,input,button")) return; TD.keys = on ? [...T.sel] : [key]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(TD_TYPE, TD.keys.join("\n")); e.dataTransfer.setData("text/plain", TD.keys.map(labelOf).join(", ")); },
      ondragend: () => { TD.keys = null; dropMark(null); } },
    h("div", { class: "lr-in frow fsplit" },
      h("label", { class: "tier-it-n" }, h("input", { type: "checkbox", class: "tier-pick", checked: on, "aria-label": `Select ${label}`, onclick: (e, el) => pick(key, e, el, done) }),
        h("span", null, h("span", { class: "muted" }, (kind === "thread" && x.includes("*") ? "Threads" : KIND[kind]) + " "), h("b", null, label))),
      h("span", { class: "frow-end" }, kind === "focus" ? rowStop(x, t, label, done) : null, h("select", { class: "input tier-move", "aria-label": `Move ${label} to`, title: `Move ${label} to another tier`, disabled: isBusy("tiers-set") || null,
        onchange: e => moveMany([key], e.target.value, done) },
        h("option", { value: "", selected: "" }, "Move to…"),
        tiers().filter(z => z.id !== t.id).map(z => h("option", { value: String(z.id) }, z.name)),
        kind !== "focus" ? h("option", { value: "_unset" }, kind === "thread" ? (lookA() ? "Follow its project" : "Follow its focus") : "Take out of tiers") : null)),
      kind === "focus" ? limitSaid(x, "tier-it-say") : null));
}
/** A project's own "Stops at". While it shares its tier, that tier's stop shows as the current choice; one of its own gives it a tier of its own (setLimit). */
function rowStop(fid, t, label, done) {
  if (String(t.id) === OFF) return null;
  const own = aloneIn(t, fid);
  return stopMenu({ "aria-label": `Stop point for ${label}`, "data-stop": "focus:" + fid, "data-key": "v" + PL.n, title: own ? "Past this share of the week's usage, nothing new in this project starts." : "It follows its tier's stop. Pick one of its own and it moves to a tier of its own, named after it.",
    onchange: e => setLimit(fid, e.target.value, done) },
    own ? stopOpts(t.stop, true) : [h("optgroup", { label: tr("Its tier's stop") }, h("option", { value: "", selected: "" }, weekShare(t.stop))), h("optgroup", { label: tr("A stop of its own") }, stopOpts(null, false))]);
}
// A save draws its menu anew (a project's row even moves to another tier's list), which drops the keyboard: give it back once, unless it went elsewhere meanwhile.
const backTo = k => requestAnimationFrame(() => { const a = document.activeElement, n = document.querySelector(`select[data-stop="${CSS.escape(k)}"]`); if (n && (!a || a === document.body)) n.focus({ preventScroll: true }); });
/** The bar over the tiers while rows are ticked: how many, where to move them, clear. */
function selBar(done) {
  const keys = [...T.sel], n = keys.length; if (!n) return null;
  const anyFocus = keys.some(k => k.startsWith("focus:"));
  return h("div", { class: "tier-bar", "data-key": "tier-bar", role: "region", "aria-label": "Selected items" },
    h("b", { "aria-live": "polite" }, `${n} selected`),
    h("select", { class: "input", "aria-label": "Move selected to", disabled: isBusy("tiers-set") || null, onchange: e => { const v = e.target.value; if (v) moveMany(keys, v, done); } },
      h("option", { value: "", selected: "" }, "Move selected to…"),
      tiers().map(z => h("option", { value: String(z.id) }, z.name)),
      anyFocus ? null : h("option", { value: "_unset" }, (lookA() ? "Follow their project or the default" : "Follow their focus or the default"))),
    button("Clear", () => { T.sel.clear(); T.last = null; done(); }, { size: "s", kind: "quiet" }));
}

function tierBlock(t, done) {
  const id = String(t.id), [k, words] = tierState(t), holds = t.holds || {}, n = ["focus", "thread", "job"].reduce((a, x) => a + (holds[x] || []).length, 0);
  const paused = !!t.paused && id !== OFF && k === "paused";
  const pauseMenu = id === OFF ? null : paused
    ? button(autoPaused(t) ? "Resume anyway" : "Resume", () => change("resume", { tier: id }, done, `${t.name} runs again.`), { size: "s", busy: isBusy("tiers-resume"), title: autoPaused(t) ? "It runs past its usage level until usage next drops back under it" : null })
    : h("select", { class: "input tier-pause", "aria-label": `Pause ${t.name}`, title: `Pause ${t.name}: nothing new in it starts; what is running is asked to stop`, disabled: isBusy("tiers-pause") || null,
      onchange: e => { const [m, v] = e.target.value.split(":"), c = PAUSES.find(p => p[0] === v); if (!c || !MODE_SAYS[m]) return;
        const go = () => { const u = c[2](); change("pause", { tier: id, until: u, mode: m }, done, `${t.name} is ${m === "hard" ? "stopped" : "pausing gently"} ${u ? "until " + whenText(u) : "until you resume it"}.`); };
        // Stop now ends every agent's turn in the tier, so it asks first, as Pause all and a focus's Pause do (design pass 1218 #3); gently goes on one pick.
        if (m !== "hard") return go(); e.target.value = "";
        confirm({ title: `Stop ${t.name} now?`, ok: "Stop now", kind: "danger", body: [h("p", { class: "pause-says" }, MODE_SAYS.hard.says), h("p", { class: "meta" }, c[1])], onOk: go }); } },
      h("option", { value: "", selected: "" }, "Pause…"),
      ["gentle", "hard"].map(m => h("optgroup", { label: MODE_SAYS[m].label }, PAUSES.map(([v, l]) => h("option", { value: `${m}:${v}`, title: MODE_SAYS[m].says }, l)))));
  const stop = id === OFF ? null : stopMenu({ "aria-label": `Stop point for ${t.name}`, "data-stop": "tier:" + id, title: "Past this share of the week's usage, nothing new in this tier starts",
    onchange: e => change("stop", { tier: id, pct: e.target.value }, done, `${t.name}: stop point saved.`).then(() => backTo("tier:" + id)) }, stopOpts(t.stop, true));
  const items = ["focus", "thread", "job"].flatMap(kind => (holds[kind] || []).slice().sort((a, b) => (kind === "focus" ? focusName(a).localeCompare(focusName(b)) : a.localeCompare(b))).map(x => itemRow(kind, x, t, done)));
  const rn = T.rename[id] ?? t.name;
  const name = t.name + (t.default ? " (default)" : ""), state = statusLabel(k, words, { title: autoPaused(t) ? AUTO_HINT : STATE_HINT[k] });
  // Name and state share one cell beside the menus: the state goes under a long name instead of cutting it.
  return block({ title: id === OFF ? name : h("span", { class: "tier-h" }, h("span", null, name), state), sub: stopText(t), state: id === OFF ? state : null, key: "tier-" + id, actions: id === OFF ? null : [stop, pauseMenu] },
    h("div", { class: "tier-drop", "data-key": "drop", ...dropZone(id, done) },
      items.length ? h("ul", { class: "list tier-items" }, items) : h("p", { class: "field-h" }, t.default ? (lookA() ? "Every project you don't place goes here." : "Every focus you don't place goes here.") : "Nothing is in this tier. Drag something here, or move it from its own tier.")),
    id === OFF ? null : h("details", { class: "tier-more", "data-key": "more", open: T.open[id] ? "" : null, ontoggle: e => { T.open[id] = e.target.open; } }, h("summary", null, "Automatic pause, name and more"),
    h("div", { class: "frow", "data-key": "levels" },
      [["pause_at", "pause gently", "Pause gently past", "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point"], ["stop_at", "stop now", "Stop now past", "Past this share of the week's usage, the tier stops now: agents end their turn at their next step"]].map(([k, pre, lab, tip]) =>
        field(lab, h("select", { class: "input", "aria-label": `Usage level to ${pre} for ${t.name}`, title: tip, disabled: isBusy("tiers-levels") || null,
          onchange: e => change("levels", { tier: id, pause_at: k === "pause_at" ? e.target.value : lvlVal(t.pause_at), stop_at: k === "stop_at" ? e.target.value : lvlVal(t.stop_at) }, done, `${t.name}: usage levels saved.`) },
          LEVELS(pre, t[k]).filter(([v]) => levelFits(t, k, v)).map(([v, l]) => h("option", { value: v, selected: lvlVal(t[k]) === v ? "" : null }, v === "none" ? l : `${v}% of the week`)))))),
    h("form", { class: "frow", onsubmit: e => { e.preventDefault(); const v = (T.rename[id] || "").trim(); if (v && v !== t.name) change("rename", { tier: id, name: v }, done, `Renamed to ${v}.`, () => { delete T.rename[id]; }); } },
      h("div", { class: "frow-grow", "data-size": "s" }, field("Name", input({ value: rn, maxlength: 40, "aria-label": `Name of ${t.name}`, oninput: e => { T.rename[id] = e.target.value; } }))),
      button("Rename", null, { type: "submit", size: "s", kind: "quiet" }),
      t.default ? null : button("Make default", () => change("default", { tier: id }, done, `Work with no tier now goes to ${t.name}.`), { size: "s", kind: "quiet" }),
      t.default ? null : button("Remove tier", () => { confirm({ title: `Remove ${t.name}?`, body: ["What it holds moves to the default tier."], ok: "Remove", kind: "danger", onOk: () => change("drop", { tier: id }, done, `Removed ${t.name}.`) }); }, { size: "s", kind: "danger" }))));
}

function logBlock() {
  const log = (T.data && T.data.log) || [];
  return block({ title: "Recent changes", sub: log.length ? `last ${log.length}` : "none yet", key: "tier-log", fold: true, open: T.logOpen, onToggle: o => { T.logOpen = o; } },
    log.length ? h("ul", { class: "plain tier-log" }, log.map((e, i) => h("li", { "data-key": String(i) }, h("span", null, e.text), h("span", { class: "muted" }, ` · ${e.who === "you" ? "you" : "an agent you asked"}, ${ago(e.at * 1e3)}`)))) : h("p", { class: "field-h" }, "Changes you make here show up in this list."));
}

const STOP_SAYS = "Each plan has its own week. With a stop at 60%, new agents in the tier only use plans that are under 60%. Agents already at work carry on, and a sleeping agent still wakes when it gets a message. Give a project its own stop and it gets a tier of its own.";
export function tiersSection(ctx) {
  if (!can("tier")) return null;
  const done = ctx.update;
  if (T.data && T.sel.size) { const have = new Set(allKeys()); [...T.sel].forEach(k => { if (!have.has(k)) T.sel.delete(k); }); }
  const body = !T.data ? waiting(T.err, "Reading…", "the tiers")
    : [h("p", { class: "tier-intro" }, "Pause a tier and nothing new in it starts; running work is asked to stop. Tick rows or drag one to move it."),
      h("p", { class: "tier-intro" }, STOP_SAYS),
      selBar(done),
      T.say ? h("p", { class: "fmsg", "data-tone": T.say.tone, role: "status" }, T.say.text) : null,
      blocks(...tiers().map(t => tierBlock(t, done)), logBlock()),
      // An empty name is said beside the box (WCAG 3.3.1, drive_app_errors), and typing a name clears it.
      h("form", { class: "frow", "data-key": "tier-new", onsubmit: e => { e.preventDefault(); if (isBusy("tiers-new")) return; const v = T.name.trim(); if (!v) { T.bad = "Give the new tier a name first, like Weekend."; return done(); } T.bad = ""; change("new", { name: v }, done, `Added ${v}.`, () => { T.name = ""; }); } },
        h("div", { class: "frow-grow", "data-size": "s" }, field("Add a tier", input({ placeholder: "a name, like Weekend", value: T.name, maxlength: 40, ...invalid("err-tname", T.bad), oninput: e => { T.name = e.target.value; if (T.bad && T.name.trim()) { T.bad = ""; done(); } } })), fieldErr("err-tname", T.bad)),
        button("Add", null, { type: "submit", busy: isBusy("tiers-new") })),
      h("p", { class: "field-h" }, "Upkeep (backups, guards, the watchdog) is never paused.")];
  return section({ title: "Work tiers", note: "what may start new work, and until when", level: 1 }, body);
}

// ---- Pause / Resume on one conversation or focus (friction-redesign, ad748 11250102f453: "one obvious Pause / Resume on a thread and on a
// focus ... say what pausing does"). Built on the work tiers above, so the starter honours it: a held tier starts no new run.
// A focus that has a tier to itself pauses that tier, so it can lift by itself at a time; anything else moves into the Off tier until resumed,
// and Resume puts it back where it was (core/tiers.py keeps where it stood on the Off tier; without that, a thread follows its focus again and a focus goes to the default).
// The words say only what core does: a held tier starts no new run, and a run already going is asked at its next step to save and stop
// (core inbox.pause_note, which also reads a move into Off) and has its turn ended 90 s later if it hasn't (inbox.pause_end, config pause_end).
// Two ways (core/tiers.py --mode; the person, 12171955f305): gently, an agent at work goes on to a good stopping point (its turn is ended for it after
// config pause_gentle_max_s, 30 min); stop now, its turn ends at its next tool call, after one line on where it stood. Either way it picks up in the same session on Resume.
export const PAUSE_SAYS = "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.";
export const MODE_SAYS = {
  gentle: { label: "Pause gently", says: "An agent at work is told to pause, works on to a good stopping point, then saves and stops (if it is still going after the gentle limit, 30 minutes by default, its turn is ended for it)." },
  hard: { label: "Stop now", says: "An agent at work ends its turn at its next step, after one line on where it stood." },
};
let MODE = "gentle";   // the last way chosen in a dialog, offered first next time
const modePick = () => h("div", { class: "pause-until pause-mode", role: "radiogroup", "aria-label": "How" }, ["gentle", "hard"].map(m =>
  h("label", { class: "opt" }, h("input", { type: "radio", name: "pausemode", value: m, checked: m === MODE || null, onchange: () => { MODE = m; } }), h("b", null, MODE_SAYS[m].label), h("span", { class: "meta" }, " " + MODE_SAYS[m].says))));
// Where a thing stood before Pause moved it into Off: core/tiers.py keeps it on the Off tier ("was"), so Resume on any device puts it back
// (a0ad9's review, 112503361aba). This browser's own note is kept only for a core too old to say.
const WAS_KEY = "hive.pause.was";
const offTier = () => tiers().find(t => String(t.id) === OFF);
const wasFor = k => { const o = offTier(), w = o && o.was; return w && typeof w === "object" ? w[k] : wasOf()[k]; };
const wasOf = () => { try { return JSON.parse(localStorage.getItem(WAS_KEY) || "{}") || {}; } catch { return {}; } };
const setWas = (k, v) => { try { const m = wasOf(); if (v == null) delete m[k]; else m[k] = v; localStorage.setItem(WAS_KEY, JSON.stringify(m)); } catch { /* private mode: Resume falls back */ } };
const keyName = k => { const [kind, x] = splitKey(k); return kind === "focus" ? (focusById(x) ? focusName(x) : x) : kind === "thread" ? (isGlob(x) ? `conversations ${x}` : (threadTitle(x) || x)) : `${tr("the timer")} ${x}`; };   // tr: the line it goes in is translated whole, its names are not (product-test nightly 2026-11-25)

/** Where a focus or conversation stands for Pause / Resume, or null before the tiers are read (or without the right to change them).
 *  held: nothing new in it starts now. by: the placement that holds it ("thread:x", "focus:y", or "tier" when its tier itself is paused).
 *  alone: a focus with a tier to itself, so a pause there can end at a set time. others: what else a tier Resume would start. */
export function pauseOf(kind, id, fid) {
  if (!T.data || !can("tier")) return null;
  const t = kind === "focus" ? tierOfFocus(id) : tierOfThread(id, fid); if (!t) return null;
  const k = tierState(t)[0], off = String(t.id) === OFF, holds = t.holds || {}, me = `${kind}:${id}`;
  const own = (holds[kind] || []).includes(id);
  const others = ["focus", "thread", "job"].flatMap(x => (holds[x] || []).map(y => `${x}:${y}`)).filter(x => x !== me);
  const held = off || k === "paused";
  // what holds it: its own place in Off, its focus's place in Off, a pattern such as "1125*" in Off ("elsewhere": Resume opens Settings), or a paused tier
  const by = !held ? null : off ? (own ? me : kind === "thread" && fid && tierOfFocus(fid) === t ? `focus:${fid}` : "elsewhere") : "tier";
  return { t, held, by, own, off, until: !off && t.paused && t.paused.until ? t.paused.until : null, alone: kind === "focus" && own && !others.length && !t.default && !off, others: by === "tier" ? others : [] };
}

/** The one pause for everything (core/tiers.py pause_all): true while a pause it set still holds. null before the tiers are read. */
export function allPaused() {
  if (!T.data) return null;
  const now = Date.now() / 1e3;
  if (T.data.hold) return true;   // a hive hold (the pause command, core/holds.py): Resume lifts it too
  return tiers().some(t => t.paused && t.paused.all && (t.paused.until == null || t.paused.until > now));
}
const allRun = (op, what, done, mode) => act("tiers-" + op, what, () => post("/api/work-tiers", mode ? { op, tier: "all", mode } : { op, tier: "all" }), done, what).then(r => { if (r && r.tiers) { T.data = r; T.at = Date.now(); } done && done(); });
/** Pause every work tier (look A's sidebar Pause). A refusal shows in the dialog, which stays open. */
export function pauseAll(done) {
  confirm({ title: "Pause all work?", ok: "Pause", body: [h("p", { class: "pause-says" }, PAUSE_SAYS), modePick(), h("p", { class: "meta" }, (lookA() ? "To pause one project or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage." : "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage."))],
    onOk: () => allRun("pause", MODE === "hard" ? "All work is stopped until you resume it." : "All work is pausing gently until you resume it.", done, MODE) });
}
/** Lift the pauses pauseAll set; pauses set tier by tier stay. */
export const resumeAll = done => allRun("resume", "All work runs again.", done).catch(() => done && done());

/** "Paused" or "Paused until Thu 9:00", for a chip beside the name. */
export const pausedWords = p => p && p.held ? (p.until ? "Paused until " + whenText(p.until) : "Paused") : "";

/** Open Pause (with its "until" choices where the tier allows it) or Resume for one focus or conversation. done redraws the page. */
export function askPause(kind, id, fid, done) {
  const p = pauseOf(kind, id, fid); if (!p) return;
  const me = `${kind}:${id}`, name = keyName(me), redraw = () => done && done();
  // act logs it under "What's happening"; a refusal throws, so a dialog shows it beside its buttons and keeps itself open.
  const run = (op, body, what) => act("tiers-" + op, what, () => post("/api/work-tiers", { op, ...body }), redraw, what).then(r => { if (r && r.tiers) { T.data = r; T.at = Date.now(); } redraw(); if (op === "pause" || op === "set") askKeep(r, p.t.id, done); });
  const now = f => f().catch(() => redraw());
  if (p.held) {
    if (p.by === "tier") {
      const also = p.others.map(keyName);
      const go = () => run("resume", { tier: String(p.t.id) }, `${name} runs again.`);
      // the default tier also holds everything with no tier of its own, which no list names (review a937f)
      if (p.t.default) also.push(tr((lookA() ? "every conversation and project with no work tier of its own" : "every conversation and focus with no work tier of its own")));
      if (!also.length) return now(go);
      return confirm({ title: `Resume ${name}?`, ok: "Resume", body: [`It is paused with ${also.length === 1 ? `one other` : `${also.length} others`} that share its work tier; resuming starts them too: ${also.slice(0, 6).join(", ")}${also.length > 6 ? ` and ${also.length - 6} more` : ""}.`], onOk: go });
    }
    if (p.by === "elsewhere") { location.hash = tiersAt(); return; }
    // held by its own place in Off (or its focus's): back where it was
    const k = p.by, was = wasFor(k), back = was != null && tiers().some(z => String(z.id) === String(was)) ? String(was) : null;
    const what = `${keyName(k)} runs again.`;
    const go = () => (back ? run("set", { what: k, tier: back }, what) : run("unset", { what: k }, what)).then(r => { setWas(k, null); return r; });
    if (k === me) return now(go);
    return confirm({ title: `Resume ${keyName(k)}?`, ok: "Resume", body: [(lookA() ? `This conversation is paused with its project, ${keyName(k)}. Resuming starts the project and its conversations again.` : `This conversation is paused with its focus, ${keyName(k)}. Resuming starts the focus and its conversations again.`)], onOk: go });
  }
  // Pause. A focus alone in its tier can end at a time; otherwise it lasts until Resume.
  let pick = "none";
  // a conversation of this focus placed in a tier of its own follows that tier, not the focus (core/tiers.py tier_of): say which keep going
  // That covers a pattern too: "fw-*" placed in tier B keeps fw-bench running while its focus pauses (a0ad9's review, 112503361aba).
  const apart = kind !== "focus" ? [] : [...new Set([
    ...tiers().flatMap(t => String(t.id) === OFF ? [] : ((t.holds || {}).thread || []).filter(x => !isGlob(x) && focusOf(x) === id)),
    ...[...S.threads.keys()].filter(th => focusOf(th) === id).map(placementOf).filter(hit => hit && String(hit[1].id) !== OFF).map(hit => hit[0])])].map(x => keyName("thread:" + x));
  const opt = ([v, l]) => h("label", { class: "opt" }, h("input", { type: "radio", name: "pausepick", value: v, checked: v === pick || null, onchange: () => { pick = v; } }), h("b", null, l));
  confirm({
    title: `Pause ${name}?`, ok: "Pause",
    body: [h("p", { class: "pause-says" }, PAUSE_SAYS), modePick(),
      p.alone ? h("div", { class: "pause-until", role: "radiogroup", "aria-label": "How long" }, PAUSES.map(opt))
        : h("p", { class: "meta" }, "It stays paused until you press Resume here."),
      apart.length ? h("p", { class: "meta pause-apart" }, `${apart.length === 1 ? `One conversation in it has` : `${apart.length} conversations in it have`} a work tier of ${apart.length === 1 ? "its" : "their"} own and keep${apart.length === 1 ? "s" : ""} going: ${apart.slice(0, 4).join(", ")}${apart.length > 4 ? ` and ${apart.length - 4} more` : ""}. Pause ${apart.length === 1 ? "it" : "them"} from ${apart.length === 1 ? "its" : "their"} own menu.`) : null,
      h("p", { class: "meta" }, "To see or change every pause, open Settings, Work tiers.")],
    onOk: () => {
      const m = MODE, how = m === "hard" ? "stopped" : "pausing gently";
      if (p.alone) { const c = PAUSES.find(x => x[0] === pick), u = c ? c[2]() : null; return run("pause", { tier: String(p.t.id), until: u, mode: m }, `${name} is ${how} ${u ? "until " + whenText(u) : "until you resume it"}.`); }
      if (p.own) setWas(me, String(p.t.id)); else setWas(me, null);
      return run("set", { what: me, tier: OFF, mode: m }, `${name} is ${how} until you resume it.`);
    },
  });
}

/** The visible pair while paused: a "Paused…" chip and Resume. null while it runs. */
export function pausedStrip(kind, id, fid, done) {
  const p = pauseOf(kind, id, fid); if (!p || !p.held) return null;
  return h("span", { class: "pause-strip", "data-key": "pause-" + kind, role: "group", "aria-label": pausedWords(p) },
    h("span", { class: "chip tier-chip", "data-tone": st("paused").tone, title: PAUSE_SAYS }, pausedWords(p)),
    button("Resume", e => { if (e && e.stopPropagation) e.stopPropagation(); askPause(kind, id, fid, done); }, { size: "s", kind: "quiet", icon: "play", cls: "pause-resume", busy: isBusy("tiers-resume") || isBusy("tiers-set") || isBusy("tiers-unset") }));
}

// ---- Pause, Resume and the weekly limit on a project's own page (the person, 1201033176c8: "should be able to pause resume set limits etc
// on the project page"). Pause goes through askPause above. The limit is the stop point of the project's tier: a project with a tier to itself
// changes that tier's stop; one that shares a tier (most sit in the default one) gets a tier of its own, named after it, with that stop, so the
// limit holds for this project alone and a later Pause can end at a set time. The Off tier has no limit to set (a paused project sits there).
const PL = { f: null, say: null, n: 0 };   // n: the menus' data-key. A new one after each save draws them anew, so after a refusal they show the stop that holds, not the one picked
const limitSaid = (fid, cls) => PL.f === fid && PL.say ? h("p", { class: "fmsg " + cls, "data-key": "limit-said", "data-tone": PL.say.tone, role: "status" }, PL.say.text) : null;
const tierName = fid => { const base = (focusById(fid) ? focusName(fid) : fid).replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[^A-Za-z0-9]+/, "").slice(0, 40).trim() || "Project " + fid.slice(0, 30);
  const taken = n => tiers().some(t => t.name.toLowerCase() === n.toLowerCase());
  if (!taken(base)) return base;
  for (let i = 2; i < 100; i++) { const n = base.slice(0, 37).trim() + " " + i; if (!taken(n)) return n; }
  return "Project " + Date.now().toString(36); };
const aloneIn = (t, fid) => !!t && !t.default && String(t.id) !== OFF && ((t.holds || {}).focus || []).includes(fid) && !((t.holds || {}).focus || []).some(x => x !== fid) && !["thread", "job"].some(k => ((t.holds || {})[k] || []).length);
/** Put a project into its new tier with what its old one had. A new tier runs, so the old one's pause and usage levels go onto it BEFORE the project moves in:
 *  a paused project stays paused. d is the server's answer to "new", so a pause made on another device a moment ago counts too.
 *  A step that fails before the move takes the empty tier away again. After the move is sent it stays, whatever came back: dropping it would put the project in the default tier. */
async function moveOwn(fid, id, d) {
  const send = b => post("/api/work-tiers", b), list = (d.tiers || []).filter(z => String(z.id) !== id), at = list.find(z => ((z.holds || {}).focus || []).includes(fid)) || list.find(z => z.default) || {};
  let sent = false;
  try {
    if (String(at.id) === OFF) throw new Error(tr("it was paused a moment ago. Resume it first."));
    if (at.pause_at != null || at.stop_at != null) await send({ op: "levels", tier: id, pause_at: lvlVal(at.pause_at), stop_at: lvlVal(at.stop_at) });
    const q = at.paused, now = Date.now() / 1e3;
    if (q && (q.until == null || q.until > now)) {
      const mode = q.mode ? { mode: q.mode } : {};
      // Resume all lifts only the pauses Pause all made, so that one is made again, unless it would also stop a tier that runs now.
      const all = q.all && d.hold && list.every(z => String(z.id) === OFF || (z.paused && z.paused.auto !== "usage" && (z.paused.until == null || z.paused.until > now)));
      // A usage pause lifts by itself once usage is back under, and only the starter can make one: a pause sent from here is one by hand, and the starter leaves
      // those alone. So this one ends after 3 minutes, and the starter's next check pauses the tier by the levels above if usage is still past them.
      const until = q.auto === "usage" ? Math.round(now + 180) : q.until ?? null;
      await send({ op: "pause", tier: all ? "all" : id, until, ...mode });
    }
    sent = true;
    return await send({ op: "set", what: "focus:" + fid, tier: id });
  } catch (e) { if (!sent) await send({ op: "drop", tier: id }).catch(() => {}); throw e; }
}
async function setLimit(fid, v, done) {
  const p = pauseOf("focus", fid); if (!p || !v) return;
  const t = p.t, name = focusById(fid) ? focusName(fid) : fid, words = v === "none" ? "no weekly limit of its own" : `stops at ${v}% of the week`;
  const what = `${name} ${words}.`;
  PL.f = fid; PL.say = null;
  try {
    const r = await act("tiers-limit", what, async () => {
      if (aloneIn(t, fid)) return post("/api/work-tiers", { op: "stop", tier: String(t.id), pct: v });
      const n = tierName(fid), made = await post("/api/work-tiers", v === "none" ? { op: "new", name: n } : { op: "new", name: n, pct: v });
      const nt = (made.tiers || []).find(z => z.name === n); if (!nt) throw new Error("the new tier didn't show up");
      return moveOwn(fid, String(nt.id), made);
    }, done, what);
    if (r === false) return;
    if (r && r.tiers) { T.data = r; T.at = Date.now(); }
    PL.say = { text: `Saved: ${words}.`, tone: "good" };
    const said = PL.say; setTimeout(() => { if (PL.say === said) { PL.say = null; done && done(); } }, 6000);
  } catch (e) { PL.say = { text: `Nothing changed: ${e.message}`, tone: "bad" }; loadTiers(done, true); }
  PL.n++; done && done(); backTo("focus:" + fid);
}
/** The row under a project's name: where it stands (Running, Paused…, Stopped at its limit), Pause… or Resume, and its weekly limit.
 *  null before the tiers are read or without the right to change them. */
export function projectControls(fid, done) {
  const p = pauseOf("focus", fid); if (!p) return null;
  const t = p.t, [k, words] = tierState(t), off = String(t.id) === OFF;
  const shared = !aloneIn(t, fid) && !off;
  const state = p.held ? pausedStrip("focus", fid, null, done)
    : k !== "inuse" ? h("span", { class: "chip tier-chip", "data-key": "pj-state", "data-tone": st(k).tone, title: STATE_HINT[k] || null }, words) : null;   // Running says nothing: Pause… beside it is the sign (no chip for a calm project, a9179's review)
  const pause = p.held ? null : button("Pause…", () => askPause("focus", fid, null, done), { size: "s", kind: "quiet", icon: "pause", cls: "pj-pause", title: PAUSE_SAYS, busy: isBusy("tiers-pause") || isBusy("tiers-set") });
  const cur = t.stop == null ? "none" : String(t.stop);
  const limit = off ? null : h("label", { class: "pj-limit", "data-key": "pj-limit" }, h("span", { class: "pj-limit-l" }, "Weekly limit"),
    h("select", { class: "input", "aria-label": "Weekly limit for this project", "data-stop": "focus:" + fid, "data-key": "v" + PL.n,
      title: shared ? `It shares the ${t.name} work tier${t.default ? " with everything that has no tier of its own" : ""}; a limit set here gives this project a tier of its own.` : "Past this share of the week's usage, nothing new in this project starts.",
      disabled: isBusy("tiers-limit") || null, onchange: e => setLimit(fid, e.target.value, done) },
      shared ? h("option", { value: "", selected: "" }, `${t.name} tier: ${t.stop == null ? "no limit" : t.stop + "% of the week"}`) : null,
      STOPS(shared ? null : t.stop).map(([v, l]) => h("option", { value: v, selected: !shared && cur === v ? "" : null }, v === "none" ? "No limit of its own" : `Stops at ${l}`))));
  const say = limitSaid(fid, "pj-ctl-say");
  return h("div", { class: "pj-ctl", "data-key": "pj-ctl", role: "group", "aria-label": "Run, pause and limit" }, state, pause, limit,
    h("a", { class: "pj-ctl-more", href: tiersAt(), title: "Every tier, pause and limit" }, "All limits"), say);
}
