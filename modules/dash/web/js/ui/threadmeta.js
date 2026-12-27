// What the person keeps about a thread, and what's open for them in one (the person, 2026-11-04, posts 110401090fd2 and 11040112fc7b).
// Pin, rename, archive, important, likely not needed: stored by the dash in ~/.hive/thread-meta.json via /api/thread-meta, not on the board. S.threadMeta mirrors it.
// The "Open for you" card: at the end of a thread, what agents asked of the person that they haven't answered or had on screen, so they needn't read back.
import { h, tr, lit } from "../core/dom.js";
import { S, can, OUTSIDE, post, loadThreadMeta, emit } from "../core/store.js";
import { isAgent, threadTitle, FOR_YOU, ASK_FOR, agentLabel, capFirst, inConversation, isOver, oneAsk, lineOf, stepLine, stepAnswered, gaveWay } from "../core/model.js";
import { ago, short, mdPlain } from "../core/format.js";
import { button, empty, icon, copyPress } from "./kit.js";
import { focusOf, focusName } from "../core/foci.js";
import { href } from "../core/router.js";
import { confirm } from "./dialog.js";
import { boxOrigin, boxTakes, boxYes } from "./rootbox.js";
import { openPostApproval, justApproved } from "./rootword.js";
import { sideOn } from "./chatlook.js";
import { lookA } from "./looka.js";

export const meta = th => (S.threadMeta && S.threadMeta[th]) || {};
export const pinned = th => !!meta(th).pin;
/** Marked important by an agent (`hive important`) or by the person. */
export const important = th => !!meta(th).important;
/** Marked likely not needed by the person any more, by an agent (`hive fade`, or the importance pass) or by them: greyed in the list, still there to
 *  open and write in (the person, 11052134bd83). It holds until something after the mark is from the person or for them. Pinned and important ones are never greyed. */
export function faded(th) {
  const m = meta(th), f = m.faded; if (!f || m.pin || m.important) return false;
  const d = S.threads.get(th); if (!d) return true;
  const from = Math.floor(f / 1000) * 1000;   // posts are stamped to the second and a person's mark to the ms: a message in the same second still counts as after it
  for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t >= from; i--) { const p = d.posts[i]; if (OUTSIDE.has(p.from) || (isAgent(p.from) && waitsFor(p))) return false; }
  return true;
}
/** An agent's post that is for the person, and whose ask isn't over. */
const waitsFor = p => (p.men.includes("person") || !!forYouLine(p)) && !isOver(p.id);
/** Archived by hand or by age, and nothing new for the person since: a post for them brings it back to the list by itself.
 *  An agent's @person or For you: line after the person's last word holds it in the list. By age, as Slack's channels do: quiet for 1 day when it was a short one-off, 7 when it ran longer (4+ posts). Pinned ones stay,
 *  and so does one the person took back out (counted from then). */
export const QUIET_DAYS = d => (d.posts.length > 3 ? 7 : 1);
// Asked once per thread per focus per draw, and each answer can walk a whole thread, so an answer is kept until the thread gets a post, its marks change or the minute turns.
const archivedSeen = new Map();   // S.over is part of the key: an ask closing can let a chat go
export function archived(th) {
  const mark = S.threadMeta && S.threadMeta[th], n = S.threads.get(th)?.posts.length ?? -1, min = Math.floor(Date.now() / 6e4), k = archivedSeen.get(th);
  if (k && k.mark === mark && k.n === n && k.min === min && k.over === S.over) return k.v;
  const v = archivedNow(th); archivedSeen.set(th, { mark, n, min, over: S.over, v }); return v;
}
function archivedNow(th) {
  const m = meta(th), d = S.threads.get(th); if (m.pin) return false;
  let a = m.archived;
  if (!a) {
    if (!d || !d.posts.length) return false;
    const last = Math.max(d.posts.at(-1).t, m.back || 0);
    if (Date.now() - last < QUIET_DAYS(d) * 864e5) return false;
    a = last;
    for (let i = d.posts.length - 1; i >= 0 && !OUTSIDE.has(d.posts[i].from); i--) if (isAgent(d.posts[i].from) && waitsFor(d.posts[i])) return false;   // still waiting on the person (a For you: line too: the replay of 2026-11-09 found 12 archived unanswered)
  }
  if (!d) return true;
  for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > a; i--) { const p = d.posts[i]; if (isAgent(p.from) && waitsFor(p)) return false; }
  return true;
}

