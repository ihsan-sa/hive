// The Files list in the preview panel: every file this conversation shows (attachments and file links, in page order), then
// a project's folder you browse. A click opens the file in the same preview; All files in its header comes back here, to the
// folder you were in. Folders come from the Knowledge API (/api/kb/open, under the "files" right), so a project file is read
// the way Knowledge reads it: redacted text, images as images, nothing run.
import { h } from "../core/dom.js";
import { can, said, jget } from "../core/store.js";
import { button, icon } from "../ui/kit.js";
import { threadFiles, kindOf, badgeOf, filesClosedByHand, openFiles, headEnd, panelLink } from "../ui/preview.js";
import { fix } from "../core/format.js";

const KEY = "pv.dir", ROOT = "projects";
let dir = null;   // the folder shown, kept between openings
try { dir = localStorage.getItem(KEY); } catch (e) {}
if (!dir || !(dir === ROOT || dir.startsWith(ROOT + "/"))) dir = ROOT;

const fsize = n => (n == null ? "" : n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " kB" : fix((n / 1048576), 1) + " MB");
const who = f => (f.from ? (f.from === "person" ? "you" : f.from) : "");

// A long name is cut in its stem and keeps its ending: "wombat-no….md", not "wombat-notes.…" (design re-check 12-10, 8).
const nameParts = n => { const m = /^(.+?)(\.[A-Za-z0-9]{1,6})$/.exec(n); return m ? [h("span", { class: "pf-st", style: `--e:${m[2].length + 1}ch` }, m[1]), h("span", { class: "pf-ext" }, m[2])] : [h("span", { class: "pf-st" }, n)]; };   // inline, not flex: flex items would put a line break in the name's text
function row(name, sub, badge, kind, onclick, cls) {
  name = name || "Untitled file";
  return h("button", { type: "button", class: "pf-row" + (cls ? " " + cls : ""), title: name, onclick },
    h("b", { class: "pv-badge", "data-kind": kind }, badge),
    h("span", { class: "pf-n" }, h("span", { class: "pf-fn" }, ...nameParts(name)), sub ? h("span", { class: "meta" }, sub) : null));
}

export function drawFiles(head, body, { open, close }) {
  head.replaceChildren(h("div", { class: "pv-t" },
    icon("folder", { cls: "pf-ic" }),
    h("div", { class: "pv-n" }, h("span", { class: "pv-fn" }, "Files")),
    headEnd({ link: panelLink("files"), close: () => { filesClosedByHand(); close(); } })));   // the head every panel has (re-check 12-10, 1)
  const mine = threadFiles();
  // Like ChatGPT's Outputs and Sources: what agents made, then what you sent. Prev/Next still walks them all in page order.
  const one = (f, i) => row(f.name, [fsize(f.size), who(f) && "from " + who(f)].filter(Boolean).join(" · "), f.doc ? "DOC" : badgeOf(f.name), f.doc ? "pdf" : kindOf(f.name), () => open(mine, i));
  const out = [], src = [];
  mine.forEach((f, i) => (f.from === "person" ? src : out).push(one(f, i)));
  // The card that opens by itself shows a few, so it never scrolls; the rest are a click away in the side panel (components.css).
  const AUTO_N = 6;
  [...out, ...src].slice(AUTO_N).forEach(r => r.classList.add("pf-x"));
  const group = (t, rows) => rows.length ? [h("h3", { class: "pf-h" }, t, h("span", { class: "pf-c" }, String(rows.length))), ...rows] : [];
  const here = h("section", { class: "pf-sec", "aria-label": "In this conversation" },
    ...(mine.length ? [...group("Outputs", out), ...group("Sources", src),
      h("button", { type: "button", class: "pf-more pf-all", onclick: () => openFiles() }, mine.length > AUTO_N ? "All " + mine.length + " files" : "All files")]
      : [h("h3", { class: "pf-h" }, "In this conversation"), h("p", { class: "meta pf-none" }, "No files here yet. Attach one, or ask an agent to.")]));
  const proj = can("files") ? h("section", { class: "pf-sec", "aria-label": "Project files" }, h("h3", { class: "pf-h" }, "Project files"), h("div", { class: "pf-dir" })) : null;
  // The library's documents, newest first: one opens beside this chat to mark up, its notes coming here (ui/docviewer.js sideViewer).
  const docs = can("files") && thread() ? h("section", { class: "pf-sec", "aria-label": "Documents", hidden: true }) : null;
  body.replaceChildren(h("div", { class: "pf" }, here, docs, proj));
  body.scrollTop = 0;
  if (docs) library(docs, open);
  if (proj) browse(proj.lastChild, dir, open);
}

