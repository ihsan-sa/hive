// The guide player: a build shown step by step in 3D, from a <name>.guide.json in a project (format: projects/build-guides/README.md).
// Parts come from one GLB with a name on each part. Every step's picture follows from its number alone, so Back and a jump work like Next.
// Positions in the file are the CAD's own: mm, Z up. The lights and three.js are lib3d.js's.
import { h, tr, lit } from "../core/dom.js";
import { S, can, post } from "../core/store.js";
import { go as openPage } from "../core/router.js";
import { loadLib, stand } from "./lib3d.js";
import { cadLook } from "./reallook.js";
import { OAK } from "./oak.js";
import { guideKept } from "./guidekept.js";
import { icon } from "../ui/icons.js";

const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
// The Real look is on unless this browser has it off (the same switch as the 3D files', model3d.js).
const LOOK = "h2-real-look", kept = () => { try { return localStorage.getItem(LOOK); } catch { return null; } }, keep = on => { try { localStorage.setItem(LOOK, on ? "1" : "0"); } catch {} };
// what a part is made of, told by its colour's name in the GLB (lib/guideglb.py): the look knows these words (reallook.js, STUFF). "" keeps the file's own.
const MADE = { graphite: "printed", grey: "printed", orange: "printed", c4e545f: "printed", cd8d6cd: "printed", "dark-steel": "oxide", sheet: "rolled", steel: "steel", bright: "steel", brass: "brass", copper: "copper" };
const madeOf = m => { const x = m.userData.m || m.material; return MADE[x.name] ?? (x.map || x.metalness > .3 || x.roughness < .2 || /silicone|wood/.test(x.name) ? "" : "plastic"); };
const globs = l => { const r = [].concat(l || []).map(g => new RegExp("^" + g.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$")); return n => r.some(x => x.test(n)); };
const cad = a => [a[0] / 1000, a[2] / 1000, -a[1] / 1000];   // CAD mm, Z up, to the scene's metres, Y up
const safeUrl = u => /^https:\/\//.test(u || "") ? u : null;

/** What was typed for a reading r: {n: the number, ok: inside the limit, say}. ok is null while it isn't a number in r's unit: "1,000" could be one or a thousand, so it's asked for again. */
export function readOf(raw, r) {
  let t = String(raw).trim().replace(/[\u2212\u2013]/g, "-").replace(/\u03bc/g, "\u00b5"); if (!t) return { ok: null, say: "" };
  const u = String(r.unit).replace(/\u03bc/g, "\u00b5"); if (t.toLowerCase().endsWith(u.toLowerCase())) t = t.slice(0, -u.length);
  t = t.replace(/\s+/g, "");
  if (/^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return { ok: null, say: "Type it without the comma, or with a dot for the decimals" };
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return { ok: null, say: "Type just the number, in the unit beside the box" };
  const n = +t.replace(",", "."), ok = !(r.min != null && n < r.min || r.max != null && n > r.max || r.over != null && n <= r.over || r.under != null && n >= r.under);
  return { n, ok, say: ok ? "In range" : "Out of range" };
}
/** The limit in words. min and max are still in range, over and under aren't. */
export function limitOf({ min, max, over, under, unit }) {
  const v = n => String(n).replace("-", "\u2212") + " " + unit, lo = min != null ? `${v(min)} or more` : over != null ? `over ${v(over)}` : "", hi = max != null ? `${v(max)} or less` : under != null ? `under ${v(under)}` : "";
  return min != null && max != null ? `${v(min).slice(0, -unit.length - 1)} to ${v(max)}` : [lo, hi].filter(Boolean).join(" and ");
}

export function guideView(it, { signal, read, open, model, picture, kept, sync } = {}) {
  const root = h("div", { class: "gd" }, h("p", { class: "gd-wait meta" }, tr("Opening the guide…")));
  (async () => {
    const mine = guideKept(it.kb || it.id + "/" + it.name, sync, signal), there = mine.pull(), g = JSON.parse(await read()); if (!g.guide || !Array.isArray(g.steps)) throw new Error(tr("this file isn't a guide"));
    await Promise.race([there, new Promise(r => setTimeout(r, 1500))]);   // so it opens where they were on another device; a slow answer is taken in when it comes
    if (signal?.aborted) return; root.replaceChildren(player(g, it, { signal, open, model, picture, copyAt: kept?.() || 0, mine }));
  })().catch(e => { if (!signal?.aborted) root.replaceChildren(h("p", { class: "gd-wait meta" }, tr("The guide didn't open: ") + e.message)); });
  awake(root, signal); return root;
}

const LONGEST = 20e3;   // Play all stays on a step for the time it takes to read, up to this
const REST = 30 * 60e3;   // nobody touched it for this long: the screen may sleep again, so a guide left open doesn't light a room all night
/** The screen stays on while the guide is open and in front: hands with glue or solder on them can't wake it. */
function awake(root, signal) {
  if (!navigator.wakeLock) return; let lock = null, asking = false, rest = 0, idle = false;
  const wanted = () => !signal?.aborted && !document.hidden && !idle && root.offsetWidth > 0;
  const see = async () => {
    if (asking) return; if (!wanted()) { const l = lock; lock = null; l?.release().catch(() => {}); return; } if (lock) return;
    asking = true; try { const l = lock = await navigator.wakeLock.request("screen"); l.addEventListener("release", () => { if (lock === l) lock = null; }); } catch { /* a low battery: the browser says no */ } asking = false; if (lock && !wanted()) see();
  };
  const touch = () => { clearTimeout(rest); rest = setTimeout(() => { idle = true; see(); }, REST); if (idle || !lock) { idle = false; see(); } };
  const ro = new ResizeObserver(see); ro.observe(root); document.addEventListener("visibilitychange", () => document.hidden ? see() : touch(), { signal });
  for (const e of ["pointerdown", "keydown", "wheel"]) document.addEventListener(e, touch, { signal, passive: true, capture: true });
  signal?.addEventListener("abort", () => { clearTimeout(rest); ro.disconnect(); see(); }); touch();
}

function player(g, it, { signal, open, model, picture, copyAt, mine }) {
  const { kept, set, save } = mine;
  const money = n => (g.money || "C$") + n.toFixed(2);   // the sign the file gives its prices in
  const N = g.steps.length, sid = i => g.steps[i].id ?? i;
  const place = () => { let i = Math.min(kept.at ?? -1, N - 1); while (i >= 0 && i < N - 1 && kept.done[sid(i)]) i++; return i; };   // where to go on: past what is ticked
  let at = place(), tab = "build", D = null;   // at -1: the finished thing
  const cv = h("canvas", { class: "gd-cv", tabindex: "0", "aria-label": tr("3D view of the build") }), tags = h("div", { class: "gd-tags" }), note = h("p", { class: "gd-load meta" }, tr("Loading the 3D parts…")), name = h("div", { class: "gd-name", hidden: true });
  const bBack = h("button", { type: "button", class: "btn gd-back", onclick: () => go(at - 1) }, tr("Back")), bNext = h("button", { type: "button", class: "btn gd-next", "data-kind": "primary", onclick: () => go(at + 1) }, tr("Next"));
  const wPlay = h("span", { class: "gd-w" }, tr("Play all")), bPlay = h("button", { type: "button", class: "btn gd-play", title: tr("Play all"), onclick: () => play(!D?.auto) }, icon("play"), icon("stop"), wPlay), bAgain = h("button", { type: "button", class: "btn gd-again", onclick: () => D && D.enter(at, true) }, tr("Show again"));
  const bMove = h("button", { type: "button", class: "btn gd-move", "aria-pressed": "false", title: tr("Drag a part to move it. Drag beside the parts to turn the view."), onclick: () => D && D.grab(!D.grabbing()) }, tr("Move parts")), bPut = h("button", { type: "button", class: "btn gd-put", hidden: true, onclick: () => D && D.put() }, tr("Put it back")), bReal = h("button", { type: "button", class: "btn gd-real", "aria-pressed": "false", title: tr("See it as it would look once it is made"), onclick: () => D && D.real(!D.isReal(), true) }, tr("Real look"));
  const slide = h("input", { type: "range", min: "0", max: "100", value: "0", class: "gd-apart", "aria-label": tr("Take it apart"), oninput: e => D && D.apart(e.target.value / 100) }), apart = h("label", { class: "gd-apartbox" }, tr("Take it apart"), slide);
  // the studio picture of the finished thing, on the first page until somebody reaches for it
  const src = /^projects\/[^?#]+\.(jpe?g|png|webp)$/i.test(g.picture || "") ? "/api/kb/raw?path=" + encodeURIComponent(g.picture) : null;
  let seen = !src; const uncover = () => { if (!seen) { seen = true; el.dataset.cover = ""; } };
  const cover = src && h("div", { class: "gd-cover", onpointerdown: uncover }, h("img", { ...(picture ? {} : { src }), alt: "" }), h("button", { type: "button", class: "btn", onclick: uncover }, tr("Turn it in 3D")));
  if (cover) cover.firstChild.addEventListener("error", uncover);   // not h()'s onerror: an image's error never reaches the root
  if (cover && picture) picture(g.picture).then(b => { if (signal?.aborted) return; const u = URL.createObjectURL(new Blob([b])); cover.firstChild.src = u; signal?.addEventListener("abort", () => URL.revokeObjectURL(u)); }).catch(uncover);
  const stage = h("div", { class: "gd-stage" }, cv, tags, note, cover, name, h("div", { class: "gd-tools" }, bMove, bPut, bAgain, bReal), apart);
  const side = h("div", { class: "gd-side" }), count = h("span", { class: "gd-count" }), pick = h("select", { class: "gd-pick", "aria-label": tr("Go to a step"), onchange: e => go(+e.target.value) });
  pick.append(h("option", { value: "-1" }, tr("The finished build")), ...g.steps.map((s, i) => h("option", { value: String(i) }, lit(`${i + 1}. ${s.title}`))));
  const fill = h("i", { class: "gd-fill", "aria-hidden": "true" }); let filling = null;   // Play all: how long this step still stays
  const wait = ms => { filling?.cancel(); filling = ms ? fill.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: ms, fill: "forwards" }) : null; };
  const bar = h("div", { class: "gd-bar" }, fill, bBack, h("div", { class: "gd-mid" }, pick), bPlay, bNext);
  const TABS = [["build", tr("Build")], g.order && ["order", tr("To order")], g.print && ["print", tr("Print")], g.tools && ["tools", tr("Tools")]].filter(Boolean);
  const nav = h("div", { class: "gd-nav", role: "tablist" }, ...TABS.map(([k, w]) => h("button", { type: "button", role: "tab", class: "gd-tab", "data-k": k, onclick: () => { tab = k; words(); } }, w)));
  const el = h("div", { class: "gd-in" }, h("div", { class: "gd-top" }, h("h2", { class: "gd-title" }, lit(g.title)), nav), h("div", { class: "gd-body" }, stage, side), bar);
  const P = s => h("p", {}, lit(s)), list = a => [].concat(a || []);
  const itemOf = id => (g.order || []).find(o => o.id === id);

  function go(i) { i = Math.max(-1, Math.min(N - 1, i)); if (tab !== "build") tab = "build"; const same = i === at; at = i; told = true; set("at", i); words(); if (D) D.enter(i, same); }
  function play(on) { if (!D) return; D.auto = on; if (!on) D.rest(); bPlay.title = wPlay.textContent = on ? tr("Stop") : tr("Play all"); bPlay.toggleAttribute("data-on", on); if (on) { if (at >= N - 1) go(0); else if (at < 0) go(0); else D.enter(at, true); } }
  const marks = () => { for (const o of pick.options) if (+o.value >= 0) o.textContent = lit(`${+o.value + 1}. ${g.steps[+o.value].title}`).textContent + (kept.done[sid(+o.value)] ? " \u2713" : ""); };
  // news from another device: the words are drawn again, and the guide goes to the step they went to there. While a number is typed it waits until that is done.
  let typed = 0, waiting = null, later = 0; const inBox = () => document.activeElement?.classList.contains("gd-num") && side.contains(document.activeElement);
  side.addEventListener("input", e => { if (e.target.classList.contains("gd-num")) typed = Date.now(); });
  side.addEventListener("focusout", () => setTimeout(() => { if (waiting && !inBox()) mine.onnews([], true); }, 600));   // after the press that took the focus
  mine.onnews = (names, busy) => {
    if (signal?.aborted) return; if (waiting) { names = [...waiting.names, ...names]; busy ||= waiting.busy; waiting = null; }
    if (inBox() && Date.now() - typed < 5000) { waiting = { names, busy }; clearTimeout(later); later = setTimeout(() => { if (waiting) mine.onnews([], false); }, typed + 5100 - Date.now()); return marks(); }
    const to = !busy && (names.includes("at") || names.includes("done." + sid(at))) && !D?.auto ? place() : at, moved = to !== at, y = side.scrollTop, box = !moved && inBox() ? document.activeElement.dataset.read : null;
    at = to; words(); if (moved) D?.enter(at, false); else side.scrollTop = y; if (box) side.querySelector(`.gd-num[data-read="${CSS.escape(box)}"]`)?.focus({ preventScroll: true });
  };
  function words() {
    marks();
    for (const b of nav.children) b.setAttribute("aria-selected", String(b.dataset.k === tab)); el.dataset.tab = tab; el.dataset.at = at; el.dataset.cover = !seen && at < 0 ? "1" : "";
    pick.value = String(at); bBack.disabled = at < 0; bNext.disabled = at >= N - 1; bNext.textContent = at < 0 ? tr("Start") : tr("Next"); apart.hidden = !(at < 0 || g.steps[at].whole); bAgain.hidden = at < 0;
    side.replaceChildren(...(tab === "order" ? order() : tab === "print" ? prints() : tab === "tools" ? tools() : at < 0 ? [copied(), changed(), ...first()].filter(Boolean) : [told ? null : copied(), told ? null : changed(), ...step(g.steps[at], at)].filter(Boolean))); side.scrollTop = 0;
  }
  // with no connection it is the copy from the last time it was opened here
  const copied = () => copyAt ? h("p", { class: "gd-moved" }, tr("No connection. This is the guide as you last opened it on this device:"), " ", new Date(copyAt).toLocaleDateString(document.documentElement.lang || undefined, { day: "numeric", month: "long" }), ".") : null;
  // `moved`: a file that lib/stale.py keeps, with the steps that lean on a design file that changed since somebody last read the guide against it. Nothing shows while nothing changed or the file can't be read.
  let old = new Set(), moved = false, told = false;   // told: the line stands on the first page, and on the step the guide opened at until the person moves on
  function changed() {
    if (!moved) return null; const l = g.steps.map((s, i) => [s, i]).filter(([s, i]) => old.has(s.id ?? i));
    return h("p", { class: "gd-moved" }, tr("The design has changed since this guide was last checked."), " ", ...(l.length ? [tr("These steps may be out of date:"), " ", ...l.flatMap(([s, i], k) => [k ? ", " : null, h("button", { type: "button", class: "gd-to", title: s.title, onclick: () => go(i) }, String(i + 1))])] : [tr("It isn't known which steps that touches.")]));
  }
  if (open && /^projects\/[^?#]+\.json$/i.test(g.moved || "")) open(g.moved).then(t => { const m = JSON.parse(t); if (signal?.aborted || !m.moved) return; moved = true; old = new Set(list(m.steps)); const y = side.scrollTop; words(); side.scrollTop = y; }).catch(() => {});
  const first = () => [h("p", { class: "gd-about" }, lit(g.about || "")), total(), timeRow(), ...list(g.notes).map(P), g.order && left(), given().length && h("div", { class: "gd-meas" }, sendRow()), g.steps.length ? h("ol", { class: "gd-list" }, ...g.steps.map((s, i) => h("li", {}, h("button", { type: "button", class: "gd-go", "data-done": kept.done[s.id ?? i] ? "1" : null, onclick: () => go(i) }, lit(s.title)), old.has(s.id ?? i) && h("small", { class: "gd-old" }, tr("may be out of date"))))) : null].filter(Boolean);
  // A document to have open beside a step or an order row: `read`, rows of { what, file }. It opens in the preview like any file.
  function fileLink(file, what) { return h("a", { class: "ref", "data-kind": "kbfile", "data-pv-kb": file, "data-pv-key": "kb:" + file, href: "#knowledge/" + encodeURIComponent(file) }, lit(what)); }
  function reads(o) { const l = list(o.read).filter(r => r && r.file); return l.length ? h("p", { class: "gd-read" }, ...l.map(r => fileLink(r.file, r.what || r.file))) : null; }
  // screws from an earlier step that get turned again (`turn`): a press puts the tool on them in the picture, a second press takes it off
  const keys = (s, i) => { const l = list(s.turn).map((a, k) => [a, k]).filter(([a]) => a.label); return l.length ? h("p", { class: "gd-keys" }, h("b", {}, tr("Show the tool on: ")), ...l.flatMap(([a, k], n) => [n ? ", " : null, h("button", { type: "button", class: "gd-to", "data-k": k, "aria-pressed": String(D?.turned() === k), onclick: () => { if (!D) return; if (D.auto) play(false); D.turn(D.turned() === k ? null : k); stage.scrollIntoView({ block: "nearest" }); } }, lit(a.label))])) : null; };
  const pressed = k => { for (const b of side.querySelectorAll(".gd-keys button")) b.setAttribute("aria-pressed", String(+b.dataset.k === k)); };
  function step(s, i) {
    const id = s.id ?? i, tick = h("input", { type: "checkbox", checked: !!kept.done[id], onchange: e => { set("done." + id, e.target.checked); set("at", i); marks(); ends(); } }), end = h("div"), ends = () => end.replaceChildren(...[i === N - 1 && timeRow()].filter(Boolean)); ends();
    return [h("h3", {}, lit(`${i + 1}. ${s.title}`)), old.has(id) && h("div", { class: "gd-moved" }, h("b", {}, tr("This step may be out of date")), P(tr("The design has changed since somebody last checked this step."))),
      s.time?.hands && h("p", { class: "gd-time" }, takes(s.time), s.time.from && h("small", {}, lit(s.time.from))),
      s.need && h("ul", { class: "gd-need" }, ...s.need.map(n => h("li", {}, h("b", {}, lit(n.n + " × ")), lit(n.what), n.item && itemOf(n.item) && !has(itemOf(n.item)) ? h("button", { type: "button", class: "gd-toorder", onclick: () => { tab = "order"; words(); } }, tr("not bought yet")) : n.item && itemOf(n.item) && !came(itemOf(n.item)) && !kept.done[id] ? h("button", { type: "button", class: "gd-toorder", onclick: () => { tab = "order"; words(); } }, tr("not here yet")) : null))),
      list(s.use).length > 0 && h("p", { class: "gd-use" }, h("b", {}, tr("Get out: ")), lit(list(s.use).join(", "))), keys(s, i), reads(s), ...list(s.do).map(P),
      s.careful && h("div", { class: "gd-careful" }, h("b", {}, tr("Careful")), ...list(s.careful).map(P)), s.right && h("div", { class: "gd-right" }, h("b", {}, tr("It's right when")), ...list(s.right).map(P)), s.wrong && h("div", { class: "gd-wrong" }, h("b", {}, tr("If it isn't")), ...list(s.wrong).map(P)), list(s.readings).length && measures(s, id),
      s.open && h("div", { class: "gd-open" }, h("b", {}, tr("Not settled in the design")), ...list(s.open).map(P)), h("label", { class: "gd-done" }, tick, tr("Done")), i === N - 1 && end].filter(Boolean);
  }
  // What the builder measures: a box for each limit a step gives (`readings`), kept with the step as it was typed. A number it can't be sure of gets no verdict.
  const rkey = (id, r) => id + "." + r.id, all = () => g.steps.flatMap((s, i) => list(s.readings).map(r => ({ s, i, r, was: kept.read[rkey(s.id ?? i, r)] || "" }))), given = () => all().filter(x => x.was.trim() && readOf(x.was, x.r).ok != null);
  function measures(s, id) {
    const send = h("div", { class: "gd-sendbox" }), draw = () => send.replaceChildren(...(given().length ? [sendRow()] : []));
    draw();
    return h("div", { class: "gd-meas" }, h("b", {}, tr("Your readings")), ...s.readings.map(r => {
      const k = rkey(id, r), v = h("span", { class: "gd-verdict", role: "status" }), show = () => { const x = readOf(kept.read[k] || "", r); v.textContent = x.say ? tr(x.say) : ""; v.dataset.ok = x.ok == null ? "" : x.ok ? "1" : "0"; };
      const box = h("input", { type: "text", inputmode: [r.min, r.over, r.max, r.under].some(n => n < 0) ? "text" : "decimal", autocomplete: "off", maxlength: "60", class: "gd-num", "data-read": r.id, value: kept.read[k] || "", oninput: e => { set("read." + k, e.target.value.trim() ? e.target.value : ""); set("at", at); show(); draw(); } });
      show(); return h("label", { class: "gd-meas-r" }, h("span", { class: "gd-what" }, lit(r.what), h("small", {}, limitOf(r))), h("span", { class: "gd-val" }, box, h("span", { class: "gd-unit" }, lit(r.unit))), v);
    }), send);
  }
  function sendRow() {
    if (S.app?.guest || !can("post")) return null;
    const n = given().length, out = given().filter(x => !readOf(x.was, x.r).ok).length, said = h("small", { role: "status" });
    return h("div", { class: "gd-send" }, h("button", { type: "button", class: "btn", onclick: () => put("sent", readText(), said) }, tr("Put all readings in a message")),
      h("small", {}, `${n} ${n === 1 ? "reading" : "readings"} so far${out ? `, ${out} out of range` : ""}.`), said);
  }
  // Every reading in one block of the message box, for the person to send. Pressed again, the new block takes the old one's place and their own words stay.
  const readText = () => [`My readings from the build guide "${g.title}":`, ...given().map(({ s, i, r, was }) => { const x = readOf(was, r); return `- Step ${i + 1}, ${s.title}: ${r.what}: ${x.n} ${r.unit}. ${x.say} (${limitOf(r)}).`; })].join("\n");
  const put = (as, text, said) => toChat(as, text).then(() => { said.textContent = tr("They're in your message box. Press Send when you're ready."); }, e => { said.textContent = tr("That didn't work: ") + e.message; });
  async function toChat(as, text) {   // as: where kept has the block that was put there last
    const [{ addText }, { leaveSheet }, { chatOf }] = await Promise.all([import("../ui/composer.js"), import("../ui/preview.js"), import("./design.js")]), th = chatOf(it);
    if (!th || !location.hash.startsWith("#comms/" + encodeURIComponent(th))) openPage("comms", th || "~new");
    addText(th || null, text, kept[as] || ""); kept[as] = text; save(); leaveSheet();
  }
  // How long each step really took: from the tick before it to its own, in the order they were ticked. Ticks from before they had a time (1) are left out.
  function timed() {
    const l = g.steps.map((s, i) => ({ s, i, t: kept.when["done." + (s.id ?? i)] })).filter(x => kept.done[x.s.id ?? x.i] && x.t > 1).sort((a, b) => a.t - b.t || a.i - b.i);
    return l.map((x, k) => ({ ...x, after: l[k - 1], min: k ? Math.round((x.t - l[k - 1].t) / 6e4) : null }));
  }
  function timeText() {
    const guess = t => t?.hands ? `The guide says about ${[`${long(t.hands)} at the bench`, t.print && `${long(t.print)} of printing`, t.wait && `${long(t.wait)} of waiting`].filter(Boolean).join(", ")}.` : "The guide has no time for it.";
    const took = ({ s, after, min }) => { const t = s.time || {}, before = after?.s.time?.wait || 0, all = (t.hands || 0) + (t.print || 0) + (t.wait || 0) + before; return !after ? "ticked first, so its start isn't known." : min < 1 ? `ticked together with step ${after.i + 1}, so its own time isn't known.` : `${min} minute${min === 1 ? "" : "s"} after step ${after.i + 1}${min >= 120 ? ` (about ${long(min)})` : ""}.${min > 240 && min > 3 * all ? " There may be a break in that." : before ? ` The wait of about ${long(before)} from step ${after.i + 1} may be in that.` : ""}`; };
    return [`How long the steps took, from the build guide "${g.title}":`, ...timed().map(x => `- Step ${x.i + 1}, ${x.s.title}: ${took(x)} ${guess(x.s.time)}`)].join("\n");
  }
  function timeRow() {
    const n = timed().filter(x => x.min >= 1).length; if (!n || S.app?.guest || !can("post")) return null; const said = h("small", { role: "status" });
    return h("div", { class: "gd-send gd-times" }, h("button", { type: "button", class: "btn", onclick: () => put("sentTimes", timeText(), said) }, tr("Put how long each step took in a message")), h("small", {}, `${n} ${n === 1 ? "step" : "steps"} timed so far, from one tick to the next.`), said);
  }
  // How long: `time` on a step, in minutes. Whole sentences, so a language can word them. The start page adds the steps up once each one has a time.
  // The guide's own `time` can name steps to count twice (`again`, the waits overlap) and steps to add up apart (`extra`).
  const half = n => { const k = Math.max(1, Math.round(n * 2)); return `${k > 1 ? k >> 1 : ""}${k % 2 ? "\u00bd" : ""}`; }, some = (n, one) => { const t = half(n); return t === "\u00bd" ? `half ${/^h/.test(one) ? "an" : "a"} ${one}` : `${t} ${one}${t === "1" ? "" : "s"}`; };
  const long = m => m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : m < 1440 ? some(m / 60, "hour") : some(m / 1440, "day"), DAY = 6;   // hours at the bench in a day
  const takes = t => [`About ${long(t.hands)} at the bench.`, t.print && `The printer runs for about ${long(t.print)}.`, t.wait && `Then you wait about ${long(t.wait)}.`].filter(Boolean).join(" ");
  function total() {
    if (!g.steps.length || !g.steps.every(s => s.time?.hands)) return null;
    const { again, extra } = g.time || {}, nth = id => g.steps.findIndex(s => s.id === id), inside = (r, i) => !!r && i >= nth(r.from) && i <= nth(r.to), span = r => `${nth(r.from) + 1} to ${nth(r.to) + 1}`;
    const add = (k, out) => g.steps.reduce((a, s, i) => a + (inside(extra, i) === out ? (s.time[k] || 0) * (k === "hands" && inside(again, i) ? 2 : 1) : 0), out ? extra?.[k] || 0 : 0), days = m => some(m / 60 / DAY, "day");
    const more = (w, p) => w && p ? `You also wait about ${long(w)}, and the printer runs for about ${long(p)}.` : w ? `You also wait about ${long(w)}.` : p ? `The printer runs for about ${long(p)}.` : "";
    return h("p", { class: "gd-total" }, h("b", {}, `About ${days(add("hands", false))} at the bench, at ${DAY} hours a day.`), " ", more(add("wait", false), add("print", false)),
      again && ` That counts the work in steps ${span(again)} twice, because ${again.why}.`, extra && ` Steps ${span(extra)} ${extra.why}. They add about ${days(add("hands", true))} at the bench. ${more(add("wait", true), add("print", true))}`);
  }
  const has = o => kept.have[o.id] ?? !!o.have, came = o => has(o) && (kept.have[o.id + ".here"] ?? !!o.have);   // bought; and its parcel is here
  // one sentence, so a language can word it whole
  function left() { const l = g.order.filter(o => !has(o)), n = l.length, known = l.filter(o => o.price != null), more = n - known.length; return h("p", { class: "gd-left" }, n ? `Still to buy: ${n} ${n === 1 ? "thing" : "things"}.${known.length ? ` ${more ? `The ${known.length} with a price ${known.length === 1 ? "comes" : "come"}` : n === 1 ? "It comes" : "They come"} to ${money(known.reduce((a, o) => a + o.price, 0))} before tax.` : ""}` : "Everything is bought."); }
  // What is still to buy, shop by shop, with the shipping its page gave (`shops`). A shop whose page gave none says so: a total without it would look complete.
  function shops() {
    const left = g.order.filter(o => !has(o)), sum = l => l.reduce((a, o) => a + (o.price || 0), 0), names = l => l.map(o => o.what.split(/[,:(]/)[0].trim()).join(", "); if (!g.shops || !left.length) return null;
    let all = 0; const unsaid = [], row = (what, l, ship, ...say) => { const goods = sum(l), blank = l.filter(o => o.price == null); all += goods + ship;
      return h("li", {}, h("div", {}, h("b", {}, lit(what)), h("small", {}, lit([...say, blank.length && `Not in the total, because the list has no price for it: ${names(blank)}.`].filter(Boolean).join(" ")))), h("span", { class: "gd-price" }, blank.length < l.length ? money(goods + ship) : tr("no price"))); };
    const rows = Object.entries(g.shops).map(([k, s]) => { const l = left.filter(o => o.shop === k), things = l.filter(o => !o.service), paid = sum(l.filter(o => o.service)); if (!l.length) return null;
      const free = s.free_from != null && sum(things) >= s.free_from, ship = paid || !things.length || free ? 0 : s.ship || 0; if (s.ship == null && !paid) unsaid.push(s.name);
      return row(s.name, l, ship, paid ? `${money(paid)} of that is shipping.` : s.ship == null ? tr("No page gave the shipping price. It comes on top.") : ship ? `${money(ship)} of that is shipping.${s.free_from != null ? ` It's free from ${money(s.free_from)}.` : ""}` : tr("Free delivery.")); });
    const none = left.filter(o => !g.shops[o.shop]); if (none.length) rows.push(row(tr("No shop chosen yet"), none, 0, names(none.filter(o => o.price != null))));
    return h("section", { class: "gd-shops" }, h("h4", {}, tr("What you pay at each shop")), h("ul", { class: "gd-order" }, ...rows.filter(Boolean)), h("p", {}, `In all ${money(all)} before tax.${unsaid.length ? ` The shipping of ${unsaid.join(", ")} comes on top.` : ""}`));
  }
  // How far what has arrived takes you: the first step that isn't done and needs something that isn't here
  function reach() {
    const at = o => { const l = [g.steps.findIndex(s => o.first != null && s.id === o.first), g.steps.findIndex(s => list(s.need).some(n => n.item === o.id))].filter(i => i >= 0); return l.length ? Math.min(...l) : -1; }, done = i => kept.done[g.steps[i].id ?? i];
    const wait = g.order.filter(o => !o.service && !came(o)).map(o => [at(o), o]).filter(([i]) => i >= 0 && !done(i)); if (!wait.length) return h("p", { class: "gd-reach" }, tr("Everything the steps need has arrived."));
    const i = Math.min(...wait.map(w => w[0])), open = g.steps.map((_, k) => k).filter(k => k < i && !done(k));
    return h("section", { class: "gd-reach" }, h("p", {}, open.length ? `With what has arrived you can do ${open.length === 1 ? `step ${open[0] + 1}` : `the steps up to ${i}`}. ` : "", h("button", { type: "button", class: "gd-toorder gd-goto", onclick: () => go(i) }, `Step ${i + 1} has to wait for ${wait.filter(w => w[0] === i).length === 1 ? "this" : "these"}:`)),
      h("ul", {}, ...wait.filter(w => w[0] === i).map(([, o]) => h("li", {}, lit(o.what), " ", h("small", {}, has(o) ? tr("on the way") : tr("not bought yet"))))));
  }
  // How old each price is, from the day its row says it was read (`priced`). Over OLD days nobody should buy from it: a press starts an agent that reads the list again.
  const OLD = 14, age = o => { const [y, m, day] = String(o.priced || "").split("-").map(Number), d = new Date(), n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(y, m - 1, day)) / 864e5); return Number.isFinite(n) ? Math.max(0, n) : null; }, ago = n => n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
  function readAgo() {
    const l = g.order.filter(o => !has(o)).map(age).filter(n => n != null); if (!l.length) return null;
    const top = Math.max(...l), old = l.filter(n => n > OLD).length, low = Math.min(...l); if (!old) return h("p", { class: "gd-read" }, top === low ? `The prices and stock were read ${ago(top)}.` : `The oldest price here was read ${ago(top)}.`);
    const box = h("div", { class: "gd-send" }), said = h("small", { role: "status" }), asked = kept.asked && Date.now() - kept.asked.at < 2 * 36e5 && kept.asked;
    const going = th => [h("p", {}, tr("An agent is reading the prices again now."), " ", h("a", { href: "#comms/" + encodeURIComponent(th) }, tr("Open its chat")))];
    const b = h("button", { type: "button", class: "btn", onclick: async () => {
      b.disabled = true; said.textContent = ""; const th = "guide-prices-" + Date.now().toString(36);
      try { await post("/api/post", { text: againText(top), thread: th, files: [], model: "sonnet" }); kept.asked = { at: Date.now(), th }; save(); box.replaceChildren(...going(th)); } catch (e) { b.disabled = false; said.textContent = tr("That didn't work: ") + e.message; }
    } }, tr("Read the prices again"));
    box.append(...asked ? going(asked.th) : S.app?.guest || !can("post") ? [] : [b, said]);
    return h("div", { class: "gd-stale" }, h("p", {}, h("b", {}, `${old} ${old === 1 ? "price here is" : "prices here are"} more than ${OLD} days old. The oldest is from ${top} days ago.`), " ", tr("Have them read again before you buy anything.")), box);
  }
  const againText = top => `@new Read the prices and stock in the order list of the build guide "${g.title}" again. The oldest was read ${top} days ago. The guide is ${it.kb || `the one with that title under projects (this one was opened from a chat, as ${it.name})`}. How to do it: projects/build-guides/README.md, "Read the prices again". Buy nothing, and sign in nowhere. End with a post here that says which prices, stock and delivery dates changed, and what the list costs now.`;
  const order = () => [left(), reach(), readAgo(), shops(), g.order_note && P(g.order_note), h("ul", { class: "gd-order" }, ...g.order.map(o => { const u = safeUrl(o.url);
    return h("li", { "data-have": has(o) ? "1" : null }, h("input", { type: "checkbox", checked: has(o), "aria-label": tr("Bought: ") + o.what, onchange: e => { set("have." + o.id, e.target.checked); const y = side.scrollTop; words(); side.scrollTop = y; } }),
      h("div", {}, u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, lit(o.what)) : h("span", {}, lit(o.what)), h("small", {}, lit([o.uses, o.arrives && tr("Arrives ") + o.arrives, o.note].filter(Boolean).map(x => x.replace(/\.$/, "")).join(". "))), has(o) && !o.service && h("label", { class: "gd-done" }, h("input", { type: "checkbox", checked: came(o), "aria-label": tr("Arrived: ") + o.what, onchange: e => { set("have." + o.id + ".here", e.target.checked); const y = side.scrollTop; words(); side.scrollTop = y; } }), tr("It has arrived")), reads(o)), h("span", { class: "gd-price" }, o.price != null ? lit(money(o.price)) : lit(o.price_note || ""), !has(o) && age(o) != null && h("small", { "data-old": age(o) > OLD ? "1" : null }, `read ${ago(age(o))}`))); }))];
  // a plate is a whole bed of parts with the settings in the file; the parts one by one stay below it for another slicer
  const plates = () => g.print.plates && [h("ul", { class: "gd-order gd-prints gd-plates" }, ...g.print.plates.map(p => h("li", {}, h("b", {}, lit((p.n || 1) + " ×")), h("div", {}, fileLink(p.file, p.what), h("small", {}, lit([p.g && `${Math.round(p.g)} g`, p.min && [p.min >= 60 && `${Math.floor(p.min / 60)} h`, p.min % 60 && `${p.min % 60} min`].filter(Boolean).join(" ")].filter(Boolean).join(", "))), p.note && h("small", {}, lit(p.note))),
    h("a", { class: "gd-get", href: "/api/cad/file?save=1&path=" + encodeURIComponent(p.file), download: p.file.split("/").pop(), "aria-label": tr("Download") + " " + p.what }, tr("Download"))))), h("h4", {}, tr("The same parts, one file each"))];
  const prints = () => [...list(g.print.about).map(P), ...plates() || [], h("ul", { class: "gd-order gd-prints" }, ...g.print.parts.map(p => h("li", {}, h("b", {}, lit(p.n + " ×")), h("div", {}, p.file ? fileLink(p.file, p.what) : lit(p.what), p.note && h("small", {}, lit(p.note))))))];
  const tools = () => [h("ul", { class: "gd-order gd-tools-l" }, ...g.tools.map(t => h("li", {}, h("div", {}, lit(t.what), h("small", {}, lit(t.why))))))];
  el.addEventListener("keydown", e => { if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; if (e.key === "ArrowRight") go(at + 1); else if (e.key === "ArrowLeft") go(at - 1); else return; e.preventDefault(); e.stopPropagation(); });
  words();
  (async () => {
    const [lib, buf] = await Promise.all([loadLib(), model(g.model)]); if (signal?.aborted) return;
    const gltf = await new lib.GLTFLoader().parseAsync(buf, ""); if (signal?.aborted) return;
    D = scene3d(lib, gltf.scene, g, { cv, stage, tags, name, bMove, bPut, bReal, slide, signal, ended: () => { if (D.auto) { if (at >= N - 1) play(false); else go(at + 1); } }, stop: () => D.auto && play(false), wait, pressed });
    el._guide = D; note.remove(); D.enter(at, false, true);
  })().catch(e => { if (!signal?.aborted) note.textContent = tr("The 3D parts didn't load: ") + e.message; });
  return el;
}

function scene3d(lib, model, g, { cv, stage, tags, name, bMove, bPut, bReal, slide, signal, ended, stop, wait, pressed }) {
  const { T } = lib, S = stand(lib, cv), { renderer, scene } = S, cam = new T.PerspectiveCamera(32, 1, .002, 20), orbit = new lib.OrbitControls(cam, cv), ray = new T.Raycaster(), v = new T.Vector3();
  orbit.enableDamping = true; orbit.dampingFactor = .12; orbit.zoomToCursor = true;
  scene.add(model); model.updateMatrixWorld(true);
  const parts = new Map(); for (const o of [...model.children]) { const hold = new T.Group(); hold.name = o.name; model.add(hold); hold.add(o); parts.set(o.name, { o: hold, name: o.name, box: new T.Box3().setFromObject(o), moved: null }); }
  for (const p of parts.values()) { p.c = p.box.getCenter(new T.Vector3()); p.r = p.box.getSize(v).length() / 2; p.o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.userData.part = p; m.userData.m = m.material; } }); }
  const names = [...parts.keys()], find = l => { const f = globs(l); return names.filter(f); };
  // what each step adds, resolved once; a name that matches nothing is told in the console, for whoever writes the guide
  const TURN = .85, adds = g.steps.map((s, i) => { let t = 0, was = null; return (s.add || []).map(a => { const n = find(a.parts); if (!n.length) console.warn(`guide: step ${i + 1} names ${a.parts}, and the model has no such part`); if (a.with) t = Math.max(0, t - 1);
    // a row with its own look: the camera goes there first, and back when the next row has none
    const view = a.look ? { at: a.parts, ...a.look } : a.with ? was : null; if (view !== was && !a.with) t += TURN; was = view; const r = { ...a, n, view, t0: t, dir: new T.Vector3(...cad(a.from || [0, 0, 40])) }; t++; return r; }); });
  const born = new Map(), way = new Map(); adds.forEach((l, i) => l.forEach(a => a.n.forEach(n => { if (!born.has(n)) { born.set(n, i); way.set(n, a.dir); } })));
  for (const x of g.apart || []) for (const n of find(x.parts)) way.set(n, new T.Vector3(...cad(x.by)));
  const mates = new Map(); for (const l of g.together || []) { const n = find(l); n.forEach(x => mates.set(x, n)); }
  // the `turn` rows: which screws, from which side, and what is off the table meanwhile. With `only` the parts lie where the model has them.
  const sideOf = (n, i) => { for (let k = i; k >= 0; k--) for (const a of adds[k]) if (a.tool && a.n.includes(n)) return a.dir; return way.get(n) || new T.Vector3(0, 1, 0); };
  const base = (n, i, only) => (only ? globs(only)(n) : true) && (born.get(n) ?? -1) <= i, off = (n, l) => !!l && globs(l)(n);
  const turns = g.steps.map((s, i) => (s.turn || []).map(a => ({ ...a, whole: !!a.only, there: n => base(n, i, a.only || s.only) && !(!a.only && off(n, s.hide)) && !off(n, a.without) })).map(a => ({ ...a, n: find(a.parts).filter(a.there) })));
  const shift = (n, i) => { const r = new T.Vector3(); if (job?.whole) return r; for (const s of i >= 0 && g.steps[i].place || []) if (globs(s.parts)(n)) r.add(v.set(...cad(s.by))); return r; };
  let job = null, jobK = null;   // the `turn` row in the picture
  const out = n => { const r = shift(n, i); return open && way.has(n) ? r.addScaledVector(way.get(n), open) : r; };   // where a part rests now, the slider counted in
  const shown = (n, i) => job ? job.there(n) : i < 0 ? !g.start_hidden || !globs(g.start_hidden)(n) : (g.steps[i].only ? globs(g.steps[i].only)(n) : true) && (born.get(n) ?? -1) <= i && !(g.steps[i].hide && globs(g.steps[i].hide)(n));
  // the table it stands on, for a shadow
  const all = new T.Box3(); for (const p of parts.values()) all.union(p.box); const R = all.getSize(v).length() / 2, mid = all.getCenter(new T.Vector3());
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const key = new T.DirectionalLight(0xfff4e6, 1.5); key.position.copy(mid).add(v.set(-.6, 1.5, .5).normalize().multiplyScalar(R * 3)); key.target.position.copy(mid); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.normalBias = .0004; key.shadow.bias = -.0002;
  Object.assign(key.shadow.camera, { left: -R * 2, right: R * 2, top: R * 2, bottom: -R * 2, near: R * .5, far: R * 6 }); scene.add(key, key.target); for (const l of scene.children) if (l.isDirectionalLight && l !== key) l.intensity = .5;
  const floor = new T.Mesh(new T.PlaneGeometry(R * 16, R * 16), new T.ShadowMaterial({ opacity: .42 })); floor.rotation.x = -Math.PI / 2; floor.position.y = all.min.y - .0002; floor.receiveShadow = true; scene.add(floor);
  const ghosts = new Map(), ghost = m => { if (!ghosts.has(m)) { const x = m.clone(); x.transparent = true; x.opacity = .22; x.depthWrite = false; ghosts.set(m, x); } return ghosts.get(m); };
  let i = -1, t0 = 0, dur = 0, run = false, open = 0, W = 0, H = 0, raf = 0, flight = null, over = false, next = 0, hold = 0, view = null; const fine = !matchMedia("(pointer:coarse)").matches; let grabbing = fine;
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches, SEC = 1250;
  bMove.setAttribute("aria-pressed", String(grabbing));

  // The Real look (reallook.js) brings its own table, lamps and shadows. It is made once, with every part in its place.
  let look = null, real = false, moved = true, turned = true, own = false, slow = 0, last = 0;
  const wear = () => { for (const p of parts.values()) { if (real) look.fade(p.o, p.ghost ? .22 : null); p.o.traverse(m => { if (!m.isMesh) return; if (!real) m.material = p.ghost ? ghost(m.userData.m) : m.userData.m; m.castShadow = !p.ghost; }); } };
  function setReal(on, asked) {
    if (asked) { own = true; keep(on); } slow = last = 0;
    if (on !== real) {
      if (on) { real = false; wear(); const was = [...parts.values()].map(p => [p.o, p.o.position.clone(), p.o.quaternion.clone(), p.o.visible]); for (const [o] of was) { o.position.set(0, 0, 0); o.quaternion.identity(); o.visible = true; } model.updateMatrixWorld(true);
        try { if (look) look.look.set(true); else look = cadLook({ T, renderer, scene, camera: cam, model, names: madeOf, small: !fine, table: { ...OAK, floor: () => floor.position.y + .0002, changed: () => draw() } }); real = true; } catch (e) { console.warn("guide: no real look:", e.message); }
        for (const [o, p, q, vis] of was) { o.position.copy(p); o.quaternion.copy(q); o.visible = vis; } }
      else { for (const p of parts.values()) look.fade(p.o); look.look.set(false); real = false; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = true; }
      wear();
    }
    floor.visible = !real; bReal.setAttribute("aria-pressed", String(real)); moved = true; draw();
  }
  // true while the picture can still get sharper
  function paint(now) {
    if (!real) { renderer.render(scene, cam); return false; }
    const go = moved || turned, more = go ? look.render(moved) : look.rest(); moved = turned = false;
    // it goes back to the plain look by itself where the view can't keep up with the hand; never when the person asked for it
    if (go && last && now - last < 1500) { slow = now - last > 140 ? slow + (now - last > 350 ? 3 : 1) : 0; if (slow > 8 && !own) { setReal(false); return false; } } last = go ? now : 0;
    return more;
  }
  // The tool on every screw of a `turn` row, as big as the real one: a hex key 1.5 mm deep in the socket, or a ring spanner round the nut. `arm`: where its free end points. `short`: the screws whose hole only has room for the short end.
  const HEX = { 1.5: [46.5, 15.5], 2: [52, 18], 2.5: [58.5, 20.5], 3: [66, 23], 4: [74, 29], 5: [85, 33] }, tools = new T.Group(), toolMat = new T.MeshStandardMaterial({ color: 0xd6331f, roughness: .42, metalness: 0 }); scene.add(tools);
  function toolOn(n, job) {
    const size = parseFloat(job.tool) || 2.5, b = parts.get(n).box, c = b.getCenter(new T.Vector3()).add(shift(n, i)), z = b.getSize(new T.Vector3()), d = (job.from ? new T.Vector3(...cad(job.from)) : sideOf(n, i).clone()).normalize(); let geo;
    const mid = new T.Box3(); for (const x of job.n) mid.union(parts.get(x).box); mid.getCenter(v).add(shift(n, i));
    const nut = /spanner/.test(job.tool), k = ["x", "y", "z"].reduce((a, b) => z[b] < z[a] ? b : a), ax = nut ? new T.Vector3() : d, flat = w => w.addScaledVector(ax, -w.dot(ax)); if (nut) ax[k] = 1;
    let w = flat(job.arm ? new T.Vector3(...cad(job.arm)) : c.clone().sub(v)); if (w.length() < .001) w = flat(Math.abs(ax.y) < .9 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0)); w.normalize();
    if (nut) {
      const R = .0075, s = new T.Shape(), hole = new T.Path(), th = Math.min(.004, z[k]), a = Math.asin(.4);
      s.absarc(0, 0, R, a, 2 * Math.PI - a, false); s.lineTo(.12, -.0025); s.lineTo(.12, .0025); s.closePath(); for (let j = 0; j < 6; j++) { const t = (j + .5) * Math.PI / 3, r = (size + .15) / 2000 / Math.cos(Math.PI / 6); hole[j ? "lineTo" : "moveTo"](r * Math.cos(t), r * Math.sin(t)); } hole.closePath(); s.holes.push(hole);
      geo = new T.ExtrudeGeometry(s, { depth: th, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -th / 2).applyMatrix4(new T.Matrix4().makeBasis(w, ax.clone().cross(w), ax).setPosition(c));
    } else {
      const l = HEX[size] || HEX[2.5], few = job.short && globs(job.short)(n), [inn, arm] = (few ? [l[1], l[0]] : l).map(x => x / 1000), r = size / 2000 / Math.cos(Math.PI / 6), foot = c.clone().addScaledVector(d, (Math.abs(d.x) * z.x + Math.abs(d.y) * z.y + Math.abs(d.z) * z.z) / 2 - .0015), e = foot.clone().addScaledVector(d, inn - r), B = r * 3, p = new T.CurvePath();
      const one = e.clone().addScaledVector(d, -B), two = e.clone().addScaledVector(w, B); p.add(new T.LineCurve3(foot, one)); p.add(new T.QuadraticBezierCurve3(one, e, two)); p.add(new T.LineCurve3(two, e.clone().addScaledVector(w, arm - r)));
      const six = new T.Shape(); for (let j = 0; j < 6; j++) six[j ? "lineTo" : "moveTo"](r * Math.cos(j * Math.PI / 3), r * Math.sin(j * Math.PI / 3)); geo = new T.ExtrudeGeometry(six, { steps: 80, bevelEnabled: false, extrudePath: p });
    }
    const m = new T.Mesh(geo, toolMat); m.castShadow = m.receiveShadow = true; m.name = n; geo.computeBoundingBox(); tools.add(m);
  }
  function setJob(k) { const was = job; for (const m of [...tools.children]) { tools.remove(m); m.geometry.dispose(); } job = k == null || i < 0 ? null : turns[i][k] || null; jobK = job ? k : null; if (job) for (const n of job.n) toolOn(n, job); if (job || was) pressed(jobK); }
  // the table comes to whatever is lowest now
  const settle = () => { let low = Infinity; for (const p of parts.values()) if (shown(p.name, i)) low = Math.min(low, p.box.min.y + out(p.name).y); if (low < Infinity) floor.position.y = low - .0002; };
  const draw = () => { if (!raf && !signal?.aborted) raf = requestAnimationFrame(frame); };
  scene.addEventListener("restored", () => { moved = true; draw(); });
  function pose(now) {   // every part's place at this moment
    const el = run ? (now - t0) / SEC : 1e9, list = i >= 0 ? adds[i] : [];
    for (const p of parts.values()) {
      const vis = shown(p.name, i); let a = null; for (const x of list) if (x.n.includes(p.name)) a = x; p.o.visible = vis && !(a && el < a.t0 + .02 && !still); if (!vis) continue;
      p.o.quaternion.identity(); p.o.position.copy(shift(p.name, i));
      if (a) { const k = 1 - ease(Math.max(0, Math.min(1, (el - a.t0 - .15) / .85))); p.o.position.addScaledVector(a.dir, k); if (a.turns && k > 0) { v.copy(a.dir).normalize(); const q = new T.Quaternion().setFromAxisAngle(v, k * a.turns * 2 * Math.PI); p.o.quaternion.copy(q); p.o.position.add(p.c.clone().sub(p.c.clone().applyQuaternion(q))); } }
      if (open && way.has(p.name)) p.o.position.addScaledVector(way.get(p.name), open);
      if (p.moved) p.o.position.add(p.moved);
    }
    if (run && el >= dur) { run = false; hold = now; }
    if (!api.touched && !open && !job) { let w = view; if (run) { w = null; for (const x of list) if (el >= x.t0 - (x.view ? TURN : TURN / 2)) w = x.view; } else if (hold === now) w = null; if (w !== view) see(w); }
  }
  function frame(now) {
    raf = 0; if (signal?.aborted) return bye(); if (!cv.isConnected && W) return;
    if (run) moved = true; pose(now);
    if (flight) { turned = true; const k = ease(Math.min(1, (now - flight.t) / flight.ms)); cam.position.lerpVectors(flight.a, flight.b, k).sub(v.lerpVectors(flight.ta, flight.tb, k)).setLength(flight.da + (flight.db - flight.da) * k).add(v); orbit.target.copy(v); cam.lookAt(v); if (k >= 1) { flight = null; orbit.update(); } }
    const turning = !flight && orbit.update(); if (turning) turned = true; const more = paint(now); label();
    if (run || flight || turning || more) draw(); if (!(run || flight || turning)) if (api.auto && !over) { over = true; const ms = Math.min(LONGEST, Math.max(2600, 45 * JSON.stringify(g.steps[i]?.do || "").length)); wait(ms); next = setTimeout(() => api.auto && !signal?.aborted && ended(), ms); }
  }
  // turned: from where the person looks now, not from the file's side. Taken apart, the parts are where the slider has put them.
  const see = (w, now) => { view = w; fly(i, !!now); for (const m of marks) if (m.a.look) m.e.setAttribute("aria-pressed", String(m.a.view === w)); draw(); };
  const corners = (b, s, c) => [0, 1, 2, 3, 4, 5, 6, 7].map(k => new T.Vector3(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).add(s).sub(c));
  function fly(to, now, turned) {
    const s = i >= 0 ? g.steps[i] : g, l = job ? { at: job.parts, ...job.look } : (!open && view) || s.look || g.look || {}, box = new T.Box3(), pts = open ? names.filter(n => shown(n, i)) : l.at && typeof l.at[0] === "number" ? null : find(l.at || (i >= 0 && adds[i].length ? adds[i].flatMap(a => a.n) : names)).filter(n => shown(n, i));
    if (pts) for (const n of pts.length ? pts : names) box.union(parts.get(n).box.clone().translate(out(n))); const c = pts ? box.getCenter(new T.Vector3()) : new T.Vector3(...cad(l.at)), dir = turned ? cam.position.clone().sub(orbit.target).normalize() : new T.Vector3(...cad(l.from || [-55, -95, 75])).normalize(), half = Math.tan(cam.fov * Math.PI / 360), tight = half * .84;
    // as close as the parts' own corners allow, seen from there; a size in the file is a ball that must fit
    const side = new T.Vector3(0, 1, 0).cross(dir).normalize(), top = dir.clone().cross(side), fit = pts && (!l.size || open) ? (pts.length ? pts : names).flatMap(n => { return corners(parts.get(n).box, out(n), c); }) : null; if (fit && job) for (const m of tools.children) fit.push(...corners(m.geometry.boundingBox, new T.Vector3(), c));
    let d = l.size && !open ? l.size / 2000 / Math.sin(Math.atan(half * Math.min(1, cam.aspect))) : .06;
    if (fit) { const mid = a => { const l = fit.map(p => p.dot(a)); return (Math.max(...l) + Math.min(...l)) / 2; }, mx = mid(side), my = mid(top); c.addScaledVector(side, mx).addScaledVector(top, my); for (const p of fit) d = Math.max(d, p.dot(dir) + Math.abs(p.dot(side) - mx) / (tight * cam.aspect), p.dot(dir) + Math.abs(p.dot(top) - my) / (tight * .92)); }
    if (i < 0 && H) { const bar = Math.min(.3, 64 / H); d /= 1 - bar; c.addScaledVector(top, -bar * d * Math.tan(half)); }   // room for the slider under it
    const b = c.clone().addScaledVector(dir, d);
    orbit.minDistance = .015; orbit.maxDistance = R * 12;
    if (now || still) { cam.position.copy(b); orbit.target.copy(c); cam.lookAt(c); orbit.update(); flight = null; } else flight = { a: cam.position.clone(), b, ta: orbit.target.clone(), tb: c, da: cam.position.distanceTo(orbit.target), db: d, t: performance.now(), ms: 1100 };
  }
  // names beside the parts that just came in, kept apart from each other
  let marks = [];
  const face = (p, d) => { const s = p.box.getSize(new T.Vector3()), k = ["x", "y", "z"].reduce((a, b) => Math.abs(d[b]) > Math.abs(d[a]) ? b : a), c = p.c.clone(); c[k] += Math.sign(d[k]) * s[k] * .45; return c; };   // the side it came in from: a screw's head, a cap's front
  function setMarks() { tags.replaceChildren(); marks = (i >= 0 ? adds[i] : []).filter(a => a.label).map(a => { const e = a.look ? h("button", { type: "button", class: "gd-tag gd-turn", "aria-pressed": "false", onclick: () => { if (api.auto) stop(); run = false; moved = true; see(view === a.view ? null : a.view); } }, lit(a.label)) : h("span", { class: "gd-tag" }, lit(a.label)), l = h("i", { class: "gd-lead" }); tags.append(l, e); const p = parts.get(a.n[0]); return { a, e, l, p, c: p && face(p, a.dir) }; }); }
  const TOP = 54, hits = (q, x, y, w) => Math.abs(q.y - y) < 26 && x < q.x + q.w + 6 && q.x < x + w + 6;   // TOP: under the buttons
  function label() {
    const el = run ? (performance.now() - t0) / SEC : 1e9, put = []; for (const m of marks) if (m.p) m.y = v.copy(m.c).applyQuaternion(m.p.o.quaternion).add(m.p.o.position).project(cam).y;
    for (const m of [...marks].sort((a, b) => b.y - a.y)) {   // highest first, so the lines don't cross
      const on = !!m.p && m.p.o.visible && el > m.a.t0 + .4 && !open && !job; m.e.hidden = m.l.hidden = !on; if (!on) continue;
      v.copy(m.c).applyQuaternion(m.p.o.quaternion).add(m.p.o.position).project(cam); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H; if (v.z > 1 || x < 0 || y < 0 || x > W || y > H) { m.e.hidden = m.l.hidden = true; continue; }
      const w = (m.w ||= m.e.offsetWidth) || 90, right = x < W / 2; let tx = right ? Math.max(8, x - 46 - w) : Math.min(W - w - 8, x + 46), ty = Math.max(TOP, Math.min(H - 30, y - 40));
      for (let n = 0; n < 12 && put.some(q => hits(q, tx, ty, w)); n++) ty += 27; put.push({ m, x: tx, y: ty, w, px: x, py: y, right });
    }
    // a small view: a column that runs out at the bottom moves up, and what then has no room goes to the other side
    const up = [...put].sort((a, b) => b.y - a.y), done = []; if (up.length && up[0].y > H - 28) for (const q of up) {
      q.y = Math.min(q.y, H - 28); for (let n = 0; n < 12 && done.some(r => hits(r, q.x, q.y, q.w)); n++) q.y -= 27;
      if (q.y < TOP) { q.right = !q.right; q.x = q.right ? 8 : W - q.w - 8; q.y = TOP; for (let n = 0; n < 12 && put.some(r => r !== q && hits(r, q.x, q.y, q.w)); n++) q.y += 27; if (q.y > H - 28) { q.m.e.hidden = q.m.l.hidden = true; q.y = -99; } }
      done.push(q);
    }
    for (const { m, x: tx, y: ty, w, px, py, right } of put) { m.e.style.transform = `translate(${tx}px,${ty}px)`; const ax = right ? tx + w : tx, ay = ty + 11, dx = px - ax, dy = py - ay; m.l.style.width = Math.hypot(dx, dy) + "px"; m.l.style.transform = `translate(${ax}px,${ay}px) rotate(${Math.atan2(dy, dx)}rad)`; }
  }
  // grab a part: it follows the pointer in the plane that faces you
  const spot = e => { const r = cv.getBoundingClientRect(); return new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); };
  const hit = e => { ray.setFromCamera(spot(e), cam); for (const x of ray.intersectObjects([...parts.values()].filter(p => p.o.visible && !p.ghost).map(p => p.o), true)) return x; return null; };
  let drag = null, down = null;
  const say = p => { name.hidden = !p; if (p) name.textContent = g.names?.[p.name] || (Object.entries(g.names || {}).find(([k]) => globs(k)(p.name)) || [, p.name.replace(/_/g, " ")])[1]; };
  cv.addEventListener("pointerdown", e => {
    if (e.button || !e.isPrimary) { if (drag) { drag = null; orbit.enabled = true; } return; }
    const x = hit(e); down = { x: e.clientX, y: e.clientY, p: x?.object.userData.part }; flight = null; if (api.auto) stop();
    if (!(grabbing || e.altKey) || !x) return; const p = down.p, set = (mates.get(p.name) || [p.name]).map(n => parts.get(n)).filter(q => q.o.visible);
    drag = { set, from: x.point.clone(), plane: new T.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(new T.Vector3()), x.point), was: set.map(q => (q.moved || new T.Vector3()).clone()) };
    orbit.enabled = false; try { cv.setPointerCapture(e.pointerId); } catch {} say(p); e.stopImmediatePropagation();
  }, { capture: true });
  cv.addEventListener("pointermove", e => {
    if (!drag) { if (fine && !e.buttons) { const x = grabbing && hit(e); cv.style.cursor = x ? "grab" : ""; } return; }
    ray.setFromCamera(spot(e), cam); const q = ray.ray.intersectPlane(drag.plane, new T.Vector3()); if (!q) return; cv.style.cursor = "grabbing"; q.sub(drag.from); if (q.length() < R * .002) return;
    drag.set.forEach((p, k) => { p.moved = drag.was[k].clone().add(q); }); bPut.hidden = false; moved = true; draw();
  });
  const up = e => { if (drag) { drag = null; orbit.enabled = true; cv.style.cursor = ""; } else if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) say(down.p); down = null; draw(); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); orbit.addEventListener("start", () => { flight = null; if (api.auto) stop(); }); orbit.addEventListener("change", () => { turned = true; draw(); });
  let away = false;   // hidden by another tab: the labels are placed again when the view comes back
  const size = () => { const w = stage.clientWidth, hh = stage.clientHeight; if (!w || !hh) { away = true; return; } if (w === W && hh === H) { if (away) { away = false; draw(); } return; } away = false; const was = W; W = w; H = hh; renderer.setSize(w, hh, false); cam.aspect = w / hh; cam.updateProjectionMatrix(); moved = true; if (!was || !api.touched) fly(i, true); draw(); };
  orbit.addEventListener("start", () => { api.touched = true; });
  const ro = new ResizeObserver(size); ro.observe(stage); let gone = false; const bye = () => { if (gone) return; gone = true; ro.disconnect(); orbit.dispose(); look?.destroy(); S.dispose(); }; signal?.addEventListener("abort", bye);
  const api = {
    auto: false, touched: false, parts, cam, orbit, grabbing: () => grabbing, real: setReal, isReal: () => real, steady: () => !!(real && look && look.look.steady), busy: () => run || !!flight, step: () => i, see: k => see(k == null ? null : adds[i][k].view, true),
    where: n => { const p = parts.get(n); v.copy(p.c).add(p.o.position).project(cam); const r = cv.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, on: p.o.visible, off: p.o.position.toArray() }; },
    hitAt: (x, y) => hit({ clientX: x, clientY: y })?.object.userData.part.name,
    turned: () => jobK, tools: () => tools.children,
    rest() { clearTimeout(next); wait(0); },   // a wait left running would cut the next step short
    turn(k) { api.rest(); run = false; over = false; view = null; api.touched = false; api.put(true); open = 0; slide.value = 0; setJob(k); moved = true; settle(); say(null); fly(i); draw(); },
    enter(n, again, now) {
      api.rest(); setJob(null); i = n; over = false; view = null; api.touched = false; api.put(true); open = 0; slide.value = 0; run = n >= 0 && adds[n].length > 0 && !still; dur = n >= 0 && adds[n].length ? adds[n].at(-1).t0 + (adds[n].at(-1).view ? 2 : 1) : 0; t0 = performance.now() + (now || again ? 100 : 500);
      const gh = n >= 0 && g.steps[n].ghost ? globs(g.steps[n].ghost) : () => false; for (const p of parts.values()) p.ghost = gh(p.name); wear(); moved = true;
      settle();
      say(null); setMarks(); size(); fly(n, !!now); draw();
    },
    apart(x) { if (job) setJob(null); open = x; moved = true; settle(); fly(i, true, api.touched); draw(); }, grab(on) { grabbing = on; bMove.setAttribute("aria-pressed", String(on)); },
    put(quiet) { bPut.hidden = true; if (quiet || still) { for (const p of parts.values()) p.moved = null; moved = true; draw(); return; } const l = [...parts.values()].filter(p => p.moved), was = l.map(p => p.moved.clone()), t = performance.now(), at = i;
      const back = () => { if (i !== at) return; const k = 1 - ease(Math.min(1, (performance.now() - t) / 500)); l.forEach((p, j) => { p.moved = k ? was[j].clone().multiplyScalar(k) : null; }); moved = true; draw(); if (k && !signal?.aborted) requestAnimationFrame(back); }; back(); },
  };
  own = kept() === "1"; size(); if (kept() !== "0") setReal(true); return api;
}
