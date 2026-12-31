// Documents: the person's own Markdown and LaTeX, written in the dashboard with every version kept (k3424, k3426: ui/writer.js at
// #docs/w/<path>), and the library's PDFs, opened to comment on (the person, 11211810943e: "open the pdf of my resume in preview mode and
// then comment on it and then the agent in the chat just like edits and updates the pdf and files in the library at the same time":
// ui/docviewer.js at #docs/<id>). One Find box filters both lists and, past two letters, offers the Markdown and LaTeX files under home that
// aren't in Writing yet. Owner-only (`files` right), like Files and Mail.
import { h } from "../core/dom.js";
import { can, jget, post } from "../core/store.js";
import { href, go } from "../core/router.js";
import { ago } from "../core/format.js";
import { button, empty, list, pageHeader, needFull, staleNote, seg } from "../ui/kit.js";
import { fileKind, kindIcon } from "../ui/filekind.js";
import { chatPlace } from "./comms.js";
import { viewer, poll as pollDoc, leave as leaveDoc } from "../ui/docviewer.js";
import { writer, writerLeave } from "../ui/writer.js";

const PDF = fileKind("a.pdf");   // what the library holds
const D = { list: null, err: null, asked: false, q: "", write: null, wErr: null, noWrite: false, found: null, foundQ: "", newOpen: false, newKind: "md", newErr: null, busy: false };
const loadList = async ctx => {
  const [a, b] = await Promise.allSettled([jget("/api/docs"), D.noWrite ? Promise.resolve(null) : jget("/api/write")]);
  if (a.status === "fulfilled") { D.list = a.value; D.err = null; } else D.err = a.reason.message;
  if (b.status === "fulfilled") { if (b.value) { D.write = b.value; D.wErr = null; } }
  else if (b.reason.status === 404) D.noWrite = true; else D.wErr = b.reason.message;
  ctx.update();
};
let findT = null;
function findFiles(ctx) {
  clearTimeout(findT);
  const q = D.q.trim();
  if (D.noWrite || q.length < 2) { D.found = null; D.foundQ = ""; return; }
  findT = setTimeout(async () => {
    try { const r = await jget("/api/write/find?q=" + encodeURIComponent(q)); if (D.q.trim() === q) { D.found = r; D.foundQ = q; ctx.update(); } } catch (e) {}
  }, 200);
}
const openPath = path => go("docs", "w/" + path);
async function addFile(ctx, path) {
  try { await post("/api/write", { do: "add", path }); openPath(path); } catch (e) { D.newErr = "Couldn't add it: " + e.message; ctx.update(); }
}
async function create(ctx, form) {
  const name = form.querySelector("[name=name]").value.trim(), folder = form.querySelector("[name=folder]").value.trim() || "projects/writing";
  if (!name) { D.newErr = "Give it a name."; ctx.update(); return; }
  D.busy = true; D.newErr = null; ctx.update();
  try { const r = await post("/api/write", { do: "create", folder, name, kind: D.newKind }); D.newOpen = false; openPath(r.path); }
  catch (e) { D.newErr = "Couldn't make it: " + e.message; }
  D.busy = false; ctx.update();
}

function newForm(ctx) {
  return h("form", { class: "dl-new", "data-key": "new", onsubmit: e => { e.preventDefault(); create(ctx, e.target); } },
    h("div", { class: "dl-new-row" },
      h("input", { class: "input", name: "name", type: "text", placeholder: "Name, like Thesis chapter 2", "aria-label": "Name", maxlength: "80", "data-key": "nn", autofocus: "" }),
      seg([["md", "Markdown", "Text with headings, lists and $maths$, drawn as you type"], ["tex", "LaTeX", "A LaTeX document, built to PDF"]], D.newKind, k => { D.newKind = k; ctx.update(); }, { label: "Kind" })),
    h("div", { class: "dl-new-row" },
      h("label", { class: "dl-new-l" }, "In ", h("input", { class: "input", name: "folder", type: "text", value: "projects/writing", "aria-label": "Folder under home", "data-key": "nf" })),
      button(D.busy ? "Making…" : "Make it", null, { type: "submit", kind: "primary", size: "s", busy: D.busy }),
      button("Cancel", () => { D.newOpen = false; D.newErr = null; ctx.update(); }, { kind: "quiet", size: "s" })),
    D.newErr ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, D.newErr) : null);
}

