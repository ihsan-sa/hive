// Yes and No for an email waiting on the person, right on the Needs you / Blocked on you row that points at it (the person, 113015598afb:
// "a to-do card about a vendor email has only Comment"). A row points at an email when its words name the item's id (out-1a2b3c4d), or say
// "email" together with the recipient's company name or address. Yes takes the same path as the email card's Yes (rich/outward.js): root's
// approval card opens with the item's exact "yes:" words, so the person's press counts only on root's own page. Yes shows only when the item
// can be approved as written (files cleaned, words match, not lapsed). No cancels the item at once through the Outbox (POST /api/outbox
// reject), as the card's No does. Owner only: the Outbox is read with the "files" right, so other sign-ins see the row as before.
import { h, tr, answerNo } from "../core/dom.js";
import { can, jget, post, emit } from "../core/store.js";
import { confirm } from "./dialog.js";
import { openApproval } from "./rootword.js";
// the Outbox reason sent with No: a record for the agents, never shown to the person, so it stays out of the language tables (lang_notices read it as a confirm line, nightly 11302003b321)
const NO_WHY = "the person pressed No";
import { parseOutward } from "../rich/outward_parse.js";
import { button } from "./kit.js";

const O = { items: [], at: 0, busy: false, gone: new Set(), note: {} };
const EVERY = 60e3;   // the Outbox is read at most once a minute, and only while a row asks for it
const ROOT = new Set(["waiting", "sent", "refused", "failed", "cancelled", "expired"]);
const MAILY = /\b(?:e-?mails?|mail|quote request|vendor|supplier)\b/i;
const COMMON = new Set(["gmail", "outlook", "hotmail", "yahoo", "proton", "protonmail", "icloud", "mail", "email", "info", "support", "sales", "hello", "com", "net", "org", "co"]);

/** The item as its card reads it, root's own state first; null when the card can't show it. */
function model(it, now) {
  const rs = it && it.root && ROOT.has(it.root.state) ? it.root.state : null;
  try { return { ...parseOutward(JSON.stringify(rs ? { ...it, state: rs } : it), now), thread: typeof it.thread === "string" && it.thread ? it.thread : "hive-mail-outbound" }; }
  catch (e) { return null; }
}
function load() {
  if (O.busy || Date.now() - O.at < EVERY || !can("files")) return;
  O.busy = true; O.at = Date.now();
  jget("/api/outbox").then(d => {
    const now = Date.now(), was = O.items.map(x => x.id).join();
    O.items = (d && Array.isArray(d.items) ? d.items : []).map(x => model(x, now)).filter(m => m && m.state === "waiting" && m.label !== "Lapsed");
    if (O.items.map(x => x.id).join() !== was) emit({ foci: true });   // the rows that point at one get their buttons now, not at the next redraw
  }, () => {}).finally(() => { O.busy = false; });
}
/** The company name in an address: help at maker.example -> "maker"; a mail host or a short name gives nothing. */
const company = to => { const parts = String(to).split("@")[1] ? String(to).split("@")[1].split(".") : []; const n = parts.length > 1 ? parts[parts.length - 2] : "";
  return n.length >= 3 && !COMMON.has(n) ? n : ""; };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The waiting emails row w points at (at most three), or []. text: the row's own words and its post's. */
export function outFor(w, text) {
  if (!w || !can("files")) return [];
  load();
  const t = String(text || w.text || ""), live = O.items.filter(x => !O.gone.has(x.id));   // one cancelled here goes from its row at once
  if (!t || !live.length) return [];
  const ids = new Set(t.match(/\bout-[0-9a-f]{8}\b/g) || []);
  if (ids.size) return live.filter(x => ids.has(x.id)).slice(0, 3);
  if (!MAILY.test(t)) return [];
  const low = t.toLowerCase();
  return live.filter(x => low.includes(x.to.toLowerCase()) || (c => c && new RegExp("\\b" + esc(c) + "\\b", "i").test(t))(company(x.to))).slice(0, 3);
}

function no(d, done) {
  const why = h("textarea", { class: "input", rows: "2", maxlength: "300", "aria-label": "Why (optional)" });
  confirm({
    title: `Don't send the email to ${d.to}?`, ok: "No, don't send", kind: "danger", failText: "Nothing changed",
    body: [h("p", null, `“${d.subject}”`), tr("It is cancelled now and never sent. The agent that asked is told in its thread."),
      h("label", { class: "field" }, h("span", { class: "field-l" }, tr("Why (optional, the agent reads this)")), why)],
    onOk: async () => {
      try { await post("/api/outbox", { do: "reject", id: d.id, why: why.value.trim() || NO_WHY }); }
      catch (e) { throw Error(e.status === 403 ? tr("this connection can't act on the Outbox") : e.message); }
      done();
    },
  });
}

/** Yes and No for each email in ds, one pair per email, each named by its subject when there are more than one. */
export function outButtons(ds) {
  const stop = fn => e => { if (e) { e.stopPropagation(); e.preventDefault(); } fn(e); };
  return ds.map(d => {
    const note = O.note[d.id];
    const say = m => { O.note[d.id] = m; emit({ foci: true }); };
    return h("span", { class: "dec-out", "data-out": d.id, role: "group", "aria-label": `Email to ${d.to}: ${d.subject}` },
      ds.length > 1 ? h("span", { class: "dec-out-l meta", title: d.subject }, d.subject) : null,
      d.approvable ? button("Yes, send", stop(() => { if (!openApproval(d.thread, d.words)) say(tr("Root's approval card isn't reachable from here; approve it from the thread in the app.")); }),
        { size: "s", cls: "dec-yes", icon: "check", title: `Yes: send the email to ${d.to} (your approval card opens with it)` }) : null,
      button(answerNo(), stop(() => no(d, () => { O.gone.add(d.id); delete O.note[d.id]; emit({ foci: true }); })),
        { size: "s", cls: "dec-no", icon: "close", title: `No: cancel the email to ${d.to}; it never goes` }),
      note || (!d.approvable && d.why) ? h("span", { class: "dec-out-n meta", role: "status" }, note || d.why) : null);
  });
}