const thread = () => { const m = /^#comms\/([^/?]+)/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };
let docsAll = false;
async function library(box, open) {
  let list;
  try { list = (await jget("/api/docs")).docs || []; } catch (e) { return; }
  if (!list.length || !box.isConnected) return;
  list.sort((a, b) => (b.at || 0) - (a.at || 0));
  const th = thread(), N = 5;
  const draw = () => {
    const shown = docsAll ? list : list.slice(0, N);
    box.replaceChildren(...[h("h3", { class: "pf-h" }, "Documents", h("span", { class: "pf-c" }, String(list.length))),
      ...shown.map(d => row(d.title, ["rev " + d.rev, d.drafts ? d.drafts + " unsent" : "", d.open ? d.open + " open notes" : ""].filter(Boolean).join(" · "), "DOC", "pdf",
        () => open([{ doc: d.id, name: d.title, thread: th }], 0))),
      list.length > N ? h("button", { type: "button", class: "pf-row pf-docmore", onclick: () => { docsAll = !docsAll; draw(); } },
        h("span", { class: "pf-n" }, h("span", { class: "meta" }, docsAll ? "Fewer" : "All " + list.length + " documents"))) : null].filter(Boolean));
    box.hidden = false;
  };
  draw();
}

async function browse(box, path, open) {
  box.replaceChildren(h("p", { class: "meta pf-none" }, "Loading…"));
  let d;
  try {
    const r = await fetch("/api/kb/open?path=" + encodeURIComponent(path), { cache: "no-store" });
    if (r.status === 404 && path !== ROOT) return browse(box, ROOT, open);   // the remembered folder went away
    if (r.status === 403) return box.replaceChildren(h("p", { class: "meta pf-none" }, "This sign-in can't read project files."));
    if (!r.ok) throw new Error(said(r.status));
    d = await r.json();
  } catch (e) {
    return box.replaceChildren(h("p", { class: "meta pf-none" }, "Couldn't list this folder: " + (e && e.message || e)));
  }
  if (!box.isConnected) return;
  dir = path; try { localStorage.setItem(KEY, path); } catch (e) {}
  const parts = path.split("/"), go = p => () => browse(box, p, open);
  const crumbs = h("nav", { class: "pf-crumbs", "aria-label": "Folder" }, parts.map((p, i) => {
    const to = parts.slice(0, i + 1).join("/"), last = i === parts.length - 1;
    return [i ? h("span", { class: "pf-sep", "aria-hidden": "true" }, "/") : null,
      last ? h("span", { class: "pf-cur", "aria-current": "page" }, i ? p : "Projects")
        : h("button", { type: "button", class: "pf-crumb", onclick: go(to) }, i ? p : "Projects")];
  }));
  const ents = (d.entries || []).filter(e => !e.worktree);
  const files = ents.filter(e => !e.dir).map(e => ({ kb: e.path, name: e.name, size: e.size, t: e.t }));
  const rows = ents.map(e => e.dir
    ? row(e.name, e.title || "", "dir", "dir", go(e.path), "pf-d")
    : row(e.name, [fsize(e.size), e.title].filter(Boolean).join(" · "), badgeOf(e.name), kindOf(e.name), () => open(files, files.findIndex(f => f.kb === e.path))));
  // At the top there can be dozens of projects: show a few, the rest on request.
  const cap = path === ROOT && rows.length > 6 && !box.dataset.all;
  const list = h("div", { class: "pf-list" }, cap ? rows.slice(0, 6) : rows);
  if (cap) list.append(h("button", { type: "button", class: "pf-more", onclick: () => { box.dataset.all = "1"; browse(box, path, open); } }, "Show all " + rows.length + " projects"));
  box.replaceChildren(parts.length > 1 ? crumbs : "", rows.length ? list : h("p", { class: "meta pf-none" }, "This folder is empty."),
    ...(d.more ? [h("p", { class: "meta pf-none" }, "More files are here than the list shows; Knowledge has them all.")] : []));
}