function listPage(ctx) {
  if (!D.list && !D.asked) { D.asked = true; loadList(ctx); }
  if (!D.list && !D.write) return h("div", { class: "page", "data-width": "narrow", "data-key": "docs" }, pageHeader({ title: "Documents" }),
    D.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, "Couldn't read the documents: " + D.err) : empty("Reading…", { kind: "loading" }));
  const q = D.q.trim().toLowerCase(), has = s => !q || s.toLowerCase().includes(q);
  const mine = D.write ? D.write.docs.filter(d => has(d.title + " " + d.path)) : [];
  const known = new Set(D.write ? D.write.docs.map(d => d.path) : []);
  const found = D.found && D.foundQ === D.q.trim() ? D.found.files.filter(f => !known.has(f.path)) : [];
  const wrows = mine.map(d => ({
    key: "w:" + d.path, lead: kindIcon(d.path), title: d.title || d.path.split("/").pop(),
    sub: [fileKind(d.path).word, d.title ? ` · ${d.path}` : d.path.includes("/") ? ` · ${d.path.slice(0, d.path.lastIndexOf("/"))}` : null, d.versions ? [" · ", d.versions + (d.versions === 1 ? " version" : " versions")] : null],
    meta: d.changed ? ago(d.changed * 1000) : "", href: href("docs", "w/" + d.path),
  }));
  const cmts = n => `${n} comment${n === 1 ? "" : "s"}`;
  const docs = D.list ? D.list.docs.filter(d => has(d.title + " " + d.id)) : [];
  const rows = docs.map(d => ({
    key: d.id, lead: kindIcon(PDF), title: d.title,
    sub: [PDF.word, " · ", `${d.id} · revision ${d.rev === "next" ? "new, being filed" : d.rev}` + (d.drafts ? ` · ${cmts(d.drafts)} not sent` : "") + (d.open ? ` · ${cmts(d.open)} with the agent` : "")],
    meta: ago(d.at * 1000), href: href("docs", d.id),
  }));
  return h("div", { class: "page", "data-width": "narrow", "data-key": "docs" },
    pageHeader({ title: "Documents", lead: D.noWrite ? "The library's PDFs. Open one to comment on it: select text or draw a box. An agent edits the file and files the new revision, and it shows up here."
      : "What you write: your Markdown and LaTeX, with every version kept, and the library's PDFs to comment on. The Hive's own notes are in Memory.",
      actions: D.noWrite ? null : button("New", () => { D.newOpen = !D.newOpen; D.newErr = null; ctx.update(); }, { icon: "plus", size: "s", kind: D.newOpen ? "quiet" : null }) }),
    D.newOpen ? newForm(ctx) : null,
    D.err || D.wErr ? staleNote("Couldn't refresh the documents, so this shows the list it read last. It keeps trying.") : null,
    h("input", { class: "input dv-find", type: "search", placeholder: "Find a document", "aria-label": "Find a document", "data-key": "find", value: D.q,
      oninput: e => { D.q = e.target.value; findFiles(ctx); ctx.update(); } }),
    D.noWrite ? null : h("section", { class: "dl-sec", "data-key": "sec-w" },
      h("h2", { class: "dl-h" }, "Writing"),
      list(wrows, { empty: q ? "Nothing in Writing matches." : "Nothing here yet. New starts a document; Find opens a Markdown or LaTeX file you already have." }),
      found.length ? h("div", { class: "dl-found", "data-key": "found" },
        h("p", { class: "meta" }, "Other files under home that match"),
        list(found.slice(0, 12).map(f => ({ key: "f:" + f.path, lead: kindIcon(f.path), title: f.path.split("/").pop(), sub: [fileKind(f.path).word, ` · ${f.path}`],
          meta: button("Open", () => addFile(ctx, f.path), { size: "s", kind: "quiet", title: "Add it to Writing and open it" }) })))) : null),
    D.list ? h("section", { class: "dl-sec", "data-key": "sec-l" },
      D.noWrite ? null : h("h2", { class: "dl-h" }, "Library"),
      list(rows, { empty: q ? "No PDF matches." : "The library has no PDFs yet.", limit: D.more ? 0 : 30, onMore: () => { D.more = true; ctx.update(); } })) : null);
}

export default chatPlace("docs", {
  id: "docs", label: "Documents", tab: () => can("files"),
  poll: { every: 15000, run: ctx => { if (!ctx.arg) loadList(ctx); else if (!ctx.arg.startsWith("w/")) pollDoc(); } },
  leave: () => { leaveDoc(); writerLeave(); D.asked = false; },
  render(ctx) {
    if (!can("files")) return needFull("Documents", "Documents");
    if (!ctx.arg) { writerLeave(); return listPage(ctx); }
    if (ctx.arg.startsWith("w/")) return h("div", { class: "page wrp", "data-key": "write:" + ctx.arg }, writer(ctx.arg.slice(2), ctx));
    writerLeave();
    return h("div", { class: "page dvp", "data-key": "doc:" + ctx.arg },
      h("a", { class: "cm-back dv-back", href: href("docs") }, "‹ Documents"),
      viewer(ctx.arg, ctx));
  },
});
