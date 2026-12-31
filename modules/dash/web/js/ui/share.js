// Share this result: one conversation as one page its owner can post. The dash builds it (share.py) and the browser saves it, or keeps it
// behind a link (share_links.py): for anyone with the link, or only for the emails listed. A link is a snapshot and can be turned off.
// First a preview with every message and a Remove button on each, and one plain line that what's on the page becomes public if it is posted.
// Where the app allows it (/api/share-links live), a third kind: a live chat link (kind chat, /si/ID/), where the emails listed sign in,
// read the conversation as it goes on and write in it as a guest (web/guest.html).
import { h, tr } from "../core/dom.js";
import { S, jget, post, can } from "../core/store.js";
import { href } from "../core/router.js";
import { button } from "./kit.js";
import { confirm } from "./dialog.js";

// An email-only link goes to /si/ID: the same page behind a door that always asks the reader to sign in (/s/* lets anyone through).
// E461: any is the address links for anyone open on over Tailscale Funnel, where the app has no public address of its own (base).
const named = kind => kind === "people" || kind === "chat";
export const linkUrl = (l, base, any) => (base || (!named(l.kind) && any) || location.origin) + (l.kind === "people" ? "/si/" + l.id : l.kind === "chat" ? "/si/" + l.id + "/" : "/s/" + l.id);
export const HERE_NOTE = "opens only on this computer: no public address is set up", NAMED_NOTE = "opens only on this computer: needs your own name on the internet";
const NAMED_HERE = "Links for people you name need your own name on the internet, so this one would open only on this computer. To send the page to someone, use a link for anyone, or save it and send the file.";
export const okBase = b => typeof b === "string" && BASE_OK.test(b) ? b : "";
export const BASE_OK = /^https:\/\/[a-z0-9.-]+(:\d+)?$/, isHere = () => /^(127\.|localhost$|\[::1\]$)/.test(location.hostname);
// One link's row: its address, Copy, Email it, Update link where it can be made again, and Turn off.
// E455: the way to Settings' part that sets the address up; it opens there (toAddress). Only this computer can change it, so only there is it offered.
export const toAddress = { open: false };
export const addressLink = () => S.app.route === "local" && S.app.outside && can("config") ? h("a", { href: href("settings", "access-from-outside"), onclick: (_, a) => { toAddress.open = true; a.closest("dialog")?.close(); } }, "Set up an address others can open") : null;
// env: { list, base(), any(), localOnly(kind), update(l) } of the dialog it is in; update(l) gives, for a link that can be remade, a function
// returning what to send at the click (what the dialog holds then), or nothing. Only a full sign-in updates a link (dash.py, config).
// E377: Update link keeps the address and puts the page as it is now behind it (/api/share-update), so a link already sent shows the new one.
export async function updateLink(l, body, said) {
  said.textContent = tr("Updating…");
  try { await post("/api/share-update", { id: l.id, ...body }); said.textContent = tr("Updated: the same link shows it as it is now."); return true; }
  catch (e) { said.textContent = tr("Not updated: ") + (e?.message || ""); return false; }
}
function linkRowOf(l, env) {
  const url = linkUrl(l, env.base(), env.any()), body = env.update && can("config") ? env.update(l) : null, said = h("p", { class: "sh-said", role: "status" });
  const box = h("input", { class: "input sh-url", readonly: "", value: url, "aria-label": "Link" }); box.addEventListener("focus", () => box.select());
  const who = (l.what === "page" ? tr("This page only") + " · " : "") + (l.kind === "chat" ? tr("Live chat: ") + (l.emails || []).join(", ") + (l.what === "page" ? "" : " · " + tr("opens the whole chat, as it goes on")) : l.kind === "people" ? tr("Only: ") + (l.emails || []).join(", ") : tr("Anyone with the link")) + (env.localOnly(l.kind) ? tr(" (opens only on this computer)") : "") + (l.model_cap ? " · " + tr("may ask the model") + ` ${l.model_cap}/${tr("day")}` : "");
  const mail = "mailto:" + (l.kind === "people" || l.kind === "chat" ? (l.emails || []).map(encodeURIComponent).join(",") : "") + "?subject=" + encodeURIComponent(l.title || "A conversation") + "&body=" + encodeURIComponent(url);
  const row = h("div", { class: "sh-link", "data-id": l.id },
    h("div", { class: "meta" }, who, l.opened ? ` · ${tr("opened")} ${l.opened}×` : ""), box,
    h("div", { class: "sh-link-a" },
      button("Copy", async () => { try { await navigator.clipboard.writeText(url); } catch { box.select(); document.execCommand?.("copy"); } }, { size: "s" }),
      h("a", { class: "btn", "data-size": "s", href: mail }, tr("Email it")),
      body ? button("Update link", () => updateLink(l, body(), said), { size: "s", title: "Same link, the page as it is now" }) : null,
      button("Turn off", async () => { await post("/api/share-unlink", { id: l.id }); row.remove(); if (!env.list.querySelector(".sh-link")) env.list.hidden = true; }, { size: "s", kind: "quiet", title: "The link stops working for everyone" })),
    said);
  return row;
}

