// The one place a question is answered in its chat (look A): the words, when it was asked, and the same buttons its row has on every other page,
// over the message box. The strip's "waits for your answer", the open list and the side panel's section stand down for what it shows (12250307cc28).
import { h, tr } from "../core/dom.js";
import { S, can, emit } from "../core/store.js";
import { threadFilling } from "../core/oldtext.js";
import { agentish, agentLabel, capFirst, inConversation, oneAsk, askOn, lineOf, stepLine, displayText } from "../core/model.js";
import { mdPlain } from "../core/format.js";
import { waitsIn, asksThem, opensAt } from "../core/needs.js";
import { answerer, lineText, rowLift } from "../views/comms.js";
import { decideBar, needKind, picksToo } from "./quick.js";
import { ownBar } from "./threadmeta.js";
import { pickBar, picked, pickSent } from "./pick.js";
import { button } from "./kit.js";
import { foldButton, foldLine, rowKeys } from "./optrow.js";
import { when } from "./when.js";
import { lookA } from "./looka.js";

const AT = new Map();     // conversation -> key of the question shown, when there are several
const WANT = new Map();   // conversation -> the message a link opened it at, until the question asked there is on the card
const DOWN = new Set();   // questions folded to one line on the box
const FULL = new Set();   // questions opened past their four lines
// not the row's own number (w.nth): that is its place in the list, which a newer question changes
const keyOf = (w, all) => { const k = w.key || w.th + ":" + (w.post || w.src); return all.some(o => o !== w && o.post === w.post) ? k + ":" + String(w.text || "").slice(0, 80) : k; };
const long4 = t => t.length > (innerWidth < 640 ? 170 : 340);   // about four lines of the card at this width
/** The question without the options written into it, "Which order? (a) both, (b) one": they are rows of their own under it. */
const stem = t => { const m = /^(.{12,}?)[\s:,;–-]*(?:^|[\s:])\(?([a1])[).]\s.+?[\s,;]\(?(b|2)[).]\s/is.exec(t); return m && "a1".indexOf(m[2].toLowerCase()) === "b2".indexOf(m[3].toLowerCase()) ? m[1] + (/\?\s*$/.test(t) && !/[?.!]$/.test(m[1]) ? "?" : "") : t; };
/** The post that asks: the one the row stands on, or the one it opens (a row from the asks register has the person's own message as its post). */
const askOf = x => (x.st && x.st.post && x.st.post.id) || opensAt(x.w) || null;

/** The questions the card shows for a conversation: [{key, id, x}], those in the count first. [] where it doesn't show (the classic look, no way to
 *  post, the list not read yet). A request the approval card says more about (threadmeta.js ownBar) is left to that card. */
export function chatAsks(th) {
  if (!th || !lookA() || !can("post")) return [];
  const held = new Set(can("stop") ? (S.approvals || []).filter(a => a.thread === th && a.state === "pending" && a.post && ownBar(a)).map(a => a.post) : []);
  const open = waitsIn(th).filter(x => x.w && (x.where === "now" || x.where === "older") && asksThem(x.st) && !held.has(askOf(x)) && !held.has(x.w.post)
    && !pickSent(askOf(x)));   // answered here with one tap: the message shows the answer
  const all = open.map(x => x.w);
  return [...open.filter(x => x.where === "now"), ...open.filter(x => x.where === "older")].map(x => ({ key: keyOf(x.w, all), id: askOf(x), x }));
}
/** Does the card already show what this post asks? */
export const cardHas = (asks, p) => asks.some(a => a.id === p.id || a.x.w.post === p.id || (stepLine(p) && oneAsk(askOn([a.id, a.x.w.post], mdPlain(a.x.text).replace(/^[^:]{0,60}:\s*/, "")), lineOf(p))));
/** The asking message keeps no second set of answer buttons while the card has them; one already tapped there keeps its countdown and Undo. */
export function hushPicks(box, asks) {
  for (const el of box.querySelectorAll(".msg [data-pick]")) el.toggleAttribute("data-dup", !picked({ id: el.dataset.pick }) && asks.some(a => a.id === el.dataset.pick));
}

