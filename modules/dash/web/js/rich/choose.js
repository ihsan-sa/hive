// A choose fence: an agent's questions to the person. In a conversation the message keeps one slim row and the questions stand in the panel
// over the message box (ui/dock.js), one at a time: lettered rows with a one-line consequence each, and two answers every question gets,
// "Not sure, you decide" and "Other" (typed in place). A press goes on to the next question and the last press sends them all; "Change" on the
// row opens them again. Where there is no panel (the side chat, a card in a list) the same questions are drawn in the message.
// The answers go back as one reply to the post that asked (post 120201188aec, the ideas list item 1), in words the agent reads without the
// card (choose_parse.js answersText). With root's signed box on, the page can't post words as the person: the server finds each pressed option
// in the post again and posts the answers itself, marked as pressed and unsigned (dash.py answers), as Done on a card does. Typed words it
// won't take that way (a mention, code, a "yes:") go into the box as a draft for the person to send.
// The picks live in a map by the post and the fence's text, so a redraw (a poll, the thread reopened) keeps them until they are sent,
// and the same questions asked again in a later post get a state of their own.
import { h, tr, lit, morph } from "../core/dom.js";
import { S, can, subscribe, emit, post, UNSURE, unsure, unread } from "../core/store.js";
import { agentish } from "../core/model.js";
import { answer, actions, notSent } from "../ui/composer.js";
import { boxOrigin, boxDraft, focusBox } from "../ui/rootbox.js";
import { icon } from "../ui/icons.js";
import { button } from "../ui/kit.js";
import { optRow } from "../ui/optrow.js";
import { codeBlock } from "./code.js";
import { sigOf } from "./math.js";
import { parseChoose, answersText, answerShort, readAnswers, isAnswers, plainOther, picksOf, DECIDE, OTHER } from "./choose_parse.js";

/** What the panel over the box offers a message (ui/dock.js sets both): on(p): p's conversation has one on this page; open(p, kind, code). */
export const DOCK = { on: () => false, open: () => false, reply: null };
/** What the lists do when a card is answered here (ui/quick.js sets it): the rows that stand for it leave with it. */
export const ROWS = { settle: () => {} };
const ST = new Map();   // post id + fence text -> { at, answers, typing, other, busy, err, it, sent, edit, held }; held: a press on its row waits for words typed here (ui/quick.js typedElsewhere)
/** The person's answers so far to the questions in fence code of post p. */
export function chooseState(p, code) {
  const k = p.id + "\n" + String(code).trim(); let s = ST.get(k);
  if (!s) ST.set(k, s = { at: 0, answers: [], typing: -1, other: "", busy: false, err: "", it: null, sent: "", edit: false, held: false });
  return s;
}
/** The person's newest reply to post p that answers it, if any: a reply to it, or "My answers:" to the same questions after it and before
 *  they were asked again. */
