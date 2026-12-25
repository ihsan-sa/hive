// A plan fence: a long job's stages as a checklist, each marked done (a tick), on now (a live dot), not started (an empty ring) or stuck,
// with "Stage 2 of 4" at the top (post 120201188aec, the ideas list item 2). The agent posts it again as the job moves; an older plan
// in the same conversation says "Updated below" and folds to its top line, so the newest one is the one read. The chat's head reads the
// newest too (comms.js planHead).
import { h, tr, lit } from "../core/dom.js";
import { S, subscribe } from "../core/store.js";
import { icon } from "../ui/icons.js";
import { statusDot } from "../ui/kit.js";
import { codeBlock } from "./code.js";
import { sigOf } from "./math.js";
import { parsePlan, planAt } from "./plan_parse.js";

const postOf = el => { const m = el && el.closest && el.closest("article.msg"); return m ? S.byId[m.dataset.key] : null; };
/** A later post in p's conversation with a plan fence of the same title (or both untitled). */
function newerPlan(p, title) {
  const t = p && S.threads.get(p.th); if (!t) return null;
  const re = /(^|\n)```plan[^\n]*\n([\s\S]*?)\n```/g;
  for (const x of t.posts) {
    if (x.t <= p.t || x.id === p.id) continue;
    for (const m of String(x.text || "").matchAll(re)) { try { if (parsePlan(m[2]).title === title) return x; } catch (e) { /* not one */ } }
  }
  return null;
}
export const stageWords = a => (a.finished ? tr("All stages done") : tr(`Stage ${a.i + 1} of ${a.n}`));

const MARK = { done: () => icon("check"), now: () => statusDot("working", { live: true }), stuck: () => h("span", { class: "rc-pl-x" }, "!"), todo: () => h("span", { class: "rc-pl-o" }) };
const SAY = { done: "done", now: "on now", stuck: "stuck", todo: "not started" };

export function planCard(code) {
  let d;
  try { d = parsePlan(code); } catch (e) { return codeBlock("plan", null, code); }
  const a = planAt(d);
  const root = h("div", { class: "rc-buy rc-pl", role: "group", "data-block": "plan", "data-own": "", "data-sig": sigOf(code), "data-keep": "data-old", "aria-label": `${tr("Plan")}${d.title ? ": " + d.title : ""}, ${stageWords(a)}` });
  // data-own (choose.js): a redraw of the conversation morphed a fresh, unplaced copy's unfolded stages onto this card, and the poll's
  // repaint saw nothing new and left them. Owned, it keeps what it drew (and its data-old, which morph would strip); drawn catches a changed fence that still swapped the inside.
  let shown, drawn;   // the newer post this card folds under ("" for none), so a poll that changes nothing leaves it alone
  function paint() {
    const p = postOf(root), later = p && newerPlan(p, d.title), key = later ? later.id : "";
    if (key === shown && root.firstChild === drawn) return;
    shown = key;
    root.toggleAttribute("data-old", !!later);
    const chip = later ? tr("Updated below") : stageWords(a);
    root.replaceChildren(
      h("div", { class: "rc-buy-top" }, h("span", { class: "rc-buy-chip" }, chip), h("span", { dir: "auto" }, lit(d.title || tr("Plan"))),
        !later && !a.finished ? h("span", { class: "num" }, `${a.done}/${a.n} ${tr("done")}`) : null),
      later ? "" : h("ol", { class: "rc-pl-l" }, d.stages.map((s, i) => h("li", { "data-state": s.state, "aria-current": i === a.i ? "step" : null },
        h("span", { class: "rc-pl-m", title: tr(SAY[s.state]) }, MARK[s.state]()),
        h("span", { class: "rc-pl-n" }, h("span", { class: "vh" }, tr(SAY[s.state]) + ": "), lit(s.name), s.note ? h("span", { class: "rc-pl-note" }, lit(s.note)) : null)))));
    drawn = root.firstChild;
  }
  paint();
  requestAnimationFrame(paint);   // once in its message it can see whether a newer plan follows
  // A newer plan can land while the conversation is open (the list only appends), so each poll looks again; a card that has left the page (or never reached it) lets go.
  let seen = 0; const off = subscribe(w => { if (!w || !w.live) return; if (root.isConnected) { seen = -1; paint(); } else if (seen < 0 || ++seen > 3) off(); });
  return root;
}
