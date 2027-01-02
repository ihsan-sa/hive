// A project's designs: the page that shows them all with a picture each, the list of projects, and what the frame (design.js) needs of them:
// the menu under a design's name, the rail beside it when there is room, and its details. Every design is listed once, at its newest copy,
// and the page keeps up as designs are saved. The answers come from designlist.py (/api/cad/projects, /designs and /thumb).
import { h, tr, copyText } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { canFeedback, openFeedback } from "../ui/feedback.js";
import { ago, stamp } from "../core/format.js";
import { S, answered200 } from "../core/store.js";
import { stRead, labelCodes, agentLabel } from "../core/model.js";
import { fileKind, kindIcon } from "../ui/filekind.js";
import { savedOf, versionOf } from "./sent.js";

const API = "/api/cad/", base = p => String(p || "").split("/").pop();
const getJ = (u, signal) => fetch(u, { cache: "no-store", signal }).then(async r => { const j = r.ok ? await answered200(r) : await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || "the server said " + r.status), { status: r.status }); return j; });
const KIND = { guide: ["Assembly guides", "Assembly guide"], board: ["Boards", "Board"], cad: ["Mechanical", "Model"], chip: ["Chips", "Chip"], sim: ["Simulations", "Simulation"] };   // many, one
const when = t => h("time", { title: stamp(t * 1000), "data-t": t }, ago(t * 1000));
const by = d => { const w = d.who && agentLabel(d.who); return w && w !== "an agent" ? " " + tr("by") + " " + tr(w) : ""; };   // no code in the app look (123108332a04); "by an agent" says nothing
const LIVE = 30 * 60;   // saved this lately (s) and not committed: somebody is on it now
const going = d => d.draft && Date.now() / 1000 - d.t < LIVE;

/** A design as something the side panel opens. */
export const itemOf = (d, project = "") => ({ kb: d.path, ref: d.ref || "", name: base(d.path), title: d.name, project, design: d.kind });
export const openDesign = (d, project, more = {}) => import("../ui/preview.js").then(m => m.openPreview([{ ...itemOf(d, project), ...more }], 0));
export const openProject = (project, title) => import("../ui/preview.js").then(m => m.openPreview([project ? { project, name: title || project } : { project: "", name: tr("Projects") }], 0));

// ---- small pictures: asked for once they come into view; the server answers 202 while it is still drawing one
const pics = new Map(), none = new Map(), eye = typeof IntersectionObserver === "function" ? new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { eye.unobserve(e.target); e.target._go && e.target._go(); } }, { rootMargin: "200px" }) : null;
/** The picture of a design's main file, or that file's drawing while there is none. */
export function pic(d, cls = "") {
  const box = h("span", { class: "dgn-th " + cls, "data-kind": d.kind || "" }, kindIcon(d.kind === "sim" ? { icon: "wave" } : d.path)), key = (d.ref || "") + ":" + d.path + "@" + (d.draft || !d.rev ? Math.round(d.t) : d.rev);
  const put = u => { const i = h("img", { alt: "", src: u, draggable: "false" }); i.addEventListener("load", () => { box.replaceChildren(i); box.setAttribute("data-on", ""); }, { once: true }); };
  if (pics.get(key)) { put(pics.get(key)); return box; }
  if (Date.now() - (none.get(key) || 0) < 120000) return box;   // there is none to be had, for now: a big 3D file has one once it has been opened
  const u = API + "thumb?" + new URLSearchParams({ path: d.path, ...(d.ref ? { ref: d.ref } : {}) });
  const ask = async n => {
    if (n && !box.isConnected) return;
    try {
      const r = await fetch(u); if (r.status === 202) { if (n < 8) setTimeout(() => ask(n + 1), Math.min(1200 * 1.7 ** n, 15000)); return; }
      if (!r.ok) { if (r.status === 404 || r.status === 400) none.set(key, Date.now()); return; }
      const src = URL.createObjectURL(await r.blob()); pics.set(key, src); while (pics.size > 300) { const [k, v] = pics.entries().next().value; pics.delete(k); if (v) URL.revokeObjectURL(v); } put(src);
    } catch {}
  };
  box._go = () => ask(0); eye ? eye.observe(box) : ask(0); return box;
}

