// The whiteboard stays live (the person, 120116155d82: "when i click send make it so i stay in the draw view and make the board update
// as the agent writes answers", "show agent dot in corner of whiteboard when agent is working").
// While the Write page is open on a sheet:
//  - a post that lands in its chat repaints the sheet (the app's own redraws wait under the page), and new agent ink plays there;
//  - while an agent works in the chat its reply is read as it is written (/api/drafts, as the chat does) and the marks of any
//    ```ink on=<this sheet> in it are drawn as each line is finished, so the board fills in as the agent writes;
//  - a dot in the agent's pen sits in the board's top right corner while an agent works here, and the reply's words show in a
//    small card under the header, so the person can read the answer without leaving the board.
// Nothing here may cost the pen a frame: every repaint waits while the Pencil writes (Sheet.penBusy), and the draft poll stops when
// nobody works here.
import { h, tr } from "../core/dom.js";
import { S, subscribe, jget, streamDrafts } from "../core/store.js";
import { agentLabel, capFirst } from "../core/model.js";
import { fences, parseInk } from "./grammar.js";
import * as K from "./store.js";
import { span, mark } from "./stall.js";

// an ink fence to its closing line, or to the end of the text while it is still being written (no m flag: $ is the text's end)
const FENCE = /(^|\n) {0,3}(`{3,}|~{3,})[ \t]*ink(?=\s)[^\n]*(?:\n[\s\S]*?(?:\n {0,3}\2[ \t]*(?=\n|$)|$)|$)/gi;
/** A post's words with its ink fences taken out (they are on the board already). */
export const prose = text => String(text || "").replace(FENCE, "$1").replace(/\n{3,}/g, "\n\n").trim();

/** The marks a reply still being written puts on sheet sid: only finished lines count (the last one may be half a number). */
export function draftMarks(text, sid) {
  let t = String(text || "");
  if (!t.endsWith("\n")) t = t.slice(0, t.lastIndexOf("\n") + 1);
  const out = [];
  for (const f of fences(t)) { const r = parseInk(f.info, f.code); if (r.info.on === sid) out.push(...r.marks.filter(m => m.k !== "clear")); }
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
  page.append(dot, card);
  let cardFor = null, cardShut = null;
  const showCard = (who, text, live) => {
    const words = prose(text);
    if (!words) { if (live) return; card.hidden = true; return; }
    const key = (live ? "d:" : "p:") + who;
    if (cardShut === key) return;   // the person closed it; the next reply opens it again
    cardFor = key; card.hidden = false;
    card.style.setProperty("--ag", K.agentPen(th, who));
    const body = h("div", { class: "ink-reply-b" });
    if (live) body.textContent = words.length > 600 ? "…" + words.slice(-600) : words;
    else import("../ui/markdown.js").then(m => { try { body.replaceChildren(m.markdown(words, (shown && shown.files) || [], shown)); } catch (e) { body.textContent = words; } }).catch(() => { body.textContent = words; });
    card.replaceChildren(
      h("div", { class: "ink-reply-h" }, h("b", {}, capFirst(agentLabel(who) || who)), h("span", {}, live ? "writing…" : "answered"),
        h("button", { type: "button", class: "ink-reply-x", "aria-label": "Hide the answer", title: "Hide the answer", onclick: () => { cardShut = cardFor; card.hidden = true; } }, "×")),
      body);
    card.toggleAttribute("data-live", !!live);
  };

  const setDot = () => {
    const who = working(th, drafts.filter(d => !d.draft || !isPosted(d)));
    dot.hidden = !who.length;
    if (!who.length) return;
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
      if (mine) { shown = mine; cardShut = null; showCard(mine.from, mine.text, false); for (const d of sheet.drafts ? [...sheet.drafts.keys()] : []) if (d === mine.from) sheet.setDraft(d, null); }
      sheet.reveal();
    }
    for (const d of drafts) if (d.draft && !isPosted(d)) { sheet.setDraft(d.name, draftMarks(d.draft.text, sid)); showCard(d.name, d.draft.text, true); }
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
  setDot(); poll();
  return { dot, card };
}
function postsIn(th) { const d = S.threads.get(th); return d ? d.posts : []; }
