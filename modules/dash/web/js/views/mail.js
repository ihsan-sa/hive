// Mail: the Hive's mail, read-only. Owner-only (`files` right). Bodies are untrusted: plain text nodes, nothing is linked or loaded.
// the other role addresses. An outward email that waits has the Outbox's own Approve and Reject under it; approving still ends on root's card. Owner-only (`files` right). Bodies are untrusted: plain text nodes, nothing is loaded; a web address is a link that shows the address itself (ui/weblink.js).
import { h, lit } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { ago, LOC } from "../core/format.js";
import { empty, list, pageHeader, needFull } from "../ui/kit.js";
import { icon } from "../ui/icons.js";
import { fileKind, kindIcon } from "../ui/filekind.js";
import { linked, plainUrl, shortUrl, webLink } from "../ui/weblink.js";
import { markMailSeen } from "../core/mailnew.js";
import { chatPlace } from "./comms.js";
import { laPhone, lookA } from "../ui/looka.js";
import { go, href } from "../core/router.js";
import { loadOutbox, mailActs } from "./outbox.js";

const M = { data: null, open: null, box: "" };
const kb = n => n == null ? "" : n < 1024 ? n + " B" : Math.round(n / 1024) + " KB";
// Mail that came in as HTML has a text copy that writes bold as *word* and a link as <https://…> (Gmail, and most senders' tools). Shown as bold and as
// a bracketed address, itself the link, so a bad email can't hide where one goes. The nested form "*Title — *Name*" comes first; a star with no partner stays as typed.
// A number right after the second star makes it a price or a sum, not bold, unless the bold ended in a comma and a space ("*$2, *4 layers").
// \r is left out of the first class on purpose: a line end must match one way only, or a stray star in a long email takes minutes to give up on.
const MARKS = /\*(?=[^\s*])([^*\n]*\s)\*(?=[^\s*])([^*\n]+)\*(?!\w)|(?<![\w*])\*(?=[^\s*])((?:[^*\r\n]|\r?\n(?![ \t]*(?:\r?\n|- )))+?)\*(?!\*)(?:(?!\d)|(?<=[,;:] \*))|<(https?:\/\/[^\s<>]+)>/g;
// The sender's program also breaks lines at about 76 characters; a long line that runs on is rejoined, lists, quotes and blank lines are left.
const UNWRAP = /^(?![ \t]*>)(.{55,78})\r?\n(?=\S)(?![-*•>] |\d+[.)] )/gm;
// Some shops put a non-breaking space between every word, and the page then cuts words in half at the line's end. Only one inside a number is kept.
const HARD = /(?<!\d)\u00a0|\u00a0(?!\d)/g;
// The same mails leave stacks of empty lines where the pictures were: two or more become one.
const GAP = /\n(?:[ \t]*\r?\n){2,}/g;
export const mailText = text => {
  const s = text.replace(/\ufeff/g, "").replace(HARD, " ").replace(GAP, "\n\n").replace(UNWRAP, (m, line) => line.trimEnd() + " "), out = []; let at = 0;
  for (const m of s.matchAll(MARKS)) {
    const [all, a, b, bold, url] = m; out.push(s.slice(at, m.index)); at = m.index + all.length;
    if (!url) { out.push(h("strong", null, ...linked(bold ?? a + b))); continue; }
    const short = shortUrl(url), pre = (/\s$/.test(s.slice(0, m.index)) ? "" : " ") + "(", post = ")" + (/^\w/.test(s.slice(at)) ? "\n" : "");
    out.push(...(plainUrl(url) ? [pre, webLink(url, short), post] : [pre + short + post]));
  }
  out.push(s.slice(at)); return out.flatMap(x => typeof x === "string" ? linked(x) : [x]);
};
// What goes out is shown as it was written, every address whole: the person may be about to approve it.
const bodyOf = x => x.dir === "out" ? linked(x.text || "", { full: true }) : mailText(x.text || "");
const unmarked = s => mailText(s).map(x => typeof x === "string" ? x : x.textContent).join("");

const load = async ctx => { try { M.data = await jget("/api/mail"); markMailSeen(M.data.items); if (M.data.items.some(m => (m.msgs || []).some(unsent))) await loadOutbox(ctx); } catch (e) { M.data = { items: [], ...M.data, error: true }; } ctx.update(); };   // a failed refresh keeps what was already read

