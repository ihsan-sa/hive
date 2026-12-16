// The whiteboard as a tutor (the person, 12011703e3e0: "build out the whiteboard to be the ultimate responsive interactive tutor";
// 120117044e99: how long corrections are and how fast it answers). On the Write page:
//  - Tutor: pick a course and a topic (or "where I'm weakest"); a fresh tutor agent starts in this chat on Sonnet and teaches on
//    this sheet, following core/help/tutor.md (the loop, the length of a correction, the courses' AI rules);
//  - Hint, Check, Next and Show send what is written with that request to the tutor, and the board stays open;
//  - Auto: after a 4 s pause in writing, the new work goes for a light check (only while no agent is already working here).
// A request goes as the person's message through the box (ui/composer.js "ink:ask"), with its ink, to the agent that last drew on
// this sheet, named so nobody else wakes.
import { h, tr } from "../core/dom.js";
import { S } from "../core/store.js";
import { agentLabel, capFirst } from "../core/model.js";
import { button } from "../ui/kit.js";
import { icon } from "../ui/icons.js";
import * as K from "./store.js";

// The course chips come from a setting, [[code, short name], ...] as JSON in localStorage "dash.ink.courses"; with none set, one chip
const COURSES = (() => { try { const v = JSON.parse(localStorage.getItem("dash.ink.courses") || "null"); if (Array.isArray(v) && v.length) return v.filter(x => Array.isArray(x) && x[0]).map(([c, n]) => [String(c), String(n || "")]); } catch (e) {} return [["Study", "any subject"]]; })();
const AUTO = "dash.ink.auto", LASTC = "dash.ink.tutorCourse";

/** The agent that last drew on this sheet, or the last agent in the chat: who a board button speaks to. */
function tutorOf(th, sid) {
  const sh = K.fold(th).sheets.get(sid);
  const l = sh && [...sh.layers].reverse().find(x => !x.own); if (l) return l.who;
  const ps = (S.threads.get(th) || {}).posts || [];
  const p = [...ps].reverse().find(q => q.from && q.from !== "person" && !/^(hive|system|starter|dash)$/.test(q.from));
  return p ? p.from : null;
}
const working = th => [...(S.running || new Map()).values()].some(a => a.thread === th);
function ask(th, text) { dispatchEvent(new CustomEvent("ink:ask", { detail: { th, text } })); }

