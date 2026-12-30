// "Approvals here" (the person, 120114112db8; ab5b1's brief, 120114136f34): beside the chat, as Files here is, every card in this conversation still
// waiting for the person, with the same Approve (or Approve goal) button its post has. A card is an agent's post with a `yes: …` line (wordAsked).
// It leaves the list once it's answered: the person's post with the same line (what root's card posts on Confirm), root listing it as a goal in force,
// or a rootwarden reply that names a word file and quotes the card's words. Only the newest copy of a card counts: a later "Card N" from the same agent,
// or the same line posted again, replaces it; a later post of the agent's that withdraws it (says withdraw and names the card, in one sentence) hides it.
// A line agents put only to each other never waits for the person (toThem), nor does one that was closed (with foryou close, or core's judge: isOver).
import { h } from "../core/dom.js";
import { S, DONE_NOTE } from "../core/store.js";
import { FOR_YOU, btwParent, isOver, stepLine } from "../core/model.js";
import { clock, short, now, MIN, mdPlain } from "../core/format.js";
import { parse, threadHref } from "../core/router.js";
import { button } from "./kit.js";
import { wordAsked, linesAsked, wordButton, goalInForce, approvalLine, justApproved, THREAD_ID } from "./rootword.js";
import { kindOf, actionOf } from "./wordkind.js";
import { setupAct } from "./threadmeta.js";

