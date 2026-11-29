// Mail: the Hive's mail, read-only. Owner-only (`files` right). Bodies are untrusted: plain text nodes, nothing is linked or loaded.
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { ago } from "../core/format.js";
import { empty, list, pageHeader, needFull } from "../ui/kit.js";
import { icon } from "../ui/icons.js";
import { markMailSeen } from "../core/mailnew.js";
import { chatPlace } from "./comms.js";
import { lookA } from "../ui/looka.js";

const M = { data: null, open: null };
const kb = n => n == null ? "" : n < 1024 ? n + " B" : Math.round(n / 1024) + " KB";

const load = async ctx => { try { M.data = await jget("/api/mail"); markMailSeen(M.data.items); } catch (e) { M.data = { items: [], ...M.data, error: true }; } ctx.update(); };   // a failed refresh keeps what was already read

export default chatPlace("mail", {
  id: "mail", label: "Mail", tab: () => can("files"),
  poll: { every: 30000, run: load },
  render(ctx) {
    if (!can("files")) return needFull("Mail", "Mail");
    const d = M.data;
    if (!d && !M.asked) { M.asked = true; load(ctx); }
    if (!d) return h("div", { class: "page", "data-width": "narrow", "data-key": "mail" }, pageHeader({ title: "Mail" }), empty("Reading…", { kind: "loading" }));
    // Look A: no lead sentence (it is the title's hover), no chevrons, held mail in one quiet line under the list, attachments as plain names.
    const a = lookA(), items = d.items || [], held = a ? items.filter(m => m.held).length : 0;
    const att = fs => (fs || []).length ? (a ? h("ul", { class: "mail-att" }, fs.map(f => h("li", null, f.name, f.size != null ? h("span", null, kb(f.size)) : null)))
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
            h("pre", { class: "mail-body" }, x.text),
            att(x.attachments))),
          m.truncated ? h("p", { class: "meta" }, "The rest of this message was cut off.") : null) : (last.text || m.text || "").slice(0, 160),
      };
    });
    const about = "Mail to and from the Hive's addresses (h2@, and support@ and the other hivelab.ca addresses), read-only. Plain text only; links aren't opened and attachments aren't brought across.";
    return h("div", { class: "page", "data-width": "narrow", "data-key": "mail" },
      pageHeader(a ? { title: "Mail", hint: about } : { title: "Mail", lead: about + (d.checked ? " Checked " + ago(Date.parse(d.checked)) + "." : "") }),
      d.error ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, rows.length ? "Couldn't check for new mail. This is what was there before; it tries again in 30 seconds." : "Couldn't read your mail. It tries again in 30 seconds.") : null,
      d.error && !rows.length ? null : rows.length || !held ? list(rows, { empty: d.unset ? "Mail isn't connected on this machine." : "No mail yet." }) : null,
      held ? h("p", { class: "mail-held" }, held === 1 ? "One message is held back and not shown here." : held + " messages are held back and not shown here.") : null);
  },
});
