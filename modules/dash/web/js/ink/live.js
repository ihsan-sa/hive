// The whiteboard stays live (the person, 120116155d82: "when i click send make it so i stay in the draw view and make the board update
// as the agent writes answers", "show agent dot in corner of whiteboard when agent is working").
// While the Write page is open on a sheet:
//  - a post that lands in its chat repaints the sheet (the app's own redraws wait under the page), and new agent ink plays there;
//  - while an agent works in the chat its reply is read as it is written (/api/drafts, as the chat does) and the marks of any
//    ```ink on=<this sheet> in it are drawn as each line is finished, so the board fills in as the agent writes;
//  - while the person's newest message here has no answer and nobody works on it, the dot's place says what it waits on (a start, room,
//    a login, a usage limit's reset), as a hollow ring;
//  - a dot in the agent's pen sits in the board's top right corner while an agent works here, and the reply's words show in a
//    small card above the Tutor pill, so the person can read the answer without leaving the board. The Tutor button opens and
//    shuts it, and shows a dot when an answer came while it was shut.
// Nothing here may cost the pen a frame: every repaint waits while the Pencil writes (Sheet.penBusy), and the draft poll stops when
// nobody works here.
import { h, tr } from "../core/dom.js";
import { S, subscribe, jget, streamDrafts } from "../core/store.js";
import { agentLabel, capFirst, threadRun, parkedCarry, limitStop, DONE_LAST } from "../core/model.js";
import { now, clock, stamp, MIN, DAY } from "../core/format.js";
import { fences, parseInk } from "./grammar.js";
import * as K from "./store.js";
import { span, mark } from "./stall.js";
import { icon } from "../ui/icons.js";