const same = t => String(t || "").split(/\s+/).filter(Boolean).join(" ").toLowerCase();
const CARD_N = /^[\s*_#>]*card\s+(\d{1,3})\b/i;                       // "Card 4 of 6, …" at the start of the post
const WORD_FILE = /\d{8}T\d{6}Z-[A-Za-z0-9-]{1,60}\.txt/;              // root's writer.py names each filed word so
const WITHDRAW = /\bwithdr[ae]w(?:n|s|ing)?\b/i;
const QUOTED = /`[^`\n]*`/g;
const SENTENCE = /[.!?;][ \n]|\n/, NOT_WORD = /[^a-z0-9]/;
/** The card's own words, after yes:, yes, standing: or withdraw standing:, as same() compares them. */
const action = line => same(String(line).slice(kindOf(line)[1].length));
const said = (q, w) => String(q.text || "").trim().replace(/[.!]$/, "").toLowerCase() === w;
/** The person's approval of post id, held in root's box or pressed on root's own page: root's record names both (S.heldYes), and its words can be theirs
 *  ("Yes", "Approved", or what they added). A typed "yes" is an ordinary reply. */
const holds = (q, id) => !!S.heldYes && Object.hasOwn(S.heldYes, q.id) && S.heldYes[q.id] === id;
export const YES_WAITS = 2 * MIN;   // how long root's record may take to name a new Yes
/** The person's "yes" to post p and how it stands: {q, state} with "held" (it counts), "checking" (root's record isn't read yet, or may still name it) or
 *  "none" (it was only typed: nothing is approved). null when they haven't said yes to it. just: they pressed Approve on root's page a moment ago, and
 *  their post (q) may not be here yet. */
export function yesOn(p, posts = S.posts) {
  const ys = posts.filter(q => q.from === "person" && q.reply_to === p.id && q.th === p.th && (holds(q, p.id) || said(q, "yes") || said(q, "approved"))), q = ys.find(q => holds(q, p.id));
  if (!q && justApproved(p.th, wordAsked(p), p.id)) return { q: ys.at(-1) || null, state: "checking", just: true };
  if (q || !ys.length) return q ? { q, state: "held" } : null;
  return { q: ys.at(-1), state: !S.heldYes || now() - ys.at(-1).t < YES_WAITS ? "checking" : "none" };
}
const LONG = 40;   // a line this long is about one job wherever it's posted; "yes: merge it" can be said of two
let READ = { posts: null, from: 0, to: 0, at: new Map() };
/** Every post since p with this long line, in any conversation but a side question, where nothing counts as the person's word: the ones that ask with it and the person's own. The board is read back only as far as p, and each post once. */
function copies(line, p, posts) {
  const k = same(line); if (k.length < LONG) return [];
  if (READ.posts !== posts || READ.to > posts.length) READ = { posts, from: posts.length, to: posts.length, at: new Map() };
  const take = q => { const l = q.from === "person" ? (kindOf(q.text)[0] ? q.text : "") : wordAsked(q), x = l ? same(l) : ""; if (x.length >= LONG) READ.at.set(x, [...(READ.at.get(x) || []), q]); };
  for (; READ.to < posts.length; READ.to++) take(posts[READ.to]);
  for (; READ.from > 0 && posts[READ.from - 1].t >= p.t; READ.from--) take(posts[READ.from - 1]);
  return (READ.at.get(k) || []).filter(q => q.t >= p.t && q.id !== p.id && !btwParent(q.th)).sort((a, b) => a.t - b.t);
}
const good = q => approvalLine(q)?.dataset.tone === "good";
/** The person's approval of post p's line in another conversation: the same job, so it counts here too (12270307056c, approved in 122703078031). */
const pressElsewhere = (p, line, posts) => copies(line, p, posts).find(q => q.from === "person" && q.th !== p.th && good(q)) || null;
/** The person's own post that approved this line: the same words, or their approval of this very post, once root's record has it. */
export function pressOf(p, line) {
  const y = yesOn(p); if (y && y.state === "held") return y.q;
  return (line && (S.posts.filter(q => q.th === p.th && q.from === "person" && q.t >= p.t && same(q.text) === same(line)).find(good) || pressElsewhere(p, line, S.posts))) || null;
}
/** What stands in place of post p's Approve and Deny: "sent" (the approval is on the board), "sending" (just given on root's page), or "" (nothing given). */
export function approvalState(p) {
  const line = wordAsked(p); if (pressOf(p, line)) return "sent";
  const at = justApproved(p.th, line, p.id); if (!at) return "";
  return S.posts.some(q => q.th === p.th && q.from === "person" && q.t >= p.t && ((line && same(q.text) === same(line)) || (q.reply_to === p.id && q.t > at - MIN && (said(q, "yes") || said(q, "approved"))))) ? "sent" : "sending";
}
// What a "For you:" step can say and still ask for nothing but its post's approval: press Approve, or put its line in the box or shell that takes it. WHY is what may follow, clause by clause.
const LINE = String.raw`(?:the|this|that)(?: exact)?(?: (?:yes|access|approval))? (?:line|word)(?: (?:above|below))?(?: (?:from|in|on|of) (?:this (?:post|message)|the (?:latest |last )?(?:post|message|chat)))?`, SHELL = String.raw`(?:root's box|the (?:admin|approval) box|(?:the |root's )?(?:word )?shell(?: box)?(?: v\d)?)(?: at [\w.-]*\w)?`;
const CARD = String.raw`(?:the|this|that|root's)(?: yes)? (?:post|message|line|word|card)(?: (?:above|below))?`;
const ACT = new RegExp(`^(?:please |if yes,? )?(?:press approve(?: goal)?(?: or (?:deny|say no))?(?: (?:on|under|in) ${CARD})?|approve ${CARD}|(?:type|paste|enter|send) (?:this|it|${LINE}) in(?:to)? ${SHELL})(?=[ ,]|$)`);
const WHY = /^(?:(?:to|so|by|else|or else|for (?:the|your)|if you(?: want|'d like| would like| agree)|if .* (?:may|should)|and (?:i'll|it'll|rootwarden)) .+|if you agree|or (?:leave|ignore) it\b.*|or say no(?:thing)?\b.*|or deny)$/;
const MORE = /[(;?]|[.:!] |\b(?:then|once|after|when|first|before|until|already|you have|you've)\b|\band (?!(?:the|an?|your|i|i'll|it|it'll|rootwarden) )/;   // another step, or something they do before it
const THEIRS = /[&\u2013\u2014]| - |\b(?:plus|while|also|as well as|with your|along with|by \w+ing|needs?|has to|have to|must|(?:send|tell|reply|upload|plug|pick|choos|fill|give|bring|flash)(?:e|ing)?|type(?! (?:it|this) in)|sign(?:ing)?(?!-)|go to|so you|yours|for your part|if you (?!want|would|agree))\b|\band (?:i|it|your) |\band (?:the|an?) (?:\S+ ){1,4}(?:goes|is|are|gets|has|waits|comes) /;   // in what follows the press: something else they have to do
/** Whether this step, or a row's sentence, asks for the approval and for nothing else. No when it can't be told: an approval left waiting costs a press, one closed by mistake is lost (12270438231c). */
export function onApproval(step) {
  const t = same(mdPlain(String(step || "").replace(/`(?:yes, standing:|withdraw standing:|yes:)[^`\n]{3,}`|[\u0022\u201c]yes: [^\u0022\u201d\n]{3,}[\u0022\u201d]/gi, "the yes line"))).replace(/[\u0022\u201c\u201d]/g, "").replace(/\u2019/g, "'").replace(/\byes: line\b/g, "yes line").replace(/[.:]$/, "");
  const m = ACT.exec(t); if (!m || MORE.test(t.replace(/\bor leave it and /g, "or leave it "))) return false;
  if (THEIRS.test(t.slice(m[0].length))) return false;
  const [next, ...rest] = t.slice(m[0].length).split(",").map(x => x.trim());
  return (!next || WHY.test(next)) && rest.every(x => WHY.test(x) || (x.startsWith("or ") && onApproval(x.slice(3))));
}
const ONLY_LINE = /^\s*(?:[-*>]\s*)?`(?:yes, standing:|withdraw standing:|yes:)[^`]*`[.,]?\s*$/i;
/** The closing line agents end a post with, when it names the approval and nothing beside it: "Needs the person: Approve on deleting the old files." */
const CLOSER = /^\s*(?:needs the person|waiting|blocked)\s*:\s*(.+)$/i, NAMES_IT = /\b(?:approv(?:e|al)|word|yes)\b/i, onlyNames = l => { const m = CLOSER.exec(mdPlain(l)); const t = m ? m[1].replace(/\s*\(red \d+\)/gi, "") : ""; return NAMES_IT.test(t) && !/[,;?]|\band\b/i.test(t) && !MORE.test(same(t)); };
/** Whether the approval is all post p asks for: each of its "For you:" steps is that, and has only the line itself, or a closing line about it, under it. null when it has no such step. */
export function stepsOn(p) {
  const ls = String(p.text || "").split("\n"); let n = 0;
  for (let i = 0; i < ls.length; i++) {
    const m = FOR_YOU.exec(ls[i]); if (!m) continue;
    if (!onApproval(m[1])) return false;
    for (n++; i + 1 < ls.length && ls[i + 1].trim() && !FOR_YOU.test(ls[i + 1]); i++) if (!ONLY_LINE.test(ls[i + 1]) && !onlyNames(ls[i + 1])) return false;
  }
  return n > 0 || null;
}
/** Done, pressed on the list's row for post p's approval (k5416): the dash's line, with the post's id in it (dash.py focus_do), or the person's own "Done." to a post that asks for nothing else.
 *  The approval stops waiting; nothing is approved. A post that asks for two things keeps its Approve, as Done can't say which of them it means. */
const closes = (q, p) => linesAsked(p) < 2 && (q.from === "dash" ? DONE_NOTE.test(String(q.text || "")) && q.text.split(" The card says: ")[0].includes(`asked in message ${p.id}`) : q.from === "person" && q.reply_to === p.id && said(q, "done") && stepsOn(p));
/** The Done that closed post p's approval, or null. */
export const doneOn = p => S.posts.find(q => q.th === p.th && q.t >= p.t && closes(q, p)) || null;
/** Does this later post answer, close or withdraw the card c? */
function ends(c, q) {
  if (closes(q, c.p)) return true;
  if (q.from === "person") return same(q.text) === same(c.line) || (q.reply_to === c.p.id && (said(q, "no") || holds(q, c.p.id)));   // the box's own No, and an approval in root's record, on this post
  const t = String(q.text || "");
  if (q.from === "rootwarden" && WORD_FILE.test(t)) { const a = action(c.line), s = same(t); return s.includes(a) || s.includes(a.slice(0, 80)) || t.includes(c.p.id); }
  if (q.from !== c.p.from || !WITHDRAW.test(t)) return false;
  // One sentence has to say both: a post that withdrew other steps, then named this card as the one to press, took its Approve away (122622293de4). A quoted line is a card of its own.
  const id = c.p.id, numbered = x => c.n != null && same(x).split(NOT_WORD).filter(Boolean).some((w, i, ws) => w === "card" && +ws[i + 1] === c.n);
  return t.replace(QUOTED, x => x.includes(id) ? id : " ").split(SENTENCE).some(x => WITHDRAW.test(x) && (x.includes(id) || numbered(x)));
}
const NEEDS = /^needs the person:/im, BLANK = /<[a-z]|\bNAME\b/;   // BLANK: a form with a name still to fill in ("make E read-only in the demo Hive NAME")
/** Whether post p puts its line to the person: it names them or nobody, or has a step for them. A line agents put only to each other is one they are still wording: of 27 such lines in December the person approved none. */
const toThem = p => !(p.men && p.men.length) || p.men.includes("person") || !!stepLine(p) || NEEDS.test(p.text || "") || NEEDS.test(p.reason || "");
/** The newest copy of post p's line in another conversation that asks the person for it, or null: one that still waits there, or that they answered. One the agent took back there says nothing about p. */
const copyElsewhere = (p, line, posts) => copies(line, p, posts).findLast(q => q.from !== "person" && q.th !== p.th && q.t > p.t && toThem(q) && (openIn(q.th, posts).some(c => c.p.id === q.id)
  || pressOf(q, line) || doneOn(q) || posts.some(r => r.from === "person" && r.reply_to === q.id && said(r, "no")))) || null;

/** The cards in thread th still waiting for the person, oldest first: [{p, line, n}]. posts: the board in time order (S.posts). */
export const pendingCards = (th, posts = S.posts) => openIn(th, posts).filter(c => !copyElsewhere(c.p, c.line, posts));
/** The same, without the look at whether another conversation has a newer copy. */
function openIn(th, posts) {
  if (!th || !THREAD_ID.test(th)) return [];
  let open = [];
  for (const q of posts) {
    if (q.th !== th) continue;
    if (open.length) open = open.filter(c => !ends(c, q));
    const line = wordAsked(q);
    if (!line) continue;
    const asks = toThem(q);   // rootwarden's line to an agent waits too, until that agent asks with a line of its own; not a form, nor one that waits already
    if (!asks && (q.from !== "rootwarden" || BLANK.test(line) || open.some(c => same(c.line) === same(line)))) continue;
    const m = CARD_N.exec(String(q.text || "")), n = m ? +m[1] : null;
    open = open.filter(c => !(c.p.from === q.from && n != null && c.n === n) && same(c.line) !== same(line) && !(asks && !c.asks && c.p.men.includes(q.from)));   // the newest copy only
    open.push({ p: q, line, n, asks });
  }
  return open.filter(c => !isOver(c.p.id) && !(kindOf(c.line)[0] === "standing" && goalInForce(c.line)) && !pressElsewhere(c.p, c.line, posts));
}
/** The waiting card that took over from post p's own `yes: …` line (the same line posted again, here or in another conversation, or the same agent's newer card with that number), or null. */
export function newerCard(p, posts = S.posts) {
  const line = wordAsked(p), m = CARD_N.exec(String(p.text || "")), n = m ? +m[1] : null;
  if (!line) return null;
  const later = c => c.p.id !== p.id && c.p.t >= p.t && (same(c.line) === same(line) || (n != null && c.n === n && c.p.from === p.from)), far = copyElsewhere(p, line, posts);
  return pendingCards(p.th, posts).find(later) || (far && pendingCards(far.th, posts).find(c => c.p.id === far.id)) || null;
}
/** Setup cards in thread th still waiting (`hive approve ask --setup`, goal-to-board G4b): steps only the person can take. They leave once the asking
 * agent's check settles them done, or the person's signed No denies them. */
export const setupCards = th => (S.approvals || []).filter(a => a.thread === th && a.setup && a.state === "pending");
export const pendingCount = th => pendingCards(th).length + setupCards(th).length;

// The thread the panel shows: the conversation it was opened from. It belongs to that conversation: leaving it closes the panel.
let opened = null;
const shown = () => opened;
const NAME = "approvals";

function row(c) {
  const t = String(c.p.text || ""), at = t.indexOf("`" + c.line.slice(0, 20));
  const lead = short(t.slice(0, at > 0 ? at : 0).replace(/[*_]+/g, "").replace(/[\s:,–—-]+$/, "").trim(), 160);
  const go = () => {
    import("./message.js").then(m => m.jump(c.p.id));
    if (innerWidth < 900) import("./panel.js").then(m => m.closePanel());   // a phone: the panel covers the chat it jumps in
  };
  return h("li", { class: "ap-card", "data-card": c.p.id },
    h("p", { class: "ap-h" }, h("b", null, c.p.from), h("span", { class: "meta" }, ` · ${clock(c.p.t)}`)),
    lead ? h("p", { class: "ap-lead" }, lead) : null,
    h("p", { class: "ap-w" }, actionOf(c.line)),
    h("div", { class: "ap-a" }, wordButton(c.p),
      button("Show in chat", go, { size: "s", kind: "quiet", icon: "chat", cls: "ap-jump", title: "Scroll the conversation to this card's message" })));
}
/** A setup card's row: what the step is, why, and the one button to the place it's done (threadmeta's setupAct, without the No: that's on the card). */
function setupRow(a) {
  const go = () => {
    import("./message.js").then(m => m.jump(a.post));
    if (innerWidth < 900) import("./panel.js").then(m => m.closePanel());
  };
  return h("li", { class: "ap-card ap-setup", "data-setup": a.id },
    h("p", { class: "ap-h" }, h("b", null, a.from), h("span", { class: "meta" }, " · a step only you can take")),
    h("p", { class: "ap-lead" }, short(`${a.what || "A setup step"}: ${a.why || ""}`, 200)),
    h("div", { class: "ap-a" }, setupAct(a, null, null),
      a.post ? button("Show in chat", go, { size: "s", kind: "quiet", icon: "chat", cls: "ap-jump", title: "Scroll the conversation to this request" }) : null));
}
function draw() {
  const th = shown(), cs = pendingCards(th).reverse(), ss = setupCards(th);   // newest first, as the person last saw them
  const n = cs.length + ss.length;
  return h("section", { class: "ap", "data-thread": th || "" },
    h("h2", { class: "ap-t" }, "Approvals here", n ? h("span", { class: "ap-n" }, String(n)) : null),
    n ? h("ul", { class: "ap-list", "aria-label": "Approvals waiting for you" }, ss.map(setupRow), cs.map(row))
      : h("p", { class: "ap-none" }, "Nothing in this conversation is waiting for your approval."),
    h("p", { class: "meta ap-why" }, "Something you approve leaves this list."));
}
/** Open the panel for thread th (the title menu's Approvals here). */
export function openApprovals(th) {
  opened = th;
  return import("./panel.js").then(m => m.openSheet(NAME, "Approvals here", draw, threadHref(th)));
}
// Another conversation (or another page) on screen: the panel closes, as the board sheet does.
addEventListener("hashchange", () => {
  const r = parse(); if (r.id === "comms" && r.arg === opened) return;
  import("./panel.js").then(m => { if (m.sheetOpen(NAME)) m.closePanel(); });
});