/** The first n of a list as rows, and the rest behind one that says how many. cur: the place of one that has to be among the first. */
function firsts(xs, n, make, cur = -1) {
  n = Math.max(n, cur + 1); const out = xs.slice(0, n).flatMap(make); if (xs.length <= n) return out;
  const b = h("button", { type: "button", class: "dgn-mrow dgn-more" }, h("span", null, tr(`and ${xs.length - n} more`)));
  b.addEventListener("click", () => { const more = xs.slice(n).flatMap(make); b.replaceWith(...more); more[0].focus({ preventScroll: true }); }); return [...out, b];
}
/** Draws a list again under the hands: the button that had the focus has it afterwards, found by what it stands for (data-k), else by its place. */
function keep(box, draw) {
  const at = document.activeElement, all = () => [...box.querySelectorAll("button,summary")], i = box.contains(at) ? all().indexOf(at) : -1, k = i >= 0 && at.dataset.k; draw();
  if (i >= 0 && !box.contains(at)) (k && all().find(b => b.dataset.k === k) || all()[i])?.focus({ preventScroll: true });
}
const keyOf = d => [d.kind, d.home, d.name, d.in].join("/");
const ages = box => { for (const e of box.querySelectorAll("time[data-t]")) e.textContent = ago(+e.dataset.t * 1000); };

const called = d => h("b", null, d.name, d.in ? h("span", { class: "dgn-in" }, " " + d.in) : null);   // two of one name: the folder says which
const WHAT = { board: "Circuit board", cad: "3D model", chip: "Chip layout", sim: "Simulation", guide: "Assembly guide" }, FINDS = { board: " kicad pcb", cad: " cad" };   // FINDS: what else a search knows it by
const whatSaid = d => tr(d.kind === "board" && fileKind(d.main).word === "Schematic" ? "Schematic" : WHAT[d.kind] || "");   // a board nobody has laid out yet is its schematic
const what = d => WHAT[d.kind] ? h("span", { class: "dgn-dk", "data-kind": d.kind }, whatSaid(d)) : null;   // what it is, under its name
/** A file as a row: its drawing, its name, and at the end what it is. */
const word = f => h("span", { class: "meta dgn-w" }, fileKind(f).word);
const meta = d => h("span", { class: "meta dgn-dm" }, tr("Changed") + " ", when(d.t), by(d));
/** A model's assembly steps as a design of their own, listed before it. A folder that is there for the guide alone has just that one, unless its bare model is what's open (on). */
const withGuide = (d, on = false) => d.guide ? [{ kind: "guide", name: d.guide.name, home: d.home, path: d.guide.path, look: d, t: d.guide.t, title: "" }, ...(d.guide.only && !on ? [] : [d])] : [d];
const STAND = { asks: "Needs you", stuck: "Blocked", quiet: "Waiting", done: "Done", ended: "Stopped" }, WITH = 15 * 60;   // WITH: a save this soon (s) after the words goes with them
/** How a design stands, in the words of the chat that saved it last: the line its summary ends on ("Waiting: ..."). A design saved after that was
 *  written is being changed; once that is over, a line that waits on something stays, with its age, and a Done goes. null when nothing says. */