export default chatPlace("mail", {
  id: "mail", label: "Mail", tab: () => can("files"),
  poll: { every: 10000, run: load },
  render(ctx) {
    if (!can("files")) return needFull("Mail");
    const d = M.data;
    if (!d && !M.asked) { M.asked = true; load(ctx); }
    // Look A loads in the reader's own frame and list column, so the page doesn't start narrow and jump left when the mail lands
    if (!d && lookA()) return h("div", { class: "page mr", "data-key": "mail" }, h("section", { class: "mr-list", "aria-label": "Emails" }, pageHeader({ title: "Mail" }), empty("Reading…", { kind: "loading" })));
    if (!d) return h("div", { class: "page", "data-width": "narrow", "data-key": "mail" }, pageHeader({ title: "Mail" }), empty("Reading…", { kind: "loading" }));
    if (lookA()) return reader(ctx, d);
    // Look A: no lead sentence (it is the title's hover), no chevrons, held mail in one quiet line under the list, attachments as plain names.
    const a = lookA(), items = d.items || [], held = a ? items.filter(m => m.held).length : 0;
    const att = fs => (fs || []).length ? (a ? h("ul", { class: "mail-att" }, fs.map(f => h("li", null, lit(f.name), h("span", null, fileKind(f.name).word, f.size != null ? [" · ", kb(f.size)] : null))))
      : h("p", { class: "meta" }, "Attachments (names only): ", fs.map(f => f.name + (f.size != null ? ` (${kb(f.size)})` : "")).join(", "))) : null;
    const when = t => t ? ago(Date.parse(t)) : "";
    const rows = items.filter(m => !(a && m.held)).map(m => {
      if (m.held) return { key: m.id, title: "Held mail", sub: "Kept in the store, not shown here" };
      const on = M.open === m.id, msgs = m.msgs || [{ dir: "in", at: m.received_at, text: m.text, attachments: m.attachments }], last = msgs[msgs.length - 1] || {};
      // One row per conversation: which address it is on, who it is with, how many mails; open, every mail in order with who sent it to whom
      const sub = [last.state || null, m.box, m.with ? (msgs[0].dir === "out" ? "to " : "from ") + m.with : null, msgs.length > 1 ? msgs.length + " mails" : null].filter(Boolean).join(" · ");
      return {
        key: m.id, lead: a ? null : icon(on ? "chevron-down" : "chevron-right"), title: m.subject || "(no subject)", sub: sub || null, meta: when(m.at || m.received_at) || m.date, expanded: on,
        onClick: () => { M.open = on ? null : m.id; ctx.update(); },
        whole: on,
        text: on ? h("div", { class: "mail-msgs" },
          msgs.map(x => h("div", { class: "mail-msg", "data-dir": x.dir },
            msgs.length > 1 || x.from || x.state ? h("p", { class: "mail-hd" }, [x.from && x.to ? x.from + " to " + x.to : x.from || x.to || "", when(x.at), x.state || ""].filter(Boolean).join(" · ")) : null,
            h("pre", { class: "mail-body" }, bodyOf(x)),
            att(x.attachments), actsFor(x, m, ctx))),
          m.truncated ? h("p", { class: "meta" }, "The rest of this message was cut off.") : null) : (last.text || m.text || "").slice(0, 160),
      };
    });
    const about = "Mail to and from the Hive's addresses. Plain text only; links aren't opened and attachments aren't brought across.";
    return h("div", { class: "page", "data-width": "narrow", "data-key": "mail" },
      pageHeader(a ? { title: "Mail", hint: about } : { title: "Mail", lead: about + (d.checked ? " Checked " + ago(Date.parse(d.checked)) + "." : "") }),
      d.error ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, rows.length ? "Couldn't check for new mail. This is what was there before; it tries again in 10 seconds." : "Couldn't read your mail. It tries again in 10 seconds.") : null,
      d.error && !rows.length ? null : rows.length || !held ? list(rows, { empty: d.unset ? "Mail isn't connected on this machine." : "No mail yet." }) : null,
      held ? h("p", { class: "mail-held" }, held === 1 ? "One message isn't shown here because it may have grades in it." : held + " messages aren't shown here because they may have grades in them.") : null);
  },
});