// an ink fence to its closing line, or to the end of the text while it is still being written (no m flag: $ is the text's end)
const FENCE = /(^|\n) {0,3}(`{3,}|~{3,})[ \t]*ink(?=\s)[^\n]*(?:\n[\s\S]*?(?:\n {0,3}\2[ \t]*(?=\n|$)|$)|$)/gi;
/** A post's words with its ink fences taken out (they are on the board already). */
export const prose = text => String(text || "").replace(FENCE, "$1").replace(/\n{3,}/g, "\n\n").trim();

/** What the corner card says of a reply: its words without the closing "Done: …" line, as the chat shows it (core/model.js chatText). */
const cardWords = text => prose(String(text || "").replace(DONE_LAST, ""));

/** The marks a reply still being written puts on sheet sid: only finished lines count (the last one may be half a number). s: the
 *  sheet as the chat has it, so each fence's marks stand where its post will put them (store.js fold). */
export function draftMarks(text, sid, s) {
  let t = String(text || "");
  if (!t.endsWith("\n")) t = t.slice(0, t.lastIndexOf("\n") + 1);
  const out = []; let n = 0;
  for (const f of fences(t)) { const r = parseInk(f.info, f.code), ms = r.marks.filter(m => m.k !== "clear");
    if (!r.info.on && r.info.id === sid && K.figure(r)) n++;   // the answer prints a figure on this sheet first
    if (r.info.on === sid) out.push(...(s ? K.meant(s, ms, !n++) : ms)); }
  return out;
}

/** Who works in chat th now: running agents whose run is here, and any agent writing a draft here. */
const working = (th, drafts) => {
  const names = new Set();
  for (const [n, a] of S.running || []) if (a.thread === th) names.add(n);
  for (const d of drafts || []) if (d.draft) names.add(d.name);
  return [...names].filter(n => n !== "person");
};

export function liveBoard(sheet, page, th, sid) {
  const sig = sheet.ac.signal, opened = Date.now();
  // the posts already here when the board opened: by id, since older history arriving later rebuilds the list (store.js backfill)
  let drafts = [], polling = false, gone = false, shown = null;
  const had = new Set(postsIn(th).map(p => p.id));
  // what each agent last posted here: a draft read that is only the post again (the run's draft outlives its post by a read or two)
  // is not drawn a second time
  const posted = new Map();
  const isPosted = d => { const t = posted.get(d.name), w = String(d.draft && d.draft.text || "").trim().slice(0, 80); return !!t && (!w || t.includes(w)); };
  sig.addEventListener("abort", () => { gone = true; unsub(); clearTimeout(waitT); });

  // ---- the dot ----
  const dot = h("div", { class: "ink-live-dot", hidden: "", role: "status", "aria-live": "polite" }, h("span", { class: "ink-live-d" }), h("span", { class: "ink-live-l" }));
  // ---- the reply card ----
  const card = h("div", { class: "ink-reply", hidden: "" });
  // It belongs to the Tutor pill (tutor.js), opening above it; until the pill is built it waits on the page.
  page.append(dot, card);
  let cardFor = null, cardShut = null, last = null, seen = null;   // last: the answer the card shows, or would show if it were open
  const home = () => { const pill = page.querySelector(".ink-tutor"); if (pill && card.parentNode !== pill) pill.append(card); };
  addEventListener("ink:tutorbar", () => { home(); sync(); }, { signal: sig });
  home();   // tutor.js and this file load side by side: when the pill came first its event went by unheard, and the card stayed on the page
  // ---- bringing it back (the person, 12122049516d: "should have a way of bringing back the little mini chat window in the corner
  // after ie dismissed it"): the Tutor button. With an answer to show it opens and shuts the card; an answer that came while the
  // card was shut, or had nowhere clear to go, puts a dot on it until the card is opened ----
  const tutorB = () => page.querySelector(".ink-tutor-b");
  const open = () => { if (!last) return false; cardShut = null; asked = true; showCard(last.who, last.text, last.live); return !card.hidden; };
  const shut = (quiet = false) => { if (card.hidden) return; cardShut = cardFor; card.hidden = true; delete card.dataset.at; if (last) seen = last.text; sync(quiet); };
  sheet.reply = { has: () => !!last, shown: () => !card.hidden, open, shut, lift: pick => lift(pick), toggle: () => { if (card.hidden) { if (open()) card.querySelector(".ink-reply-x")?.focus({ preventScroll: true }); } else { shut(); tutorB()?.focus({ preventScroll: true }); } } };
  // ---- where the card sits: never on the printed problem or on the answer's own marks, and off the person's own writing where it
  // can. On a new sheet it covered the problem's first words, and the person had to close it to read what to do (the study bench's
  // SB-2); with the problem across the top and the tutor's notes at the paper's foot it dropped to the foot, onto the notes, and the
  // old tab opened it there (the bench's econ and divider cases, 20261214). So it looks for a clear spot: its corner, where it went last
  // time (so it doesn't hop as the paper scrolls), the top right, the foot above the pen's tools, the foot's right, then down the
  // right side and down the left. A spot clear of the problem, the notes, the person's strokes and earlier answers' notes first,
  // then one clear of the problem and the notes; where none is clear it folds away, the Tutor button gets a dot, and opening it from there puts it where it covers
  // least. Checked again as the paper scrolls and the window turns, so it comes back to its corner once the problem is out of the way.
  let asked = false, placeF = 0, tbSeen = null, spot = null;   // spot: where it last had to go, as its left and top in px
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => placeSoon()) : null;
  const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const printedBox = () => {   // the printed words and figure, in the window, or null
    const rs = [sheet.p, sheet.gPrint].filter(e => e && e.isConnected && (e !== sheet.p || e.childNodes.length)).map(e => e.getBoundingClientRect()).filter(r => r.width > 1 && r.height > 1);
    return rs.length ? { left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) } : null;
  };
  // the answer's own marks: the card covered note 1 of the very answer it showed, on a sheet with the student's work (the study
  // bench's SB-22, real answer 1210232839c7). Each note and stroke counts by its own box, and a long arrow or line by points along
  // it, so a slanted arrow doesn't block all the paper it crosses. The marks of a reply still being written count too.
  const answerLays = () => {
    const L = sheet.gLayers; if (!last || !L) return [];
    const q = sel => [...L.querySelectorAll(sel)].filter(l => !l.hasAttribute("data-hidden"));
    let lays = !last.live && shown && shown.from === last.who ? q(`:scope > .ink-layer[data-post="${CSS.escape(String(shown.id))}"]`) : [];
    if (!last.live && !lays.length) lays = q(`:scope > .ink-layer[data-who="${CSS.escape(last.who)}"]`).slice(-1);
    if (sheet.gDraft) lays.push(...sheet.gDraft.querySelectorAll(":scope > .ink-layer"));
    return lays;
  };
  const markBoxes = lays => {
    const out = [];
    for (const l of lays) for (const g of l.children) {
      if (g.hasAttribute("data-erased") || g.style.display === "none") continue;
      const thin = g.dataset.k === "arrow" || g.dataset.k === "line";
      for (const e of g.children) {
        if (e.classList.contains("sh") || e.classList.contains("f")) continue;   // the pen's second pass and a ring's light fill lie inside the first
        const r = e.getBoundingClientRect();
        if (r.width < 1 && r.height < 1) continue;
        const M = thin && e.tagName === "path" && r.width > 40 && r.height > 40 && e.getTotalLength ? e.getScreenCTM() : null, n0 = M ? e.getTotalLength() : 0;
        if (!n0) { out.push(r); continue; }
        const n = Math.min(48, Math.ceil(n0 / 16));
        for (let i = 0; i <= n; i++) { const p = e.getPointAtLength(n0 * i / n), v = new DOMPoint(p.x, p.y).matrixTransform(M); out.push({ left: v.x - 5, top: v.y - 5, right: v.x + 5, bottom: v.y + 5 }); }
      }
    }
    return out;
  };
  // the notes of earlier answers still on the paper: a second answer's card covered the first one's note at the top right (the
  // card test's own-work case, 20261214). Kept off where it can, like the person's strokes; only the layers in the window are read.
  const oldBoxes = (within, cur) => {
    const L = sheet.gLayers; if (!L) return [];
    const lays = [...L.querySelectorAll(":scope > .ink-layer:not([data-hidden])")].filter(l => !cur.includes(l) && overlap(l.getBoundingClientRect(), within));
    return markBoxes(lays).filter(b => overlap(b, within));
  };
  // the person's own strokes, in the window: one box each, from the stroke's points (cached while the stroke doesn't change)
  const ownBx = new WeakMap();
  const ownBoxes = within => {
    const g = sheet.gOwn; if (!g || !g.isConnected || g.hasAttribute("data-hidden") || !sheet.ownAll || !sheet.ownAll.length) return [];
    const M = g.getScreenCTM(); if (!M) return [];
    const out = [];
    for (const st of sheet.ownAll) {
      const P = st && st.p; if (!P || !P.length) continue;
      let b = ownBx.get(st);
      if (!b || b.n !== P.length) {
        let l = Infinity, t = Infinity, r = -Infinity, d = -Infinity;
        for (const q of P) { if (q[0] < l) l = q[0]; if (q[0] > r) r = q[0]; if (q[1] < t) t = q[1]; if (q[1] > d) d = q[1]; }
        b = { n: P.length, l: l - 3, t: t - 3, r: r + 3, d: d + 3 }; ownBx.set(st, b);
      }
      if (!Number.isFinite(b.l)) continue;
      const xa = M.a * b.l + M.c * b.t + M.e, ya = M.b * b.l + M.d * b.t + M.f, xb = M.a * b.r + M.c * b.d + M.e, yb = M.b * b.r + M.d * b.d + M.f;
      const box = { left: Math.min(xa, xb), top: Math.min(ya, yb), right: Math.max(xa, xb), bottom: Math.max(ya, yb) };
      if (overlap(box, within)) out.push(box);
    }
    return out;
  };
  const place = () => {
    placeF = 0;
    if (gone || !last || (card.hidden && card.dataset.at !== "fold")) return;   // shut by the person: the Tutor button brings it back
    home(); card.hidden = false; card.style.top = card.style.bottom = card.style.left = card.style.right = card.style.width = ""; delete card.dataset.at;
    const r0 = card.getBoundingClientRect(), pg = page.getBoundingClientRect(), paper = sheet.sc ? sheet.sc.getBoundingClientRect() : pg;
    const cur = answerLays(), hard = [printedBox(), ...markBoxes(cur)].filter(Boolean), soft = [...ownBoxes(paper), ...oldBoxes(paper, cur)];
    const GAP = 4, box = (l, t) => ({ left: l - GAP, top: t - GAP, right: l + r0.width + GAP, bottom: t + r0.height + GAP });
    const clear = (r, bl) => !bl.some(b => overlap(r, b));
    // first choice: its own place, above the Tutor pill
    if (clear(box(r0.left, r0.top), hard) && clear(box(r0.left, r0.top), soft)) { spot = null; sync(); return; }
    // the dock (the pen's tools and the Tutor pill) sits at the foot of the page: the card stays above it
    const tb = page.querySelector(".ink-dock") || page.querySelector(".ink-focus-tb"), tr0 = tb && !tb.hidden && tb.offsetHeight ? tb.getBoundingClientRect() : null;
    if (tb && tb !== tbSeen && ro) { ro.observe(tb); tbSeen = tb; }   // the dock grows (the pen bar docked again, a second row): place again
    const cs = getComputedStyle(card), dx = r0.left - (parseFloat(cs.left) || 0), dy = r0.top - (parseFloat(cs.top) || 0), cb = r0.bottom + (parseFloat(cs.bottom) || 0);
    const footLine = tr0 && tr0.height && tr0.top < pg.bottom ? tr0.top - 10 : pg.bottom - 14;
    const rightEdge = Math.min(pg.right, sheet.sc ? paper.left + sheet.sc.clientWidth : pg.right);
    // its own place hangs off the Tutor pill; elsewhere it keeps 14 px from the paper's sides
    const x0 = Math.max(pg.left, paper.left) + 14, x1 = rightEdge - 14 - r0.width, yTop = Math.max(Math.min(r0.top, paper.top + 10), paper.top), yFoot = footLine - r0.height;
    const sides = x1 - x0 >= 8 ? [x1, x0] : [x0], down = yFoot >= yTop;
    const cands = [{ at: "", l: r0.left, t: r0.top }];
    if (spot) { const l = spot.l + dx, t = spot.t + dy; if (l >= x0 - 1 && l <= Math.max(x0, x1) + 1 && t >= yTop - 1 && t <= Math.max(yTop, yFoot) + 1) cands.push({ at: spot.at, l, t }); }
    if (sides.length > 1) cands.push({ at: "right", l: x1, t: yTop });
    if (down) { cands.push({ at: "foot", l: x0, t: yFoot }); if (sides.length > 1) cands.push({ at: "foot-right", l: x1, t: yFoot }); }
    if (down) { const step = Math.max(16, (yFoot - yTop) / 40); for (const l of sides) for (let t = yTop + step; t < yFoot; t += step) cands.push({ at: "side", l, t }); }
    let pick = cands.find(c => clear(box(c.l, c.t), hard) && clear(box(c.l, c.t), soft)) || cands.find(c => clear(box(c.l, c.t), hard));
    if (!pick && asked) {   // opened from the Tutor button, and no spot is clear: where it covers least (the notes and problem count more)
      const area = (r, bl) => bl.reduce((a, b) => a + (overlap(r, b) ? (Math.min(r.right, b.right) - Math.max(r.left, b.left)) * (Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)) : 0), 0);
      let best = Infinity;
      for (const c of cands.slice(1)) { const r = box(c.l, c.t), v = 4 * area(r, hard) + area(r, soft); if (v < best) { best = v; pick = c; } }
      pick ||= cands[0];
    }
    if (!pick) { spot = null; card.dataset.at = "fold"; card.hidden = true; sync(); return; }
    if (pick.at) {
      const l = Math.round(pick.l - dx), t = Math.round(pick.t - dy);
      card.style.left = l + "px"; card.style.right = "auto"; card.style.width = Math.round(r0.width) + "px"; card.dataset.at = pick.at; spot = { at: pick.at, l, t };
      // at the foot it hangs above the tools, so a card that grows (its answer filled in, a wider font) grows up, not into them
      if (pick.at.startsWith("foot")) { card.style.top = "auto"; card.style.bottom = Math.round(cb - pick.t - r0.height) + "px"; } else { card.style.top = t + "px"; card.style.bottom = "auto"; }
    } else spot = null;
    sync();
  };
  const placeSoon = () => { if (!placeF) placeF = requestAnimationFrame(place); };
  page.addEventListener("click", () => requestAnimationFrame(() => { if (!sig.aborted) lift(true); }), { signal: sig });   // a click can open the colours or the Tutor menu where the "New ink" button stands
  if (sheet.sc) sheet.sc.addEventListener("scroll", placeSoon, { passive: true, signal: sig });
  addEventListener("resize", placeSoon, { signal: sig });
  // the iPad's keyboard and pinch zoom change the visual viewport, not the window: the card is placed again then too
  if (window.visualViewport) visualViewport.addEventListener("resize", placeSoon, { signal: sig });
  if (ro) { ro.observe(card); if (sheet.p) ro.observe(sheet.p); sig.addEventListener("abort", () => ro.disconnect()); }
  /** The "New ink" button (sheet.js newInk) has its place at the foot, as the card has: where they would meet, it goes just above the
   *  card. pick: it also looks for a spot off the person's writing and the tutor's marks, up its own side first, then the left one. */
  let nbAt = null;
  const lift = pick => {
    const b = page.querySelector(".ink-newink"); if (!b) return;
    if (nbAt?.b !== b) nbAt = { b, x: 0, y: 0 };
    b.style.bottom = b.style.right = "";
    const r = b.getBoundingClientRect(), pg = page.getBoundingClientRect(), c = card.hidden ? null : card.getBoundingClientRect();
    const at = (x, y, p = 0) => ({ left: r.left - x - p, right: r.right - x + p, top: r.top - y - p, bottom: r.bottom - y + p });
    const paper = sheet.sc ? sheet.sc.getBoundingClientRect() : pg, far = Math.max(0, r.left - Math.max(pg.left, paper.left) - 16), up = Math.max(0, r.top - Math.max(pg.top, paper.top) - 120);   // the header floats over the paper's top
    if (nbAt.x > far || nbAt.y > up) { nbAt.x = nbAt.y = 0; pick = true; }   // the iPad was turned, or the window made smaller: its spot is off the screen now
    if (pick && !b.hasAttribute("data-held")) {   // never from under a finger that is on it
      const ink = [...ownBoxes(paper), ...oldBoxes(paper, [])];
      const no = [c, ...[...page.querySelectorAll(".ink-dock, .ink-focus-tb, .ink-focus-note, .ink-selm, .ink-cpop, .ink-tutor-m")].map(e => e.getBoundingClientRect())].filter(o => o && o.width);
      const area = q => ink.reduce((n, o) => n + (overlap(q, o) ? (Math.min(q.right, o.right) - Math.max(q.left, o.left)) * (Math.min(q.bottom, o.bottom) - Math.max(q.top, o.top)) : 0), 0);
      const spots = [[nbAt.x, nbAt.y]];
      for (const x of [0, 1, .5, .25, .75, .125, .375, .625, .875]) for (let y = 0; y <= up; y += 24) spots.push([x * far, y]);
      let least = Infinity;
      for (const [x, y] of spots) { const q = at(x, y, 6); if (no.some(o => overlap(q, o))) continue; const n = area(q); if (n < least) { least = n; nbAt.x = x; nbAt.y = y; } if (!n) break; }
    }
    const { x, y } = nbAt, q = at(x, y), foot = c && overlap(q, c) && c.top - r.height - 8 > pg.top ? c.top - 8 : q.bottom;
    if (x) b.style.right = Math.round(pg.right - q.right) + "px";
    if (foot !== r.bottom) b.style.bottom = Math.round(pg.bottom - foot) + "px";
  };
  /** The Tutor button says whether the card is open, and has a dot for an answer not yet seen. quiet: closing it was the
   *  person's own doing, so what it showed counts as read. */
  const sync = () => {
    const b = tutorB(), up = !!last && !card.hidden; lift();
    if (up) seen = last.text;
    if (!b) return;
    if (page.querySelector(".ink-tutor-m[hidden]") || !page.querySelector(".ink-tutor-m")) b.setAttribute("aria-expanded", String(up));
    b.toggleAttribute("data-unread", !!last && !up && seen !== last.text);
    if (last) { const nm = capFirst(agentLabel(last.who) || last.who); b.title = tr(up ? "Hide the answer" : "Show the answer") + " · " + nm; }
  };
  const showCard = (who, text, live) => {
    const words = cardWords(text);
    if (!words) { if (live) return; card.hidden = true; sync(); return; }
    const key = (live ? "d:" : "p:") + who;
    last = { who, text, live };
    if (cardShut === key) { sync(); return; }   // the person closed it; the next reply opens it again, and the Tutor button does now
    cardFor = key; card.hidden = false; if (card.dataset.at === "fold") delete card.dataset.at;
    card.style.setProperty("--ag", K.agentPen(th, who));
    const body = h("div", { class: "ink-reply-b" });
    if (live) body.textContent = words.length > 600 ? "…" + words.slice(-600) : words;
    // files: a name -> where map (filesNamed), as the chat passes it; the post's array made markdown throw on a bare file name and the card fell back to raw ** and $
    else import("../ui/markdown.js").then(m => { try { body.replaceChildren(m.markdown(words, m.filesNamed(postsIn(th)), (shown && shown.t) || true)); } catch (e) { body.textContent = words; } }).catch(() => { body.textContent = words; });
    card.replaceChildren(
      h("div", { class: "ink-reply-h" }, h("b", {}, capFirst(agentLabel(who) || who)), h("span", { class: "ink-reply-s" }, live ? "writing…" : "answered"),
        // a new tutor: the course picker, from here as from the Tutor button on a fresh sheet
        h("button", { type: "button", class: "ink-course", "aria-haspopup": "dialog", title: tr("Start a new tutor: pick a course and a topic"), onclick: () => sheet.tutorMenu?.() }, h("span", {}, tr("Course")), icon("chevron-down")),
        h("button", { type: "button", class: "ink-reply-x", "aria-label": "Hide the answer", title: "Hide the answer", onclick: () => { shut(); tutorB()?.focus({ preventScroll: true }); } }, icon("close"))),
      body);
    card.toggleAttribute("data-live", !!live);
    place();
  };

  // What the person's newest message here waits on while no agent works on it and none has answered: {k: "quiet"|"act", say}, or null.
  // H4, 2026-12-14: a drawing sent from the board waited 111 minutes (no login had room, then the tutor's login needed signing in again, twice)
  // and the page showed nothing: the dot was only for an agent at work, the starter's notes in the chat are not the tutor's, and Send read Send
  // again. The readings are the chat's own: threadRun (core/model.js) for a queued or parked run, parkedCarry for a usage limit's time, and the
  // receipt under the message (ui/message.js delivery) for one no run has taken yet. act: the person can do something about it.
  let deliv = null; import("../ui/message.js").then(m => { deliv = m.delivery; if (!gone) later(); }).catch(() => {});   // not a static import: message.js imports the sheet, which imports this
  const waitFor = () => {
    const ps = postsIn(th); let mine = null;
    for (let i = ps.length - 1; i >= 0; i--) { const p = ps[i]; if (p.from === "person") { mine = p; break; } if (!/^(hive|system|starter)$/.test(p.from)) return null; }   // answered, or an agent spoke since
    if (!mine || now() - mine.t > 3 * DAY) return null;
    const full = () => { const l = limitStop(); return !!l && !l.own; }, soon = now() - mine.t < 2 * MIN && !full();
    const start = { k: "quiet", say: soon ? "Starting your tutor…" : "Your tutor starts as soon as there's room" };
    const run = threadRun(th);
    if (run && run.key === "queued") return start;
    if (run && run.key === "limited") {
      if (run.retry === "login") return { k: "act", say: "Paused: Claude needs signing in again" };
      if (run.retry) return { k: "quiet", say: "Your tutor paused and carries on by itself" };
      const co = parkedCarry(run.who), at = co && !co.room ? co.at : null;
      return { k: "quiet", say: at ? `Paused at a usage limit until ${new Date(at).toDateString() === new Date().toDateString() ? clock(at) : stamp(at)}` : "Paused at a usage limit" };
    }
    if (run && run.key === "failed" && run.t > mine.t) return { k: "act", say: "Your tutor stopped with an error. Send again to retry" };
    if ((run && run.key !== "failed") || !deliv) return null;
    const ds = (mine.men || []).filter(m => m !== "person").map(m => deliv(mine, m)).filter(Boolean);
    if (!ds.length || ds.some(d => d.key === "seen" || d.key === "interrupt")) return null;   // a run has it (and ended without a word): nothing to wait on
    if (ds.some(d => d.key === "waiting")) return { k: "quiet", say: "Your tutor is finishing another step" };
    if (ds.some(d => d.key === "queued") || full()) return start;
    return { k: "act", say: "No tutor has started on this yet" };
  };
  const setDot = () => {
    const who = working(th, drafts.filter(d => !d.draft || !isPosted(d)));
    if (!who.length) {
      const w = waitFor();
      dot.hidden = !w;
      if (!w) { delete dot.dataset.wait; return; }
      dot.dataset.wait = w.k; dot.style.removeProperty("--ag");
      dot.lastChild.textContent = dot.title = tr(w.say);
      return;
    }
    dot.hidden = false; delete dot.dataset.wait;
    const n = who[0], writing = drafts.some(d => d.name === n && d.draft);
    dot.style.setProperty("--ag", K.agentPen(th, n));
    const nm = capFirst(agentLabel(n) || n);
    const say = tr(writing ? `${nm} is writing` : `${nm} is working`) + (who.length > 1 ? ` (+${who.length - 1})` : "");   // tr(): a whole phrase, so the patterns can put the name where each language wants it
    dot.lastChild.textContent = say; dot.title = say;
  };

  // ---- repaint when posts land; never under a writing pen ----
  let waitT = 0, want = false;
  const later = () => { want = true; if (waitT) return; waitT = setTimeout(function go() { waitT = 0; if (gone) return; if (sheet.penBusy()) { waitT = setTimeout(go, 250); return; } if (want) { want = false; apply(); } }, 0); };
  function apply() { span("live", applyNow); }
  function applyNow() {
    const ps = postsIn(th), fresh = ps.filter(p => !had.has(p.id) && p.t > opened - 60e3);
    for (const p of fresh) had.add(p.id);
    if (fresh.length) {
      mark("post");
      sheet.paint();
      const mine = fresh.filter(p => p.from !== "person" && !/^(hive|system|starter)$/.test(p.from)).at(-1);
      for (const p of fresh) posted.set(p.from, String(p.text || ""));
      if (mine) { shown = mine; cardShut = null; asked = false; showCard(mine.from, mine.text, false); for (const d of sheet.drafts ? [...sheet.drafts.keys()] : []) if (d === mine.from) sheet.setDraft(d, null); }
      sheet.reveal();
    }
    for (const d of drafts) if (d.draft && !isPosted(d)) { sheet.setDraft(d.name, draftMarks(d.draft.text, sid, K.fold(th).sheets.get(sid))); showCard(d.name, d.draft.text, true); }
    // a run that stopped writing without posting (yet): its draft stays until its post lands, 20 s at most
    if (sheet.drafts) for (const [who, d] of sheet.drafts) if (!drafts.some(x => x.name === who && x.draft && !isPosted(x)) && Date.now() - d.at > 20000) sheet.setDraft(who, null);
    setDot(); poll();
  }
  const unsub = subscribe(w => { if (w && (w.posts || w.live)) later(); });

  // ---- the draft poll: 0.25 s while an agent works here ----
  function poll() {
    if (polling || gone || !working(th, drafts).length) return;
    polling = true;
    const tick = async () => {
      if (gone) { polling = false; return; }
      try { const sd = streamDrafts(th), v = sd !== undefined ? sd.filter(d => d.draft) : await jget("/api/drafts?thread=" + encodeURIComponent(th)); drafts = Array.isArray(v) ? v : []; } catch (e) { drafts = []; }   // the stream carries them with steps; this card wants only the drafts
      if (gone) { polling = false; return; }
      later();
      if (working(th, drafts).length) setTimeout(tick, drafts.some(d => d.draft) ? 250 : 800); else { polling = false; setDot(); }
    };
    tick();
  }
  // the chat's last answer before the board opened: closed, and already read, but one tap on the Tutor button away
  const prev = postsIn(th).filter(p => p.from !== "person" && !/^(hive|system|starter)$/.test(p.from) && cardWords(p.text)).at(-1);
  if (prev) { shown = prev; last = { who: prev.from, text: prev.text, live: false }; seen = prev.text; cardShut = "p:" + prev.from; sync(); }
  setDot(); poll();
  return { dot, card };
}
function postsIn(th) { const d = S.threads.get(th); return d ? d.posts : []; }