function stands(d) {
  const r = d.chat && (S.threadStatus || {})[d.chat], st = r ? stRead(r.text).state : null, live = going(d);
  const over = st && (st.key === "done" || st.key === "ended"), later = st && d.t - r.at >= WITH;   // later: saved again since the words, which still hold when they say what it waits on
  if (st && (live ? d.t < r.at : !later || !over)) return { k: st.key, word: STAND[st.key], text: labelCodes(st.tail, new Map()), at: r.at, old: !over && (later || Date.now() / 1000 - r.at > 86400) };
  return live ? { k: "live", word: "Being changed now" } : null;
}
const standing = ds => JSON.stringify((ds || []).map(stands));   // part of what a list is drawn again for
function stand(d) {
  const s = stands(d); if (!s) return null;
  const e = h("span", { class: "dgn-st", "data-k": s.k, title: s.text || null }, s.k === "live" ? h("i", { class: "dgn-live" }) : null, h("b", null, tr(s.word)), s.old ? [" (" + tr("said") + " ", when(s.at), ")"] : null, s.text ? ": " + s.text : "");
  e.addEventListener("click", ev => { if (!e.hasAttribute("data-all") && e.scrollHeight <= e.clientHeight + 1) return; ev.stopPropagation(); e.toggleAttribute("data-all"); });   // cut short: a press on it shows the rest, and anywhere else opens the design
  return e;
}
/** A folder of parts with no model of the whole: which part its picture shows, of how many. */
const partOf = d => { const n = d.part && filesOf(d).length; return n > 1 ? h("span", { class: "dgn-dt" }, tr(`${d.part}, one of ${n} parts`)) : null; };
function row(d, project, on, extra = "") {
  const b = h("button", { type: "button", class: "dgn-drow " + extra, "data-k": keyOf(d), "aria-current": String(on), title: d.title || d.name }, pic(d.look || d), h("span", { class: "dgn-db" }, called(d), what(d), stand(d), meta(d)));
  b.addEventListener("click", () => openDesign(d, project)); return b;
}
/** A trial the work has gone on in since the design was saved (designlist.py _next), on a line of its own under the design: either can be opened. */
function ahead(d, project, place = null) {
  const n = d.next; if (!n) return [];
  const b = h("button", { type: "button", class: "dgn-mrow dgn-next", title: n.title || null, "data-k": keyOf(d) + "/next", "aria-current": String(!!place && same(n, place)) }, icon("pen"), h("span", null, tr("Newer draft") + ", ", when(n.t), by(n)));
  b.addEventListener("click", () => openDesign({ ...n, name: d.name, kind: d.kind }, project, { pin: true })); return [b];
}
// A folder of results or of parts is one design with several files to see: each is listed under it (a part once, in its best format), and the head says which is open.
const RANK = ["step", "stp", "glb", "3mf", "stl", "obj"], stem = f => base(f).replace(/\.[^.]+$/, "");
function filesOf(d) {
  if (d.kind !== "sim" && d.kind !== "cad") return []; const by = new Map();
  for (const f of d.files || []) { const k = d.kind === "sim" ? f : stem(f), r = RANK.indexOf(f.split(".").pop().toLowerCase()), was = by.get(k); if (!was || r < was.r) by.set(k, { f, r }); }
  return by.size > 1 ? [...by.values()].map(x => x.f) : [];
}
const SOLID = /\.(step|stp|iges|igs|brep|brp|stl|3mf|obj|glb|wrl|vrml)$/i;   // a 3D file goes by its own name: its folder is often only "pack" or "out"
export const nameOf = (d, place) => SOLID.test(place.path) ? base(place.path) : filesOf(d).length && (d.kind === "sim" || stem(d.main) !== stem(place.path)) ? stem(place.path) : d.name;
function sibs(d, project, place) {
  const xs = d ? filesOf(d) : []; if (!xs.length) return null; const at = d.base || "";
  const on = f => d.kind === "sim" ? at + f === place.path : stem(f) === stem(place.path);
  return h("div", { class: "dgn-sib" }, firsts(xs, 40, f => { const n = d.kind === "sim" ? base(f) : stem(f), b = h("button", { type: "button", class: "dgn-mrow", title: f, "data-k": at + f, "aria-current": String(on(f)) }, kindIcon(f), h("span", null, n), d.kind === "sim" ? word(f) : null);
    b.addEventListener("click", () => openDesign({ ...d, path: at + f, name: n }, project, { pin: true })); return b; }, xs.findIndex(on)));
}
const same = (d, place) => d && (d.path === place.path && (d.ref || "") === (place.ref || ""));

/** The project a file is in, with its designs and which of them the file belongs to (open). null when it is in none. thread: the conversation a
 *  post's file is in, whose projects are looked in first. */
export async function infoOf(place, signal, thread = "") {
  const r = await getJ(API + "designs?" + new URLSearchParams({ path: place.path, ...(thread ? { thread } : {}) }), signal).catch(e => { if (![400, 403, 404].includes(e.status)) throw e; return null; });   // it is in none, or not for this sign-in; anything else is the machine's trouble and says nothing
  return r && r.designs ? { ...r, open: r.open == null ? null : r.designs[r.open] } : null;
}

/** The menu under a design's name: the project's other designs, the whole project, all projects, and this chat's files. asked(): whether the
 *  project has been looked for, so that none means the file is in none. */