// Look A: a reader, as a mail app shows it (the person, 112912111c12: "i cant see who it was sent to ... it's not effective to have a list view").
// Wide: the list on the left, the open email on the right (the newest is open when the address names none). Narrow (the phone,
// or a pane under 640 px): the list, then the whole email with a back link. The open email is in the address (#mail/ID), so
// back and reload keep it. Bodies stay plain text.
const full = t => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString(LOC, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }); };
const msgsOf = m => m.msgs || [{ dir: "in", from: m.with, to: m.box, at: m.received_at || m.at, text: m.text, attachments: m.attachments }];
const status = x => x.dir === "in" ? "Received" : x.state ? x.state : "Sent";
/** Approve and Reject under an outward email that waits (its row's id is "o-" and the Outbox item's). */
const actsFor = (x, m, ctx) => unsent(x) && /^o-out-/.test(m.id) ? mailActs(m.id.slice(2), ctx) : null;
const unsent = x => x.dir === "out" && /^Not sent/.test(x.state || "");
// Mailboxes (the person, 11281433b5ef: "it should show all the addresses etc and be a mailbox i can see and access and navigate"): a column
// as in a mail app, All mail, then Inbox, Sent and Not sent, then each of the Hive's addresses, each with its count. #mail/~box/KEY picks one
// (#mail is All mail); an email opened from it keeps it. Under 960 px of pane the column folds behind a "Mailboxes" link (#mail/~boxes).
// No sending from here: an outward email goes through Outbox, where each one is approved.
const FOLDERS = [["in", "Inbox", ms => ms.some(x => x.dir === "in")], ["sent", "Sent", ms => ms.some(x => x.dir === "out" && !unsent(x))], ["unsent", "Not sent", ms => ms.some(unsent)]];
export function mailboxes(items) {
  const n = new Map(), boxes = [];
  for (const m of items) if (m.box) n.set(m.box, (n.get(m.box) || 0) + 1);
  const all = { key: "", name: "All mail", n: items.length, test: () => true };
  const fold = FOLDERS.map(([key, name, f]) => ({ key, name, n: items.filter(m => f(msgsOf(m))).length, test: m => f(msgsOf(m)) })).filter(b => b.n);
  for (const [a, c] of [...n].sort((x, y) => x[0].localeCompare(y[0]))) boxes.push({ key: "a:" + a, name: a, n: c, test: m => m.box === a });
  return { all, fold, boxes, find: k => [all, ...fold, ...boxes].find(b => b.key === k) || all };
}
const boxHref = k => k ? href("mail", `~box/${k}`) : "#mail";
function reader(ctx, d) {
  const all = d.items || [], every = all.filter(m => !m.held), held = all.length - every.length;
  const want = ctx.arg || null, pick = want === "~boxes";
  if (!want) M.box = "";
  else if (/^~box\//.test(want)) M.box = want.slice(5);
  const MB = mailboxes(every), cur = MB.find(M.box || ""), items = every.filter(cur.test);
  const open = want && want[0] !== "~" ? every.find(m => m.id === want) || null : null, shown = open || items[0] || null;
  const here = open || (laPhone() ? null : shown);   // the row marked as open: on a phone nothing is until you open one, the pane beside the list isn't there
  const row = m => {
    const ms = msgsOf(m), last = ms[ms.length - 1] || {}, out = ms[0].dir === "out", wait = ms.some(unsent);
    return h("li", null, h("a", { class: "mr-row", href: "#mail/" + encodeURIComponent(m.id), "aria-current": here && here.id === m.id ? "true" : null, "data-wait": wait ? "" : null },
      h("span", { class: "mr-who" }, (out ? "To " : "") + (m.with || m.box || "")),
      h("span", { class: "mr-when" }, m.at || m.received_at ? ago(Date.parse(m.at || m.received_at)) : m.date || ""),
      h("span", { class: "mr-sub" }, m.subject || "(no subject)"),
      h("span", { class: "mr-snip" }, wait ? ms.find(unsent).state : ((last.dir === "out" ? last.text || "" : unmarked(last.text || "")).replace(/\s+/g, " ").trim().slice(0, 120) || (ms.length > 1 ? ms.length + " emails" : "")))));
  };
  const field = (k, v) => v ? [h("dt", null, k), h("dd", null, v)] : [];
  const mail = (x, m) => h("article", { class: "mr-msg", "data-dir": x.dir },
    h("dl", { class: "mr-hd" },
      field("From", x.from || (x.dir === "in" ? m.with : m.box)),
      field("To", x.to || (x.dir === "in" ? m.box : m.with)),
      field("Date", x.at ? h("span", null, full(x.at), " · ", ago(Date.parse(x.at))) : m.date || ""),   // "just now" its own text, so the language table finds it
      field("Status", unsent(x) ? h("span", null, x.state, " · ", h("a", { href: "#outbox" }, "Open in Outbox")) : status(x))),
    h("pre", { class: "mail-body mr-body" }, bodyOf(x)),
    (x.attachments || []).length ? h("ul", { class: "mr-att", "aria-label": "Attachments" }, x.attachments.map(f => h("li", null, kindIcon(f.name), h("span", null, lit(f.name)), h("span", { class: "mr-kb" }, fileKind(f.name).word, f.size != null ? [" · ", kb(f.size)] : null)))) : null,
    actsFor(x, m, ctx));
  const readPane = shown ? h("section", { class: "mr-read", "aria-label": "Email", "data-key": "mr:" + shown.id },
    h("a", { class: "mr-back", href: boxHref(cur.key) }, icon("chevron-left"), cur.key ? cur.name : "Mail"),
    h("h2", { class: "mr-subj" }, shown.subject || "(no subject)"),
    h("p", { class: "mr-box" }, shown.box || ""),
    msgsOf(shown).map(x => mail(x, shown)),
    shown.truncated ? h("p", { class: "meta" }, "The rest of this email was cut off.") : null) : null;
  const about = "Mail to and from the Hive's addresses. Plain text only; links aren't opened and attachments aren't brought across.";
  const boxLi = b => h("li", null, h("a", { class: "mr-bx", href: boxHref(b.key), "aria-current": b === cur ? "true" : null, title: b.name }, h("span", { class: "mr-bx-t" }, b.name), h("span", { class: "mr-bx-n" }, b.n)));
  const boxPane = h("nav", { class: "mr-boxes", "aria-label": "Mailboxes" },
    h("h2", { class: "mr-boxes-h" }, "Mailboxes"),
    h("ul", null, [MB.all, ...MB.fold].map(boxLi)),
    MB.boxes.length ? [h("h3", { class: "mr-boxes-h" }, MB.boxes.length > 1 ? "Addresses" : "Address"), h("ul", null, MB.boxes.map(boxLi))] : null);
  const listPane = h("section", { class: "mr-list", "aria-label": "Emails" },
    h("a", { class: "mr-up", href: href("mail", "~boxes") }, icon("chevron-left"), "Mailboxes"),
    pageHeader({ title: cur.key ? cur.name : "Mail", hint: about }),
    // review-1204 item 10: Mail has no compose, and read as an inbox with the new-message button missing; one line says how one goes out
    h("p", { class: "mr-howto" }, h("span", null, "To send an email, ask an agent in a chat."), " ", h("a", { href: "#outbox" }, "What agents sent")),
    d.error ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, items.length ? "Couldn't check for new mail. This is what was there before; it tries again in 10 seconds." : "Couldn't read your mail. It tries again in 10 seconds.") : null,
    items.length ? h("ul", { class: "mr-rows" }, items.map(row)) : d.error ? null : empty(d.unset ? "Mail isn't connected on this machine." : cur.key ? "Nothing here." : "No mail yet."),
    held ? h("p", { class: "mail-held" }, held === 1 ? "One message isn't shown here because it may have grades in it." : held + " messages aren't shown here because they may have grades in them.") : null);
  if (want && want[0] !== "~" && !open && every.length) setTimeout(() => go("mail"), 0);   // an email that's gone: back to the list
  return h("div", { class: "page mr", "data-key": "mail", "data-open": open ? "" : null, "data-boxes": pick ? "" : null }, boxPane, listPane, readPane);
}
