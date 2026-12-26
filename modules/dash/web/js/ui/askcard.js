// The one place a question is answered in its chat (look A): the words, who asked and when, and the same buttons its row has on every other page,
// over the message box. The strip's "waits for your answer", the open list and the side panel's section stand down for what it shows (12250307cc28).
import { h, tr } from "../core/dom.js";
import { S, can, emit } from "../core/store.js";
import { isAgent, agentLabel, inConversation, sameAct, stepLine, displayText } from "../core/model.js";
import { mdPlain } from "../core/format.js";
import { waitsIn, asksThem, opensAt } from "../core/needs.js";
import { answerer, lineText, rowLift } from "../views/comms.js";
import { decideBar, needKind } from "./quick.js";
import { pickBar, picked, pickSent } from "./pick.js";
import { button } from "./kit.js";
import { when } from "./when.js";
import { lookA } from "./looka.js";

const AT = new Map();     // conversation -> key of the question shown, when there are several
const FULL = new Set();   // questions opened past their four lines
// not the row's own number (w.nth): that is its place in the list, which a newer question changes
const keyOf = (w, all) => { const k = w.key || w.th + ":" + (w.post || w.src); return all.some(o => o !== w && o.post === w.post) ? k + ":" + String(w.text || "").slice(0, 80) : k; };
const LONG = 280;
/** The post that asks: the one the row stands on, or the one it opens (a row from the asks register has the person's own message as its post). */
const askOf = x => (x.st && x.st.post && x.st.post.id) || opensAt(x.w) || null;

/** The questions the card shows for a conversation: [{key, id, x}], those in the count first. [] where it doesn't show (the classic look, no way to
 *  post, the list not read yet). One with an approval card of its own is left to that card. */
export function chatAsks(th) {
  if (!th || !lookA() || !can("post")) return [];
  const held = new Set(can("stop") ? (S.approvals || []).filter(a => a.thread === th && a.state === "pending" && a.post).map(a => a.post) : []);
  const open = waitsIn(th).filter(x => x.w && (x.where === "now" || x.where === "older") && asksThem(x.st) && !held.has(askOf(x)) && !held.has(x.w.post)
    && !pickSent(askOf(x)));   // answered here with one tap: the message shows the answer
  const all = open.map(x => x.w);
  return [...open.filter(x => x.where === "now"), ...open.filter(x => x.where === "older")].map(x => ({ key: keyOf(x.w, all), id: askOf(x), x }));
}
/** Does the card already show what this post asks? */
export const cardHas = (asks, p) => asks.some(a => a.id === p.id || a.x.w.post === p.id || (stepLine(p) && sameAct(mdPlain(a.x.text).replace(/^[^:]{0,60}:\s*/, ""), stepLine(p))));
/** The asking message keeps no second set of answer buttons while the card has them; one already tapped there keeps its countdown and Undo. */
export function hushPicks(box, asks) {
  for (const el of box.querySelectorAll(".msg [data-pick]")) el.toggleAttribute("data-dup", !picked({ id: el.dataset.pick }) && asks.some(a => a.id === el.dataset.pick));
}

export function askCard(th, asks, { jump }) {
  if (!asks.length) return null;
  const i = Math.max(0, asks.findIndex(a => a.key === AT.get(th))), { key, id, x } = asks[i], w = x.w;
  AT.set(th, key);   // a newer question joins the count: it never takes the place of the one being read or pressed
  const p = (id && S.byId[id]) || null, who = (x.st && x.st.who) || (p && isAgent(p.from) ? p.from : null);
  // a row made from the post itself starts with who asks, which the line above says
  const lift = rowLift({ text: x.text, say: x.say }).text, text = x.src === "live" && !x.say ? lift.replace(/^[^:\n]{0,60}:\s*/, "") : lift, long = text.length > LONG, full = FULL.has(key);
  const own = p && isAgent(p.from) && (picked(p) || needKind(w) !== "choice") ? pickBar({ ...p, disp: displayText(p) }, { cls: "ask-pk" }) : null;
  return h("section", { class: "ask-card", "data-key": "ask:" + th, "aria-label": tr("Needs you") },
    h("div", { class: "ask-in", "data-key": key, "data-asks": id },
      h("div", { class: "ask-h meta" }, h("b", null, tr("Needs you")),
        who ? h("span", { class: "ask-who", title: who }, inConversation(th, () => agentLabel(who))) : null, x.t ? when(x.t) : null,
        p && p.th === th ? button("Show", () => jump(id), { kind: "quiet", size: "s", cls: "ask-show", title: "Show this message in the conversation" }) : null,
        asks.length > 1 ? h("span", { class: "ask-n" }, h("span", { class: "num" }, `${i + 1}/${asks.length}`),
          button("Next", () => { AT.set(th, asks[(i + 1) % asks.length].key); emit({ needs: true }); }, { kind: "quiet", size: "s", cls: "ask-next", title: tr("Next question") })) : null),
      h("p", { class: "ask-q", "data-long": long && !full ? "" : null }, lineText(text, { pill: false })),
      long ? button(full ? "Show less" : "Show the whole question", () => { full ? FULL.delete(key) : FULL.add(key); emit({ needs: true }); }, { kind: "quiet", size: "s", cls: "ask-more" }) : null,
      own, h("div", { class: "ask-b" }, decideBar(w, answerer(w)))));
}