/** Change it here at once, then on the server; the next poll puts back what the server has. */
export async function setMeta(th, patch) {
  const was = S.threadMeta[th], next = { ...(was || {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "title") { if (v && v.trim() && v.trim() !== th) next.title = v.trim(); else delete next.title; }
    else if (k === "important" || k === "faded") { const off = k === "faded" ? "fadeOff" : "impOff"; if (v) { next[k] = Date.now(); delete next[off]; } else { delete next[k]; next[off] = Date.now(); } }
    else if (v) { next[k] = Date.now(); delete next[k === "pin" ? "archived" : "pin"]; if (k === "archived") delete next.back; }
    else { delete next[k]; if (k === "archived") next.back = Date.now(); }
  }
  S.threadMeta = { ...S.threadMeta }; if (Object.keys(next).length) S.threadMeta[th] = next; else delete S.threadMeta[th];
  S.ver++; emit({ names: true });
  try { await post("/api/thread-meta", { thread: th, ...patch }); }
  catch (e) { if (S.threadMeta[th] === (Object.keys(next).length ? next : undefined)) { S.threadMeta = { ...S.threadMeta }; if (was) S.threadMeta[th] = was; else delete S.threadMeta[th]; S.ver++; emit({ names: true }); } throw e; }   // back as it was at once: with the server down the read below brings nothing
  finally { loadThreadMeta(); }
}

export function renameDialog(th) {
  const cur = meta(th).title || "", field = h("input", { class: "input", value: cur || threadTitle(th), dir: "auto", maxlength: "80", "aria-label": "Name", autocomplete: "off" });
  const dlg = confirm({ title: "Rename this conversation", ok: "Rename", failText: "Not renamed",
    body: [h("label", { class: "field" }, h("span", { class: "field-l" }, "Name"), field),
      h("p", { class: "meta" }, "Only the dash shows this name. Agents still see its id on the board, ", h("code", null, th), ". Leave it empty to go back to the usual name.")],
    onOk: () => setMeta(th, { title: field.value }) });
  queueMicrotask(() => { field.focus(); field.select(); });
  return dlg;
}

// ---- the "Open for you" card ----
// Only what an agent marks for the person: a line starting "For you:" (110401502e1a). The card shows that line, not the message's first words.
const FOR = FOR_YOU;   // one regex for the card and for postKind (core/model.js)
export const forYouLine = p => { const m = FOR.exec((p && p.text) || ""); return m ? short(mdPlain(m[1]).replace(/\s+/g, " ").trim(), 220) : ""; };
const sentence = s => /^[a-z]+[\s,]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;   // "send the email above" is a line of its own on the card
const asks = p => /\?["')]*\s*$/.test(forYouLine(p));
const DONE_KEY = "hive.comms.cardDone", SAW_KEY = "hive.comms.cardSeen";
const load = k => { try { return JSON.parse(localStorage.getItem(k) || "{}") || {}; } catch (e) { return {}; } };
export const doneFor = th => load(DONE_KEY)[th] || "";
function setDone(th, id) { try { const m = load(DONE_KEY); m[th] = id; localStorage.setItem(DONE_KEY, JSON.stringify(m)); } catch (e) { /* this page only */ } }
let saw = null, sawRaw = null;   // read again when another tab (or a test) changed it
function sawIt(id) { let raw = null; try { raw = localStorage.getItem(SAW_KEY); } catch (e) { /* none */ } if (raw !== sawRaw || !saw) { sawRaw = raw; saw = new Set(Object.keys(load(SAW_KEY))); } return saw.has(id); }
/** These messages have been on screen: they leave the card. Kept in this browser, the newest 400. */
export function markSeen(ids) {
  const add = ids.filter(id => !sawIt(id)); if (!add.length) return false;
  try { const m = load(SAW_KEY), t = Date.now(); for (const id of add) m[id] = t; const keep = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 400); localStorage.setItem(SAW_KEY, JSON.stringify(Object.fromEntries(keep))); } catch (e) { /* this page only */ }
  saw = null; return true;
}

/** What's open for the person in a thread: every step an agent's "For you:" line asked for in the last week that isn't over, that no message of theirs has answered (model.js answersAsk) and its
 *  agent hasn't since put another way (gaveWay), and that they haven't had on screen. Two that ask for one act show once, as the one that says more. "Got it" puts away what was there then. */
export function openFor(th, { seen = true } = {}) {
  const d = S.threads.get(th); if (!d) return null;
  const put = S.byId[doneFor(th)], cut = Math.max(Date.now() - ASK_FOR, put && put.th === th ? put.t : 0), newer = new Map(), open = []; let last = null;
  for (let i = d.posts.length - 1; i >= 0 && d.posts[i].t > cut; i--) {
    const p = d.posts[i]; if (!isAgent(p.from) || !(stepLine(p) || FOR_YOU.test(p.text || ""))) continue;
    const later = newer.get(p.from) || []; newer.set(p.from, [...later, p]); last = last || p;
    if (stepLine(p) && !isOver(p.id) && !later.some(q => gaveWay(p, q)) && !stepAnswered(p)) open.push(p);
  }
  const one = [];
  for (const p of open.sort((a, b) => forYouLine(b).length - forYouLine(a).length)) if (!one.some(q => oneAsk(lineOf(p), lineOf(q)))) one.push(p);
  const items = one.filter(p => !seen || !sawIt(p.id)).sort((a, b) => asks(b) - asks(a) || b.t - a.t);
  return items.length ? { items, last: last.id } : null;   // last: the newest line, open or not, which "Got it" keeps
}

/** jump(id) shows a message in the list; answer(p) starts a reply to it. atEnd: the list sits at its end, so the newest post is on screen. */
export function openCard(th, { jump, answer, update, atEnd, shown = null }) {
  const d = S.threads.get(th), newest = d && d.posts.at(-1);
  if (atEnd && newest) markSeen([newest.id]);
  const ap = approvalCard(th, update, answer, shown);
  const o = openFor(th); if (!o || doneFor(th) === o.last) return ap;
  if (shown) { o.items = o.items.filter(p => !shown(p)); if (!o.items.length) return ap; }   // what the ask card over the box shows isn't listed again
  const q = o.items.filter(asks).length, one = lookA() && o.items.length === 1;   // one message is one row: no heading over it, and Got it at its end
  const got = button("Got it", () => { setDone(th, o.last); update(); }, { kind: "quiet", size: "s", cls: "tm-done", title: "Hide this until something new is for you" });
  const card = h("section", { class: lookA() ? "tm-card dock" : "tm-card", "data-key": "open:" + th, "data-tone": "info", "data-one": one ? "" : null, "aria-label": "Open for you" },
    one ? null : h("header", { class: "tm-card-h" }, icon("bell"), h("b", null, q ? (q > 1 ? `${q} questions for you` : "A question for you") : "For you, further up"), got),
    h("ul", { class: "tm-items" }, o.items.slice(0, 4).map(p => h("li", { "data-key": p.id, "data-ask": asks(p) ? "" : null },
      h("span", { class: "tm-who", title: S.app.app ? null : p.from }, inConversation(th, () => agentLabel(p.from))), h("span", { class: "tm-say" }, sentence(forYouLine(p))), h("span", { class: "meta" }, ago(p.t)),   // the name the chat calls it ("Agent A"), not its code (design pass 12-13 #17); only the developer look has the code, as the hover
      h("span", { class: "tm-act" },
        button("Show", () => jump(p.id), { kind: "quiet", size: "s", title: "Show this message in the conversation" }),
        can("post") ? button(asks(p) ? "Answer" : "Reply", () => answer(p), { kind: "quiet", size: "s", title: "Reply to this message" }) : null, one ? got : null)))),
    o.items.length > 4 ? h("p", { class: "meta" }, `and ${o.items.length - 4} more above`) : null);
  return ap ? h("div", null, ap, card) : card;
}

function pageRequest() { return null; }

/** Requests an agent made for a yes no warden can give (the approve ask command). The answer is always signed (the person, 11281131e5a7: "approve on
 * a post just by replying ... chat and premade yes no boxes that send signed yes no"): with root's box, Approve and Deny open it as a reply to the
 * ask post, with its Yes (a held press) and No; without it, they send "Yes" or "No" as a reply through the page's own signed send. A signed Yes or
 * No under the ask post settles the request (approval_settle, and the dash's approvals_settle). The page never sends an unsigned approval. */
const APPROVE_ERR = new Map(), APPROVE_SENT = new Map();
/** A request this card says more about than its question does: a step done in Settings, or a major change. Any other is a question of the list, and in look A its chat asks it as
 *  every other one: the question card has the list's words, time and buttons (ui/askcard.js), and this card leaves out what that one shows or the person put away. Drawn
 *  here too, its buttons were picked a second way: Approve and Deny where the list had Yes and No, and no time (J22, 1225175170b2). */
export const ownBar = a => !!(a.setup || a.major);
function approvalCard(th, update, reply, shown = null) {
  const d = S.threads.get(th), askOf = a => a.post && d && d.posts.find(p => p.id === a.post);
  const open = (S.approvals || []).filter(a => a.thread === th && a.state === "pending" && !(shown && !ownBar(a) && askOf(a) && shown(askOf(a)))), page = pageRequest(th);
  if ((!open.length && !page) || !can("stop")) return null;
  const inBox = !!(boxOrigin() && boxTakes(th));
  const answer = async (a, yes) => {
    const p = askOf(a); APPROVE_ERR.delete(th);
    if (inBox && yes && !boxYes(p) && openPostApproval(p)) return;   // the box has no Yes for this post: root's page for it, in one step
    if (inBox && reply) { reply(p, yes ? "yes" : "no"); APPROVE_SENT.set(a.id, yes ? "box" : "boxno"); update(); return; }   // the box shows its Yes and No under this reply
    try { await post("/api/post", { text: yes ? "Yes" : "No", thread: th, reply_to: p.id }); APPROVE_SENT.set(a.id, yes ? "yes" : "no"); }
    catch (e) { APPROVE_ERR.set(th, `Couldn't send that: ${e.message}. Nothing changed.`); }
    emit({ live: true }); update();
  };
  const given = a => { const p = askOf(a); return p && justApproved(th, null, p.id) ? "yes" : APPROVE_SENT.get(a.id); };   // back from root's page: approved, until the request settles
  const said = a => a.setup ? ({ boxno: "Press No in the message box to turn this down.", no: "You said no." })[APPROVE_SENT.get(a.id)] : ({ boxno: "Press No in the message box to turn this down.", box: "Press Yes in the message box and hold it, or press No.", yes: "You approved this. It closes in a moment.", no: "You said no." })[given(a)];
  return h("section", { class: lookA() ? "tm-card dock" : "tm-card", "data-key": "approve:" + th, "data-tone": "warn", "aria-label": "Approval needed" },
    h("header", { class: "tm-card-h" }, icon("bell"), h("b", null, open.length + !!page > 1 ? `${open.length + !!page} ${open.every(a => a.setup) && !page ? "steps" : "approvals"} needed`
      : open.length && open[0].setup ? "A step only you can take" : "Your approval is needed")),
    APPROVE_ERR.has(th) ? empty(APPROVE_ERR.get(th), { kind: "error" }) : null,
    h("ul", { class: "tm-items" }, null,
      open.map(a => {
      const p = askOf(a), note = said(a);
      return h("li", { "data-key": a.id },
        h("span", { class: "tm-who", title: a.from }, lookA() ? inConversation(th, () => capFirst(agentLabel(a.from))) : a.from), h("span", { class: "tm-say" }, (a.major ? "Major change: " : "") + a.why, note ? h("span", { class: "meta tm-note", role: "status" }, " " + note) : null),
        a.setup ? setupAct(a, p, answer) : h("span", { class: "tm-act" }, /^(yes|no)$/.test(given(a) || "") ? null : p && can("post")
          ? [button("Approve", () => answer(a, true), { size: "s", kind: lookA() ? "primary" : undefined, title: inBox ? "Then press Yes in the message box and hold it" : "Let the agent do this" }),
             button("Deny", () => answer(a, false), { kind: "quiet", size: "s", title: inBox ? "Then press No in the message box" : "Turn this down" })]
          : h("span", { class: "meta" }, "Answer with a reply to the request in this conversation")));
    })));
}

/** A setup card's actions (`hive approve ask --setup`, goal-to-board G4b): the step is the person's to do, not to approve, so the card has one button,
 * to the one place it's done (rec "open": #settings/buying for a JLCPCB sign-in or Link, #settings/connectors for a reach channel), and a quiet No
 * for a step they won't take. No Approve: a Yes settles nothing; the asking agent's check settles it done, and then it leaves this card and
 * Approvals here. Exported for the Approvals here panel. */
export function setupAct(a, p, answer) {
  const sent = APPROVE_SENT.get(a.id), where = String(a.place || "Settings").replace(/^Settings › /, "");
  const go = /^#settings\/[a-z0-9/-]+$/.test(a.open || "")
    ? h("a", { class: "btn tm-setup-go", "data-size": "s", href: a.open, title: `Opens ${a.place || "Settings"}. Do the step there. This card goes away once ${a.from} has checked that it's done.` }, "Open " + where)
    : h("span", { class: "meta" }, `Do it in ${a.place || "the place the request names"}.`);
  const chk = a.checked && a.checked.rc ? h("span", { class: "meta tm-note" }, " Not done yet, as of the last check.") : null;
  return h("span", { class: "tm-act" }, go, chk, sent === "no" || !p || !can("post") || !answer ? null
    : button("Won't do it", () => answer(a, false), { kind: "quiet", size: "s", title: "The agent goes on without this step" }));
}

// ---- the conversation's header (R7 step 4): the focus it is filed under, and the title menu's ways out ----
/** The focus name over the title, a link to the focus page; Misc when it has none. In the new look that last link shows "Chats", the word the way back beside it has too, so it is spoken with where it goes. */
export function threadCrumb(th) {
  const f = focusOf(th);
  return h("nav", { class: "cm-crumb", "aria-label": (lookA() ? "Project" : "Focus") },
    h("a", { href: href("focus", f || "misc"), "aria-label": !f && lookA() ? tr("Chats") + ", " + tr("Not in a project") : null, title: f ? (lookA() ? "Open the project this conversation is in" : "Open the focus this conversation is filed under") : (lookA() ? "Not in a project" : "Not filed under a focus") }, f ? lit(focusName(f)) : (lookA() ? "Chats" : "Other")),
    icon("chevron-right"));
}
/** Title menu rows: This chat (Files here where the panel keeps to files), Approvals here (approvals: {n, open}, with the count of cards waiting), Your messages in Yours, Copy link, and Share this result right under it (share, its press: a newcomer, 12-25, found it only by scrolling). close() shuts the menu. Stop the agents here comes back when the server can stop every agent in one conversation (design pass 12-13 #14: no half-built rows). */
export function titleExtras(th, { files, close, approvals, share }) {
  const row = (label, ic, fn, title, cls) => button(label, fn, { size: "s", kind: "quiet", icon: ic, title, cls });
  const link = `${location.origin}${location.pathname}${location.search}#comms/${encodeURIComponent(th)}`;
  return [
    sideOn() ? row("This chat", "sidebar", () => { close(); files(); }, "This chat: where it stands, what is new and its files", "cm-m-files")
      : row("Files here", "folder", () => { close(); files(); }, "This conversation's files, beside it", "cm-m-files"),
    approvals ? row(approvals.n ? ["Approvals here", " ", h("small", { class: "cm-m-n" }, String(approvals.n))] : "Approvals here", "shield", () => { close(); approvals.open(); },
      approvals.n ? `${approvals.n} card${approvals.n === 1 ? "" : "s"} in this conversation waiting for your approval, beside it` : "Cards in this conversation waiting for your approval, beside it", "cm-m-appr") : null,
    row("Your messages in Yours", "chat", () => { close(); location.hash = "#yours"; }, "Every exchange you had, newest first", "cm-m-yours"),
    row("Copy link", "link", (e, b) => { copyPress(b, link); }, "A link that opens this conversation", "cm-m-link"),
    share ? row("Share this result", "board", () => { close(); share(); }, "Save the conversation as one page you can post: the ask, the agents at work, the result. You see it first and can remove anything.", "cm-m-share") : null];
}
