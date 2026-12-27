// The Files list in the preview panel: every file attached in this conversation and the files and web links its posts name (newest
// first, from the posts, so folded and older messages count), then a project's folder you browse. A click opens the file in the same preview; All files in its header comes back here, to the
// folder you were in. Folders come from the Knowledge API (/api/kb/open, under the "files" right), so a project file is read
// the way Knowledge reads it: redacted text, images as images, nothing run.
import { h, tr } from "../core/dom.js";
import { S, can, said, jget, subscribe } from "../core/store.js";
import { KB_API } from "../ui/kbapi.js";
import { button, icon } from "../ui/kit.js";
import { threadShelf, shelfOpens, shelfThread, kindOf, badgeOf, keyOf, isDesign, maybeDesign, filesClosedByHand, openFiles, headEnd, panelLink } from "../ui/preview.js";
import { designMeta } from "../ui/designmeta.js";
import { fix } from "../core/format.js";
import { agentLabel, inConversation } from "../core/model.js";
import { sideOn } from "../ui/chatlook.js";
import { chatSide, drawSide } from "./chatside.js";
import { chatSection, openProject } from "./project.js";

const KEY = "pv.dir", ROOT = "projects";
let dir = null;   // the folder shown, kept between openings
try { dir = localStorage.getItem(KEY); } catch (e) {}
if (!dir || !(dir === ROOT || dir.startsWith(ROOT + "/"))) dir = ROOT;
// On a live chat link's page (guest.js) the list is only the project folders that link may read; null in the app itself.
const guestDirs = () => (S.app && S.app.guest ? (S.app.guest.kb || []).map(n => ROOT + "/" + n) : null);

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

// A board, a 3D part, a chip or a trace among an agent's files has a small picture of it and says which revision it is, as its card in the
// chat does (ui/designmeta.js). Both arrive after the row is drawn, and it is dressed where it stands: the list keeps its place.
const DRESS = new WeakMap(); let dressing = false;
function dress(r) {
  const d = DRESS.get(r), m = d && designMeta(d.key, d.th); if (!m) return;
  const b = r.firstElementChild, s = r.querySelector(".pf-n>.meta"), line = [m.line || d.size, d.by].filter(Boolean).join(" · ");
  if (s && s.textContent !== line) s.textContent = line;
  if (m.pic && !b.querySelector("img")) { b.replaceChildren(h("img", { src: m.pic, alt: "", draggable: "false" })); b.dataset.pic = ""; }
}
function designRow(r, f, size, by) {
  DRESS.set(r, { key: keyOf(f), th: shelfThread() || "", size, by }); r.dataset.dsg = ""; r.dataset.pvKey = keyOf(f); dress(r);
  if (!dressing) { dressing = true; subscribe(() => { for (const x of document.querySelectorAll(".pf-row[data-dsg]")) dress(x); }); }
  return r;
}

