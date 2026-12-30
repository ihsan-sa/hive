// Which revision of a design is on the screen, and the way back through the others. Three pieces, for the frame (design.js) to place:
// a chip beside the design's name ("rev 12, 3 min ago"), the history in the drawer, and a bar over the drawing that is there only while an
// older revision, or work in progress, is shown. The newest is followed as it is saved; ‹ and › (or [ and ]) step through the older ones.
// It knows nothing about any kind of file. The answers come from designs.py (/api/cad/state and /api/cad/history).
import { h, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { ago, stamp } from "../core/format.js";
import { draftName } from "./sent.js";

const KIND = { board: "Board", schematic: "Schematic", rules: "Rules", model: "Model", results: "Results", layout: "Layout", code: "Code" };
export const whatOf = w => (w || []).map(k => tr(KIND[k] || k)).join(", ");
const when = t => h("time", { title: stamp(t * 1000), "data-t": t }, ago(t * 1000));
const DAY = 86400000;
const dayOf = t => { const a = new Date(t * 1000), n = new Date(); a.setHours(0, 0, 0, 0); n.setHours(0, 0, 0, 0); const d = Math.round((n - a) / DAY);
  return d <= 0 ? tr("Today") : d === 1 ? tr("Yesterday") : a.toLocaleDateString(document.documentElement.lang || undefined, { weekday: d < 7 ? "long" : undefined, day: "numeric", month: "long", year: a.getFullYear() === n.getFullYear() ? undefined : "numeric" }); };

// What the person last had on the screen, kept in this browser: { rev, t } by design, the newest 200.
const SEEN = "h2-design-seen";
const seenAll = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || {}; } catch { return {}; } };
export const seenOf = key => seenAll()[key] || null;
function saw(key, rev) {
  try { const all = seenAll(); all[key] = { rev, t: Math.round(Date.now() / 1000) }; const ks = Object.keys(all); if (ks.length > 200) for (const k of ks.sort((a, b) => all[a].t - all[b].t).slice(0, ks.length - 200)) delete all[k]; localStorage.setItem(SEEN, JSON.stringify(all)); } catch {}
}

/** opts: key() the design's name in the browser's memory, state() the newest as last heard, load() the list (a promise), pick(rev | null) to
 *  show one (null: follow the newest), compare(older, newer | null) and can() whether two can be shown together, room the frame's drawer,
 *  changed(kinds) what has changed since the person last looked, design(d) to go to the design this file is only a copy of (designlist.py newer's `of`), or to the trial that is ahead of it (`next`). Returns { chip, row (the chip and What changed), bar, pop, paint, look, step, close, focus, history (opens it), revs, entry, reset, end }. */
