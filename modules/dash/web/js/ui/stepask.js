// The Hive's own message about a script an agent wants to run outside its sandbox (core/broker.py ask_person): Approve and Deny right under the
// script. The broker takes one line, `approve step CODE`, and nothing else; "Approved." runs nothing (projects/everyday E491, E492). So a press
// sends exactly the line that message ends on. Only that message gets the buttons: from the Hive itself (`starter`, which the broker keeps an
// agent in a sandbox from posting as) and in the broker's whole shape, start and end. An agent's post that copies it gets none.
import { h } from "../core/dom.js";
import { S, can, emit } from "../core/store.js";
import { clock, now, DAY } from "../core/format.js";
import { button, icon } from "./kit.js";
import { answer, answerFor, actions, notSent } from "./composer.js";
import { boxOrigin } from "./rootbox.js";

const HEAD = /^Can (\S+) run a script on the computer this Hive runs on\?\n/;
const TAIL = /\n```\n(?:[^`\n]*\n)+\nTo say yes, send this line in this chat, exactly as it is: `(approve step ([0-9a-f]{6}-[0-9a-f]{8}))`\nTo say no: `(deny step \2)`\nIf you don't answer within a day, it won't run\.\s*$/;
const CUT = /\n\.\.\. \(\d+ more characters: the whole script is in the attached file\)$/;
const LINES = /To say yes, send this line in this chat, exactly as it is: `[^`\n]+`\nTo say no: `[^`\n]+`\n(?=[^\n]*\s*$)/;
const READ = new Set();   // messages whose script is too long for them, once its whole file was on the screen here
const SEEN = new Map();   // post id -> {t, v}: the text is read once

/** What the broker's message p asks: {who, yes, no, code, cut}, or null for any other post. cut: the message holds only the script's start. */
export function stepAsk(p) {
  if (!p || p.from !== "starter" || p.via || !(p.to || p.men || []).includes("person")) return null;
  const t = String(p.text || ""), had = SEEN.get(p.id);
  if (had && had.t === t) return had.v;
  const a = HEAD.exec(t), z = a && TAIL.exec(t);
  const v = z ? { who: a[1], yes: z[1], no: z[3], code: z[2].toLowerCase(), cut: CUT.test(t.slice(0, z.index)) } : null;
  SEEN.set(p.id, { t, v }); return v;
}
/** Whether a press here counts. The broker reads a plain post of the owner's: a limited sign-in's is marked, and with root's signed box on the page can't post. */
const mayPress = () => can("post") && !boxOrigin() && !(S.app && (S.app.guest || (S.app.mode && S.app.mode !== "full")));
/** The message with its two lines to send taken out, where the buttons stand in for them. */
export const stepText = (p, t) => (stepAsk(p) && mayPress() ? t.replace(LINES, "") : t);

const lineOf = q => (q.from === "person" && !q.via ? /^\s*(approve|deny) step ([0-9a-f]{6}-[0-9a-f]{8})\s*$/im.exec(q.text || "") : null);
/** Where the ask stands: {key: "open"}, {key: "yes"|"no", t} once the person's line is there, {key: "newer"} when the Hive asked again below,
 *  {key: "over"} once the Hive said how it ended or its day has passed. */
export function stepState(p) {
  const a = stepAsk(p); if (!a) return null;
  const id = a.code.slice(0, 6), all = (S.threads.get(p.th) || {}).posts || [], after = all.slice(all.findLastIndex(q => q.id === p.id) + 1);   // by place, not time: the Hive can ask again in the same second as a yes to its first ask
  if (after.some(q => (stepAsk(q) || {}).code === a.code)) return { key: "newer" };
  for (const q of after) { const m = lineOf(q); if (m && m[2].toLowerCase() === a.code) return { key: m[1].toLowerCase() === "approve" ? "yes" : "no", t: q.t }; }
  if (now() - p.t > DAY || after.some(q => q.from === "starter" && new RegExp(`^@\\S+ Step ${id}: `).test(q.text || ""))) return { key: "over" };
  return { key: "open" };
}
/** The newest open ask in a conversation, from this agent when one is named. */
export function openStep(th, who = null) {
  const ps = (S.threads.get(th) || {}).posts || [];
  for (let i = ps.length - 1; i >= 0 && now() - ps[i].t <= DAY; i--) { const a = stepAsk(ps[i]); if (a && (!who || a.who === who) && stepState(ps[i]).key === "open") return ps[i]; }
  return null;
}
const keyOf = p => "step:" + p.id;
/** What the open asks' presses stand at, so the page redraws when one goes out or fails (message.js marksSig). */
export const stepSig = () => { let s = "|" + READ.size; for (const [id, x] of SEEN) if (x.v) { const it = answerFor("step:" + id); if (it) s += id + it.state + (notSent(it) ? "f" : ""); } return s; };

/** Approve and Deny, or what became of them. read(shown) opens the script's file and calls shown once all of it is on the screen. null for other posts and where a press wouldn't count. */
export function stepBar(p, read) {
  const a = stepAsk(p); if (!a || !mayPress()) return null;
  const st = stepState(p), it = st.key === "open" ? answerFor(keyOf(p)) : null, bar = (...kids) => h("div", { class: "msg-step" }, kids);
  const said = (yes, more) => h("p", { class: "meta", role: "status" }, icon(yes ? "check" : "close"), " ", h("span", null, `${yes ? "Approved" : "Denied"} · ${more}`));
  if (st.key === "yes" || st.key === "no") return bar(said(st.key === "yes", clock(st.t)));
  if (st.key !== "open") return bar();
  if (it) return notSent(it)
    ? bar(h("span", { class: "meta", role: "status" }, `Couldn't send ${it.dec.yes ? "Approved" : "Denied"}${it.err ? ": " + it.err : ""}`),
      button("Retry", () => actions.retry(it), { size: "s" }), button("Undo", () => actions.takeBack(it), { size: "s", kind: "quiet" }))
    : bar(said(it.dec.yes, it.state === "sent" ? "Sent" : "Sending…"));
  const press = yes => () => { if (!answerFor(keyOf(p)) && stepState(p).key === "open") answer(p.th, yes ? a.yes : a.no, { dec: { k: keyOf(p), yes } }); };
  const unread = a.cut && !READ.has(p.id);
  return bar(unread ? button("Read the whole script", () => read(() => { READ.add(p.id); emit({ drafts: true }); }), { size: "s", kind: "primary", cls: "step-read" })
    : button("Approve", press(true), { size: "s", kind: "primary", cls: "step-yes", icon: "check", title: "Approve: the script runs once" }),
    button("Deny", press(false), { size: "s", cls: "step-no", icon: "close", title: "Deny: the script doesn't run" }));
}
