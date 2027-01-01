// The frame every engineering view sits in: boards, CAD models, chips and simulations. It draws the head (name, revision, tabs), the dock
// of tools, the zoom buttons, the drawer and the short notices, keeps the tabs, and brings each save in as it is made. It knows nothing
// about any kind of file. A domain says which tabs there are and how one is made (cad.js for KiCad, model3d.js, chipview.js, plotview.js).
//
// A domain is a function (F) → { first, tabs(), panes, wait, every, by, compare, doc(), moved(place), changed }:
//   first     the tab to start on; tabs() → [[key, label]], those the design has as far as is known
//   panes     key → async (was) => { node, ver, tools, zoom, key, shown, notes, set, load }. set(data) puts another version in place, without
//             one the tab is made again (was: the tab as it stands); ver is the version it was made from (F.ver())
//             moved(): the drawer opened or closed over the drawing, or the tools at its foot moved (F.covered(), F.low()); room(name): opens
//             a room of its own again, after it was made again under it; V: what draws it, whose destroy() is called once it is no longer shown
//   wait      key → what to say while it is made; every: key → how rarely a design saved over and over redraws it (ms); by: what opens it
//   compare   { tabs, make(onClose) } when two revisions can be shown as one drawing (compare.js)
//   doc()     what its comments are kept under; moved(place): the frame went over to another copy; changed: kind of file → its tabs
import { h, tr } from "../core/dom.js";
import { S, answered200 } from "../core/store.js";
import { icon } from "../ui/icons.js";
import { revBar } from "./revisions.js";
import { sentBar } from "./sent.js";
import { designMenu, designRail, detailsOf, infoOf, nameOf } from "./project.js";