/** Hands a file to the device's share sheet, where that is how files are kept (a phone or a tablet: an app on a phone's home
 *  screen can't follow a download link). "shared"; "cancelled"; "late" when the last tap was too long ago for the browser to open it,
 *  so ask for another; "" when there is no share sheet here or it failed: save the file with download(). */
export async function shareFile(file, title) {
  if (!file || !matchMedia("(pointer: coarse)").matches || !navigator.canShare?.({ files: [file] })) return "";
  try { await navigator.share(title ? { files: [file], title } : { files: [file] }); return "shared"; }
  catch (e) { return { AbortError: "cancelled", NotAllowedError: "late" }[e?.name] || ""; }
}
/** Saves a blob to the downloads under that name. */
export function download(blob, name, keepMs = 5000) {
  const u = URL.createObjectURL(blob), a = h("a", { href: u, download: name, hidden: "" });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), keepMs);
}

// A built page ({ html, name }) to the person: a phone hands the file to its share sheet (Messages, Mail, Files); a computer, or a
// phone that has no share sheet, saves it to downloads. Building the page can outlast the tap (Safari then refuses the share sheet), so
// the window (dlg) asks for one more tap on a button of its own. Returns what the window says.
async function saveFile(r, dlg) {
  const file = typeof File === "function" ? new File([r.html], r.name, { type: "text/html" }) : null;
  const did = await shareFile(file, r.name);
  if (did === "late") {
    const said = dlg.querySelector(".dlg-err"), again = button("Share the page", async () => {
      const now = await shareFile(file, r.name);
      if (now !== "cancelled") again.remove();   // closed without sending: the button stays for another try
      said.textContent = tr(fileSaid(now, r));
    }, { kind: "primary" });
    dlg.querySelector(".dlg-a").append(again); again.focus({ preventScroll: true });
    return "The page is ready to share.";
  }
  return fileSaid(did, r);
}
function fileSaid(did, r) {
  if (did === "shared") return `Shared ${r.name}. It is a single page that works offline.`;
  return did === "cancelled" ? "Not shared." : keepFile(r);
}
function keepFile(r) {
  download(new Blob([r.html], { type: "text/html;charset=utf-8" }), r.name);
  return `Saved as ${r.name} in your downloads. It is a single page that works offline.`;
}

/** The server's reason a chat can't be shared, as a sentence. */
const noShare = why => (t => t.charAt(0).toUpperCase() + t.slice(1) + ".")(tr(why));