export function designMenu({ button, info, asked, place, load }) {
  const box = h("div", { class: "dgn-menu", hidden: true, role: "menu" }); let open = false;
  const line = (ic, text, fn) => { const b = h("button", { type: "button", class: "dgn-mrow", role: "menuitem" }, icon(ic), h("span", null, text)); b.addEventListener("click", () => { toggle(false); fn(); }); return b; };
  function paint() {
    if (!open) return; const r = info(), ds = r ? r.designs : [], on = d => d === r.open || same(d, place);
    const one = d => { const [b, ...also] = withGuide(d, on(d)).map(x => row(x, r.project, x === d && on(d))).reverse(), more = on(d) && sibs(d, r.project, place), drafts = ahead(d, r.project, place); for (const e of [...also, b, ...drafts, ...(more ? more.children : [])]) { e.setAttribute("role", "menuitem"); if (!e.matches(".dgn-more")) e.addEventListener("click", () => toggle(false)); } return [...also, b, ...drafts, ...(more ? [more] : [])]; };
    keep(box, () => box.replaceChildren(ds.length ? h("div", { class: "dgn-mlist" }, firsts(ds, 40, one, ds.findIndex(on))) : r ? "" : h("p", { class: "meta dgn-mp" }, tr(asked() ? "This file isn't in a project." : "Looking for this project's designs…")),
      h("div", { class: "dgn-mfoot" }, r ? line("grid", tr("All of") + " " + (r.title || r.project), () => openProject(r.project, r.title)) : null, line("folder", tr("All projects"), () => openProject("")), line("file", tr("Files in this chat"), () => import("../ui/preview.js").then(m => m.openFiles())))));
  }
  // keys: opened from the keyboard, so the focus goes in, to the design that is open.
  function toggle(on, keys = false) {
    open = on; box.hidden = !on; button.setAttribute("aria-expanded", String(on)); if (!on) return;
    const cur = () => box.querySelector("[aria-current=true]"), land = () => { cur()?.scrollIntoView({ block: "nearest" }); if (keys) (cur() || box.querySelector("button"))?.focus({ preventScroll: true }); }, had = info();
    if (!box.isConnected) button.after(box); paint(); land(); load().then(() => { if (!open || had) return; const inside = box.contains(document.activeElement); paint(); if (!keys || inside) land(); });
  }
  button.addEventListener("click", e => toggle(!open, !e.detail));
  button.addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); toggle(true, true); } });
  const away = e => { if (open && !box.contains(e.target) && !button.contains(e.target)) toggle(false); };
  document.addEventListener("pointerdown", away, true);
  box.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toggle(false); return button.focus(); }
    if (e.key === "Tab") { button.focus(); return toggle(false); }   // on from the name, as if the menu had not been there
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (!d) return; e.preventDefault();
    const bs = [...box.querySelectorAll("button")]; bs[(bs.indexOf(document.activeElement) + d + bs.length) % bs.length]?.focus();
  });
  return { paint, end: () => document.removeEventListener("pointerdown", away, true), close: () => { if (!open) return false; toggle(false); button.focus({ preventScroll: true }); return true; } };
}

/** The project's designs down the side of an open one. */
export function designRail(el, info, place) {
  const all = h("button", { type: "button", class: "dgn-mrow", title: "All designs" }, icon("grid"), h("span", null, info.title || info.project)); all.addEventListener("click", () => openProject(info.project, info.title));
  const sig = JSON.stringify([info.designs, place]) + standing(info.designs); if (el._sig === sig) return ages(el); el._sig = sig;
  const on = d => d === info.open || same(d, place), top = el.querySelector(".dgn-rlist")?.scrollTop || 0;
  const list = h("div", { class: "dgn-rlist" }, firsts(info.designs, 80, d => [...withGuide(d, on(d)).map(x => row(x, info.project, x === d && on(d), "dgn-rrow")), ...ahead(d, info.project, place), on(d) && sibs(d, info.project, place)].filter(Boolean), info.designs.findIndex(on)));
  keep(el, () => el.replaceChildren(all, list)); list.scrollTop = top; if (!top) list.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
}

