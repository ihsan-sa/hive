// The one panel over the message box (look A): what the chat is waiting for the person to answer, whether it's an agent's questions (a choose
// fence, rich/choose.js) or an approval (a `yes: …` line, approvals.js). It sits on the box and reads as one piece with it. The message itself
// keeps one slim row, which opens the panel again. The person, 1225203358d7: replies, approvals and choices "consistent and proper".
//
// It opens by itself for the newest one the person hasn't written after; an older one opens from its row. Putting it down (the – button) is
// remembered for that one only. Nothing here signs anything: Approve opens root's page, whose own press is the person's word. Back from it, the panel
// says the approval was sent until root's record has it.
import { h, tr, lit } from "../core/dom.js";
import { S, can, emit } from "../core/store.js";
import { agentLabel, capFirst, inConversation, agentish } from "../core/model.js";
import { fencesIn } from "../rich/choose_parse.js";
import { chooseOpen, questionPane, DOCK } from "../rich/choose.js";
import { pendingCards, yesOn, approvalState } from "./approvals.js";
import { cardOrigin, openApproval, wordButton } from "./rootword.js";
import { kindOf, actionOf, LABEL } from "./wordkind.js";
import { button } from "./kit.js";
import { foldButton, foldLine, rowKeys, approvedSay } from "./optrow.js";
import { lookA } from "./looka.js";

const OPEN = new Map();   // conversation -> id of the item the person opened from its row
const DOWN = new Set();   // items put down with the – button
const redraw = () => emit({ dock: true });

/** Every question and approval still open in thread th, oldest first: [{id, p, kind: "choose"|"word", …}]. */
export function openItems(th) {
  const t = S.threads.get(th); if (!t) return [];
  const out = !cardOrigin() ? [] : pendingCards(th).map(c => ({ id: c.p.id, p: c.p, kind: "word", line: c.line, yes: yesOn(c.p) })).filter(x => x.yes?.state !== "checking" || x.yes.just);
  for (const p of t.posts) {
    if (!agentish(p.from) || !String(p.text || "").includes("choose")) continue;
    for (const f of fencesIn(p.text)) if (chooseOpen(p, f.code, f.d)) { out.push({ id: p.id + ":" + f.code.length, p, kind: "choose", ...f }); break; }   // one at a time: the post's next fence follows once this one is answered
  }
  return out.sort((a, b) => a.p.t - b.p.t);
}
/** What the panel holds for th now, or null: the one opened from its row, else the newest, while the person hasn't written since or it still counts as
 *  waiting for them (needs: the post ids of the thread's open asks), or what they wrote is a typed "yes" to it, which approves nothing. */
export function docked(th, needs = null) {
  if (!th || !lookA() || !S.app.app || !can("post")) return null;
  const all = openItems(th); if (!all.length) return null;
  const want = all.find(x => x.yes?.just) || all.find(x => x.id === OPEN.get(th)); if (want) return { ...want, n: all.length };
  const t = S.threads.get(th), mine = t.posts.findLast(p => p.from === "person"), last = all.at(-1);
  const x = !mine || mine.t <= last.p.t ? last : all.find(x => x.yes?.q === mine) || (needs ? all.findLast(x => needs.has(x.p.id)) : null);
  return x ? { ...x, n: all.length } : null;
}
export const isDown = d => DOWN.has(d.id);
/** Is the panel showing post p's own question or approval now? */
export const dockHas = p => { const d = docked(p.th); return !!(d && d.p.id === p.id && !DOWN.has(d.id)); };
/** What the panel shows for th, in a word: a message's row is redrawn when it changes (views/comms.js refreshHeads). */
export const dockSig = th => { const d = docked(th); return d ? d.id + (DOWN.has(d.id) ? "-" : "+") + d.n + (d.yes?.just ? "!" : "") : ""; };
/** Open the panel on a post's own question or approval (its row in the chat). */
export function openDock(p, kind, code) {
  const x = openItems(p.th).find(x => x.p.id === p.id && x.kind === kind && (!code || x.code.trim() === code.trim())); if (!x) return false;
  OPEN.set(p.th, x.id); DOWN.delete(x.id); redraw();
  requestAnimationFrame(() => document.querySelector(".dock :is(.qp-o.on,.qp-o,.qp-go)")?.focus({ preventScroll: true }));
  return true;
}
DOCK.on = p => !!(lookA() && S.app.app && can("post") && p && document.querySelector(`.cm-msgs[data-key="${CSS.escape("m:" + p.th)}"]`));
DOCK.open = openDock;

const down = x => foldButton(() => { DOWN.add(x.id); redraw(); });
function wordPane(x) {
  const k = kindOf(x.line)[0]; if (!wordButton(x.p)) return null;   // nowhere to give a word on this Hive
  const sent = x.yes?.just ? approvalState(x.p) : "";
  return h("div", { class: "qp", role: "group", "aria-label": tr("Approval"), "data-kind": "word", "data-key": x.id },
    h("div", { class: "qp-h" }, h("div", { class: "qp-q", dir: "auto" }, lit(actionOf(x.line))), sent ? null : h("div", { class: "qp-nav" }, down(x))),
    h("div", { class: "qp-f" }, sent ? approvedSay(sent)
      : [h("span", { class: "qp-say" }, x.yes ? tr("Not approved yet.") : inConversation(x.p.th, () => tr(`${capFirst(agentLabel(x.p.from))} is waiting for your OK`))),
        button("Not now", () => { DOWN.add(x.id); redraw(); }, { kind: "quiet", size: "s", cls: "qp-no" }),
        button(LABEL[k], () => openApproval(x.p.th, x.line), { kind: "primary", size: "s", cls: "qp-go" })]));
}

/** The panel, or null. Put down, it is one line on the box. */
export function dock(d) {
  if (!d) return null;
  if (DOWN.has(d.id) && !d.yes?.just) return h("section", { class: "dock", "data-key": "dock:" + d.p.th, "data-down": "", "aria-label": tr("Needs you") },
    foldLine(lit(d.kind === "word" ? actionOf(d.line) : d.d.title || d.d.questions[0].q), () => openDock(d.p, d.kind, d.code), "fold:" + d.id));
  const pane = d.kind === "word" ? wordPane(d) : questionPane(d.p, d.code, d.d, { end: down(d), redraw });
  return pane && h("section", { class: "dock", "data-key": "dock:" + d.p.th, "aria-label": tr("Needs you"), onkeydown: rowKeys }, pane);
}
