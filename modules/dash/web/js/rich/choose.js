// A choose fence: an agent's questions to the person as a card, one question at a time ("2 of 3" with ‹ ›), lettered options with a
// one-line consequence each, a Recommended tag, and two answers the card always adds: "Not sure, you decide" and "Other…" (free text).
// The answers go back as one reply to the post that asked (post 120201188aec, the ideas list item 1), in words the agent reads
// without the card (choose_parse.js answersText), through the composer's own path: answer() with the same signing, outbox and Retry.
// With root's signed box on, the page never posts words for the person: the answers go into the box as a draft (boxDraft) and the
// person's press of the box's own Send posts them; where the box can't take a draft they are copied for pasting.
// The picks live in a map by the post and the fence's text, so a redraw (a poll, the thread reopened) keeps them until they are sent,
// and the same questions asked again in a later post get a card of their own.
import { h, tr, lit } from "../core/dom.js";
import { S, can, subscribe } from "../core/store.js";
import { agentish } from "../core/model.js";
import { answer, actions, notSent } from "../ui/composer.js";
import { boxOrigin, boxDraft, focusBox } from "../ui/rootbox.js";
import { codeBlock } from "./code.js";
import { sigOf } from "./math.js";
import { parseChoose, answersText, answerWords, readAnswers, DECIDE, OTHER } from "./choose_parse.js";

const ST = new Map();   // post id + fence text -> { at, answers, otherOpen, it, boxed }
const fresh = () => ({ at: 0, answers: [], otherOpen: -1, it: null, boxed: "" });
const postOf = el => { const m = el && el.closest && el.closest("article.msg"); return m ? S.byId[m.dataset.key] : null; };
/** The person's reply to post p that answered it, if any: a reply to it, or "My answers:" to the same questions after it and before
 *  they were asked again. */