export function answeredBy(p, d) {
  if (!p) return null;
  const t = S.threads.get(p.th); if (!t) return null;
  const qs = d.questions.map(q => q.q), asks = x => /```choose/.test(String(x.text || "")) && qs.every(q => String(x.text).includes(q));
  let was = null;
  for (const x of t.posts) {
    if (x.t < p.t || x.id === p.id) continue;
    const mine = x.from === "person" || x.from === "you" || isAnswers(x);
    if (mine && x.reply_to === p.id && readAnswers(d, x.text).length) { was = x; continue; }
    if (x.reply_to && x.reply_to !== p.id) continue;
    if (!mine && asks(x)) break;   // asked again: the answers after this belong to that card
    if (mine && readAnswers(d, x.text).length) was = x;
  }
  return was;
}
/** Are they still to answer? Not once sent from here (the reply is on its way), unless the person is changing them. */
export const chooseOpen = (p, code, d) => { const s = chooseState(p, code); return s.edit || (!s.sent && !answeredBy(p, d)); };

// The Hive knows a second press of the same answers (dash.py act_focus), so trying again can't answer twice.
const UNSURE_TRY = "Not sure this was sent: the Hive's answer came back broken. Try again.";
async function send(p, code, d, redraw) {
  const s = chooseState(p, code), text = answersText(d, s.answers);
  if (s.busy) return;
  s.err = ""; s.held = false;
  if (!boxOrigin()) {   // this page's own composer signs and sends: its outbox, its Retry
    s.it = answer(p.th, text, { reply: { id: p.id, from: p.from, text: p.text, th: p.th } }); s.busy = true; redraw();
    const tick = () => { if (!s.it) return; const bad = notSent(s.it); if (s.it.state === "sent") { s.busy = false; s.sent = s.it.id || "sent"; s.edit = false; s.it = null; ROWS.settle(p, code); return redraw(); }
      if (bad !== !!s.err) { s.err = bad ? s.it.err || tr("Couldn't send") : ""; s.busy = !bad; redraw(); } setTimeout(tick, 300); };
    return void setTimeout(tick, 100);
  }
  const byHand = () => {   // words the server doesn't post for the person: they press Send
    const to = agentish(p.from) ? `@${p.from} ` : "";
    if (boxDraft(p.th, to + text)) s.err = tr("Your answers are in the message box. Press Send there.");
    else { navigator.clipboard && navigator.clipboard.writeText(to + text).catch(() => {}); s.err = tr("Copied. Paste your answers into the message box and press Send."); }
    s.boxed = true; focusBox("main");
  };
  if (s.answers.some(a => a && a.key === OTHER && !plainOther(a.text))) { byHand(); return redraw(); }
  s.busy = true; redraw();
  try {
    const r = await post("/api/focus", { answers: { th: p.th, post: p.id, picks: picksOf(d, s.answers) } });
    if (r && r.ok === false) throw Error(r.error || "");
    s.sent = (r && r.said) || "sent"; s.edit = false; ROWS.settle(p, code);
  } catch (e) {   // refused: asking again would be refused again, so the answers go in the box. Anything else (no connection, a restart) keeps Try again.
    if (e && (e.status === 400 || e.status === 404)) byHand(); else s.err = unread(e) ? UNSURE_TRY : (e && e.message) || tr("Couldn't send"); }
  s.busy = false; redraw();
}

/** The questions, one at a time. end: a control at the head's end (the panel's – button); redraw: draw this again. */
export function questionPane(p, code, d, { end = null, redraw }) {
  const s = chooseState(p, code), n = d.questions.length, i = Math.min(s.at, n - 1), x = d.questions[i], a = s.answers[i];
  const toRow = b => { const box = b && b.closest && b.closest(".qp"), host = box && box.parentElement; redraw(); if (host) requestAnimationFrame(() => (host.querySelector(".qp-type input") || host.querySelector(".qp-o.on, .qp-o"))?.focus({ preventScroll: true })); };
  const at = (k, b) => { s.at = k; s.typing = -1; toRow(b); };
  const pick = (v, b) => {
    if (s.busy) return;
    s.answers[i] = v; s.typing = -1; s.err = ""; s.boxed = false;
    let nx = -1; for (let k = 1; k <= n; k++) if (!s.answers[(i + k) % n]) { nx = (i + k) % n; break; }
    if (nx < 0 && s.edit && i < n - 1) nx = i + 1;   // Change: every question has its old answer, so the last one sends (or Send answers), never the first press
    if (nx >= 0) return at(nx, b);
    send(p, code, d, redraw);
  };
  const row = (key, badge, label, then, rec) => optRow({ badge: key === OTHER ? icon("edit") : badge, label, then, rec, on: !!(a && a.key === key), disabled: s.busy,
    attrs: { "data-key": `${i}:${key}`, "data-k": badge },
    onclick: (e, b) => { if (key === OTHER) { s.typing = i; s.other = a && a.key === OTHER ? a.text : s.other; return toRow(b); } pick({ key }, b); } });
  const next = String.fromCharCode(Math.max(...x.options.map(o => o.key.charCodeAt(0))) + 1);
  const type = s.typing === i ? h("form", { class: "qp-type", "data-key": `${i}:type`, onsubmit: (e, f) => { e.preventDefault(); const v = f.elements.o.value.trim(); if (v) { s.other = ""; pick({ key: OTHER, text: v.slice(0, 500) }, f); } } },
    h("span", { class: "qp-k", "aria-hidden": "true" }, icon("edit")),
    h("input", { name: "o", maxlength: "500", autocomplete: "off", "aria-label": tr("Your own answer"), placeholder: tr("Type your answer"), value: s.other, oninput: (e, f) => { s.other = f.value; },
      onkeydown: (e, f) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); s.typing = -1; toRow(f); } } }),
    button("Send this answer", null, { kind: "icon", size: "s", icon: "arrow-up", type: "submit", cls: "qp-up" })) : null;
  const all = d.questions.every((_, k) => s.answers[k]);
  return h("div", { class: "qp", role: "group", "aria-label": `${tr("Questions")}: ${n}`, "data-kind": "choose", "data-key": `${p.id}`, "data-busy": s.busy ? "" : null },
    h("div", { class: "qp-h", "data-key": "h" }, h("div", { class: "qp-q", dir: "auto", "aria-live": "polite" }, lit(x.q)),
      h("div", { class: "qp-nav" }, n > 1 ? [button("Previous question", (e, b) => at(i - 1, b), { kind: "icon", size: "s", icon: "chevron-left", disabled: !i }),
        h("span", { class: "qp-n num" }, tr(`${i + 1} of ${n}`)), button("Next question", (e, b) => at(i + 1, b), { kind: "icon", size: "s", icon: "chevron-right", disabled: i === n - 1 })] : null, end)),
    x.note || (d.intro && !i) ? h("div", { class: "qp-note", dir: "auto", "data-key": "note" }, lit([!i && d.intro, x.note].filter(Boolean).join(" "))) : null,
    h("div", { class: "qp-os", "data-key": "os" + i }, x.options.map(o => row(o.key, o.key, o.label, o.then, o.rec)), row(DECIDE, next, tr("Not sure, you decide")),
      type || row(OTHER, "", a && a.key === OTHER ? a.text : tr("Other"))),
    s.busy || s.err || s.held || all ? h("div", { class: "qp-f", "data-key": "f" }, h("span", { class: "qp-say", role: "status", "data-bad": s.err && !s.boxed ? "" : null }, s.busy ? tr("Sending…") : s.err ? (s.boxed ? s.err : s.err === UNSURE_TRY ? tr(s.err) : unsure(s.err) ? tr(UNSURE) : `${tr("Couldn't send")}. ${s.err === tr("Couldn't send") ? "" : s.err}`) : s.held ? tr("Not sent yet") : ""),
      s.busy || s.boxed || !(s.err || all) ? null : button(s.err ? "Try again" : n > 1 ? "Send answers" : "Send answer", () => { if (s.it) { actions.retry(s.it); s.err = ""; s.busy = true; return redraw(); } send(p, code, d, redraw); }, { kind: "primary", size: "s", cls: "qp-go" })) : null);
}

/** The slim row a question or an approval keeps in its message: what it is about, how it stands, and the way back to the panel. */
export const slimRow = (what, state, { onclick = null, open = null, title = null } = {}) => h(onclick ? "button" : "div", { ...(onclick ? { type: "button", onclick } : {}), class: "qr", "aria-expanded": open == null ? null : String(open), title },
  h("span", { class: "qr-t", dir: "auto" }, what), state ? h("span", { class: "qr-s" }, state) : null, onclick ? icon("chevron-right") : null);

/** The questions with their choices as plain lines, where they can't be answered. */
const readOnly = (d, name) => [d.title ? slimRow(lit(name), "") : null, h("dl", { class: "qr-l qr-ro" }, d.questions.map(x => [h("dt", { dir: "auto" }, lit(x.q)),
  x.options.map(o => h("dd", { dir: "auto" }, h("b", null, o.key), " ", lit(o.label), o.rec ? h("span", { class: "qp-rec" }, tr("Recommended")) : null, o.then ? h("span", { class: "qp-then" }, lit(o.then)) : null))]))];
export function chooseCard(code, { lang, title }) {
  let d;
  try { d = parseChoose(code); } catch (e) { return codeBlock(lang, title, code); }
  const n = d.questions.length, name = d.title || (n === 1 ? d.questions[0].q : tr(`${n} questions`));
  let inner = h("div", { class: "rc-ch" }, slimRow(lit(name), "")), show = false, last = "";
  // data-own with the fence's signature: a redraw of the conversation morphs a freshly built card onto this one; owned, the live one keeps its
  // own buttons (drive_app_state, Dec 16). A changed fence moves the new card's inner node in, so everything here goes by inner, never by root.
  const root = h("div", { class: "rc-chw", "data-block": "choose", "data-own": "", "data-sig": sigOf(code) }, inner);
  const mine = () => { const m = inner.closest("article.msg"); return m ? S.byId[m.dataset.key] : null; };
  function paint() {
    const p = mine();
    if (!p) return void (inner.isConnected && (inner = morph(inner, h("div", { class: "rc-ch" }, readOnly(d, name)))));   // a file, a guest's page, the Write page's card: nothing to press, but what the choices were still shows
    const s = chooseState(p, code), was = answeredBy(p, d), ans = was ? readAnswers(d, was.text) : s.sent ? s.answers : null;
    const dock = DOCK.on(p) && !!inner.closest(".cm-msgs");
    let kid; const got = ans ? d.questions.filter((_, k) => ans[k]).length : 0;   // a row on the list answers one of the card's questions
    if (ans && !s.edit) kid = [slimRow(lit(name), got < n ? `${tr("Answered")} · ${tr(`${got} of ${n}`)}` : tr("Answered"), { open: show, onclick: () => { show = !show; paint(); } }),
      show ? h("dl", { class: "qr-l" }, d.questions.map((x, i) => [h("dt", { dir: "auto" }, lit(x.q)), h("dd", { dir: "auto" }, answerShort(x, ans[i]) ? lit(tr(answerShort(x, ans[i]))) : tr("No answer yet"))]),
        can("post") ? button("Change", () => { Object.assign(s, { edit: true, sent: "", at: 0, answers: ans.slice(), err: "", boxed: false }); show = false; if (dock) DOCK.open(p, "choose", code); redraw(); }, { kind: "quiet", size: "s", cls: "qr-c" }) : null) : null];
    else if (dock) kid = slimRow(lit(name), n > 1 && d.title ? tr(`${n} questions`) : "", { onclick: () => DOCK.open(p, "choose", code), title: tr("Answer over the message box") });
    else kid = h("div", { class: "qp-card" }, questionPane(p, code, d, { redraw }));
    last = (was ? was.id : "") + dock + s.edit;
    inner = morph(inner, h("div", { class: "rc-ch" }, kid));
  }
  const redraw = () => { paint(); emit({ dock: true }); };
  // Once in its message, it can see whether the person already answered. A file or a guest's page can put the card in later than the next frame
  // (a busy machine, Dec 30), so it looks again a few times, further apart, and then lets go.
  const first = (wait = 50) => { if (inner.isConnected) paint(); else if (wait < 5000) setTimeout(first, wait, wait * 2); };
  requestAnimationFrame(() => first());
  // Answered in the panel, or from another device while this one is open: drawn again only when that changes, so typing in "Other" isn't
  // disturbed; a card that has left the page (or never reached it) lets go.
  let seen = 0; const off = subscribe(w => {
    if (!w || !(w.live || w.dock)) return;
    if (!inner.isConnected) { if (w.live && (seen < 0 || ++seen > 3)) off(); return; }
    seen = -1; if (w.dock) return paint();
    const p = mine(), was = p && answeredBy(p, d);
    if ((was ? was.id : "") + (p && DOCK.on(p) && !!inner.closest(".cm-msgs")) + (p ? chooseState(p, code).edit : false) !== last) paint();
  });
  return root;
}