export { CAD_API as API } from "../ui/kbapi.js";
import { CAD_API as API } from "../ui/kbapi.js";
const said = async r => { if (r.ok) return answered200(r); let m = ""; try { m = (await r.json()).error || ""; } catch {} const e = new Error(m || "the server said " + r.status); e.status = r.status; throw e; };
export const getJ = (u, signal) => fetch(u, { cache: "no-store", signal }).then(said);
export const pathOf = it => it.kb || `files/${it.id}/${it.name}`;
export const chatOf = it => it.thread || (m => m && decodeURIComponent(m[1]))(/^#comms\/([^~/?][^/?]*)/.exec(location.hash));   // #comms/~new is the New chat page, no chat yet
// The board shown last stays after its view is closed, since a big one is megabytes to send and read: opened again, the page says which one it has (have)
// and the server answers with the few lines that can differ (cad.py pcb_same). One board, for ten minutes; nothing writes into it.
let kept = null, keptT = 0;
const keepBoard = (at, data) => { kept = { at, data }; clearTimeout(keptT); keptT = setTimeout(() => { kept = null; }, 600000); };
async function getBoard(u, at, signal) {
  const was = kept && kept.at === at ? kept.data : null, r = await getJ(u + (was ? `&have=${was.sha}.${was.iv}` : ""), signal), { same, ...now } = r, data = same ? { ...was, ...now } : r;
  if (data.sha && !data.older) keepBoard(at, data); return data;
}
const POLL = 3000;            // how often an open design asks whether it was saved
const OWN = 30 * 60;          // a copy saved this lately (s) is somebody's work in hand: its newer twin is offered, not switched to
const PHONE = "(max-width:700px)";
const SHARED = ["history", "details"];   // the drawer's rooms that are the frame's own

/** The view of one design: a node that fills the panel and loads itself. node._head is its head, which the panel puts in its own place.
 *  A project's design stays live: each save is drawn out of sight and put in place of the old one, with the view, the layers and the
 *  selection as they were. An older revision stays put. it: { kb, name, ref, pin, thread, at, since, past }; pin: this very copy was asked for; and once, as
 *  it opens: at the revision to show first, since the one to compare the newest with, past: with its history beside it.
 *  A file sent in a post (id for kb) never changes. What goes on is the design it is a version of: which revision this is, and the way to the newest. */
export function designView(it, { signal, domain }) {
  const place = { path: pathOf(it), ref: it.ref || "" }, live0 = !!it.kb && !place.path.startsWith("files/"), once = { at: it.at, since: it.since, past: it.past };   // live0: false for a file sent in a post
  it.at = it.since = it.past = null;
  // A guest on a live chat link (guest.js) looks at the drawing and nothing round it: no revisions, details, comments, other designs or news of a save.
  const guest = !!(S.app && S.app.guest);
  const root = h("div", { class: "cad dgn" });
  const tabs = h("div", { class: "cad-tabs", role: "tablist", "aria-label": "Views" }), tools = h("div", { class: "cad-tools dgn-dock", role: "toolbar", "aria-label": "Tools" });
  const zoom = h("div", { class: "dgn-zoom", hidden: true }), toasts = h("div", { class: "dgn-toasts", role: "status" });
  const body = h("div", { class: "cad-body" }), foot = h("div", { class: "dgn-foot" }), rail = h("nav", { class: "dgn-rail", "aria-label": "Designs in this project", hidden: true });
  const st = { panes: {}, tab: null, rev: null, thread: () => chatOf(it), name: it.name, ref: place.ref,
    revName: () => { const e = st.rev && bar && bar.entry(st.rev); return st.rev ? tr(e && e.n ? `revision ${e.n}` : "an older revision") + ` (${st.rev})` : ""; } };   // rev: the older revision shown, null while the newest is followed
  /** Puts words about what is picked above the message box of the chat beside it: a function, or null without a chat. A view that fills the window goes back to the side, and on a phone it closes: the box would stay hidden behind it. */
  st.ask = () => { const th = chatOf(it); return th ? async (text, where = "3D view") => { const said = text + (st.rev ? ", " + st.revName() : ""), [{ quoteRef }, { leaveSheet }] = await Promise.all([import("../ui/composer.js"), import("../ui/preview.js")]); setStudio(false); fill(false); leaveSheet(); quoteRef(th, { who: it.name, where, text: said }); } : null; };
  const revAt = new Map();   // each save heard of, by its sig → the revision it is, "" for one in no revision yet
  /** The revision on the screen, which a save heard of a moment ago isn't yet: what a comment is about. "" for a draft: the server names it. */
  st.at = () => { const p = st.panes[st.tab], v = p && p.ver || ver(); return v.startsWith("r:") ? v.slice(2) : revAt.get(v.slice(2)) || ""; };
  const began = Date.now(); let now = null, follow = "", first = true, info = null, dead = false;   // now: the design as last heard of (designs.py state), follow: the save being shown, info: its project, dead: the panel went on to something else
  const q = (more = {}) => { const p = new URLSearchParams({ path: place.path, ...more }); if (place.ref) p.set("ref", place.ref); return p; };

  // ---- the drawer: one room at a time (history, details, a pane's comments or layers)
  let room = null, latest = false;   // latest: the history or the details came up, and nothing was pressed outside them since. Escape then closes them before it lets go of what is selected
  root.addEventListener("pointerdown", e => { if (!e.target.closest(".dgn-room")) latest = false; }, true);
  const rooms = {
    open(name, hide) { if (room && room.name !== name) { const r = room; room = null; r.hide(); } room = { name, hide }; latest = SHARED.includes(name); root.dataset.room = name; roomy(); },
    close(name) { if (room && room.name === name) { room = null; root.removeAttribute("data-room"); roomy(); } },
    shut() { if (!room) return false; const r = room; room = null; root.removeAttribute("data-room"); r.hide(); roomy(); return true; },
  };
  st.room = rooms;

  const bar = live0 && !guest ? revBar({ key: () => (place.ref ? place.ref + ":" : "") + place.path, state: () => now, load: () => getJ(API + "history?" + q(), signal), pick: rev => goRev(rev),
    compare: (a, b) => compare(a, b), can: () => !!D.compare, room: rooms, changed: kinds => { dots = new Set(kinds.flatMap(k => (D.changed || {})[k] || [])); dots.delete(st.tab); drawTabs(); }, design: c => move(c) }) : null;
  const mail = live0 || guest ? null : sentBar({ open: how => toDesign(how), can: () => !!D.compare }), strip = bar || mail;
  function goRev(rev) { if (!free()) return; st.rev = rev && rev !== "draft" ? rev : null; if (!st.rev && now && now.settled) follow = now.sig; redet(); if (st.cmp) return cmp.close(); say(); bring(st.tab); }
  if (bar) { st.goRev = goRev; st.goCompare = (a, b) => compare(a, b); }

  // ---- the head: the design's name (a menu of the project's others), its revision, the tabs
  const nm = h("span", { class: "dgn-nm" }, it.title || it.name);
  const name = h("button", { type: "button", class: "dgn-name", "aria-haspopup": "true", "aria-expanded": "false", title: "Other designs" }, nm, icon("chevron-down"));
  const about = h("button", { type: "button", class: "cad-ib dgn-about", title: "Details", "aria-label": "Details", "aria-expanded": "false" }, icon("info"));
  const steps = h("button", { type: "button", class: "btn dgn-steps", "data-size": "s", "data-kind": "primary", hidden: true }, tr("Assembly guide"));   // shown when NAME.guide.json is beside NAME.glb (designs.py state)
  steps.addEventListener("click", () => { const g = now && now.guide; if (g) import("../ui/preview.js").then(m => m.openBeside({ kb: g, name: g.split("/").pop(), thread: st.thread() })); });
  const studioB = h("button", { type: "button", class: "btn dgn-studio", "data-size": "s", "aria-pressed": "false", hidden: true, title: "Fill the window, with the parts and the tools open", "aria-label": tr("Studio") }, icon("expand"), h("span", {}, tr("Studio")));
  studioB.addEventListener("click", () => setStudio(!studio));
  const head = h("div", { class: "cad-top dgn-head" }, h("div", { class: "dgn-ttl" }, guest ? nm : name, strip && strip.row), tabs, steps, guest ? null : about, studioB);
  const menu = guest ? { paint() {}, close: () => false, end() {} } : designMenu({ button: name, info: () => info, asked: () => !!asked, place, load: () => getInfo() });
  const det = h("div", { class: "dgn-room dgn-info", hidden: true, role: "group", "aria-label": "Details" });
  const showDet = on => { const had = det.contains(document.activeElement); det.hidden = !on; about.setAttribute("aria-expanded", String(on)); if (on) { rooms.open("details", () => showDet(false)); redet(); } else { rooms.close("details"); if (had) about.focus({ preventScroll: true }); } };
  const redet = () => { if (!det.hidden) detailsOf(det, { it, place, now: () => now, info: () => getInfo(), sent, close: () => showDet(false), rev: st.rev, revName: st.revName() }); };   // again when what it tells of has changed
  about.addEventListener("click", () => showDet(det.hidden));
  body.append(...(strip ? [strip.bar] : []), ...(bar ? [bar.pop] : []), det, zoom, tools, toasts);
  root.append(head, h("div", { class: "dgn-row" }, rail, body), foot);
  root._head = head;

  // On a phone the tabs and the tools share the foot, where a thumb is.
  const each = new ResizeObserver(() => tight());   // a button that comes, goes or changes its words
  const mq = matchMedia(PHONE), put = () => { if (mq.matches) foot.append(tabs, tools); else { head.insertBefore(tabs, steps); body.insertBefore(tools, toasts); } };
  mq.addEventListener("change", put, { signal }); put();

  // Studio: the panel fills the window and the 3D view has its parts and tools open on both sides (model3d.js). Escape, the button and the panel's own "Back to the side" end it.
  let studio = false;
  const filled = () => document.body.hasAttribute("data-pv-full");
  function fill(on) { if (on === filled()) return; const b = root.closest("aside.pv")?.querySelector(".pv-full"); if (b) b.click(); else if (!on) document.body.removeAttribute("data-pv-full"); }
  function setStudio(on) {
    if (on === studio) return; studio = on; root.toggleAttribute("data-studio", on);
    studioB.setAttribute("aria-pressed", String(on)); { const t = tr(on ? "Close Studio" : "Studio"); studioB.lastChild.textContent = t; studioB.setAttribute("aria-label", t); } studioB.title = on ? "" : tr("Fill the window, with the parts and the tools open");
    fill(on); railNow(); for (const p of Object.values(st.panes)) p.V?.studio?.(on);
  }
  const beside = new MutationObserver(() => { if (studio && !filled() && root.closest("aside.pv")) setStudio(false); }); beside.observe(document.body, { attributes: true, attributeFilter: ["data-pv-full"] });

  let dots = new Set();
  function drawTabs() {
    if (first) return;   // which tabs there are is known once the first one is in
    const on = st.cmp ? st.cmp.tab : st.tab, had = tabs.contains(document.activeElement) && document.activeElement.dataset.k;
    const list = D.tabs().filter(([k]) => !st.cmp || D.compare.tabs.includes(k));
    tabs.hidden = list.length < 2; studioB.hidden = !!st.cmp || !D.tabs().some(([k]) => k === "3d");
    tabs.replaceChildren(...list.map(([k, label]) => {
      const b = h("button", { type: "button", role: "tab", class: "cad-tab", "aria-selected": String(on === k), tabindex: on === k ? "0" : "-1", "data-k": k }, h("span", null, label),
        dots.has(k) ? h("i", { class: "dgn-dot", title: "Changed since you last looked" }) : null);
      b.addEventListener("click", () => st.cmp ? compare(st.cmp.a, st.cmp.b, k) : show(k)); return b;
    }));
    if (had) tabs.querySelector(`[data-k="${had}"]`)?.focus({ preventScroll: true });
    tabs.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); rows(); more();
  }
  // A row that goes on past its edge fades out there.
  const more = () => { for (const e of [tabs, tools]) { e.toggleAttribute("data-more", e.scrollLeft + e.clientWidth < e.scrollWidth - 4); e.toggleAttribute("data-less", e.scrollLeft > 4); } };
  // Where the tabs don't all fit beside the name, they take a row of their own under it: scrolled away, nobody finds the schematic.
  const rows = () => { if (mq.matches || tabs.hidden || !head.clientWidth) return head.removeAttribute("data-rows"); head.removeAttribute("data-rows"); head.toggleAttribute("data-rows", tabs.scrollWidth > tabs.clientWidth + 4); };
  for (const e of [tabs, tools]) e.addEventListener("scroll", more, { passive: true });
  tabs.addEventListener("keydown", e => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!d) return;
    const bs = [...tabs.children], b = bs[(bs.indexOf(document.activeElement) + d + bs.length) % bs.length]; e.preventDefault(); e.stopPropagation(); if (b) { b.focus(); b.click(); }
  });

  // ---- which version is wanted, and the files' answers for it
  const ver = () => st.rev ? "r:" + st.rev : "s:" + follow;   // the version the open tab should show
  const live = () => !st.rev || !!st.cmp && !st.cmp.b;        // the newest is on the screen, alone or as one side of two
  const got = new Map();   // the last few answers, so stepping back and forth is quick
  /** One version's data from a route: { data, ver }. args: the route's own; an answer that carries the design's state is taken as heard.
   *  last: the drawing from before the last save will do while the newest is made (cad.py pcb_last). Its ver is "s:older", and the newest is asked for at once. */
  function load(kind, args = {}, rev = st.rev, last = false) {
    const v = rev ? "r:" + rev : "s:" + follow, id = kind + JSON.stringify(args) + " ", key = id + v + (last ? " last" : ""), was = got.get(key), at = place.path + place.ref;
    if (was) { got.delete(key); got.set(key, was); return was; }
    const u = API + kind + "?" + q(rev ? { ...args, rev } : args), p = (kind === "pcb" ? getBoard(last && !rev ? u + "&last=1" : u, u, signal) : getJ(u, signal)).then(data => {
      if (rev || !data.design || at !== place.path + place.ref) return { data, ver: v };
      hear(data.design); if (live()) follow = now.sig;
      if (data.older) { got.delete(key); load(kind, args, rev).catch(() => {}); return { data, ver: "s:older" }; }
      const r = { data, ver: "s:" + now.sig }; got.delete(key); got.set(id + r.ver, Promise.resolve(r)); say(); return r;
    }).catch(e => { got.delete(key); throw e; });
    got.set(key, p); while (got.size > 6) got.delete(got.keys().next().value);
    return p;
  }
  /** Makes a tab again from the same version, as when another part of the file is wanted. False when it wasn't: a comment being written stands in the way, or it can't be read. */
  const redo = async k => { const p = st.panes[k]; if (!p || !free(k)) return false; await p.job; p.ver = p.bad = ""; await bring(k); return !!p.ver; };
  // A tab made again takes a comment being written in it away with it, so the words come first.
  const wrote = p => !p.set && [...p.el.querySelectorAll("form textarea")].some(t => t.value.trim());
  /** True when nothing is lost by going to another version; else it says what is in the way, unless quiet. */
  function free(only = "", quiet = false) {
    const k = Object.keys(st.panes).find(k => (!only || k === only) && wrote(st.panes[k])); if (!k || quiet) return !k;
    toast(tr("Send or cancel your comment first"), "", k !== st.tab || st.cmp ? [tr("Show it"), () => show(k)] : null, { key: "write" }); return false;
  }
  const F = { it, st, root, signal, place, load, ver, live, redo, go: k => show(k), q, toast, rooms, free, follow: () => follow, low: () => root.hasAttribute("data-tight") ? 52 : 0, covered };
  const D = domain(F);

  // Brings a tab to the version wanted: made the first time, changed in place after that. One at a time per tab, and round again when the
  // version moved on meanwhile. A save that can't be opened leaves the last good drawing up; an older revision that can't says so over the tab.
  function bring(k) {
    const p = st.panes[k]; if (!p) return Promise.resolve();
    return p.job ||= (async () => {
      for (let n = 0; n < 20; n++) {
        const v = ver(); if (p.ver === v) { cover(p, ""); p.bad = ""; break; } if (p.bad === v || p.node && wrote(p)) break;
        if (p.node && st.rev !== p.rev) p.el.setAttribute("data-wait", ""); if (n) say();
        try {
          const rev = st.rev;
          if (p.node && p.set) { const r = await p.load(); await p.set(r.data); p.ver = r.ver; }
          else {
            const top = p.node ? p.node.scrollTop : 0, again = !!p.node, made = await D.panes[k](p.node ? p : null), old = p.V, f = document.activeElement, at = again && root.contains(f) && f.getAttribute("aria-label"), own = again && st.tab === k && room && !SHARED.includes(room.name) ? room.name : "";
            if (dead) return drop(made.V);
            Object.assign(p, { tools: null, zoom: null, moved: null, set: null, key: null, shown: null, notes: null, room: null, V: null, part: false }, made); if (p.node.parentNode !== p.el) p.el.replaceChildren(p.node); p.node.scrollTop = top; p.V?.studio?.(studio);
            if (st.tab === k) { dress(p); if (own) { rooms.shut(); p.room && p.room(own); } p.shown && p.shown(); }
            if (at && !root.contains(f)) [...root.querySelectorAll("[aria-label]")].find(e => e.getAttribute("aria-label") === at)?.focus({ preventScroll: true });   // the hands stay where they were
            if (old !== p.V) drop(old);
          }
          p.rev = rev; p.done = Date.now(); p.fails = 0;
          if (first && p.ver === "s:older") { first = false; opened(); drawTabs(); }   // it can be used while the newest is drawn
        } catch (e) {
          if (e.name === "AbortError" || dead) return;
          got.clear();   // asked for afresh the next time: what an answer leads to may be gone from the server
          p.bad = v; p.badAt = Date.now(); p.fails = (p.fails || 0) + 1; p.why = e.status === 403 ? tr("This sign-in can't read project files.") : String(e.message || e);
          if (ver() === v && (!p.node || st.rev)) cover(p, st.rev || !D.by || e.status === 403 ? p.why : tr(`${D.by} couldn't open it:`) + " " + p.why);
        }
        p.el.removeAttribute("data-wait");
      }
    })().finally(() => { p.job = null; p.el.removeAttribute("data-wait"); if (dead) return; if (first) { first = false; opened(); } drawTabs(); say(); });
  }
  const drop = V => { try { V?.destroy?.(); } catch {} };   // the browser allows a page only so many drawings at once, so one that isn't shown any more is given back
  function cover(p, text) {
    if (p.over) p.over.remove(); p.over = null; if (!text) return;
    p.over = h("p", { class: "cad-load cad-over meta" }, text); p.node ? p.el.append(p.over) : p.el.replaceChildren(p.over);
  }
  // The open tab's own tools in the dock, and its zoom at the corner.
  function dress(p) {
    tools.replaceChildren(...(p && p.tools || []).filter(Boolean)); fits(); each.disconnect(); for (const e of tools.children) each.observe(e); const z = p && p.zoom; zoom.hidden = !z; if (!z) return zoom.replaceChildren();
    const b = (label, body, on, cls) => { const e = h("button", { type: "button", class: cls, title: label, "aria-label": label }, body); e.addEventListener("click", on); return e; };
    zoom.replaceChildren(...[z.out && b("Zoom out (-)", icon("minus"), z.out, "cad-ib"), z.fit && b("Fit (F)", tr("Fit"), z.fit, "m3d-b dgn-fit"), z.in && b("Zoom in (+)", icon("plus"), z.in, "cad-ib")].filter(Boolean));
  }
  async function show(k) {
    if (st.cmp) cmp.close(k);
    st.tab = k; root.dataset.tab = k; dots.delete(k); drawTabs(); dress(null); if (room && !SHARED.includes(room.name)) rooms.shut();
    for (const [n, p] of Object.entries(st.panes)) p.el.hidden = n !== k;
    let p = st.panes[k];
    if (!p) { const el = h("div", { class: "cad-pane", "data-k": k }, h("p", { class: "cad-load meta" }, first ? tr("Opening") + " " + it.name + "…" : D.wait[k] || "Opening…")); body.prepend(el); p = st.panes[k] = { el }; }
    else if (p.node) { dress(p); p.shown && p.shown(); }
    const job = bring(k); say();
    if (!p.node) await job;   // a tab that is up already can be used while a newer version loads
  }

  // ---- two revisions as one drawing (compare.js), over the tabs while it is open. a: the older one, b: the newer, null for the newest,
  // which is then followed as it is saved.
  let cmp = null, from = null;   // from: the tab and the drawer's room it was opened over, there again when it closes
  function compare(a, b, tab = st.cmp ? st.cmp.tab : D.compare.tabs.includes(st.tab) && D.tabs().some(([k]) => k === st.tab) ? st.tab : D.compare.tabs.find(t => D.tabs().some(([k]) => k === t))) {
    if (!D.compare) return;
    cmp ||= Object.assign(D.compare.make({ revs: () => bar.revs(), onPick: (x, y) => compare(x, y), onClose: () => cmp.close() }), {
      close(to) { const at = st.cmp.tab; st.cmp = null; drop(cmp); cmp.node.remove(); root.removeAttribute("data-cmp"); if (!to) { show(D.compare.tabs.includes(st.tab) ? at : st.tab); bar.focus(); if (from && (from[0] === st.tab || from[1] === "comments")) st.panes[st.tab].room?.(from[1]); } } });
    if (now && now.settled && !b) follow = now.sig;
    if (!b || now && b === now.rev) toasts.querySelector('[data-key="rev"]')?.remove();   // it offers what is opening here
    if (!st.cmp) from = room && !SHARED.includes(room.name) ? [st.tab, room.name] : null;
    rooms.shut(); st.cmp = { a, b, tab, sig: b ? "" : follow, tries: 0 }; root.setAttribute("data-cmp", ""); if (!cmp.node.isConnected) body.append(cmp.node);
    drawTabs(); dress(null); say(); return cmp.open(tab, a, b);
  }
  // While one side is the newest, a save is compared as it comes in. One that couldn't be read is tried again a few times: it may have been the machine.
  async function again() {
    const s = st.cmp; if (!s || s.b || s.job || s.sig === follow && !s.bad) return;
    if (s.sig !== follow) s.tries = 0; else if (s.tries > 3 || Date.now() - s.badAt < 15000 * 2 ** s.tries) return;
    s.sig = follow; s.job = true; s.bad = !(await cmp.refresh()); s.job = false; if (s.bad) { s.tries++; s.badAt = Date.now(); }
  }

  // ---- words: which revision, and what is going on when the drawing isn't that one yet
  const behind = () => { const p = st.panes[st.tab], v = ver(); return !st.cmp && !!p && !!p.node && p.ver !== v && p.bad !== v; };
  function say() {
    if (!bar) return;
    const p = st.panes[st.tab], v = ver(), late = !st.cmp && p && p.node && p.ver !== v;
    bar.paint(st.rev, !late ? "" : p.bad === v ? (st.rev ? "" : p.part ? tr("The copper couldn't be drawn") : tr("The newest save doesn't open, so this is the last good one")) : st.rev ? tr("Drawing it…") : p.job ? p.part ? tr("Adding the copper…") : tr("Drawing the newest…") : tr("Newer save, not drawn yet"), !late ? "" : p.bad === v ? "bad" : "busy", late && p.bad === v ? p.why : "", !!st.cmp);
  }
  /** A short notice over the drawing. act: [label, fn]; ms 0 keeps it until it is closed. One of each key at a time. */
  function toast(text, sub = "", act = null, { ms = 9000, key = "" } = {}) {
    if (key) toasts.querySelector(`[data-key="${key}"]`)?.remove();
    const x = h("button", { type: "button", class: "cad-ib", title: "Close", "aria-label": "Close" }, icon("close")), go = act && h("button", { type: "button", class: "btn", "data-size": "s" }, act[0]);
    const t = h("div", { class: "dgn-toast", "data-key": key }, h("span", { class: "dgn-tw" }, h("b", null, text), sub ? h("span", { class: "meta" }, sub) : null), go, x);
    const run = n => { timer = setTimeout(() => n && behind() ? run(n - 1) : last(), 500); }, last = () => { timer = setTimeout(() => t.remove(), ms); };   // the time counts from when the drawing it speaks of is there, or after a minute
    let timer = 0; if (ms) behind() ? run(120) : last(); t.addEventListener("pointerenter", () => clearTimeout(timer)); t.addEventListener("pointerleave", () => { if (ms) timer = setTimeout(() => t.remove(), 3000); });
    x.addEventListener("click", () => t.remove()); if (go) go.addEventListener("click", () => { t.remove(); act[1](); });
    toasts.append(t); while (toasts.children.length > 2) toasts.firstChild.remove(); return t;
  }

  // ---- staying on the newest: this copy's saves, and another copy of the design that has moved past it
  let told = "";   // the revision last spoken of
  function hear(s) {
    const was = now; now = s; steps.hidden = !s.guide; revAt.set(s.sig, s.draft ? "" : s.rev || ""); if (!was || s.sig !== was.sig || s.rev !== was.rev || !!s.draft !== !!was.draft) redet();
    if (!was || !bar || s.rev === was.rev && !!s.draft === !!was.draft) return;
    if (s.rev !== was.rev && s.rev && s.rev !== told && s.total > was.total) {
      told = s.rev; const back = was.rev, up = st.cmp && st.cmp.a === back && (!st.cmp.b || st.cmp.b === s.rev);   // up: what changed since is on the screen already
      toast(tr(s.n ? `Revision ${s.n} saved` : "New revision saved"), [s.title, s.who && tr("by") + " " + s.who].filter(Boolean).join(", "),
        st.rev ? [tr("Show it"), () => goRev(null)] : D.compare && back && !up ? [tr("See what changed"), () => compare(back, null)] : null, { key: "rev" });
    }
  }
  const stay = new Set();   // copies the person didn't want
  let offer = null;         // the notice of a newer copy: {id, node}
  const idOf = c => (c.ref || "") + ":" + c.path;
  function newer() {
    const c = now && now.newest;
    if (offer && c && idOf(c) !== offer.id) { if (offer.node.isConnected) { offer.node.remove(); stay.delete(offer.id); } offer = null; }   // this copy went past it, or a third did: "Show it" would open an older one
    if (!c || !c.path || c.of || st.rev || st.cmp || stay.has(idOf(c)) || root.querySelector("form,textarea:focus")) return;
    const whose = c.who ? tr("Saved by") + " " + c.who : c.title || "";
    if (c.same && !it.pin) {   // in the board's other folder here (latest/ beside kicad/), so in the same list: the newest revision, and no other copy to choose
      if (!free("", true)) return; const back = now.rev, late = Date.now() - began > 15000; move(c);   // late: it was saved while they looked
      return toast(tr(!late ? "This is the newest" : c.draft ? "Newer work is in progress" : "New revision saved"), whose, D.compare && back ? [tr("See what changed"), () => compare(back, null)] : null, { key: "rev" });
    }
    if (it.pin || Date.now() / 1000 - ((!now.draft && now.saved) || now.t || 0) < OWN) { stay.add(idOf(c)); const node = toast(tr("A newer copy of this design exists"), whose, [tr("Show it"), () => { stay.delete(idOf(c)); move(c); }], { key: "copy", ms: 0 }); offer = { id: idOf(c), node }; return; }
    const from = { ...place };   // not put in stay: when the work goes on there, it is offered (or shown) again
    move(c); toast(tr("Switched to a newer copy of this design"), whose, [tr("Back to the old copy"), () => { stay.add(idOf(c)); it.pin = true; move(from); }], { key: "copy", ms: 15000 });
  }
  /** Over to another copy of the same design, in place: the view, the tab and the layers stay. */
  function move(c) {
    if (!free()) return;
    place.path = c.path; place.ref = st.ref = c.ref || ""; it.kb = c.path; it.ref = place.ref; now = null; follow = "moved " + idOf(c); st.rev = null; got.clear(); info = null; asked = 0; told = "";
    if (D.moved) D.moved(place); if (bar) bar.reset(); for (const p of Object.values(st.panes)) p.bad = "";
    root.dispatchEvent(new CustomEvent("dgn-moved", { bubbles: true, detail: { ...place } })); say(); redet(); bring(st.tab); opened();
  }

  // ---- the project this design is in: its proper name, the menu and the rail
  let asking = null, asked = 0, sent = null, lost = 0, late = 0;   // lost: how often in a row there was no answer, then it is asked for again (late); asked: when the answer came in; without a project after that, the file is in none; sent: the design a post's file is a version of (designlist.py sent)
  function getInfo(old = 0) {   // old: how old (ms) the answer may be, 0 for any age
    if (guest || !live0 && !sent) return Promise.resolve(null);   // watch() finds out first
    const at = idOf(place), age = Date.now() - asked; if (asked && (info ? info.at === at && !(old && age > old) : age < 30000)) return Promise.resolve(info);
    return asking ||= infoOf(place, signal, live0 ? "" : st.thread()).then(r => { asking = null; if (at !== idOf(place)) return getInfo(); asked = Date.now(); if (r) { info = { ...r, at }; if (live0 && r.open && r.open.name) { nm.textContent = nameOf(r.open, place); } } lost = 0; return info; }).catch(e => { asking = null; if (e.name !== "AbortError" && !dead) { clearTimeout(late); late = setTimeout(opened, Math.min(3000 * 2 ** lost++, 60000)); } return info; });
  }
  let wide = false;
  /** What the open drawer hides of the drawing, [from the right, from the foot] in px: a place looked up is brought into the rest. */
  function covered() {
    const n = room && [...root.querySelectorAll(".dgn-room,.m3d-side")].find(n => n.offsetWidth && getComputedStyle(n).position === "absolute"), W = body.clientWidth, H = body.clientHeight;
    return !n || !W ? [0, 0] : n.offsetWidth > W * .8 ? [0, Math.min(H * .8, n.offsetHeight)] : [n.offsetWidth + 12, 0];
  }
  const roomy = () => { tight(); st.panes[st.tab]?.moved?.(); };
  // Where the buttons are wider than the panel they stand closer; if that is not enough, the 3D view's directions go under More.
  // In the foot of a narrow panel the directions go first, then Move parts: More stays in sight there and would lie over them.
  function fits() {
    const over = () => Math.max(0, ...[...tools.children].map(e => e.getBoundingClientRect().right)) > tools.getBoundingClientRect().right - 2;
    for (const k of ["data-close", "data-few", "data-least"]) tools.removeAttribute(k);
    if (mq.matches) { if (!tools.querySelector(".m3d-more")) tools.toggleAttribute("data-close", tools.scrollWidth > tools.clientWidth + 1); else for (const k of ["data-few", "data-least"]) if (tools.scrollWidth > tools.clientWidth + 1) tools.setAttribute(k, ""); }
    else if (tools.isConnected) for (const k of ["data-close", "data-few"]) if (over()) tools.setAttribute(k, "");
  }
  // The tools stand in the middle of the foot. Where they would reach the corners, what stands there (the zoom, a scale, a note) goes above them.
  function tight() {
    fits();
    const d = tools.isConnected && !mq.matches ? tools.offsetWidth : 0, w = body.clientWidth - (wide && room ? 352 : 0) - (root.matches('[data-studio][data-tab="3d"]') ? room ? 288 : 576 : 0), on = !!d && (w - d) / 2 < Math.max(zoom.offsetWidth, 140) + 24;
    if (on === root.hasAttribute("data-tight")) return; root.toggleAttribute("data-tight", on); st.panes[st.tab]?.moved?.();
  }
  const eye = new ResizeObserver(() => { tight(); rows(); more(); }); for (const e of [tools, tabs, head, head.querySelector(".dgn-ttl")]) if (e) eye.observe(e);
  function opened() { getInfo().then(() => { menu.paint(); railNow(); }); if (bar) setTimeout(() => dead || bar.look(), 1200); }
  function railNow() { const on = wide && !studio && info && info.designs && info.designs.length > 1; rail.hidden = !on; if (on) designRail(rail, info, place); }
  const size = new ResizeObserver(([e]) => { const w = e.contentRect.width >= 1000; root.toggleAttribute("data-narrow", e.contentRect.width < 560); root.toggleAttribute("data-wide", w); head.toggleAttribute("data-slim", e.contentRect.width < 740); head.toggleAttribute("data-snug", e.contentRect.width < 860); if (w !== wide) { wide = w; railNow(); } if (studio && innerWidth < 1000) setStudio(false); tight(); }); size.observe(root);

  // While it is open and in view, the design is asked for its state every few seconds; a whole new save is brought in.
  let miss = 0, seen = false, noted = "", timer = 0;   // noted: when its comments last changed, and the revision they are named by
  async function poll() {
    clearTimeout(timer); if (dead) return; if (root.isConnected) seen = true; else if (seen) return;
    if (seen && !document.hidden && !first) {
      const at = idOf(place);
      try {
        const s = await getJ(API + "state?" + q({ ...(D.doc ? { doc: D.doc() } : {}), ...(D.asks ? D.asks(st.tab) : {}) }), signal); miss = 0;
        if (at === idOf(place)) {
          hear(s); if (D.heard) D.heard(s); const p = st.panes[st.tab], mark = s.notes ? `${s.notes} ${s.n} ${!!s.draft}` : "";
          if (mark !== noted && p && p.notes && p.notes.load) { noted = mark; p.notes.load(); }
          if (live() && s.settled) follow = s.sig;
          if (st.cmp) again(); else {
            if (p && p.bad && p.bad === ver() && !st.rev && Date.now() - p.badAt > Math.min(15000 * 2 ** p.fails, 300000)) p.bad = "";   // it may have been the machine, not the file
            const wait = p && p.node && p.rev === st.rev && (Date.now() - (p.done || 0) < ((D.every || {})[st.tab] || 0) || !p.set && p.el.querySelector("form"));   // not under a comment being written
            if (p && !wait) bring(st.tab);
          }
          newer(); say(); if (bar) bar.look();   // once: the first state may come in later than opened() asks
          if (wide || !det.hidden) getInfo(60000).then(r => { if (r && !dead) railNow(); });   // the project goes on around it
        }
      } catch (e) { if (e.name === "AbortError") return; miss++; }
    }
    if (!dead) timer = setTimeout(poll, Math.min(POLL * 2 ** miss, 60000));
  }

  // A post's file: whether somebody answered its comments.
  let ear = 0, deaf = 0;
  async function listen() {
    clearTimeout(ear); if (dead) return; if (root.isConnected) seen = true; else if (seen) return;
    const p = st.panes[st.tab];
    if (seen && !document.hidden && p && p.notes && p.notes.load) try {
      const s = await getJ(API + "state?" + q({ only: "notes", ...(D.doc ? { doc: D.doc() } : {}) }), signal), mark = st.tab + " " + s.notes; deaf = 0;
      if (s.notes && mark !== noted && st.panes[st.tab] === p) { noted = mark; p.notes.load(); }
    } catch (e) { if (e.name === "AbortError") return; deaf++; }
    if (!dead) ear = setTimeout(listen, Math.min(POLL * 2 ** deaf, 60000));
  }

  // A post's file: which revision of which design it is, asked again now and then, for the design goes on while this one stands still.
  let tries = 0;
  async function watch() {
    clearTimeout(timer); if (dead) return; if (root.isConnected) seen = true; else if (seen) return;
    let ms = sent ? 15000 : 60000;
    if (!document.hidden) try {
      const th = st.thread(), r = await getJ(API + "designs?" + new URLSearchParams({ path: place.path, brief: 1, ...(th ? { thread: th } : {}) }), signal);
      if (r.projects) ms = 60000;   // a server from before this answers another question
      else if (r.sent === undefined) ms = Math.min(400 * 1.5 ** tries++, 8000);   // still being looked up
      else {
        const moved = JSON.stringify(r.sent) !== JSON.stringify(sent); sent = r.sent; mail.paint(sent); if (sent) ms = 15000;
        if (!sent) { asked = Date.now(); info = null; menu.paint(); railNow(); redet(); }
        else if (moved || wide) getInfo(moved ? 1 : 60000).then(() => { if (!dead) { menu.paint(); railNow(); } });
        if (moved) redet();
      }
    } catch (e) { if (e.name === "AbortError") return; ms = 60000; }   // refused, or its project went: it may be back
    if (!dead) timer = setTimeout(watch, ms);
  }
  /** Over to the design the file is a version of, live, beside it: "Previous file" comes back here. */
  function toDesign(how) {
    if (!sent || !free()) return; const rev = sent.rev && sent.rev.rev;
    import("../ui/preview.js").then(m => m.openBeside({ kb: sent.path, ref: sent.ref || "", name: sent.path.split("/").pop(), title: sent.design, project: sent.project, design: sent.kind, thread: st.thread(),
      ...(how === "at" ? { at: rev, past: true } : how === "diff" ? { since: rev } : {}) }));
  }

  if (bar && once.at) st.rev = once.at;
  const up = show(D.first); if (bar) timer = setTimeout(poll, POLL); else if (!guest) { watch(); ear = setTimeout(listen, POLL); }
  if (bar && (once.at || once.past)) getJ(API + "state?" + q(), signal).then(s => { if (dead) return; if (!now) hear(s); say(); if (once.past) bar.history(); }).catch(() => {});
  if (once.since) up.then(() => { if (!dead) compare(once.since, null); });

  // Escape closes a history or details opened just now, else clears what is selected (preview.js leaves Escape to us while data-sel is set), then closes the drawer, then the panel.
  const onKey = e => {
    if (!root.isConnected) { if (seen || !live0) removeEventListener("keydown", onKey); return; }
    const box = e.target.closest && e.target.closest("input,textarea,select,[contenteditable]"); if (box && !(e.key === "Escape" && box.localName === "input" && !box.value)) return;   // an empty search box lets Escape through
    if (st.cmp) return cmp.key(e);
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (bar && plain && (e.key === "[" || e.key === "]")) { e.preventDefault(); bar.step(e.key === "[" ? 1 : -1); return; }
    if (e.key === "Escape" && latest && rooms.shut()) { e.preventDefault(); e.stopPropagation(); return; }
    const p = st.panes[st.tab]; if (p && p.key && p.key(e)) return;
    if (e.defaultPrevented) return;
    const z = plain && p && p.zoom, by = z && { "+": z.in, "=": z.in, "-": z.out, f: z.fit, F: z.fit }[e.key]; if (by) { e.preventDefault(); return by(); }
    if (e.key === "Escape" && (menu.close() || rooms.shut() || studio && (setStudio(false), true))) { e.preventDefault(); e.stopPropagation(); }
  };
  addEventListener("keydown", onKey);
  // The panel went on to something else, or closed: nothing here goes on asking, listening or holding a drawing.
  function end() {
    if (dead) return; dead = true; clearTimeout(timer); clearTimeout(ear); clearTimeout(late); removeEventListener("keydown", onKey); eye.disconnect(); each.disconnect(); size.disconnect(); beside.disconnect(); if (studio) fill(false); if (bar) bar.end(); menu.end();
    for (const p of Object.values(st.panes)) drop(p.V); drop(cmp);
  }
  signal?.aborted ? end() : signal?.addEventListener("abort", end, { once: true });
  root._cad = { st, ver, now: () => now, bring: () => bring(st.tab), compare, cmp: () => cmp && cmp.state(), place, move, poll, info: () => info };   // for tests
  return root;
}