export async function shareDialog(th) {
  let pv;
  try { pv = await jget("/api/share-preview?thread=" + encodeURIComponent(th)); }
  catch { pv = null; }
  if (pv && pv.why) return confirm({ title: "Share this result", body: [h("p", null, noShare(pv.why))], ok: "Close", notice: true, onOk: () => {} });   // E456: a chat that has read from connected apps is never shared
  // no reply, or one without its messages (an older dash, a fixture): say so in the window rather than open nothing
  if (!pv || !Array.isArray(pv.items)) return confirm({ title: "Share this result", body: ["Nothing to share here yet."], ok: "Close", notice: true, onOk: () => {} });
  pv.files = pv.files || []; pv.agents = pv.agents || [];
  const gone = new Set(), withFiles = h("input", { type: "checkbox", checked: true });   // on, as share.py builds it: `checked: ""` came out off once dom.js set() made it !!v (design pass 12-13 #3)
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
  // E375: where a link works. The dash names the app's public address (base) when one is set up; with none, an app opened at
  // 127.0.0.1 or localhost would hand out a link nobody else can reach, so the dialog says so and points to the file.
  let base = "", any = "", here = isHere();
  const localOnly = kind => !base && here && (named(kind) || !any);
  const onlyWhy = h("span"), onlyHere = h("p", { class: "meta sh-local", hidden: "" }, onlyWhy, " ", addressLink());
  function sync() {
    peopleRow.hidden = !emailed();
    onlyHere.hidden = !(mode() !== "file" && localOnly(mode()));
    onlyWhy.textContent = tr(any ? NAMED_HERE : "This app has no public address set up, so a link opens only on this computer. To send the page to someone, save it and send the file.");
    const ok = document.querySelector("dialog.dlg .dlg-a button[type=submit]");
    if (ok) ok.textContent = tr(mode() === "file" ? "Save the page" : "Make the link");
  }
  const list = h("div", { class: "sh-links", "aria-label": "Links to this conversation" });
  const env = { list, base: () => base, any: () => any, localOnly, update: l => l.remade ? () => ({ remove: [...gone], files: withFiles.checked }) : null };   // as the dialog is set now: those removals become the link's
  const urlOf = l => linkUrl(l, base, any), linkRow = l => linkRowOf(l, env);
  list.hidden = true;
  const got = jget("/api/share-links?thread=" + encodeURIComponent(th)).then(r => {
    base = okBase(r?.base); any = okBase(r?.base_anyone);
    if (r?.live) how.append(pick("chat", "Live chat with these people", "they sign in, see this whole conversation as it goes on, and can write in it"));
    for (const v of ["anyone", "people", "chat"]) { const m = localOnly(v) && how.querySelector(`input[value=${v}] + span .meta`); if (m) m.textContent = tr(any ? NAMED_NOTE : HERE_NOTE); }
    for (const l of r?.links || []) list.append(linkRow(l)); list.hidden = !list.querySelector(".sh-link");
  }).catch(() => {});
  const dlg = confirm({
    title: "Share this result", ok: "Save the page", failText: "Not done",
    body: [h("p", { class: "sh-notice" }, pv.notice), how, onlyHere, peopleRow, list,
      h("p", { class: "meta" }, `${pv.agents.length} agent${pv.agents.length === 1 ? "" : "s"}, ${pv.items.length} messages.`),   // "one file" is Save the page's own note; it was wrong under a link (design pass 12-13 #4)
      hasFiles ? h("label", { class: "opt" }, withFiles, "Include pictures and small text files you were sent") : null,
      h("div", { class: "sh-list", tabindex: "0", "aria-label": "Messages on the page" }, rows)],
    onOk: async () => {
      if (mode() !== "file") {
        await got;
        const emails = emailed() ? people.value : "";
        if (emailed() && !emails.trim()) { people.focus(); throw new Error("Add at least one email"); }
        const l = await post("/api/share-link", { thread: th, remove: [...gone], files: withFiles.checked, kind: mode(), emails });
        const row = linkRow(l); list.prepend(row); list.hidden = false;
        let copied = false; try { await navigator.clipboard.writeText(urlOf(l)); copied = true; } catch {}
        row.querySelector(".sh-url").focus();
        if (mode() === "chat") return (copied ? "Link made and copied. " : "Link made. ") + "Send it with Email it. Only those emails can open it; they see this conversation live and their messages come here, answered by the agent. Turn off ends it.";
        if (localOnly(mode())) return (copied ? "Link made and copied. " : "Link made. ") + "It opens only on this computer, since this app has no public address set up. To send the page to someone, choose Save the page. Turn off ends the link.";
        return (copied ? "Link made and copied. " : "Link made. ") + (mode() === "people" ? "Send it with Email it; only those emails can open it." : "Anyone who has it can read the page.") + " It shows the conversation as it is now; Turn off ends it.";
      }
      return saveFile(await post("/api/share-build", { thread: th, remove: [...gone], files: withFiles.checked }), dlg);
    },
  });
  // Cancel and Save stay in view (design pass 12-13 #5): the result line and the buttons sit in a footer pinned to the window's
  // bottom, and only the window scrolls (.sh-dlg in components.css), not the message list inside it as well.
  dlg.classList.add("sh-dlg");
  const err = dlg.querySelector(".dlg-err"), act = dlg.querySelector(".dlg-a");
  if (err && act) { const foot = h("div", { class: "sh-foot" }); act.before(foot); foot.append(err, act); }
  return dlg;
}