/** What a design is made of and where it is: the facts, its other files, and the links to have it elsewhere. Drawn again over itself when any of it changes.
 *  sent: for a post's file, the design it is a version of (sent.js); the other files and copies are that design's, so they aren't listed here. */
export async function detailsOf(el, { it, place, now, info, sent = null, close, rev, revName }) {
  const x = h("button", { type: "button", class: "cad-ib", title: "Close", "aria-label": "Close" }, icon("close")); x.addEventListener("click", close);
  const head = h("div", { class: "dgn-rh" }, h("b", null, "Details"), x), s = now(), v = sent;
  const saved = v ? savedOf(v) : s && (s.draft ? s.t : s.saved);
  const save = API + "file?" + new URLSearchParams({ path: place.path, ...(place.ref ? { ref: place.ref } : {}), ...(rev ? { rev } : {}), save: 1 }), sentAt = "/" + place.path.split("/").map(encodeURIComponent).join("/");
  const dl = (k, v) => v ? [h("dt", null, k), h("dd", null, v)] : [];
  const copy = h("button", { type: "button", class: "btn", "data-size": "s" }, "Copy path"); copy.addEventListener("click", () => { copyText(place.path); copy.textContent = tr("Copied"); setTimeout(() => copy.textContent = tr("Copy path"), 1500); });
  const get = h("a", { class: "btn", "data-size": "s", href: it.kb ? save : sentAt, download: base(place.path) }, tr("Download") + (rev ? " " + revName : ""));
  // KiCad's files, tables and simulator output are text; the file on disk is what opens, so not for a merged or an older one
  const text = !place.ref && !rev && /\.(kicad_pcb|kicad_sch|csv|tsv|vcd|cir|sp|spice|net|log|s\d+p|gbr|g[tb][losp]|gko|gm1|drl|xln)$/i.test(place.path) && h("button", { type: "button", class: "btn", "data-size": "s" }, "Open as text");
  if (text) text.addEventListener("click", () => import("../ui/preview.js").then(m => m.asText(it)));
  // A phone's sheet covers the menu that holds Send feedback, so it is here too
  const tell = matchMedia("(max-width:700px)").matches && canFeedback() ? h("button", { type: "button", class: "btn dgn-tell", "data-size": "s" }, "Send feedback") : null;
  if (tell) tell.addEventListener("click", () => { close(); openFeedback(); });
  const draw = r => {
    const d = r && r.open, at = d && d.base || "", files = (name, xs, bare) => xs && xs.length ? [h("h3", null, name), h("div", { class: "dgn-fl" }, firsts(xs, 40, f => { const b = h("button", { type: "button", class: "dgn-mrow", title: f, "data-k": at + f }, kindIcon(f), h("span", null, base(f)), bare ? null : word(f));
      b.addEventListener("click", () => import("../ui/preview.js").then(m => m.openPreview([{ kb: at + f, ref: d.ref || "", name: base(f) }], 0))); return b; }))] : [];
    const more = d && d.more || {}, others = d ? (d.files || []).filter(f => at + f !== place.path) : [];
    const copies = d && d.copies || [];
    const top = el.querySelector(".dgn-scr")?.scrollTop || 0;
    keep(el, () => el.replaceChildren(head, h("div", { class: "dgn-scr" }, h("dl", { class: "dgn-kv" }, dl("Project", v ? v.title : r && (r.title || r.project)), dl("Design", v && v.design), dl("Revision", v ? versionOf(v) : rev ? revName : s && (s.draft ? tr("in progress") : s.n ? tr(`revision ${s.n}`) : "")), dl("Saved", saved ? [when(saved), v ? "" : by(s)] : ""),
      dl("Sent", !it.kb && it.t ? [when(it.t / 1000), it.from ? " " + tr("by") + " " + (it.from === "person" ? tr("you") : it.from) : ""] : ""),
      dl("Merged", place.ref ? tr("into main") : same(d, place) && !d.merged && r.merged ? tr("not yet") : ""), dl("Path", h("code", null, place.path))), h("div", { class: "dgn-acts" }, copy, get, text || null, tell),
      ...files(tr("Files"), others), ...files(tr("Drawings"), more.drawings), ...files(tr("Pictures"), more.pictures, true), ...files(tr("Results"), more.results),
      ...(copies.length ? [h("h3", null, "Other copies"), h("div", { class: "dgn-fl" }, copies.map(c => { const b = h("button", { type: "button", class: "dgn-mrow", title: c.title || "" }, icon("copy"), h("span", null, c.merged ? tr("Merged into main") : c.copy || c.path.split("/")[1], h("span", { class: "meta" }, ", ", c.dir ? c.dir + "/, " : "", when(c.t)))); b.addEventListener("click", () => openDesign({ ...c, name: d.name }, r.project, { pin: true })); return b; }))] : []))));
    if (top) el.querySelector(".dgn-scr").scrollTop = top;
  };
  const my = el._turn = (el._turn || 0) + 1, id = place.ref + ":" + place.path; if (!it.kb || el._for !== id) draw(null); el._for = id;
  if (it.kb) { const r = await info(); if (my === el._turn) draw(r); }
}