export function revBar({ key, state, load, pick, compare, can = () => true, room, changed = () => {}, design }) {
  let shown = null, list = null, listOf = "", open = false, asked = 0, kept = 0, gone = 0, last = null, looked = false, again = 0;   // shown: the revision on the screen, null for the newest; last: where the person left off; asked, kept, gone: which question for the list was the last, the one list answers, and the last before reset()
  const mk = (label, ic, cls, on) => { const b = h("button", { type: "button", class: "cad-ib rv-b " + cls, title: label, "aria-label": label }, icon(ic)); b.addEventListener("click", on); return b; };
  const name = h("b", { class: "rv-name" }), meta = h("span", { class: "rv-meta" });
  const chip = h("button", { type: "button", class: "rv-main", "aria-haspopup": "true", "aria-expanded": "false", hidden: true }, h("i", { class: "rv-dot" }), name, meta);
  const older = mk("Older revision ([)", "chevron-left", "rv-old", () => step(1)), newer = mk("Newer revision (])", "chevron-right", "rv-new", () => step(-1));
  const what = h("span", { class: "rv-what" }), say = h("span", { class: "rv-say", role: "status" });
  const diff = h("button", { type: "button", class: "btn rv-diff", "data-size": "s" }), back = h("button", { type: "button", class: "btn rv-back", "data-size": "s" }, "Back to newest"), real = h("button", { type: "button", class: "btn rv-back rv-of", "data-size": "s", hidden: true }, "Open the design");
  const latest = h("button", { type: "button", class: "rv-latest", title: "Compare this revision with the one before it", hidden: true }, "What changed"), row = h("div", { class: "rv-line" }, chip, latest);   // beside the chip, for the newest: the bar isn't there then
  const bar = h("div", { class: "rv", hidden: true }, older, h("span", { class: "rv-lbl" }, what, say), newer, diff, back, real);
  const pop = h("div", { class: "rv-pop dgn-room", hidden: true, role: "group", "aria-label": "History", tabindex: "-1" });
  chip.addEventListener("click", () => toggle(!open)); back.addEventListener("click", () => pick(null)); real.addEventListener("click", () => { const s = state(); if (s && s.newest && (s.newest.of || s.newest.next)) design(s.newest.of ? s.newest : s.newest.next); });
  const canCmp = () => !!compare && can();
  // Two places in the list, older first; the newest is told as null, so it goes on being followed.
  const two = (i, j) => { const a = Math.max(i, j), b = Math.min(i, j); compare(list.revs[a].rev, b ? list.revs[b].rev : null); };
  latest.addEventListener("click", () => diff.click());
  diff.addEventListener("click", async () => {
    try { const l = await revs(), i = Math.max(idx(l), 0); if (l.revs[i + 1]) two(i, i + 1); else say.textContent = tr(l.more ? "Older ones aren't listed" : "That's the first one"); }
    catch (e) { say.textContent = String(e.message || e); }
  });
  pop.addEventListener("keydown", e => {
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (!d) return;
    const bs = [...pop.querySelectorAll(".rv-row")], i = bs.indexOf(document.activeElement); e.preventDefault(); (bs[Math.max(0, Math.min(bs.length - 1, i + d))] || bs[0])?.focus();
  });

  // The list as it stands: asked for again when the newest has moved on, or has another number than it had. Each caller gets the list it asked for, or a later one.
  async function revs() {
    const s = state(), k = s ? [key(), s.sig, s.rev, s.n, s.total].join() : ""; if (list && listOf === k) return list;
    const my = ++asked, r = await load(); if (my <= gone) return revs();   // the panel went over to another design meanwhile
    if (my > kept) { list = r; listOf = k; kept = my; }
    return list;
  }
  const idx = l => shown ? l.revs.findIndex(r => r.rev === shown) : 0;
  async function step(d) {
    if (d < 0 && !shown) return;
    try { const l = await revs(), i = idx(l), j = i < 0 ? 0 : i + d, r = l.revs[j]; if (r && j >= 0) pick(j ? r.rev : null); else if (d > 0) say.textContent = tr(l.more ? "Older ones aren't listed" : "That's the first one"); }
    catch (e) { say.textContent = String(e.message || e); }
  }
  /** Once the design is up: what has changed since the person last had it open, and from now on this is where they left off. */
  async function look() {
    const s = state(); if (!s || looked || shown || Date.now() < again) return; looked = true; const k = key(); last = seenOf(k);
    if (last && s.rev && last.rev !== s.rev && last.rev !== "draft") try { const l = await revs(), i = l.revs.findIndex(r => r.rev === last.rev); if (i > 0 && k === key()) changed([...new Set(l.revs.slice(0, i).flatMap(r => r.what || []))]); } catch { if (k === key()) { looked = false; again = Date.now() + 15000; } return; }   // no history now: nothing is told, so nothing counts as seen
    if (k === key()) saw(k, s.rev || "draft");
  }
  async function toggle(on) {
    const had = pop.contains(document.activeElement); open = on; chip.setAttribute("aria-expanded", String(on)); pop.hidden = !on; if (!on) { room.close("history"); if (had) chip.focus({ preventScroll: true }); return; }
    room.open("history", () => toggle(false));
    if (!list) pop.replaceChildren(top(), h("p", { class: "meta" }, "Reading the history…"));
    try { await revs(); if (open) { fill(); pop.querySelector("[aria-current=true]")?.scrollIntoView?.({ block: "nearest" }); } }
    catch (e) { pop.replaceChildren(top(), h("p", { class: "meta" }, "The history couldn't be read: ", String(e.message || e))); }
  }
  const top = () => { const x = mk("Close", "close", "", () => toggle(false)); return h("div", { class: "dgn-rh" }, h("b", null, "History"), x); };
  const title = r => r.rev === "draft" ? draftName(r.t, true) : r.n ? tr(`Revision ${r.n}`) : r.rev;
  function fill() {
    const at = idx(list), out = [], had = pop.contains(document.activeElement) && document.activeElement.dataset.rev; let day = "", ol = null, line = false;
    list.revs.forEach((r, i) => {
      const d = dayOf(r.t); if (d !== day) { day = d; ol = h("ol", { class: "rv-list" }); out.push(h("h3", null, d), ol); }
      if (!line && last && i && (r.rev === last.rev || r.rev !== "draft" && r.t < last.t && !list.revs.some(x => x.rev === last.rev))) { line = true; ol.append(h("li", { class: "rv-left" }, tr("You last looked here"))); }
      const b = h("button", { type: "button", class: "rv-row", "aria-current": String(i === at), "data-rev": r.rev },
        h("span", { class: "rv-l1" }, h("b", null, title(r)), i === 0 ? h("span", { class: "rv-tag" }, "Newest") : null, when(r.t)),
        r.title ? h("span", { class: "rv-l2" }, r.title) : null,
        h("span", { class: "rv-l3" }, [whatOf(r.what), r.who ? tr("by") + " " + r.who : ""].filter(Boolean).join(" ")));
      b.addEventListener("click", () => pick(i ? r.rev : null));
      const act = (text, i, j) => { const c = h("button", { type: "button", class: "btn rv-cmp", "data-size": "s" }, text); c.addEventListener("click", () => two(i, j)); return c; };
      const acts = i === at && canCmp() ? [list.revs[i + 1] ? act("What changed here", i, i + 1) : null, i ? act("Compare with newest", i, 0) : null].filter(Boolean) : [];
      ol.append(h("li", null, b, acts.length ? h("div", { class: "rv-acts" }, acts) : null));
    });
    pop.replaceChildren(top(), h("div", { class: "dgn-scr" }, ...out, ...(list.more ? [h("p", { class: "meta" }, tr(`The newest ${list.revs.length} are listed.`))] : [])));
    if (had) pop.querySelector(`[data-rev="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  }
  /** Draws the chip and the bar. rev: the one on the screen (null: the newest). text: what is going on ("Drawing the newest…");
   *  k: "busy" | "bad" | ""; why: the whole reason, for the pointer; cmp: two revisions are being compared, which has its own bar. */
  let was = "", lined = "";
  function paint(rev, text = "", k = "", why = "", cmp = false) {
    const moved = shown !== rev; shown = rev; const s = state(); chip.hidden = !s; if (!s) { bar.hidden = true; return; }
    const old = !!shown, e = old && list ? list.revs.find(r => r.rev === shown) : null, one = !s.total, of = !old && design && s.newest && s.newest.of ? s.newest : null, next = !old && !of && design && s.newest && s.newest.next || null, past = !old && !of && !next && !!(s.newest && s.newest.path), wait = !old && design && s.newest === null && !!s.draft && one, draft = !old && !!s.draft && !(of && one) && !wait;   // wait: whether a newer copy exists is still being looked up (newest: null), so it isn't called a draft yet
    chip.toggleAttribute("data-old", old); chip.toggleAttribute("data-draft", draft); chip.toggleAttribute("data-copy", !!of); chip.toggleAttribute("data-past", past); chip.dataset.kind = k; chip.disabled = one;
    const t = old ? e && e.t : s.draft ? s.t : s.saved, by = old ? e && e.who : s.who;
    name.textContent = old ? tr(e && e.n && s.n ? `rev ${e.n} of ${s.n}` : "older revision") : wait ? "" : draft ? draftName(s.t) : (of || past) && one ? tr("copy") : s.n ? tr(`rev ${s.n}`) : tr("newest");
    meta.replaceChildren(...(t ? [when(t)] : []));
    const about = old ? e && (e.title || whatOf(e.what)) : s.draft ? (s.n ? tr(`after revision ${s.n}`) : "") : s.title || whatOf(s.what);
    chip.title = [one ? "" : tr("History ([ and ] step)"), old ? "" : of ? tr(of.ahead ? `Newer draft of ${of.of}` : `Separate copy of ${of.of}`) : tr(next ? "A newer draft exists" : past ? "A newer copy of this design exists" : draft ? (Date.now() / 1000 - s.t < 1800 ? "Being worked on now" : "Not in a revision yet") : "This is the newest"), about, by ? tr("by") + " " + by : "", t ? stamp(t * 1000) : ""].filter(Boolean).join("\n");
    bar.hidden = cmp || !(old || of || next || draft && !one && !matchMedia("(max-width:700px)").matches || text);   // on a phone the head says it, and the drawing gets the room
    bar.toggleAttribute("data-copy", !!of); bar.toggleAttribute("data-old", old); bar.toggleAttribute("data-draft", draft); bar.dataset.kind = k; bar.title = why;
    older.hidden = newer.hidden = !old; newer.disabled = !old; older.disabled = old && list ? idx(list) === list.revs.length - 1 : false;
    back.hidden = !old; real.hidden = !of && !next; real.textContent = tr(next ? "Open the draft" : "Open the design"); diff.hidden = one || !canCmp() || !old && !draft; diff.textContent = tr(old ? "What changed here" : "What changed"); diff.disabled = older.disabled;
    latest.hidden = cmp || old || one || of || !canCmp() || !draft && s.n < 2; row.toggleAttribute("data-draft", draft);   // for work in progress the bar has it too, except on a phone (design.css)
    const line = old ? [h("b", null, e && e.n ? tr(`Revision ${e.n}`) : tr("Older revision")), about ? h("span", null, about) : null]
      : of ? [h("b", null, tr(of.ahead ? "Newer draft" : "Separate copy")), of.t ? h("span", null, tr(`${of.of} was saved`) + " ", when(of.t)) : null]
      : next ? [h("b", null, tr("Newer draft")), h("span", null, when(next.t), next.who ? " " + tr("by") + " " + next.who : "")]
      : draft ? [h("b", null, draftName(s.t, true)), h("span", null, [by ? tr("by") + " " + by : "", (s.changed || []).length ? tr("changed:") + " " + s.changed.slice(0, 3).join(", ") + (s.changed.length > 3 ? "…" : "") : about].filter(Boolean).join(", "))] : [];
    const told = line.map(e => e ? e.textContent : "").join("\n"); if (told !== lined) { lined = told; what.replaceChildren(...line.filter(Boolean)); }
    if (say.textContent !== text) say.textContent = text;   // it is read out loud when it changes, so only then
    const now = (s.sig || "") + s.rev + shown; if (open && (moved || now !== was)) revs().then(() => open && fill()).catch(() => {}); was = now;
    if (old && !e) revs().then(() => { if (shown === rev && list.revs.some(r => r.rev === rev)) paint(shown, text, k, why, cmp); }).catch(() => {});
  }
  // the ages keep up on their own
  let up = false;
  const tick = setInterval(() => { if (!chip.isConnected) { if (up) clearInterval(tick); return; } up = true; for (const e of [...chip.querySelectorAll("time[data-t]"), ...bar.querySelectorAll("time[data-t]"), ...pop.querySelectorAll("time[data-t]")]) e.textContent = ago(+e.dataset.t * 1000); }, 20000);
  return { chip, row, bar, pop, paint, look, step, revs, end: () => clearInterval(tick), close: () => { if (!open) return false; toggle(false); return true; }, focus: () => chip.focus({ preventScroll: true }), history: () => { if (!open) toggle(true); },
    entry: rev => list && list.revs.find(r => r.rev === rev), reset: () => { shown = null; list = null; listOf = ""; looked = false; again = 0; last = null; gone = asked; if (open) toggle(false); } };
}
