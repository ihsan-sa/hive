// Share this result: one conversation as one page its owner can post. The dash builds it (share.py) and the browser saves it, or keeps it
// behind a link (share_links.py): for anyone with the link, or only for the emails listed. A link is a snapshot and can be turned off.
// First a preview with every message and a Remove button on each, and one plain line that what's on the page becomes public if it is posted.
// Where the app allows it (/api/share-links live), a third kind: a live chat link (kind chat, /si/ID/), where the emails listed sign in,
// read the conversation as it goes on and write in it as a guest (web/guest.html).
import { h, tr } from "../core/dom.js";
import { jget, post } from "../core/store.js";
import { button } from "./kit.js";
import { confirm } from "./dialog.js";

export async function shareDialog(th) {
  let pv;
  try { pv = await jget("/api/share-preview?thread=" + encodeURIComponent(th)); }
  catch { pv = null; }
  // no reply, or one without its messages (an older dash, a fixture): say so in the window rather than open nothing
  if (!pv || !Array.isArray(pv.items)) return confirm({ title: "Share this result", body: ["Nothing to share here yet."], ok: "Close", onOk: () => {} });
  pv.files = pv.files || []; pv.agents = pv.agents || [];
  const gone = new Set(), withFiles = h("input", { type: "checkbox", checked: "" });
  const rows = pv.items.map(i => {
    const text = h("div", { class: "sh-text", "data-content": "" }, i.text || (i.files || []).map(f => "File: " + f.name).join(", "));
    const b = button("Remove", () => { gone.has(i.id) ? gone.delete(i.id) : gone.add(i.id); row.toggleAttribute("data-gone", gone.has(i.id)); b.textContent = tr(gone.has(i.id) ? "Put back" : "Remove"); }, { size: "s", kind: "quiet", title: "Leave this message out of the page" });
    const row = h("div", { class: "sh-row" }, h("div", { class: "sh-who" }, i.who === "asker" ? h("b", null, "You") : h("b", { "data-content": "" }, i.who), b), text);
    return row;
  });
  const hasFiles = pv.files.length > 0;
  // How: a file to keep, or a link. The OK button says which.
  const how = h("div", { class: "sh-how", role: "radiogroup", "aria-label": "How to share" });
  const people = h("input", { class: "input", type: "email", multiple: "", autocomplete: "email", placeholder: "name@example.com, another@example.com", "aria-label": "Emails that may open the link" });
  const peopleRow = h("label", { class: "field sh-people", hidden: "" }, h("span", { class: "field-l" }, "Who may open it (they sign in with this email)"), people);
  const emailed = () => mode() === "people" || mode() === "chat";
  const pick = (v, label, note) => { const r = h("input", { type: "radio", name: "sh-how", value: v }); if (v === "file") r.checked = true; r.addEventListener("change", sync); return h("label", { class: "opt" }, r, h("span", null, h("b", null, label), " ", h("span", { class: "meta" }, note))); };
  how.append(pick("file", "Save the page", "one file, you choose where it goes"),
    pick("anyone", "Link: anyone with it", "whoever has the link can read it"),
    pick("people", "Link: only these people", "each signs in with their email first"));
  const mode = () => how.querySelector("input:checked")?.value || "file";
  function sync() {
    peopleRow.hidden = !emailed();
    const ok = document.querySelector("dialog.dlg .dlg-a button[type=submit]");
    if (ok) ok.textContent = tr(mode() === "file" ? "Save the page" : "Make the link");
  }
  const list = h("div", { class: "sh-links", "aria-label": "Links to this conversation" });
  // An email-only link goes to /si/ID: the same page behind a door that always asks the reader to sign in (/s/* lets anyone through).
  const urlOf = l => location.origin + (l.kind === "people" ? "/si/" + l.id : l.kind === "chat" ? "/si/" + l.id + "/" : "/s/" + l.id);
  const linkRow = l => {
    const url = urlOf(l);
    const box = h("input", { class: "input sh-url", readonly: "", value: url, "aria-label": "Link" }); box.addEventListener("focus", () => box.select());
    const who = l.kind === "chat" ? tr("Live chat: ") + (l.emails || []).join(", ") : l.kind === "people" ? tr("Only: ") + (l.emails || []).join(", ") : tr("Anyone with the link");
    const mail = "mailto:" + (l.kind === "people" || l.kind === "chat" ? (l.emails || []).map(encodeURIComponent).join(",") : "") + "?subject=" + encodeURIComponent(l.title || "A conversation") + "&body=" + encodeURIComponent(url);
    const row = h("div", { class: "sh-link", "data-id": l.id },
      h("div", { class: "meta" }, who, l.opened ? ` · ${tr("opened")} ${l.opened}×` : ""), box,
      h("div", { class: "sh-link-a" },
        button("Copy", async () => { try { await navigator.clipboard.writeText(url); } catch { box.select(); document.execCommand?.("copy"); } }, { size: "s" }),
        h("a", { class: "btn", "data-size": "s", href: mail }, tr("Email it")),
        button("Turn off", async () => { await post("/api/share-unlink", { id: l.id }); row.remove(); if (!list.querySelector(".sh-link")) list.hidden = true; }, { size: "s", kind: "quiet", title: "The link stops working for everyone" })));
    return row;
  };
  list.hidden = true;
  jget("/api/share-links?thread=" + encodeURIComponent(th)).then(r => {
    for (const l of r?.links || []) list.append(linkRow(l)); list.hidden = !list.querySelector(".sh-link");
    if (r?.live) how.append(pick("chat", "Live chat with these people", "they sign in, see this whole conversation as it goes on, and can write in it"));
  }).catch(() => {});
  const dlg = confirm({
    title: "Share this result", ok: "Save the page", failText: "Not done",
    body: [h("p", { class: "sh-notice" }, pv.notice), how, peopleRow, list,
      h("p", { class: "meta" }, `${pv.agents.length} agent${pv.agents.length === 1 ? "" : "s"}, ${pv.items.length} messages. The page is one file; you choose where to put it.`),
      hasFiles ? h("label", { class: "opt" }, withFiles, "Include pictures and small text files you were sent") : null,
      h("div", { class: "sh-list", tabindex: "0", "aria-label": "Messages on the page" }, rows)],
    onOk: async () => {
      if (mode() !== "file") {
        const emails = emailed() ? people.value : "";
        if (emailed() && !emails.trim()) { people.focus(); throw new Error("Add at least one email"); }
        const l = await post("/api/share-link", { thread: th, remove: [...gone], files: withFiles.checked, kind: mode(), emails });
        const row = linkRow(l); list.prepend(row); list.hidden = false;
        let copied = false; try { await navigator.clipboard.writeText(urlOf(l)); copied = true; } catch {}
        row.querySelector(".sh-url").focus();
        if (mode() === "chat") return (copied ? "Link made and copied. " : "Link made. ") + "Send it with Email it. Only those emails can open it; they see this conversation live and their messages come here, answered by the agent. Turn off ends it.";
        return (copied ? "Link made and copied. " : "Link made. ") + (mode() === "people" ? "Send it with Email it; only those emails can open it." : "Anyone who has it can read the page.") + " It shows the conversation as it is now; Turn off ends it.";
      }
      const r = await post("/api/share-build", { thread: th, remove: [...gone], files: withFiles.checked });
      // A phone hands the file to its share sheet (Messages, Mail, Files); a computer, or a phone that says no, saves it to downloads.
      const file = typeof File === "function" ? new File([r.html], r.name, { type: "text/html" }) : null;
      if (file && matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: r.name }); return `Shared ${r.name}. It is a single page that works offline.`; }
        catch (e) { if (e?.name === "AbortError") return "Not shared."; }
      }
      const u = URL.createObjectURL(new Blob([r.html], { type: "text/html;charset=utf-8" }));
      const a = h("a", { href: u, download: r.name }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 5000);
      return `Saved as ${r.name} in your downloads. It is a single page that works offline.`;
    },
  });
  return dlg;
}