// ---- pages
// A list counts as drawn (sig) once it is: a drawing that failed says so and is tried again, where it used to stay on "Looking for designs…" for good.
function page(it, signal, load, draw, ms) {
  const inn = h("div", { class: "dgn-pin" }, h("p", { class: "meta cad-load" }, "Looking for designs…")), root = h("div", { class: "cad dgn dgn-page" }, inn), head = h("div", { class: "cad-top dgn-head" });
  root._head = head; root.prepend(head); let sig = "", seen = false, timer = 0;
  const go = async () => {
    if (signal?.aborted) return; if (root.isConnected) seen = true; else if (seen) return;
    if (!document.hidden) try { const r = await load(), k = JSON.stringify({ ...r, at: 0 }) + standing(r.designs); if (k !== sig) { const top = root.scrollTop; keep(root, () => draw(inn, head, r)); sig = k; root.scrollTop = top; } else ages(inn); }
      catch (e) { if (e.name === "AbortError") return; if (!sig) inn.replaceChildren(h("p", { class: "meta cad-load" }, e.status === 403 ? tr("This sign-in can't read project files.") : String(e.message || e))); }
    if (!signal?.aborted) timer = setTimeout(go, ms);
  };
  signal?.addEventListener("abort", () => clearTimeout(timer), { once: true }); go(); return root;
}
const crumb = (text, fn) => { const b = h("button", { type: "button", class: "dgn-crumb" }, text); b.addEventListener("click", fn); return b; };
const card = (d, project) => { const st = stand(d), b = h("button", { type: "button", class: "dgn-card", "data-k": keyOf(d), title: d.title || d.name }, pic(d.look || d, "dgn-big"), h("span", { class: "dgn-db" }, called(d), what(d), partOf(d) || (d.title && !st ? h("span", { class: "dgn-dt" }, d.title) : null), st, meta(d))); b.addEventListener("click", () => openDesign(d, project)); return d.next ? h("div", { class: "dgn-with" }, b, ahead(d, project)) : b; };

const PAPERS = [["doc", "Documents"], ["datasheet", "Datasheets"], ["deck", "Simulation inputs"]];
/** A project can have a hundred simulation inputs, so each folder of them is folded; a search opens those it finds. open: the folders that were opened. */
function decks(ds, open, find) {
  const by = new Map(); for (const d of ds) { const at = d.main.split("/").slice(0, -1).join("/"); by.set(at, [...(by.get(at) || []), d]); }
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([at, xs]) => {
    const n = xs.filter(d => d.result).length, e = h("details", { open: find || open.has(at) || null }, h("summary", { "data-k": "decks " + at }, h("span", null, at || "/"), h("span", { class: "meta" }, xs.length + (n ? ", " + tr(n === 1 ? "1 with a result" : `${n} with results`) : ""))), h("div", { class: "dgn-fl" }, xs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map(paper)));
    e.addEventListener("toggle", () => { if (!find) open[e.open ? "add" : "delete"](at); }); return e;
  });
}
/** One report or paper: its name, what it is, the folder it is in (many are called REPORT.md) and its age. A Word file that is merged and in no copy here can't be opened, and says so. */
function paper(d) {
  const b = h("button", { type: "button", class: "dgn-mrow", "data-k": "doc " + d.main, title: d.main, disabled: !d.path || null }, kindIcon(d.main), h("span", null, d.name), d.kind === "deck" ? null : word(d.main), h("span", { class: "meta dgn-dir" }, d.path ? d.kind === "deck" ? d.result ? tr("with its result") : "" : d.main.split("/").slice(0, -1).join("/") : tr("merged, and in no copy on this machine")), when(d.t));
  if (d.path) b.addEventListener("click", () => import("../ui/preview.js").then(m => m.openPreview([{ kb: d.path, ref: d.ref || "", name: d.name }], 0))); return b;
}