/** A link opened th at this message (js/app.js route): the card starts on the question asked there, as the row on the list did, once the list is read. */
export function askAt(th, post) { WANT.set(th, post); emit({ dock: true }); }
/** The message that asks is still on its way (the board's older part, or the rest of its words). Its own choices may differ from the list's: drawn first from the list, the rows changed under
 *  the finger, and a press on Other landed on "Not sure, you decide" (2027-01-01). The card waits for it, as the conversation does; a read that fails ends the wait (store.js, oldtext.js). */
const coming = (th, id) => { const p = S.byId[id]; return !!id && (p ? !!p.cut && threadFilling(p.th || th) : !S.history && !S.offline); };
export function askCard(th, asks, { jump }) {
  if (!asks.length || asks.some(a => coming(th, a.id))) return null;
  const want = WANT.get(th), hit = want && asks.find(a => a.id === want || a.x.w.post === want || opensAt(a.x.w) === want);
  if (hit) { AT.set(th, hit.key); WANT.delete(th); }
  const i = Math.max(0, asks.findIndex(a => a.key === AT.get(th))), n = asks.length, { key, id, x } = asks[i], w = x.w, go = d => () => { WANT.delete(th); AT.set(th, asks[(i + d + n) % n].key); emit({ needs: true, dock: true }); };
  AT.set(th, key);
  const p = (id && S.byId[id]) || null, who = (x.st && x.st.who) || (p && agentish(p.from) ? p.from : null);
  const lift = rowLift({ text: x.text, say: x.say }).text, whole = x.src === "live" && !x.say ? lift.replace(/^[^:\n]{0,60}:\s*/, "") : lift, kind = needKind(w), text = kind === "choice" ? stem(whole) : whole, long = long4(text), full = FULL.has(key);
  const sec = (...kids) => h("section", { class: "ask-card dock", "data-key": "ask:" + th, "data-down": DOWN.has(key) ? "" : null, "aria-label": tr("Needs you"), onkeydown: rowKeys }, ...kids);
  if (DOWN.has(key)) return sec(foldLine(lineText(text.length > 160 ? text.slice(0, 160) : text, { pill: false }), () => { DOWN.delete(key); emit({ dock: true }); }, "fold:" + key));
  const own = p && agentish(p.from) && picksToo(w, p) ? pickBar({ ...p, disp: displayText(p) }, { cls: "ask-pk" }) : null;
  // the time ends the question, small and grey, and goes to the message that asks. Only a long question keeps a line of its own for it, with Read more
  const at = !x.t ? null : p && p.th === th ? h("button", { class: "ask-show", type: "button", title: tr("Show this message in the conversation"), onclick: () => jump(id) }, when(x.t)) : when(x.t);
  return sec(h("div", { class: "ask-in qp", "data-key": key, "data-asks": id },
    h("div", { class: "qp-h" }, h("p", { class: "ask-q qp-q", dir: "auto", "data-long": long && !full ? "" : null, "data-para": text.length > 80 ? "" : null, title: who ? inConversation(th, () => capFirst(agentLabel(who))) : null }, lineText(text, { pill: false }), long ? null : [" ", at]),
      h("div", { class: "qp-nav ask-n" }, n > 1 ? [button("Previous question", go(-1), { kind: "icon", size: "s", icon: "chevron-left", cls: "ask-prev" }), h("span", { class: "qp-n num" }, tr(`${i + 1} of ${n}`)),
        button("Next question", go(1), { kind: "icon", size: "s", icon: "chevron-right", cls: "ask-next" })] : null, foldButton(() => { DOWN.add(key); emit({ dock: true }); }))),
    long ? h("div", { class: "qp-note ask-h" }, at, button(full ? "Show less" : "Read more", () => { full ? FULL.delete(key) : FULL.add(key); emit({ needs: true, dock: true }); }, { kind: "quiet", size: "s", cls: "ask-more" })) : null,
    own, decideBar(w, answerer(w), { panel: true })));
}
