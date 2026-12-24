// The Files list in the preview panel: every file attached in this conversation and the files and web links its posts name (newest
// first, from the posts, so folded and older messages count), then a project's folder you browse. A click opens the file in the same preview; All files in its header comes back here, to the
// folder you were in. Folders come from the Knowledge API (/api/kb/open, under the "files" right), so a project file is read
// the way Knowledge reads it: redacted text, images as images, nothing run.
import { h } from "../core/dom.js";
import { can, said, jget } from "../core/store.js";
import { button, icon } from "../ui/kit.js";
import { threadShelf, shelfOpens, shelfThread, kindOf, badgeOf, filesClosedByHand, openFiles, headEnd, panelLink } from "../ui/preview.js";
import { fix } from "../core/format.js";
import { agentLabel, inConversation } from "../core/model.js";
import { sideOn } from "../ui/chatlook.js";
import { chatSide, drawSide } from "./chatside.js";

const KEY = "pv.dir", ROOT = "projects";
let dir = null;   // the folder shown, kept between openings
try { dir = localStorage.getItem(KEY); } catch (e) {}
if (!dir || !(dir === ROOT || dir.startsWith(ROOT + "/"))) dir = ROOT;

const fsize = n => (n == null ? "" : n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " kB" : fix((n / 1048576), 1) + " MB");
// The sender as the messages name them: "the agent", "Agent B", never a code like a1b2c.
const who = f => (f.from ? (f.from === "person" ? "you" : inConversation(shelfThread(), () => agentLabel(f.from))) : "");

// A long name is cut in its stem and keeps its ending: "wombat-no….md", not "wombat-notes.…" (design re-check 12-10, 8).
const nameParts = n => { const m = /^(.+?)(\.[A-Za-z0-9]{1,6})$/.exec(n); return m ? [h("span", { class: "pf-st", style: `--e:${m[2].length + 1}ch` }, m[1]), h("span", { class: "pf-ext" }, m[2])] : [h("span", { class: "pf-st" }, n)]; };   // inline, not flex: flex items would put a line break in the name's text
function row(name, sub, badge, kind, onclick, cls) {
  name = name || "Untitled file";
  return h("button", { type: "button", class: "pf-row" + (cls ? " " + cls : ""), title: name, onclick },
    h("b", { class: "pv-badge", "data-kind": kind }, badge),
    h("span", { class: "pf-n" }, h("span", { class: "pf-fn" }, ...nameParts(name)), sub ? h("span", { class: "meta" }, sub) : null));
}