/** Everything being designed in one project, or, with no project, the projects themselves. */
export function projectView(it, { signal } = {}) {
  let kind = "", find = "", last = null;
  if (!it.project) return page(it, signal, () => getJ(API + "projects", signal), (inn, head, r) => {
    head.replaceChildren(h("div", { class: "dgn-ttl" }, h("b", { class: "dgn-nm" }, "Projects")));
    inn.replaceChildren(r.projects.length ? h("div", { class: "dgn-grid" }, r.projects.map(p => {
      const n = Object.entries(p.n).map(([k, c]) => `${c} ${tr(KIND[k][c === 1 ? 1 : 0].toLowerCase())}`).join(", ");
      const b = h("button", { type: "button", class: "dgn-card", "data-k": p.project }, pic(p.newest, "dgn-big"), h("span", { class: "dgn-db" }, h("b", null, p.title), h("span", { class: "dgn-dt" }, n), h("span", { class: "meta" }, p.newest.name + ", ", when(p.t)))); b.addEventListener("click", () => openProject(p.project, p.title)); return b;
    })) : h("p", { class: "meta cad-load" }, "No project has a design in it yet."));
  }, 20000);
  // The row on top (the kinds, the search) stays while the designs under it are drawn again, so what is being typed or pressed isn't taken away.
  const inp = h("input", { type: "search", class: "dgn-find", placeholder: "Find a design", "aria-label": "Find a design" }), row1 = h("div", { class: "dgn-ptop" }); let has = null, named = "";
  inp.addEventListener("input", () => { find = inp.value.trim().toLowerCase(); draw(...last); });
  // Its reports and papers, in a box that stays too, so a list that was opened to its end isn't folded again. They are asked for apart: the first read of a big repo takes seconds, and the designs don't wait for it.
  const box = h("div", { class: "dgn-docs" }); const open = new Set(); let papers = [], said = "", shown = "", asked = 0;
  const hits = () => papers.filter(d => !find || d.main.toLowerCase().includes(find));
  const sheets = () => {
    const xs = kind && kind !== "doc" ? [] : hits(), k = JSON.stringify([xs, said]); if (k === shown) return ages(box); shown = k;
    keep(box, () => box.replaceChildren(...PAPERS.map(([k, name]) => [name, xs.filter(d => d.kind === k), k]).filter(([, ds]) => ds.length).map(([name, ds, k]) => h("section", null, h("h3", null, name, h("span", { class: "meta" }, " " + ds.length)), h("div", { class: "dgn-fl" }, k === "deck" ? decks(ds, open, find) : firsts(ds, 12, paper)))), said ? h("p", { class: "meta cad-load" }, said) : ""));
  };
  const askPapers = async () => {
    if (Date.now() - asked < 30000) return; asked = Date.now();
    try { const r = await getJ(API + "designs?" + new URLSearchParams({ project: it.project, docs: 1 }), signal); papers = r.docs || []; said = ""; }
    catch (e) { if (e.name === "AbortError") return; if (!papers.length) said = tr("The documents can't be read now:") + " " + tr(String(e.message || e)); }
    if (last) keep(last[0], () => draw(...last));
  };
  const draw = (inn, head, r) => {
    last = [inn, head, r]; if (named !== (named = r.title || r.project)) head.replaceChildren(h("div", { class: "dgn-ttl" }, crumb(tr("Projects"), () => openProject("")), icon("chevron-right"), h("b", { class: "dgn-nm" }, r.title || r.project)));
    const all = r.designs.flatMap(d => withGuide(d)), kinds = Object.keys(KIND).filter(k => all.some(d => d.kind === k)), tabs = [...kinds, ...(papers.length ? ["doc"] : [])], search = all.length > 8 || papers.length > 8 || !!find, now = tabs.join() + search; if (!tabs.includes(kind)) kind = "";
    inp.placeholder = tr(papers.length ? "Find a design or a document" : "Find a design"); inp.setAttribute("aria-label", inp.placeholder);
    if (now !== has) {
      const typing = document.activeElement === inp; has = now;
      row1.replaceChildren(...[tabs.length > 1 ? h("div", { class: "cad-tabs", role: "group", "aria-label": "Kind" }, [["", "All"], ...tabs.map(k => [k, k === "doc" ? "Documents" : KIND[k][0]])].map(([k, t]) => { const b = h("button", { type: "button", class: "cad-tab", "data-k": "kind " + k }, t); b.addEventListener("click", () => { kind = k; draw(...last); }); return b; })) : null, search ? inp : null].filter(Boolean));
      if (typing) inp.focus({ preventScroll: true });
    }
    for (const b of row1.querySelectorAll(".cad-tab")) for (const a of ["aria-selected", "aria-pressed"]) b.setAttribute(a, String(b.dataset.k === "kind " + kind));
    const show = all.filter(d => (!kind || d.kind === kind) && (!find || (d.name + " " + d.title + " " + d.home + " " + whatSaid(d) + (FINDS[d.kind] || "")).toLowerCase().includes(find)));
    const secs = kinds.filter(k => show.some(d => d.kind === k)).map(k => { const ds = show.filter(d => d.kind === k); return h("section", null, h("h3", null, KIND[k][0], h("span", { class: "meta" }, " " + ds.length)), h("div", { class: "dgn-grid" }, ds.map(d => card(d, r.project)))); });
    for (const e of [...inn.childNodes]) if (e !== row1 && e !== box) e.remove(); if (row1.parentNode !== inn) inn.append(row1, box);
    sheets(); const none = !secs.length && kind !== "doc" && !(find && hits().length) || kind === "doc" && !hits().length;
    box.before(...secs, ...(none ? [h("p", { class: "meta cad-load" }, r.designs.length || find ? tr("Nothing by that name.") : tr("No designs in this project yet."))] : []));
    if ((r.left || []).length) inn.append(h("p", { class: "meta cad-load" }, tr("These copies can't be read now, so a newer version may be missing:") + " " + r.left.join(", ")));
  };
  return page(it, signal, () => { askPapers(); return getJ(API + "designs?" + new URLSearchParams({ project: it.project }), signal); }, draw, 10000);
}
/** A chat's designs, for its panel: [{ project, title, n, designs }]. paths: the project files its posts link to. */
const chatDesigns = (thread, paths) => getJ(API + "designs?" + new URLSearchParams({ thread, ...(paths.length ? { paths: paths.slice(0, 12).join("\n") } : {}) })).then(r => r.projects || []);
const lately = new Map();   // a chat's rows as last seen, drawn at once when its panel comes back
/** Fills box, a section of the chat's panel, with the newest designs of the chat's projects, and keeps it so while it is on the page. */
export function chatSection(box, thread, paths) {
  let sig = "", seen = false;
  const put = ps => { const k = JSON.stringify(ps) + standing(ps.flatMap(p => p.designs)); if (k === sig) return ages(box); sig = k; keep(box, () => box.replaceChildren(...rowsOf(ps))); box.hidden = !ps.length; };
  const go = async () => {
    if (box.isConnected) seen = true; else if (seen) return;
    if (!document.hidden) try { const ps = await chatDesigns(thread, paths()); lately.set(thread, ps); put(ps); } catch { /* tried again below */ }
    setTimeout(go, box.hidden ? 60000 : 12000);
  };
  if (lately.has(thread)) put(lately.get(thread)); go();
}
function rowsOf(ps) {
  return ps.map(p => { const all = h("button", { type: "button", class: "dgn-crumb" }, tr("All") + " " + p.n); all.addEventListener("click", () => openProject(p.project, p.title));
    return h("div", { class: "dgn-csec" }, h("div", { class: "dgn-rh" }, h("b", null, ps.length > 1 ? p.title : tr("Designs")), p.n > 1 ? all : null), p.designs.slice(0, ps.length > 1 ? 3 : 4).flatMap(d => [...withGuide(d).map(x => row(x, p.project, false)), ...ahead(d, p.project)])); });
}