// E376: Share this page. One page on its own (an html block in a chat, an html file in the preview) behind a link of its own: /s/ID
// opens just that page running, sealed off with no network, with no ask, steps, replay or footer around it. The dash scrubs it like
// a page on a share page (share.page) and refuses one where something private would still show.
// E378: or Save the page, the same sealed, scrubbed page as one file (/api/share-page-build), for an install with no public address,
// where a link opens only on this computer: there Save is picked first, since it is the one way that reaches someone.
export const PAGE_MAX = 1000000;
// src: which page this is (a file's name, a titled block's title): links made from the same src are listed with Update link. An untitled
// block has none, since every untitled page would look alike and Update could put one page behind another's link.
export async function sharePageDialog({ html, title = "", thread = "", src = "" }) {
  if (typeof html !== "string" || !html.trim()) return confirm({ title: "Share this page", body: ["This page is empty."], ok: "Close", notice: true, onOk: () => {} });
  if (html.length > PAGE_MAX) return confirm({ title: "Share this page", body: ["This page is too big to share (over 1 MB)."], ok: "Close", notice: true, onOk: () => {} });
  // E518: a page that saves what a person puts in goes out empty, and a link's page has nowhere to keep more: the box says so, and so does the link's page
  const saves = /\blocalStorage\b/.test(html), linked = saves ? html + `<p style="margin:16px 12px;font:13px/1.4 system-ui,sans-serif">${tr("What you tick and type here is gone when you close this page.")}</p>` : html;
  let base = "", any = "";
  const here = isHere(), localOnly = kind => !base && here && (named(kind) || !any);
  const list = h("div", { class: "sh-links", "aria-label": "Links to this page", hidden: "" });
  const env = { list, base: () => base, any: () => any, localOnly, update: () => () => ({ page: linked }) };
  // E377: links made earlier to this page (same chat, same src, what page) are listed with Update link, which puts this page behind them
  const same = l => !!src && l.what === "page" && l.src === src.trim().slice(0, 200) && (l.thread || "") === (thread || "") && l.kind !== "chat";
  const how = h("div", { class: "sh-how", role: "radiogroup", "aria-label": "Who may open it" });
  const people = h("input", { class: "input", type: "email", multiple: "", autocomplete: "email", placeholder: "name@example.com, another@example.com", "aria-label": "Emails that may open the link" });
  const peopleRow = h("label", { class: "field sh-people", hidden: "" }, h("span", { class: "field-l" }, "Who may open it (they sign in with this email)"), people);
  const mode = () => how.querySelector("input:checked")?.value || "anyone";
  const onlyWhy = h("span"), onlyHere = h("p", { class: "meta sh-local", hidden: "" }, onlyWhy, " ", addressLink());
  // E379: where the app allows it (/api/share-links page_model), a people link's page may ask a small model through askModel(q), up to
  // this many questions a day; 0 leaves it off. The model has no tools and sees only the question.
  let asks = false;
  const cap = h("input", { class: "input sh-cap", type: "number", min: "0", max: "200", step: "1", value: "0", inputmode: "numeric", "aria-label": "Questions a day the page may ask the model" });
  const capRow = h("label", { class: "field sh-cap-row", hidden: "" }, h("span", { class: "field-l" }, tr("Questions a day the page may ask a small model (0: none). Each is logged with the reader's email.")), cap);
  let touched = false;
  const sync = () => {
    peopleRow.hidden = mode() !== "people"; capRow.hidden = !(asks && mode() === "people"); onlyHere.hidden = !(mode() !== "file" && localOnly(mode()));
    onlyWhy.textContent = tr(any ? NAMED_HERE : "This app has no public address set up, so a link opens only on this computer. To send the page to someone, choose Save the page and send the file.");
    const ok = document.querySelector("dialog.dlg .dlg-a button[type=submit]");
    if (ok) ok.textContent = tr(mode() === "file" ? "Save the page" : "Make the link");
  };
  const pick = (v, label, note) => { const r = h("input", { type: "radio", name: "sh-page-how", value: v }); if (v === "anyone") r.checked = true; r.addEventListener("change", () => { touched = true; sync(); }); return h("label", { class: "opt" }, r, h("span", null, h("b", null, label), " ", h("span", { class: "meta" }, note))); };
  how.append(pick("anyone", "Anyone with the link", "whoever has it can open the page"), pick("people", "Only these people", "each signs in with their email first"),
    pick("file", "Save the page", "one file to send, that runs in any browser"));
  const got = jget("/api/share-links?thread=" + encodeURIComponent(thread)).then(r => {
    base = okBase(r?.base); any = okBase(r?.base_anyone);
    asks = r?.page_model === true;
    if (r?.never) {   // E456: this chat has read from connected apps: no link and no saved page, and it says why
      dlg.querySelector(".sh-notice").textContent = noShare(r.never); dlg.querySelector(".dlg-a button[type=submit]").remove();
      for (const e of [how, onlyHere, peopleRow, capRow, list]) e.remove(); return;
    }
    for (const l of (r?.links || []).filter(same)) list.append(linkRowOf(l, env)); list.hidden = !list.querySelector(".sh-link");
    for (const v of ["anyone", "people"]) { const m = localOnly(v) && how.querySelector(`input[value=${v}] + span .meta`); if (m) m.textContent = tr(any ? NAMED_NOTE : HERE_NOTE); }
    if (localOnly("anyone")) {
      if (!touched) how.querySelector("input[value=file]").checked = true;
    }
    sync();
  }).catch(() => {});
  const dlg = confirm({
    title: "Share this page", ok: "Make the link", failText: "Not done",
    body: [h("p", { class: "sh-notice" }, tr("The link opens just this page, running as it does here, with nothing of the chat around it. Whoever opens it can see everything on the page and read its code.")),
      saves ? h("p", { class: "sh-saves" }, tr("What you ticked and typed on it stays with you: the page goes out empty.")) : null,
      how, onlyHere, peopleRow, capRow, list],
    onOk: async () => {
      await got;
      if (mode() === "file") return saveFile(await post("/api/share-page-build", { page: html, title, thread }), dlg);
      const emails = mode() === "people" ? people.value : "";
      if (mode() === "people" && !emails.trim()) { people.focus(); throw new Error("Add at least one email"); }
      const n = asks && mode() === "people" ? Math.trunc(Number(cap.value) || 0) : 0;
      if (n < 0 || n > 200) { cap.focus(); throw new Error("Questions a day: 0 to 200"); }
      const l = await post("/api/share-link", { thread, page: linked, title, kind: mode(), emails, ...(n ? { model_cap: n } : {}), ...(src ? { src } : {}) });
      const row = linkRowOf(l, env); list.prepend(row); list.hidden = false;
      let copied = false; try { await navigator.clipboard.writeText(linkUrl(l, base, any)); copied = true; } catch {}
      row.querySelector(".sh-url").focus();
      return (copied ? "Link made and copied. " : "Link made. ") + (localOnly(mode()) ? "It opens only on this computer, since this app has no public address set up. " : mode() === "people" ? "Send it with Email it; only those emails can open it. " : "Anyone who has it can open the page. ") + "It shows the page as it is now; Turn off ends it.";
    },
  });
  return dlg;
}