// Which few the card shows before the rest folds: what a person opens. Pages, documents, boards and parts first, then pictures and the rest, and last the
// working files of a job (patches, code and its tests, logs, "before" pictures). The list itself stays newest first.
const PAGE = /\.(html?|pdf|md|docx?|xlsx?|pptx?|csv)$/i, WORK = /\.(diff|patch|py|m?js|ts|sh|css|c|h|rs|go|v|sv|log|jsonl?|ya?ml|toml|ini|lock)$|(^|[_. -])before([_. -]|$)/i;
const rank = x => { const n = String(x.name || "").split("/").pop(), path = String(x.url || x.kb || x.name || "").split(/[?#]/)[0];
  return x.doc || !x.url && isDesign(x) ? 0 : x.url ? (WORK.test(path) ? 2 : 0) : WORK.test(n) ? 2 : PAGE.test(n) ? 0 : 1; };
export const few = (items, n) => new Set(items.map((x, i) => ({ r: rank(x), i })).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, n).map(o => o.i));
// Like ChatGPT's Outputs and Sources: what agents made, then what you sent; then what the posts link to. Newest first.
// The card that opens by itself shows a few of each, so it never scrolls; the rest are a click away in the side panel (components.css).
const AUTO_N = 6, AUTO_FILES = 3, LINKS_N = 40;
let allLinks = null;   // the conversation whose whole link list was asked for
function conversation(open) {
  const shelf = threadShelf(), walk = shelfOpens(shelf), th = shelfThread();
  const by = w => (w ? "from " + w : "");
  const show = x => () => open(walk, walk.indexOf(x));
  const one = f => {
    const size = fsize(f.size), from = by(who(f)), r = row(f.name, [size, f.vers > 1 ? tr(`${f.vers} versions`) : "", from].filter(Boolean).join(" · "), f.doc ? "DOC" : badgeOf(f.name), f.doc ? "pdf" : kindOf(f.name), show(f));
    return !f.doc && maybeDesign(f) ? designRow(r, f, size, from) : r;
  };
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
  const guest = guestDirs();
  const own = side && sideOn() && shelfThread() ? chatSide(shelfThread()) : null;
  head.replaceChildren(h("div", { class: "pv-t" },
    icon(own ? "sidebar" : "folder", { cls: "pf-ic" }),
    h("div", { class: "pv-n" }, h("span", { class: "pv-fn" }, own ? "This chat" : "Files"), own ? h("span", { class: "cs-st" }) : null),
    headEnd({ link: panelLink("files"), esc: !own, close: () => { if (!guest) filesClosedByHand(); close(); } })));   // the head every panel has (re-check 12-10, 1)
  const here = guest ? null : conversation(open);
  // The newest designs of the projects this chat works on, or whose files its posts link to; it keeps up by itself (project.js).
  const dsg = can("files") && shelfThread() ? h("section", { class: "dgn-chat", "aria-label": "Designs", hidden: true }) : null;
  // Beside a chat the panel is that chat's: the project folders and the library are behind its "All files" (abad5, 12-21).
  const proj = guest || !own && can("files") ? h("section", { class: "pf-sec", "aria-label": "Project files" }, h("h3", { class: "pf-h", "aria-level": "2" }, "Project files"), guest ? null : row("All designs", "Boards, models, chips and simulations", icon("cube"), "cad", () => openProject("")), h("div", { class: "pf-dir" })) : null;
  // The library's documents, newest first: one opens beside this chat to mark up, its notes coming here (ui/docviewer.js sideViewer).
  const docs = !own && can("files") && thread() ? h("section", { class: "pf-sec", "aria-label": "Documents", hidden: true }) : null;
  body.replaceChildren(h("div", { class: "pf" }, own, dsg, here, own ? h("div", { class: "cs cs-end" }) : null, docs, proj));
  if (own) drawSide(own, own.dataset.th);   // in place now: its messages under the files, its state by the panel's name
  body.scrollTop = 0;
  if (dsg) chatSection(dsg, shelfThread(), () => threadShelf(false).links.filter(l => /^projects\//.test(l.kb || "")).map(l => l.kb).reverse());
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
  // A guest starts in the link's one project, or at a list of them when it has several; a folder of any other project is never asked for.
  const mine = guestDirs(), top = mine && mine.length === 1 ? mine[0] : ROOT;
  if (mine && !mine.some(m => path === m || path.startsWith(m + "/"))) path = top;
  box.replaceChildren(h("p", { class: "meta pf-none" }, "Loading…"));
  let d;
  if (mine && path === ROOT) d = { entries: mine.map(p => ({ dir: true, path: p, name: p.slice(ROOT.length + 1) })) };
  else try {
    const r = await fetch(KB_API + "open?path=" + encodeURIComponent(path), { cache: "no-store" });
    if (r.status === 404 && path !== top) return browse(box, top, open);   // the remembered folder went away
    if (r.status === 403) return box.replaceChildren(h("p", { class: "meta pf-none" }, "This sign-in can't read project files."));
    if (!r.ok) throw new Error(said(r.status));
    d = await r.json();
  } catch (e) {
    return box.replaceChildren(h("p", { class: "meta pf-none" }, "Couldn't list this folder: " + (e && e.message || e)));
  }
  if (!box.isConnected) return;
  dir = path; if (!mine) try { localStorage.setItem(KEY, path); } catch (e) {}
  const parts = path.split("/"), from = top === ROOT ? 0 : 1, go = p => () => browse(box, p, open);
  const crumbs = h("nav", { class: "pf-crumbs", "aria-label": "Folder" }, parts.map((p, i) => {
    if (i < from) return null;   // the link has one project: the path starts at its name
    const to = parts.slice(0, i + 1).join("/"), last = i === parts.length - 1;
    return [i > from ? h("span", { class: "pf-sep", "aria-hidden": "true" }, "/") : null,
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
    ...(d.more ? [h("p", { class: "meta pf-none" }, mine ? "More files are here than the list shows." : "More files are here than the list shows; Knowledge has them all.")] : []));
}