// Which few the card shows before the rest folds: what a person opens. Pages and documents first, then pictures and the rest, and last the
// working files of a job (patches, code and its tests, logs, "before" pictures). The list itself stays newest first.
const PAGE = /\.(html?|pdf|md|docx?|xlsx?|pptx?|csv)$/i, WORK = /\.(diff|patch|py|m?js|ts|sh|css|c|h|rs|go|v|sv|log|jsonl?|ya?ml|toml|ini|lock)$|(^|[_. -])before([_. -]|$)/i;
const rank = x => { const n = String(x.name || "").split("/").pop(), path = String(x.url || x.kb || x.name || "").split(/[?#]/)[0];
  return x.doc ? 0 : x.url ? (WORK.test(path) ? 2 : 0) : WORK.test(n) ? 2 : PAGE.test(n) ? 0 : 1; };
export const few = (items, n) => new Set(items.map((x, i) => ({ r: rank(x), i })).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, n).map(o => o.i));
// Like ChatGPT's Outputs and Sources: what agents made, then what you sent; then what the posts link to. Newest first.
// The card that opens by itself shows a few of each, so it never scrolls; the rest are a click away in the side panel (components.css).
const AUTO_N = 6, AUTO_FILES = 3, LINKS_N = 40;
let allLinks = null;   // the conversation whose whole link list was asked for
function conversation(open) {
  const shelf = threadShelf(), walk = shelfOpens(shelf), th = shelfThread();
  const by = w => (w ? "from " + w : "");
  const show = x => () => open(walk, walk.indexOf(x));
  const one = f => row(f.name, [fsize(f.size), by(who(f))].filter(Boolean).join(" · "), f.doc ? "DOC" : badgeOf(f.name), f.doc ? "pdf" : kindOf(f.name), show(f));
  const link = l => {
    const sub = who({ from: l.by });
    if (l.url) return h("a", { class: "pf-row pf-web", href: l.url, target: "_blank", rel: "noopener noreferrer", title: l.url },
      h("b", { class: "pv-badge", "data-kind": "web" }, "WEB"),
      h("span", { class: "pf-n" }, h("span", { class: "pf-fn" }, h("span", { class: "pf-st" }, l.name)), h("span", { class: "meta" }, [l.host, by(sub)].filter(Boolean).join(" · "))));
    const dir = l.kb ? l.kb.split("/").slice(0, -1).join("/") : "";
    return row(l.name, [dir, by(sub)].filter(Boolean).join(" · "), badgeOf(l.name), kindOf(l.name), show(l));
  };
  const files = [...shelf.files].reverse(), links = [...shelf.links].reverse();
  const out = [], src = [];
  const made = files.filter(f => f.from !== "person"), sent = files.filter(f => f.from === "person");
  made.forEach(f => out.push(one(f))); sent.forEach(f => src.push(one(f)));
  const linkRows = links.map(link);
  const nFiles = Math.min(files.length, Math.max(AUTO_FILES, AUTO_N - links.length)), nLinks = Math.min(links.length, AUTO_N - nFiles);
  const keepF = few([...made, ...sent], nFiles), keepL = few(allLinks === th ? links : links.slice(0, LINKS_N), nLinks);
  [...out, ...src].filter((r, i) => !keepF.has(i)).concat(linkRows.filter((r, i) => !keepL.has(i))).forEach(r => r.classList.add("pf-x"));
  const group = (t, rows) => rows.length ? [h("h3", { "aria-level": "2", class: "pf-h" + (rows.every(r => r.classList.contains("pf-x")) ? " pf-x" : "") }, t, h("span", { class: "pf-c" }, String(rows.length))), ...rows] : [];
  const linkGroup = group("Links", linkRows);
  if (allLinks !== th && linkRows.length > LINKS_N) {
    linkGroup.length = LINKS_N + 1;
    linkGroup.push(h("button", { type: "button", class: "pf-more pf-x", onclick: e => { allLinks = th; redrawHere(e.target.closest(".pf"), open); } }, "Show all " + linkRows.length + " links"));
  }
  const all = [files.length ? files.length + (files.length === 1 ? " file" : " files") : "", links.length ? links.length + (links.length === 1 ? " link" : " links") : ""].filter(Boolean).join(" and ");
  return h("section", { class: "pf-sec pf-here", "aria-label": "In this conversation", "data-none": all ? null : "" },
    ...(all ? [...group("Outputs", out), ...group("Sources", src), ...linkGroup,
      h("button", { type: "button", class: "pf-more pf-all", onclick: () => openFiles(undefined, true) }, files.length + links.length > AUTO_N ? "All " + all : "All files and links")]
      : [h("h3", { class: "pf-h", "aria-level": "2" }, "In this conversation"), h("p", { class: "meta pf-none" }, "No files or links here yet. Attach one, or ask an agent to."),
        can("files") ? h("button", { type: "button", class: "pf-more pf-all", onclick: () => openFiles(undefined, true) }, "All files") : null]));
}
/** A new post while the list is open: redraw this conversation's part, leaving the folder and documents as they are. */
export function redrawHere(body, open) {
  const old = body.querySelector(".pf-here"); if (old) old.replaceWith(conversation(open));
}

/** The conversation's own part (chatside.js), as its status, messages and runs change. */
export function redrawSide(body) { const b = body.querySelector(".cs"); if (b) drawSide(b, b.dataset.th); }
export function drawFiles(head, body, { open, close, side }) {
  const own = side && sideOn() && shelfThread() ? chatSide(shelfThread()) : null;
  head.replaceChildren(h("div", { class: "pv-t" },
    icon(own ? "sidebar" : "folder", { cls: "pf-ic" }),
    h("div", { class: "pv-n" }, h("span", { class: "pv-fn" }, own ? "This chat" : "Files"), own ? h("span", { class: "cs-st" }) : null),
    headEnd({ link: panelLink("files"), esc: !own, close: () => { filesClosedByHand(); close(); } })));   // the head every panel has (re-check 12-10, 1)
  const here = conversation(open);
  // Beside a chat the panel is that chat's: the project folders and the library are behind its "All files" (abad5, 12-21).
  const proj = !own && can("files") ? h("section", { class: "pf-sec", "aria-label": "Project files" }, h("h3", { class: "pf-h", "aria-level": "2" }, "Project files"), h("div", { class: "pf-dir" })) : null;
  // The library's documents, newest first: one opens beside this chat to mark up, its notes coming here (ui/docviewer.js sideViewer).
  const docs = !own && can("files") && thread() ? h("section", { class: "pf-sec", "aria-label": "Documents", hidden: true }) : null;
  body.replaceChildren(h("div", { class: "pf" }, own, here, own ? h("div", { class: "cs cs-end" }) : null, docs, proj));
  if (own) drawSide(own, own.dataset.th);   // in place now: its messages under the files, its state by the panel's name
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
    box.replaceChildren(...[h("h3", { class: "pf-h", "aria-level": "2" }, "Documents", h("span", { class: "pf-c" }, String(list.length))),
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