export function tutorBar(sheet, page, th, sid) {
  const sig = sheet.ac.signal, dock = page.querySelector(".ink-dock") || page.firstElementChild;
  const say = (what, extra = "") => {
    const who = tutorOf(th, sid);
    ask(th, `${who ? "@" + who + " " : ""}[board: ${what}] sheet ${sid}${extra}`);
    flash(what);
  };
  // ---- the quick row ----
  const q = (what, label, title) => h("button", { type: "button", class: "ink-tq", "data-q": what, title, onclick: () => say(what) }, label);
  const auto = h("button", { type: "button", class: "ink-tq ink-auto", "aria-pressed": String(autoOn()), title: "Watch: if you stall for 15 seconds after writing a line or more, the tutor glances over (a circle on a slip, or one nudge); press Send when a step is done", onclick: () => { setAuto(!autoOn()); auto.setAttribute("aria-pressed", String(autoOn())); } }, "Watch");
  const row = h("span", { class: "ink-tq-row", role: "group", "aria-label": "Ask the tutor" },
    q("hint", "Hint", "A nudge where you stopped, never the answer"),
    q("check", "Check", "Ticks on the right steps, a circle on the first slip"),
    q("next", "Next", "The next practice problem on this idea"),
    q("show", "Show me", "A short worked example of this idea, then one for you"),
    auto);
  // On a phone in a longer language (Spanish, German, Italian...) the five words are wider than the pill: the row scrolls sideways
  // instead of pushing Watch past the screen's edge, and a fade on the side with more says so (data-more: end, start or both).
  const more = () => { const o = row.scrollWidth - row.clientWidth, l = o > 1 && row.scrollLeft > 1, r = o > 1 && row.scrollLeft < o - 1;
    const v = l && r ? "both" : l ? "start" : r ? "end" : ""; if ((row.dataset.more || "") !== v) v ? row.dataset.more = v : delete row.dataset.more; };
  row.addEventListener("scroll", more, { passive: true, signal: sig });
  if (typeof ResizeObserver === "function") { let raf = 0; const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (!sig.aborted) more(); }); });
    ro.observe(row); for (const b of row.children) ro.observe(b); sig.addEventListener("abort", () => { ro.disconnect(); cancelAnimationFrame(raf); }); }
  const flash = what => { const b = row.querySelector(`[data-q="${what}"]`); if (!b) return; b.setAttribute("data-sent", ""); setTimeout(() => b.removeAttribute("data-sent"), 1400); };

  // ---- Tutor: course and topic ----
  const menu = h("div", { class: "ink-tutor-m", hidden: "", role: "dialog", "aria-label": "Start a tutor" });
  let course = localStorage.getItem(LASTC) || "";
  const chips = COURSES.map(([c, n]) => h("button", { type: "button", class: "ink-tc", "data-c": c, "aria-pressed": String(c === course), onclick: () => { course = c; for (const b of chips) b.setAttribute("aria-pressed", String(b.dataset.c === c)); } }, h("b", {}, c), h("small", {}, n)));
  const topic = h("textarea", { class: "ink-tt", rows: "2", placeholder: "Topic, or what you're stuck on (empty: start where my notes say I'm weakest)" });
  const go = () => {
    if (!course) { menu.querySelector(".ink-tc").focus(); return; }
    try { localStorage.setItem(LASTC, course); } catch (e) {}
    const t = topic.value.trim().replace(/\s+/g, " ").slice(0, 400);
    ask(th, `@sonnet [board: tutor] ${course}: ${t || "start where my notes say I'm weakest"}. Teach me on this whiteboard, sheet ${sid}. Read \`hive help tutor\` first.`);
    shut(); topic.value = "";
  };
  topic.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } });
  menu.append(h("div", { class: "ink-tc-r" }, ...chips), topic,
    h("div", { class: "ink-tm-f" }, h("span", {}, "A new tutor starts on this sheet, on a fast model, using your course notes."), button("Start", go, { kind: "primary", size: "s" })));
  // Tutor: with an answer to show it opens and shuts the reply card (live.js; the card's "Course" starts a new tutor); with none
  // yet, it opens the course picker, so a fresh sheet is one tap from a tutor
  const open = h("button", { type: "button", class: "ink-tutor-b", "aria-label": tr("Tutor"), "aria-expanded": "false" }, icon("chat", { cls: "ink-tutor-ic" }), h("span", {}, tr("Tutor")));
  // with an answer on the sheet the card's code titles the button (show or hide, and whose answer); a fresh sheet's says what a tap starts
  const tip = () => { if (!sheet.reply?.has()) open.title = tr("Start a tutor on this sheet: pick a course and a topic"); };
  open.onclick = () => { if (!menu.hidden) return shut(); if (sheet.reply?.has()) sheet.reply.toggle(); else openM(); tip(); };
  open.addEventListener("pointerenter", tip, { signal: sig }); open.addEventListener("focus", tip, { signal: sig });
  const openM = () => {
    sheet.reply?.shut?.(true);   // the picker opens where the card was: one at a time
    menu.hidden = false; open.setAttribute("aria-expanded", "true"); (menu.querySelector('.ink-tc[aria-pressed="true"]') || topic).focus({ preventScroll: true });
  };
  const shut = () => { if (menu.hidden) return; menu.hidden = true; open.setAttribute("aria-expanded", String(!!sheet.reply?.shown())); };
  sheet.tutorMenu = openM;
  addEventListener("pointerdown", e => { if (!menu.hidden && !menu.contains(e.target) && !e.target.closest?.(".ink-tutor-b,.ink-course")) shut(); }, { capture: true, signal: sig });
  addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { e.preventDefault(); e.stopPropagation(); shut(); open.focus({ preventScroll: true }); } }, { capture: true, signal: sig });
  const cell = h("div", { class: "ink-tutor", role: "group", "aria-label": tr("Tutor") }, open, h("hr"), row, menu);
  dock.append(cell);
  tip(); dispatchEvent(new CustomEvent("ink:tutorbar", { detail: { sid } }));
  const name = () => { const w = tutorOf(th, sid); row.title = w ? tr(`Asks ${capFirst(agentLabel(w) || w)}`) : tr("Start a tutor first, or these go to the chat's agent"); };
  name(); addEventListener("ink:change", name, { signal: sig });

  // ---- watch: a glance after a real stall, not after every pause ----
  // Replayed against the person's own writing on ZX1 (16 sends, 751 strokes, 2026-12-01): they send about 2.7 s after a step's last
  // stroke, so a check on a pause is never sooner than Send; and they pause over 4 s mid-step 38 times. A 4 s check woke the tutor
  // 43 times for 16 sends, 27 of them on half-written work. A 15 s stall after at least 10 new strokes: 8 glances, each where they
  // stuck (projects/ink-board, 2026-12-02).
  const STALL = 15000, MIN = 10;
  let t = 0, sentN = 0;
  addEventListener("ink:change", e => {
    if (!autoOn() || (e.detail && e.detail.th && e.detail.th !== th)) return;
    clearTimeout(t);
    const pend = () => { const p = K.pend(th).sheets[sid]; return p ? p.strokes.length : 0; };
    if (pend() <= sentN) { sentN = Math.min(sentN, pend()); return; }
    if (pend() < MIN) return;
    t = setTimeout(function fire() {
      if (sig.aborted || !autoOn()) return;
      if (sheet.penBusy() || sheet.cur) { t = setTimeout(fire, 1000); return; }   // still writing
      if (working(th) || sheet.sending) { t = setTimeout(fire, 2000); return; }   // an answer is on its way: one at a time
      const n = pend(); if (n <= 0) return;
      sentN = 0; say("auto");
    }, STALL);
  }, { signal: sig });
  sig.addEventListener("abort", () => clearTimeout(t));
}
const autoOn = () => { try { return localStorage.getItem(AUTO) === "1"; } catch (e) { return false; } };
const setAuto = v => { try { v ? localStorage.setItem(AUTO, "1") : localStorage.removeItem(AUTO); } catch (e) {} };