export function answeredBy(p, d) {
  if (!p) return null;
  const t = S.threads.get(p.th); if (!t) return null;
  const qs = d.questions.map(q => q.q), asks = x => /```choose/.test(String(x.text || "")) && qs.every(q => String(x.text).includes(q));
  for (const x of t.posts) {
    if (x.t < p.t || x.id === p.id) continue;
    const mine = x.from === "person" || x.from === "you";
    if (mine && x.reply_to === p.id && readAnswers(d, x.text).length) return x;
    if (x.reply_to && x.reply_to !== p.id) continue;
    if (!mine && asks(x)) return null;   // asked again: the answers after this belong to that card
    if (mine && readAnswers(d, x.text).length) return x;
  }
  return null;
}

export function chooseCard(code, { lang, title }) {
  let d;
  try { d = parseChoose(code); } catch (e) { return codeBlock(lang, title, code); }
  const n = d.questions.length;
  let s = fresh(), bound = false;   // bound to its post's state once the card is in its message
  const bind = () => {
    if (bound) return; const p = postOf(root); if (!p) return;
    bound = true; const k = p.id + "\n" + code;
    if (ST.has(k)) s = ST.get(k); else ST.set(k, s);
  };
  // data-own with the fence's signature: a redraw of the conversation (the All toggle, an opened post) morphs a freshly built card onto
  // this one, and morph hands the live buttons the new card's handlers, whose card never reached the page: a pick then painted that
  // detached copy and the live card stood still (drive_app_state, Dec 16). Owned, the live card keeps its own buttons and state.
  let root = h("div", { class: "rc-buy rc-ch", role: "group", "aria-label": `${tr("Questions")}: ${n}`, "data-block": "choose", "data-own": "", "data-sig": sigOf(code) });
  // A changed fence (an edited post) still moves the new card's buttons into the live one: its handlers take over that live card first.
  const tap = f => (e, n) => { const r = n && n.closest && n.closest(".rc-ch"); if (r && r !== root && r.isConnected) { root = r; bound = false; bind(); } return f(e, n); };
  const done = () => d.questions.every((_, i) => s.answers[i]);
  const nextOpen = from => { for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (!s.answers[i]) return i; } return -1; };

  function pick(i, a) {
    s.answers[i] = a; s.otherOpen = -1;
    const nx = nextOpen(i);
    s.at = nx < 0 ? n : nx;   // n: the summary page
    paint(true);
  }
  function send(btn) {
    const p = postOf(btn || root);
    if (!p) { s.note = tr("Open this in its conversation to answer."); return paint(); }
    const text = answersText(d, s.answers);
    if (boxOrigin()) {
      const to = agentish(p.from) ? `@${p.from} ` : "";
      if (boxDraft(p.th, to + text)) { s.boxed = "box"; focusBox("main"); }
      else { s.boxed = "copied"; navigator.clipboard && navigator.clipboard.writeText(to + text).catch(() => {}); focusBox("main"); }
      return paint();
    }
    s.it = answer(p.th, text, { reply: { id: p.id, from: p.from, text: p.text, th: p.th } });
    paint();
    follow();
  }
  // Until it is sent: the outbox redraws only its own bubble, and one that didn't go tries again by itself.
  function follow() {
    let was = "";
    const tick = () => { if (!root.isConnected || !s.it) return; const now = notSent(s.it) ? "failed" : s.it.state; if (now !== was) { was = now; paint(); } if (now !== "sent") setTimeout(tick, 600); };
    setTimeout(tick, 600);
  }

  function optionRow(i, key, badge, label, then, rec, sel) {
    return h("button", { type: "button", class: ["rc-ch-o", sel ? "on" : null, rec ? "rec" : null], "aria-pressed": sel ? "true" : "false",
      "data-key": key, onclick: tap(() => (key === OTHER ? (s.otherOpen = i, paint(true)) : pick(i, { key }))) },
    h("span", { class: "rc-ch-k", "aria-hidden": "true" }, badge),
    h("span", { class: "rc-ch-l" }, h("span", { class: "rc-ch-lab", dir: "auto" }, lit(label), rec ? h("span", { class: "rc-ch-rec" }, tr("Recommended")) : null),
      then ? h("span", { class: "rc-ch-then", dir: "auto" }, lit(then)) : null));
  }

  function questionPage(i) {
    const x = d.questions[i], a = s.answers[i];
    const keys = x.options.map(o => o.key), next = String.fromCharCode(Math.max(...keys.map(k => k.charCodeAt(0))) + 1);
    const otherRow = s.otherOpen === i
      ? h("form", { class: "rc-ch-other", onsubmit: tap(e => { e.preventDefault(); const v = e.target.elements.o.value.trim(); if (v) { s.other = ""; pick(i, { key: OTHER, text: v.slice(0, 500) }); } }) },
        h("input", { class: "input", name: "o", maxlength: "500", "aria-label": tr("Your own answer"), placeholder: tr("Your own answer"), value: a && a.key === OTHER ? a.text : "" }),
        h("button", { type: "submit", class: "btn", "data-size": "s" }, tr("OK")))
      : optionRow(i, OTHER, "…", a && a.key === OTHER ? `${tr("Other:")} ${a.text}` : tr("Other…"), "", false, a && a.key === OTHER);
    return [
      d.intro && i === 0 ? h("div", { class: "rc-ch-note", dir: "auto" }, lit(d.intro)) : null,
      h("div", { class: "rc-ch-q", dir: "auto" }, lit(x.q)),
      x.note ? h("div", { class: "rc-ch-note", dir: "auto" }, lit(x.note)) : null,
      h("div", { class: "rc-ch-os" },
        x.options.map(o => optionRow(i, o.key, o.key, o.label, o.then, o.rec, a && a.key === o.key)),
        optionRow(i, DECIDE, next, tr("Not sure, you decide"), "", false, a && a.key === DECIDE),
        otherRow),
    ];
  }

  function summary(answers, locked) {
    return h("ol", { class: "rc-ch-sum" }, d.questions.map((x, i) => h("li", null,
      locked ? h("span", { class: "rc-ch-sq" }, lit(x.q)) : h("button", { type: "button", class: "rc-ch-sq", onclick: tap(() => { s.at = i; paint(true); }) }, lit(x.q)),
      h("b", null, answers[i] && answers[i].key !== DECIDE && lit(answerWords(x, answers[i])) || tr(answerWords(x, answers[i]) || "No answer yet")))));
  }

  let lastWas;
  function paint(focus) {
    bind();
    const p = postOf(root), was = p && answeredBy(p, d);
    lastWas = was ? was.id : "";
    const top = h("div", { class: "rc-buy-top" }, h("span", { class: "rc-buy-chip" }, tr(was || s.it || s.boxed ? "Answered" : "Waiting for you")),
      d.title ? h("span", { dir: "auto" }, lit(d.title)) : null);
    let body, act;
    if (was || (s.it && s.it.state === "sent")) {
      const ans = was ? readAnswers(d, was.text) : s.answers;
      body = [h("div", { class: "rc-buy-head" }, tr("Your answers")), summary(ans, true)];
    } else if (s.it) {
      const failed = notSent(s.it);
      body = [h("div", { class: "rc-buy-head" }, tr("Your answers")), summary(s.answers, true)];
      act = h("div", { class: "rc-buy-act" }, h("span", { class: "rc-buy-note", role: "status" }, failed ? `${tr("Couldn't send")}${s.it.err ? ": " + s.it.err : ""}` : tr("Sending…")),
        failed ? h("button", { type: "button", class: "rc-buy-open", onclick: tap(() => { actions.retry(s.it); paint(); }) }, tr("Retry")) : null,
        failed ? h("button", { type: "button", class: "rc-buy-no", onclick: tap(async () => { if (await actions.takeBack(s.it)) { s.it = null; s.at = n; } paint(true); }) }, tr("Undo")) : null);
    } else if (s.at >= n && done()) {
      body = [h("div", { class: "rc-buy-head" }, tr(n > 1 ? "Your answers" : "Your answer")), summary(s.answers, false)];
      act = h("div", { class: "rc-buy-act" },
        s.boxed ? h("span", { class: "rc-buy-note", role: "status" }, tr(s.boxed === "box" ? "Your answers are in the box below: press Send there." : "Copied: paste them into the box below and press Send.")) : null,
        s.note ? h("span", { class: "rc-buy-note", role: "status" }, s.note) : null,
        h("button", { type: "button", class: "rc-buy-no", onclick: tap(() => { s.at = 0; s.boxed = ""; paint(true); }) }, tr("Change")),
        can("post") || boxOrigin() ? h("button", { type: "button", class: "rc-buy-open rc-ch-send", onclick: tap((e, n) => send(n || e.target)) }, tr(boxOrigin() ? "Put in the box" : n > 1 ? "Send answers" : "Send answer")) : null);
    } else {
      const i = Math.min(s.at, n - 1);
      body = questionPage(i);
      const left = d.questions.filter((_, k) => !s.answers[k]).length;
      act = h("div", { class: "rc-buy-act rc-ch-nav" },
        n > 1 ? h("button", { type: "button", class: "rc-ch-arrow", "aria-label": tr("Previous question"), disabled: i === 0 ? true : null, onclick: tap(() => { s.at = i - 1; paint(true); }) }, "‹") : null,
        n > 1 ? h("span", { class: "rc-ch-count", "aria-live": "polite" }, tr(`Question ${i + 1} of ${n}`)) : null,
        n > 1 ? h("button", { type: "button", class: "rc-ch-arrow", "aria-label": tr("Next question"), disabled: i === n - 1 ? true : null, onclick: tap(() => { s.at = i + 1; paint(true); }) }, "›") : null,
        h("span", { class: "rc-ch-gap" }),
        done() ? h("button", { type: "button", class: "rc-buy-open", onclick: tap(() => { s.at = n; paint(true); }) }, tr("Review and send")) : h("span", { class: "rc-buy-note" }, left === n ? "" : tr(`${left} left`)));
    }
    root.replaceChildren(top, ...body.flat().filter(Boolean), act || "");
    if (focus) requestAnimationFrame(() => { const f = root.querySelector(".rc-ch-other input") || root.querySelector(".rc-ch-o.on") || root.querySelector(".rc-ch-o, .rc-ch-send"); if (f) f.focus({ preventScroll: true }); });
  }
  paint();
  requestAnimationFrame(() => paint());   // once in its message, it can see whether the person already answered
  // Answered from another device or tab while this one is open: the next poll shows it. Repaints only when that changes, so typing in
  // "Other…" isn't disturbed; a card that has left the page (or never reached it) lets go.
  let seen = 0; const off = subscribe(w => {
    if (!w || !w.live) return;
    if (!root.isConnected) { if (seen < 0 || ++seen > 3) off(); return; }
    seen = -1; const p = postOf(root), was = p && answeredBy(p, d);
    if ((was ? was.id : "") !== lastWas) paint();
  });
  return root;
}
