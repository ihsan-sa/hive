// File preview: a post's file, or a file link in a message, opens in a side panel beside the conversation, the way Claude and
// ChatGPT show an artifact. On a phone (a narrow window) it is a sheet from the bottom. The panel is a fixed <aside> outside
// #main, so the view under it keeps polling and morphing; on a wide window #main and #top get a right margin and reflow beside it.
// Renderers live in js/preview/ and load the first time a file needs one. Everything a file holds goes in as text or through
// an <img>/<video>/<audio>/<iframe> pointed at /files/, which dash.py serves sandboxed: HTML runs in an iframe with an opaque
// origin (sandbox="allow-scripts allow-forms", plus the server's sandbox CSP), so it never touches this page, its cookie or the API.
// openPreview(items, i): items are { id, name, size, from, t }; id is the post's 12-hex id, name the file name.
import { h, tr, mount, lit, join } from "../core/dom.js";
import { stamp, ago, fix } from "../core/format.js";
import { button, icon, copyPress, scrim, fileTile } from "./kit.js";
import { fileKind, kindIcon, DOCUMENT, FACTORY } from "./filekind.js";
import { href } from "../core/router.js";
import { sideViewer, sideLeave } from "./docviewer.js";
import { KB_API } from "./kbapi.js";
import { S, can, heldStill } from "../core/store.js";
import { agentish } from "../core/model.js";
import { fillThread } from "../core/oldtext.js";
import { linksNamed } from "./markdown.js";
import { sideOn, onBack } from "./chatlook.js";
import { isZip, isSet, maybeSet, askSet } from "./gerbersets.js";
// A live chat link's guest page (guest.js) opens the same panel; what leads into the app (Knowledge, the Files list, a link to the app) isn't drawn there.
const GUESTPV = () => !!(S.app && S.app.guest);

/** A file's kind, from its name: picks the renderer. What the file is in words, with its drawing: whatIs(). */
const CAD_ON = (() => { try { return localStorage.getItem("h2-cad") !== "0"; } catch { return true; } })();   // the KiCad viewer (preview/cad.js); localStorage h2-cad=0 turns it off
export const KINDS = [
  ["guide", /\.guide\.json$/i, "GUIDE"],   // a build shown step by step in 3D (preview/guide.js)
  ["kicad", CAD_ON ? /\.(kicad_pcb|kicad_sch)$/i : /^$/, "KICAD"],
  ["image", /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i, "IMG"],
  ["model3d", /\.(step|stp|iges|igs|stl|wrl|glb|gltf|3mf|obj)$/i, "3D"],   // turned, zoomed and panned in preview/model3d.js
  ["gerber", /\.(gbr|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm1|drl|xln)$/i, "GBR"],   // a layer or the drill of the files a board is made from (preview/gerberset.js)
  ["chip", /\.(gds|gdsii|gds2|oas)(\.gz)?$/i, "GDS"],   // a chip's layout (preview/chipview.js)
  ["plot", /\.s\d{1,2}p$/i, null],
  ["plot", /\.(vcd|raw|s\d{1,2}p)(\.gz)?$/i, "WAVE"],   // a simulation's or an instrument's traces (preview/plotview.js)
  ["svg", /\.svg$/i, "SVG"],
  ["audio", /^voice-.*\.(webm|mp4)$/i, "AUDIO"],   // a recording made in the box (voicememo.js VOICE), not a video
  ["video", /\.(mp4|webm|mov|m4v)$/i, "VIDEO"],
  ["audio", /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba)$/i, "AUDIO"],
  ["pdf", /\.pdf$/i, "PDF"],
  ["html", /\.html?$/i, "PAGE"],
  ["md", /\.(md|markdown|mdown)$/i, "MD"],
  ["table", /\.(csv|tsv)$/i, null],
  ["notebook", /\.ipynb$/i, "NB"],
  ["json", /\.(json|geojson|webmanifest)$/i, "JSON"],
  ["xlsx", /\.(xlsx|xlsm)$/i, "XLSX"],
  ["docx", /\.docx$/i, "DOCX"],
  ["pptx", /\.pptx$/i, "PPTX"],
  ["diff", /\.(diff|patch)$/i, "DIFF"],
  ["mermaid", /\.(mmd|mermaid)$/i, "MMD"],
  ["latex", /\.(tex|ltx)$/i, "TEX"],
  ["spice", /\.(sp|cir|spice|ckt)$/i, null],
  ["code", /\.(py|pyi|sh|bash|zsh|c|h|cc|cpp|cxx|hpp|hh|rs|js|mjs|cjs|jsx|ts|tsx|yaml|yml|toml|tcl|sdc|xdc|v|sv|vh|svh|go|java|kt|rb|lua|css|scss|xml|sql|r|jl|m|swift|ini|cfg|conf|env|jsonl|ndjson|mk|cmake|dockerfile|lef|def|kicad_pcb|kicad_sch|kicad_sym|net|lib|gds\.txt)$|^(makefile|dockerfile|justfile|gemfile|rakefile)$/i, null],
  ["text", /\.(txt|log|out|err|text|rst|adoc|org|bib|srt|vtt|license)$|^(readme|license|copying|changelog|notice|authors)$/i, null],
];
export function kindOf(name) { for (const [k, re] of KINDS) if (re.test(name)) return k; return "other"; }
/** What a file is, in words with its drawing. Its name says it (filekind.js), but for a zip found to hold a board's Gerbers, a document of the library, which has a title, and a Python box. */
export const whatIs = it => (it.box ? { word: "Python box", icon: "shell" } : it.doc ? DOCUMENT : isSet(it) ? FACTORY : fileKind(it.name));
/** Kinds that need the server's ?view=1 (a page, a frame, or a player with seeking). */
const VIEW = new Set(["svg", "video", "audio", "pdf", "html"]);
// A project's file (it.kb, a home-relative path) comes through the Knowledge API instead, with its rules: text redacted,
// only images and PDFs as raw bytes. Such an item is { kb, name, size, t }.
const kbRaw = it => KB_API + "raw?path=" + encodeURIComponent(it.kb) + (/\.(?:html?|svg)$/i.test(it.name) ? "&view=1" : "");   // a page or a drawing shows in the preview, redacted by the server (R111)
export const kbRawOk = it => /\.(png|jpe?g|gif|webp|pdf)$/i.test(it.name);
export const fileHref = it => (it.kb && it.ref ? "/api/cad/file?" + new URLSearchParams({ path: it.kb, ref: it.ref }) : it.kb ? kbRaw(it) : `/files/${String(it.id).split("/").map(encodeURIComponent).join("/")}/${encodeURIComponent(it.name)}`);   // id groups/<focus>: a group's file
const mergedPdf = it => !!(it.kb && it.ref) && /\.pdf$/i.test(it.name);   // read from its branch: the folder here may not have it, nor Knowledge
export const viewHref = it => (mergedPdf(it) ? fileHref(it) : it.kb ? kbRaw(it) + (/\.pdf$/i.test(it.name) ? "&view=1" : "") : fileHref(it) + (VIEW.has(kindOf(it.name)) ? "?view=1" : ""));
// A page full screen in the app (views/page.js), with the conversation it was opened from so its notes go there.
const pageHref = it => href("page", viewHref(it) + (hashThread() ? "#thread=" + encodeURIComponent(hashThread()) : ""));
// The page of a project's designs, or with no name in it the list of projects (preview/project.js). A design opened from one carries its name too, beside its own path.
export const isPage = it => it.project != null && !it.kb && !it.id;
// What opens in the design viewer (preview/design.js): boards, models, chips, traces, Gerbers (one file, or a zip once it is known to be a set), and a table that is a simulation's result (it.design, from a project's designs).
const DESIGNS = new Set(["kicad", "model3d", "chip", "plot", "gerber"]);
// It asks the server for drawings, which takes a full sign-in: a guest sees the file itself (a .gltf is drawn from the file alone). On a live chat link
// the link's own address draws a project's chip layouts and no other kind.
const guestDraws = it => GUESTPV() && !!it.kb && kindOf(it.name) === "chip";
const attached = it => GUESTPV() && !!it.kb && it.kb.startsWith("files/");   // a message's file on that link (message.js): its address there names no folder of ours
export const isDesign = it => (!!it.kb || !!it.id) && !it.box && (can("files") || guestDraws(it) || /\.gltf$/i.test(it.name)) && (DESIGNS.has(kindOf(it.name)) || isSet(it) || it.design === "sim" && kindOf(it.name) === "table");
/** The same, or a zip nobody has looked inside yet: its card asks (designmeta.js). */
export const maybeDesign = it => isDesign(it) || maybeSet(it);
export const keyOf = it => (it.tools === true ? "tools" : it.chat ? "chat:" + it.chat : it.doc ? "doc:" + it.doc : isPage(it) ? "project:" + it.project : it.kb ? "kb:" + it.kb + (it.ref ? "@" + it.ref : "") + (it.box ? "#box=" + it.box : "") + (it.mark ? "#" + it.mark : "") : it.id + "/" + it.name);   // a Python box pinned from the chat (pybox.js) is its own item
// Every file chip drawn in a message, by key, so the Files list can show this conversation's files with their size and sender.
const KNOWN = new Map();
export const remember = it => { KNOWN.set(keyOf(it), it); return it; };
// What a conversation holds, read from its posts and not only the messages drawn: a folded, held or older message keeps its files here too.
// files: every attachment (the same name and size again, or an agent's changed copy of it, counts once, the newest) and library documents; links: project files and web pages posts name.
/** What makes two of a conversation's files one file changed: an agent posted it again under the same name (a picture: the same agent). Null for what a person sent. */
export const verKey = it => !it.id || it.kb || it.doc || it.chat || it.box || !agentish(it.from) ? null : "v:" + String(it.name).toLowerCase() + (kindOf(it.name) === "image" ? " " + it.from : "");
const NAMED = new WeakMap();   // post -> what its text names, so a redraw doesn't reread every message
export const shelfThread = () => { const m = /^#comms\/([^/?]+)/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };
export function threadShelf(drawn = true) {
  const th = shelfThread(), posts = (th && (S.threads.get(th) || {}).posts) || [];
  const files = new Map(), links = new Map(), attached = new Set();
  const put = (map, k, v) => { map.delete(k); map.set(k, v); };   // named again: it moves to the newest end
  posts.forEach((p, seq) => {
    if (p.ev) return;
    for (const f of p.files || []) {
      const it = remember({ id: p.id, name: f.name, size: f.size, from: p.from, t: p.t }), k = verKey(it) || f.name + " " + f.size; it.seq = seq; attached.add(keyOf(it));
      if (verKey(it)) it.vers = ((files.get(k) || {}).vers || 0) + 1;
      put(files, k, it);
    }
    let nm = NAMED.get(p); if (!nm || nm.text !== p.text) NAMED.set(p, nm = { text: p.text, links: linksNamed(p.text) });   // an old post's words can come later
    for (const l of nm.links) {
      if (l.url) put(links, l.url.replace(/\/$/, ""), { url: l.url, name: l.title || l.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), host: l.host, by: p.from, seq });
      else if (l.kb) put(links, "kb:" + l.kb, { kb: l.kb, name: l.kb.split("/").pop(), by: p.from, seq });
      else put(links, l.id + "/" + l.name, { id: l.id, name: l.name, by: p.from, seq });
    }
  });
  if (drawn) for (const el of document.querySelectorAll("#main [data-pv-key]")) {   // what only the page knows: documents, a file named by bare name, views that aren't one conversation
    const k = el.dataset.pvKey; if (attached.has(k) || links.has(k)) continue;
    const [id, ...rest] = k.split("/");
    const it = KNOWN.get(k) || (k.startsWith("kb:") ? { kb: k.slice(3), name: rest.length ? rest[rest.length - 1] : k.slice(3) } : k.startsWith("doc:") ? { doc: k.slice(4), name: el.textContent.trim() || k.slice(4) } : { id, name: rest.join("/") || el.textContent.trim() });   // a key with no name: the link's own words, not a bare FILE row
    (it.kb ? links : files).set(k, it);
  }
  for (const k of attached) links.delete(k);   // a path to a file that is attached here is that file, not a second entry
  return { files: [...files.values()], links: [...links.values()] };
}
/** Everything of a shelf that the panel can show, oldest first: what Prev and Next walk. */
export const shelfOpens = s => [...s.files, ...s.links.filter(x => !x.url)].sort((a, b) => (a.seq ?? 1e9) - (b.seq ?? 1e9));
export function threadFiles() { return shelfOpens(threadShelf()); }
const fsize = n => (n == null ? "" : n >= 1048576 ? fix((n / 1048576), 1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " kB" : n + " B");

// ---- the panel ----
const WMIN = 340, KEY = "pv.w", MODE = new Map();   // MODE: file key -> "src" (the source), or for a note "text", "edit" or "" (pages); none is the usual view
// The view a file is in. A note nobody has picked a view for opens as text on a phone: a Letter page shrunk to 390 px has letters 6 px high.
const modeOf = it => MODE.get(keyOf(it)) ?? (SHEET.matches && kindOf(it.name) === "md" ? "text" : "");
const maxW = () => Math.max(WMIN, innerWidth - 320);
const clampW = w => Math.max(WMIN, Math.min(maxW(), Math.round(w)));
// A side chat opens narrower than a file and keeps a width of its own once you drag it.
const chatOn = () => !P.list && !!(P.items[P.i] && P.items[P.i].chat);
const wKey = () => (chatOn() ? KEY + "c" : KEY);
const wDefault = () => (chatOn() ? Math.min(440, Math.max(WMIN, innerWidth * 0.3)) : Math.max(560, innerWidth * 0.45));
function setW(w, save) { w = clampW(w); document.documentElement.style.setProperty("--pv-w", w + "px"); if (save) try { localStorage.setItem(wKey(), String(w)); } catch (e) {} return w; }
function fitW() { let w = 0; try { w = +localStorage.getItem(wKey()); } catch (e) {} setW(w || wDefault(), false); }
const P = { root: null, head: null, body: null, grip: null, items: [], i: 0, back: null, seq: 0, ctl: null, list: false, auto: false };

export const previewOpen = () => !!P.root;
export const previewKey = () => (P.root && !P.list && P.items[P.i] ? keyOf(P.items[P.i]) : null);

function grip() {
  const g = h("div", { class: "pv-grip", role: "separator", "aria-orientation": "vertical", "aria-label": "Resize the preview", tabindex: 0, title: "Drag to resize, or click to widen a step (from the widest it goes back to the narrowest); double-click resets" });
  // A click that doesn't move is the one-press way (WCAG 2.5.7): it widens a step, and from the widest it starts again at the narrowest.
  let x0 = 0;
  const cur = () => (P.root ? P.root.getBoundingClientRect().width : 560);
  const move = e => { if (Math.abs(e.clientX - x0) >= 4) setW(innerWidth - e.clientX - 8, false); };
  const up = e => { g.classList.remove("on"); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); document.body.removeAttribute("data-pv-drag");
    if (e.type === "pointerup" && Math.abs(e.clientX - x0) < 4) { const w = cur(); setW(w >= maxW() - 4 ? WMIN : w + 160, true); } else setW(cur(), true); };
  g.onpointerdown = e => { e.preventDefault(); x0 = e.clientX; g.classList.add("on"); document.body.setAttribute("data-pv-drag", ""); addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up); };
  g.ondblclick = () => { try { localStorage.removeItem(wKey()); } catch (e) {} setW(wDefault(), false); };
  g.onkeydown = e => { const d = e.key === "ArrowLeft" ? 32 : e.key === "ArrowRight" ? -32 : 0; if (d) { e.preventDefault(); setW(cur() + d, true); } };
  return g;
}

function mark() {
  const k = previewKey(), as = k && P.items[P.i].as;   // as: the short path in the post, when the file was found by it (nearby)
  // the head's Files button says whether its list is open (design pass 12-18 item 11: a screen reader heard only "Files"); comms.js draws it with the same state
  for (const b of document.querySelectorAll(".cm-files")) b.setAttribute("aria-expanded", String(!!(P.root && P.list)));
  for (const el of document.querySelectorAll("[data-pv-key]")) el.toggleAttribute("data-pv-on", el.dataset.pvKey === k || !!as && el.dataset.pvKey === "kb:" + as);
  dispatchEvent(new CustomEvent("previewchange", { detail: k }));   // a pinned Python box folds or comes back in the chat (pybox.js)
  addr();
}

// ---- the address: ?panel= ----
// What the panel shows is in the address, beside the view's #hash, so a reload or a shared link opens it again (dash-rethink rung 8):
// file:<post id>/<name> a post's file, file:<path> a project file (home-relative), doc:<id> a library document (its notes go to the
// conversation in the #hash), design:<branch>:<path> a merged design, project:<name> a project's designs (no name: all projects), chat:<thread> a side chat, files the Files list opened by hand. A Python box, a waiting item's
// conversation and the list that opened by itself have no address; the guest page never writes one.
const POSTID = /^(?:[0-9a-f]{12}|groups\/[^/]+)\//;
export function panelParam(it) {
  if (!it) return null;
  if (it.doc) return "doc:" + it.doc;
  if (it.tools === true) return "tools" + (it.server ? ":" + it.server : "");
  if (it.chat) return it.chat !== "list" && it.chat !== "new" && !it.conv ? "chat:" + it.chat : null;   // the list and a new chat's box have none
  if (isPage(it)) return "project:" + it.project;
  if (it.kb && (it.ref || it.design === "sim" && kindOf(it.name) === "table")) return "design:" + (it.ref || "") + ":" + it.kb;   // a merged design, read from its branch, and a result drawn as traces
  if (it.kb) return it.box || it.mark ? null : "file:" + it.kb;
  return it.id && POSTID.test(it.id + "/") ? "file:" + it.id + "/" + it.name : null;
}
let named = false;   // fromAddress has read the address. Until then the chat's own panel, which opens by itself, leaves ?panel= alone: on a slow load it opened first and the link was lost
function addr() {
  if (GUESTPV() || !named && (!P.root || P.list && P.auto)) return;
  const v = !P.root ? null : P.list ? (P.auto ? null : "files") : panelParam(P.items[P.i]);
  let u; try { u = new URL(location.href); } catch (e) { return; }
  if (v) u.searchParams.set("panel", v); else u.searchParams.delete("panel");
  if (u.href !== location.href) history.replaceState(history.state, "", u.pathname + u.search + u.hash);
}
/** On load: open what ?panel= names, beside the view the #hash drew (app.js, after the first route). */
export function fromAddress() {
  if (GUESTPV()) return;
  named = true;
  let v; try { v = new URL(location.href).searchParams.get("panel"); } catch (e) { return; }
  if (!v || P.root && !(P.list && P.auto)) return;   // the panel that opened by itself gives way to what the link names
  const i = v.indexOf(":"), kind = i < 0 ? v : v.slice(0, i), arg = i < 0 ? "" : v.slice(i + 1);
  const base = s => s.split("/").pop();
  if (kind === "files") return openFiles();
  if (kind === "tools") return import("./mcptry.js").then(m => m.openTool(arg));
  if (kind === "doc" && arg) return openDoc(arg, null, hashThread() || "doc-" + arg);   // with no conversation in the #hash, its notes go to the document's own (as on the Documents page)
  if (kind === "chat" && arg) return import("./sidechat.js").then(m => { m.openSideChat(arg); if (!P.root) addr(); });
  if (kind === "project") return openPreview([{ project: arg, name: arg || tr("Projects") }], 0);
  if (kind === "design" && /^[^:]*:./.test(arg)) {
    const j = arg.indexOf(":"), path = arg.slice(j + 1).replace(/^\/+/, "");
    if (!/(^|\/)\.\.(\/|$)/.test(path)) return openPreview([{ kb: path, ref: arg.slice(0, j), name: base(path), design: /\.(csv|tsv)$/i.test(path) ? "sim" : "" }], 0);
  }
  if (kind === "file" && arg) {
    const m = POSTID.exec(arg);
    if (m) return postFile(m[0].slice(0, -1), arg.slice(m[0].length));
    if (!/(^|\/)\.\.(\/|$)/.test(arg)) return openPreview([{ kb: arg.replace(/^\/+/, ""), name: base(arg) }], 0);
  }
  addr();   // nothing it can open: the address stops naming it
}

// A post's file from its link gets what its chip gives it: type, size, sender and time in the header, and the post's other files behind
// the "1 / 2" pager. The post may not be read yet when the address is: it opens with the name, then fills in once the post is here.
const postItems = id => { const p = S.byId && S.byId[id]; return p && p.files && p.files.length ? p.files.map(f => remember({ id, name: f.name, size: f.size, from: p.from, t: p.t })) : null; };
function postFile(id, name, tries = 0) {
  const full = postItems(id), j = full ? full.findIndex(x => x.name === name) : -1;
  if (j >= 0) return tries && !(P.root && !P.list && keyOf(P.items[P.i] || {}) === id + "/" + name) ? null : openPreview(full, j);
  if (!tries) openPreview([{ id, name }], 0);
  if (tries < 25) setTimeout(() => postFile(id, name, tries + 1), 300);
}

// An agent that changes a page or a file it sent posts it again under the same name, and each post keeps its own copy, so the one open here never
// changes. This is the newest later copy in the same conversation, or null: only an agent's (your own drawings and screenshots,
// which the dash and Edit mode post too, all share a few names), and a picture only from the agent that sent it (two agents' after.png are two pictures).
// A name with a revision in it, board-rev1.pdf: the number, and a key made of everything else in the name but a sheet size, so board-rev2-a3.pdf is a
// later board-rev1.pdf and board-rev2-layout.pdf is not (a board designer kept reading rev 1 after rev 2 came, goal-to-board run 7). Null for a name
// with no such mark. A bare r is no mark: on a board r1 is a resistor.
const REV = /^(.+?)[-_ .](?:rev|ver|v)[-_ .]?(\d{1,3})(?![a-z0-9])(.*)$/, PAPER = /[-_ .](?:a[0-4]|letter)(?![a-z0-9])/g;
const revOf = name => {
  const s = String(name).toLowerCase(), d = s.lastIndexOf("."), end = d > 0 ? s.slice(d) : "", m = /^\.[a-z0-9_]{1,12}$/.test(end) && REV.exec(s.slice(0, d));
  return m ? { key: m[1] + "\n" + m[3].replace(PAPER, "") + end, n: +m[2] } : null;
};
function newerOf(it) {
  if (!it || !it.id || it.kb || it.doc || it.chat || it.box) return null;
  const p0 = S.byId && S.byId[it.id], posts = (p0 && (S.threads.get(p0.thread) || {}).posts) || [], name = String(it.name).toLowerCase(), pic = kindOf(it.name) === "image";
  const r0 = pic ? null : revOf(name);   // numbered pictures are often different pictures: for them only the same name counts
  let same = null, rev = null, top = r0 ? r0.n : 0;
  for (let i = posts.length - 1; i >= 0 && posts[i] !== p0; i--) {
    const p = posts[i]; if (p.ev || !agentish(p.from) || p.id === it.id || !(p.t >= p0.t) || (pic && p.from !== p0.from)) continue;
    for (const f of p.files || []) {
      const n = String(f.name).toLowerCase(), r = r0 && n !== name && revOf(n);
      if (n === name) same = same || { id: p.id, name: f.name, t: p.t };
      else if (r && r.key === r0.key && r.n > top) { top = r.n; rev = { id: p.id, name: f.name, t: p.t }; }   // the highest number, and its newest copy
    }
  }
  return rev || same;
}
/** Every copy of this file an agent posted in its conversation, oldest first; [] when there is one. */
function versionsOf(it) {
  const p0 = it && it.id && !it.kb && S.byId && S.byId[it.id], k = p0 && verKey({ ...it, from: p0.from }), out = []; if (!k) return out;
  for (const p of (S.threads.get(p0.thread) || {}).posts || []) if (!p.ev) for (const f of p.files || []) {
    const x = { id: p.id, name: f.name, size: f.size, from: p.from, t: p.t }; if (verKey(x) === k) out.push(remember(x));
  }
  return out.length > 1 ? out : [];
}
// It is said above the file, not swapped in: a page may hold what you typed. The line goes between the head and the body, so the page under it isn't moved or loaded again.
function newerNote() {
  if (!P.root) return;
  const it = P.list ? null : P.items[P.i], nw = newerOf(it), old = P.root.querySelector(":scope > .pv-newer, :scope > .pv-vers");
  const all = it ? versionsOf(it) : [], at = all.findIndex(x => keyOf(x) === keyOf(it)), k = at >= 0 ? keyOf(it) + ">" + all.length : nw && keyOf(it) + ">" + keyOf(nw);
  if (old && old._k === k) return;
  const had = old && old.contains(document.activeElement) && document.activeElement.className; if (old) old.remove();
  if (!nw && at < 0) return;
  const page = kindOf(it.name) === "html";
  const b = h("button", { type: "button", class: "dv-link", onclick: () => {
    const now = newerOf(P.items[P.i]) || nw, all = postItems(now.id); if (!all) return;
    openPreview(all, Math.max(0, all.findIndex(x => x.name === now.name))); if (P.root) P.root.focus({ preventScroll: true });
  } }, "Show the latest");
  // Its older copies are behind arrows, with the count the chat gives the same page (rich/artifact.js)
  const step = (d, cls, name, mark) => h("button", { type: "button", class: "msg-ver-b " + cls, "aria-label": name, disabled: at + d < 0 || at + d >= all.length, onclick: () => {
    if (!leaveOk()) return; P.items = P.items.with(P.i, all[at + d]); show(P.i, true); } }, mark);
  const nav = at < 0 ? null : h("span", { class: "msg-ver-n", role: "group", "aria-label": tr(`Version ${at + 1} of ${all.length}`) },
    step(-1, "pv-vo", page ? "Older version of this page" : "Older version of this file", "\u2039"), h("span", { class: "meta" }, `${at + 1} / ${all.length}`), step(1, "pv-vn", page ? "Newer version of this page" : "Newer version of this file", "\u203a"));
  const el = h("p", { class: "dv-note " + (nw ? "pv-newer" : "pv-vers"), "data-tone": nw ? "warn" : "quiet", role: "status" }, nav,
    h("span", null, !nw ? (page ? "Newest version of this page." : "Newest version of this file.") : page ? "There is a newer version of this page. It won't have what you typed here." : "There is a newer version of this file."), nw ? b : null);
  el._k = k; P.head.after(el);
  if (had) (["pv-vo", "pv-vn"].filter(c => had.includes(c)).map(c => el.querySelector("." + c + ":not(:disabled)"))[0] || el.querySelector("button:not(:disabled)")).focus({ preventScroll: true });
}

// The Edit tab with unsaved text: anything that would replace or close it asks first (and a reload or a closed tab, the browser's own question).
const editing = () => { const ed = P.body && P.body.querySelector(".pv-ed"); return ed && ed._ed && ed._ed.dirty() ? ed : null; };
const leaveOk = () => !editing() || confirm(tr("Leave without saving? Your changes to this file will be lost."));
addEventListener("beforeunload", e => { if (editing()) { e.preventDefault(); e.returnValue = ""; } });

/** Open items[i] in the panel. Opening while it's open just switches the file. */
export function openPreview(items, i = 0) {
  items = (items || []).filter(x => x && (x.id || x.kb || x.doc || x.chat || x.tools === true || isPage(x)) && x.name);
  if (!items.length || !leaveOk()) return;
  if (P.root && P.list && P.auto && !P.hand && sideOn()) P.again = shelfThread();   // opened from the chat's panel, which comes back when the file is closed
  shell();
  const was = P.root && !P.list && P.items[P.i];
  if (was && was.onclose && items[i] && keyOf(was) !== keyOf(items[i])) was.onclose();   // another item takes the panel: the one it had is closed
  if (items[i] && items[i].back) P.back = items[i].back;   // the control that opened it, even when the panel was already open for another item
  P.items = items; P.list = false; P.i = Math.max(0, Math.min(i, items.length - 1)); sideMark();
  fitW();   // a side chat and a file each open at their own width
  show(i, true);
  P.root.focus({ preventScroll: true });
}

/** Opens a file after the one on the screen, so that Previous file goes back to that one. */
export function openBeside(it) {
  const on = P.root && !P.list && P.items[P.i]; if (!on) return openPreview([it], 0);
  const k = keyOf(it), rest = P.items.filter(x => x === on || keyOf(x) !== k), i = rest.indexOf(on) + 1;
  openPreview([...rest.slice(0, i), it, ...rest.slice(i)], i);
}

/** The Files list in the panel: this conversation's files and a project's folders. */
// auto: true, it opened by itself; "float", the head's Files button: the same small floating card, opened by hand (the person, 121600444273:
// "clicking files should just bring up floating menu not the full side panel"); none, the side panel (the card's "All files and links").
// all: on a phone, the whole list (the library and the project folders too) instead of the chat's own panel, which is that sheet there.
export function openFiles(auto, all, stay) {   // stay: drawn again for the conversation now on screen, by no press of yours
  if (!leaveOk()) return;
  if (auto !== true && !GUESTPV()) { try { localStorage.removeItem(offKey()); } catch (e) {} }   // opened by hand: it opens by itself again
  if (auto !== true) P.asked = shelfThread();   // you asked for it here: it stays in this conversation, however little it has to say (autoFiles)
  document.documentElement.toggleAttribute("data-has-pvauto", !!auto);   // before the page is laid out again: the page's own watcher says it a moment later, and a column narrowed in between lost its place in the messages
  shell(stay);
  P.list = true; P.all = all ? shelfThread() || "" : null; P.seq++; clearTimeout(P.live); P.ctl && P.ctl.abort(); P.ctl = null; sideLeave(); unmark(); fitW();
  const beside = auto === "float" && besideRoom();   // the chat's own panel with room beside the messages stays open, however it was opened
  P.root.setAttribute("aria-label", tr(sideOn() && (auto || (SHEET.matches && !all)) ? "This chat" : "Files")); P.root.dataset.kind = "files"; delete P.root.dataset.chat; P.foot.hidden = true;
  P.hand = auto === "float" && !beside; P.auto = !!auto; P.root.toggleAttribute("data-auto", P.auto); P.root.toggleAttribute("data-hand", P.hand); placeFiles(); watchCol(); sideMark();   // the small card (components.css): by itself or from the head's button; else the side panel
  mark(); newerNote();
  import("../preview/files.js").then(m => { if (P.root && P.list) m.drawFiles(P.head, P.body, { open: openPreview, close: closePreview, side: P.auto || (SHEET.matches && !all) }); });
  if (auto !== true && !stay) P.root.focus({ preventScroll: true });
}
/** The head's Files button: the floating list, or shut it when it is already the floating list. */
export function toggleFiles() {
  if (P.root && P.list && (P.auto || SHEET.matches)) { if (!P.hand) filesClosedByHand(); return closePreview(); }
  openFiles(SHEET.matches ? undefined : "float");   // a phone keeps its full bottom sheet with finger-sized rows; the small card is for a computer
}
// The floating list opened by hand shuts on a press outside it, as a menu does (not the head's Files button: that toggles it).
addEventListener("pointerdown", e => {
  if (!P.root || !P.list || !P.hand || P.root.contains(e.target) || e.target.closest?.(".cm-files")) return;
  closePreview();
}, true);

// The Files list opens by itself, small and floating, when a conversation is shown on a wide window; closing it by hand turns that off.
// With the conversation's bullets on top (js/preview/chatside.js) it is the chat's own panel: it has something to say in any chat with a status or
// more than a few messages (chatside.js LATEST), and a setting of its own, so a Files list closed long ago doesn't keep it from being seen once.
const AUTO = "pv.autoFiles.off", SIDE = "pv.side.off";
const offKey = () => (sideOn() ? SIDE : AUTO);
let autoFor = null, autoSig = "", sideT = 0, sideAt = 0;
const shelfAny = () => {
  const s = threadShelf(), n = s.files.length + s.links.length, th = shelfThread(); if (n || !sideOn() || !th) return n;
  return ((S.threadStatus[th] || {}).text || ((S.threads.get(th) || {}).posts || []).filter(p => !p.ev).length > 3) ? 1 : 0;
};
// The bullets follow every render of the conversation (a status set, a message, a run's step), a few times a second at most: the first after a quiet spell at once, so a job's new line is here as soon as it was in the head.
const drawSideSoon = () => { if (!sideT) sideT = setTimeout(() => { sideT = 0; sideAt = performance.now(); if (P.root && P.list) import("../preview/files.js").then(m => { if (P.root && P.list) m.redrawSide(P.body); }); }, Math.max(0, 400 - (performance.now() - sideAt))); };
onBack(drawSideSoon);
const sideMark = () => document.body.toggleAttribute("data-chatside", !!(P.root && P.list && P.auto && !P.hand && sideOn()));   // the head's own line gives way to it (chat.css)
export function autoFiles(key) {
  newerNote();   // each render of the conversation: a copy that just arrived is said over the open one
  if (key === autoFor && P.root && P.list && sideOn()) drawSideSoon();
  const s = threadShelf(false), sig = s.files.length + " " + s.links.length + " " + Math.max(-1, ...[...s.files, ...s.links].map(x => x.seq));
  const same = key === autoFor; if (same && sig === autoSig) return; autoFor = key; autoSig = sig;
  let tries = 0;
  const settled = f => { const go = () => {   // what is on screen changes until the one-line rule has folded the messages (comms.js)
    if (key !== autoFor || heldStill(go)) return;   // nor does the panel open, or its files change, under feedback
    if (document.querySelector("#main .cm-msgs .cm-held") && ++tries < 12) return void setTimeout(go, 300);
    f();
  }; setTimeout(go, 0); };   // after this render's messages are drawn
  if (same && P.root && P.list) return settled(() => { if (P.root && P.list) import("../preview/files.js").then(m => { if (P.root && P.list) m.redrawHere(P.body, openPreview); }); });   // something new was posted
  if (P.root && P.list) {   // another conversation: its files, still the hand's if the hand opened it; one that opened by itself shuts where there are none
    const by = P.auto, hand = P.hand;
    return settled(() => { if (!P.root || !P.list) return; if (by && !hand && !shelfAny() && P.asked !== shelfThread()) return closePreview(); openFiles(hand ? "float" : by ? true : undefined, P.all != null && P.all === (shelfThread() || ""), true); });   // a narrow window looks again at each render (autoFor below): the whole list asked for stays the whole list
  }
  let off = false; try { off = !!localStorage.getItem(offKey()); } catch (e) {}
  if (innerWidth < 1100) autoFor = null;   // seen while narrow doesn't count: the same conversation on a wider window gets its list
  if (off || innerWidth < 1100 || P.root) return;   // narrower, there is never room beside the messages
  setTimeout(() => settled(() => {   // the messages draw first: open only when this conversation has files and room beside them
    if (P.root) return;
    if (!shelfAny() || !filesRoom()) { if (sideOn()) autoFor = null; return; }   // nothing to say yet, no room, or you had already left: the next render looks again
    import("./panel.js").then(m => { if (!m.panelOpen()) openFiles(true); }, () => openFiles(true));
  }), 500);
}
// Room for the small Files list (208px wide, 16px in from the right: components.css) clear of the message column and the box under it, with a gap.
const FILES_W = 208 + 16 + 16, SIDE_W = 380, SIDE_OVER = 320;   // SIDE_OVER: opened by hand where there is less room than that, it covers the messages
function roomRight() {
  let right = 0;
  for (const m of document.querySelectorAll("#main .cm-msgs .msg,#main .cm-convo .cp-box")) right = Math.max(right, m.getBoundingClientRect().right);
  return right > 0 ? innerWidth - right : 0;
}
export function filesRoom() { return roomRight() >= FILES_W; }
const besideRoom = () => sideOn() && innerWidth >= 1100 && filesRoom();
// The small list sits just under the head's controls that stand above it, not under the whole head: its second line is mostly the status on the left,
// and the card hung a line lower than it had to (12251959cc05). The chat's panel takes the room there is beside the messages, up to SIDE_W.
function underControls(head, w) {
  const left = innerWidth - w - 24, all = head.getBoundingClientRect(); let end = 0;
  for (const el of head.querySelectorAll("button,a,input,h1,h2")) { const b = el.getBoundingClientRect(); if (b.width && b.height && b.right > left && b.top < all.bottom && getComputedStyle(el).visibility !== "hidden") end = Math.max(end, b.bottom); }
  return Math.min(all.bottom, end || all.bottom);
}
function placeFiles() {
  const head = P.root && document.querySelector("#main .cm-head");
  const w = sideOn() ? Math.max(P.hand ? SIDE_OVER : 208, Math.min(SIDE_W, Math.floor(roomRight() - 32))) : 208;
  if (P.root && sideOn()) P.root.style.setProperty("--files-w", w + "px");
  if (head) P.root.style.setProperty("--files-top", Math.round(underControls(head, w) + (document.documentElement.dataset.look === "a" ? 0 : 8)) + "px");   // look A's own margin is 8 px more
  if (P.root) clearBox();
}
// Where the card stands over the prompt box's side of the chat (a window too narrow for both), it ends above the box: Send and the model picker stay free.
function clearBox() {
  P.root.style.maxHeight = "";
  const box = document.querySelector("#main .cm-convo .cp-box");
  if (!box || !P.auto || SHEET.matches) return;
  const b = box.getBoundingClientRect(), r = P.root.getBoundingClientRect();
  if (b.right > r.left && b.left < r.right) P.root.style.maxHeight = Math.max(160, Math.floor(b.top - r.top - 8)) + "px";
}
// A list that opened by itself goes when the window narrows and it would cover the messages; one opened by hand stays.
let filesResize = 0;
const refit = () => {
  clearTimeout(filesResize);
  filesResize = setTimeout(() => {
    if (!P.root) return;
    fitW();   // opened narrow, it would otherwise stay at the minimum after widening
    if (!P.list) return;
    placeFiles();
    if (P.auto && !P.hand && (innerWidth < 1100 || !filesRoom())) { autoFor = null; closePreview(); }   // one opened by hand stays
  }, 150);
};
addEventListener("resize", refit);
// The column itself changes with the window's width standing still: the left sidebar kept open or put away, the list of conversations drawn late.
const colRo = new ResizeObserver(() => { if (P.root && P.list && P.auto) refit(); });
function watchCol() { colRo.disconnect(); for (const c of document.querySelectorAll("#main .cm-convo,#main .cm-convo .cp-box")) colRo.observe(c); }   // the box too: it grows as you type
export function filesClosedByHand() { try { localStorage.setItem(offKey(), "1"); } catch (e) {} }

function shell(stay) {
  if (!stay) import("./panel.js").then(m => { if (m.panelOpen()) m.closePanel(); }, () => {});   // one side panel at a time; one following the conversation leaves an agent's page you just opened
  if (!P.root) {
    P.head = h("div", { class: "pv-h" }); P.body = h("div", { class: "pv-s" }); P.foot = h("div", { class: "pv-f", hidden: true });
    P.root = h("aside", { class: "pv", tabindex: -1, role: "complementary" }, h("div", { class: "pv-grab", "aria-hidden": "true" }), P.head, P.body, P.foot);
    P.root.addEventListener("keydown", e => {
      if (e.target.closest("input,textarea,select,[contenteditable]")) return;
      if (!P.list && P.items.length > 1 && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !e.target.closest(".pv-s")) { e.preventDefault(); show(P.i + (e.key === "ArrowRight" ? 1 : -1)); }
    });
    P.back = document.activeElement;
    // A width you set is kept; otherwise it opens near half the window, as wide as Claude's and ChatGPT's file views.
    fitW();
    P.grip = grip();
    document.body.append(P.root, P.grip);
    document.body.setAttribute("data-pv", "");
  }
  sheetInert();
}
// On a phone the panel is a sheet over the whole page (components.css, max-width 700px): the page under it is inert while it's up, so
// Tab and Shift+Tab stay in the sheet and don't reach the hidden chat box's buttons (design pass 12-11, keyboard finding 2).
const SHEET = matchMedia("(max-width:700px)");
function sheetInert() { const on = !!P.root && SHEET.matches; for (const el of document.querySelectorAll("body > #top, body > #main, body > #mnav")) el.inert = on; }
SHEET.addEventListener("change", sheetInert);
// The page under the sheet takes no taps, so a tap on the strip of it above the sheet lands on <body>: it closes the sheet, as a tap beside any sheet does.
document.addEventListener("click", e => { if (P.root && SHEET.matches && e.target === document.body && e.clientY < P.root.getBoundingClientRect().top) closePreview(); });

/** Leave a phone's sheet, so what a button in it shows in the page isn't under it; a panel beside the page stays open. */
export function leaveSheet() { if (P.root && SHEET.matches) closePreview(); }
addEventListener("panelopen", leaveSheet);   // an agent's name tapped in the sheet: its page opened under it (panel.js)

export function closePreview() {
  if (!P.root || !leaveOk()) return;
  P.ctl && P.ctl.abort(); clearTimeout(P.live); sideLeave(); unmark();
  P.root.remove(); P.grip.remove(); document.body.removeAttribute("data-pv"); document.body.removeAttribute("data-pv-full");
  if (P.blob) { URL.revokeObjectURL(P.blob); P.blob = null; }
  const it = P.items[P.i], gone = !P.back || !P.back.isConnected || P.back === document.body;
  if (it && it.onclose) it.onclose();
  // the row under it was drawn again while it was open (a waiting item's conversation, ui/quick.js openConv); with nothing to go back
  // to (opened from ?panel= on load, or from a menu item that's gone), the page itself, not <body> (design pass 12-11, finding 4)
  const back = !gone ? P.back : (it && it.refocus && it.refocus()) || (m => { if (m && !m.hasAttribute("tabindex")) m.tabIndex = -1; return m; })(document.querySelector("#main"));
  Object.assign(P, { root: null, head: null, body: null, foot: null, grip: null, items: [], i: 0, back: null, ctl: null, list: false, hand: false });
  sideMark(); sheetInert();
  const again = P.again; P.again = null;
  if (again && again === shelfThread()) { autoFor = null; autoFiles(again); }
  mark();
  if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
}

function header(it, r) {
  const n = P.items.length, k = keyOf(it), src = modeOf(it) === "src", what = whatIs(it);
  const who = it.from ? (attached(it) ? S.app.guest.name(it.from) : it.from === "person" ? "you" : it.from) : null;
  const when = it.t ? stamp(it.t) : null;
  const meta = join([what.word, fsize(it.size), it.kb && !attached(it) ? lit(it.kb.split("/").slice(0, -1).join("/")) : who ? ["from " + who, when ? [", ", when] : null] : when, it.ref ? "read from the merged branch" : null].filter(Boolean), " · ");   // what it is, its size, where it is or who sent it and when
  // A project file downloads as its raw bytes only if it's an image or PDF; otherwise as the text shown, and Open goes to Knowledge.
  // it.dl: the file's own bytes from a route that checks it (views/files.js: /api/files/get, which refuses a file holding a key).
  const dl = it.dl || (!it.kb || kbRawOk(it) ? fileHref(it) : r && r.text != null ? URL.createObjectURL(new Blob([r.text], { type: "text/plain" })) : null);
  if (P.blob) URL.revokeObjectURL(P.blob); P.blob = dl && dl.startsWith("blob:") ? dl : null;
  // Preview (and Source when the file has one), then "All files here · N": this conversation's files, in the same panel.
  const here = it.kb ? 0 : threadFiles().length;
  // A note (Markdown) shows as pages, as flowing text, or (a note or project file this sign-in may change) in an editor: Page · Text · Edit.
  const views = r && r.md ? [["", "Page"], ["text", "Text"], r.editable && !it.ro ? ["edit", "Edit"] : ["src", "Source"]] : r && r.source ? [["", "Preview"], ["src", "Source"]] : [["", "Preview"]];
  const cur = views.some(v => v[0] === modeOf(it)) ? modeOf(it) : "";
  const tabs = r && r.source || here > 1 ? h("div", { class: "pv-tabs", role: "group", "aria-label": "Show" },
    views.map(([m, t]) => h("button", { type: "button", class: "pv-tab", "data-v": m || "page", "aria-pressed": String(m === cur), onclick: () => {
      if (m === modeOf(it)) return;
      if (!leaveOk()) return;
      MODE.set(k, m); show(P.i, true);
    } }, t)),
    here > 1 ? h("button", { type: "button", class: "pv-tab pv-here", "aria-pressed": "false", title: "This conversation's files", onclick: () => openFiles() }, `All files here · ${here}`) : null) : null;
  // The footer: where the file is, in mono, and Copy path.
  const path = it.kb ? (!GUESTPV() ? "~/" + it.kb : attached(it) ? it.name : it.kb) : `files/${it.id}/${it.name}`;
  P.foot.hidden = false;
  P.foot.replaceChildren(h("code", { class: "pv-path", title: path }, path), button("Copy path", (e, b) => copyPress(b, path), { size: "s", kind: "quiet", icon: "copy", cls: "pv-cp" }));
  const copy = r && r.text != null ? button("Copy", (e, b) => copyPress(b, textNow(r)), { size: "s", kind: "quiet", icon: "copy", title: "Copy the text" }) : null;
  // The head is drawn while the file loads, again once it has, and again when it changes on disk. The end's buttons (open, Copy link,
  // Expand, Close) are the same for the same file, so they're kept, and a keyboard user on any head control stays on it rather than
  // falling to the page (design pass 12-11, keyboard 8).
  const was = P.head.contains(document.activeElement) ? document.activeElement : null;
  const old = P.head.querySelector(".pv-end"), end = old && old._k === k ? old
    : Object.assign(headEnd({ open: openOf(it), link: () => it.ref ? panelLink(panelParam(it))() : it.kb ? location.origin + location.pathname + "#knowledge/" + encodeURIComponent(it.kb) : new URL(viewHref(it), location.href).href }), { _k: k });
  const sw = P.head.querySelector(".pv-swb"), name = sw && sw._k === k && sw.querySelector(".pv-menu:not([hidden])") ? sw : Object.assign(switcher(it), { _k: k });   // the menu under the name is kept too while it's open
  P.head.replaceChildren(
    h("div", { class: "pv-t" },
      GUESTPV() && !(S.app.guest.kb || []).length ? null : button("All files", () => openFiles(), { kind: "icon", icon: "folder", size: "s", cls: "pv-files" }),
      fileTile(what),
      h("div", { class: "pv-n" }, name, h("span", { class: "meta" }, meta)),
      n > 1 ? h("span", { class: "pv-nav" },
        button("Previous file", () => show(P.i - 1), { kind: "icon", icon: "chevron", size: "s", cls: "pv-prev" }),
        versionsOf(it).length > 1 ? null : h("span", { class: "meta" }, `${P.i + 1} / ${n}`),   // its versions have the one count (E523)
        button("Next file", () => show(P.i + 1), { kind: "icon", icon: "chevron", size: "s", cls: "pv-next" })) : null,
      end),
    h("div", { class: "pv-a" }, tabs, it.kb ? h("span", { class: "meta pv-live", title: "This panel shows the file's newest version and updates itself" }, "") : null,
      r && r.node && r.node._reload ? button("Reload page", () => { const pg = P.body.querySelector(".pv-page"); if (pg && pg._reload) pg._reload(); }, { kind: "icon", icon: "retry", size: "s", cls: "pv-reload" }) : null,   // a web page: start it again (render.js page())
      h("span", { class: "pv-sp" }), copy, saveAs(it, r),
      dl ? h("a", { class: "btn", "data-size": "s", "data-kind": "quiet", href: dl, download: it.name, title: "Download " + it.name, onclick: (e, a) => {   // after an edit, the text as it stands now
        if (it.dl) {   // a route that may refuse (a file holding a key): ask it to check first, so a refusal is said here, not saved as the file
          e.preventDefault();
          fetch(it.dl + "&check=1").then(async r => {
            const live = () => P.head.querySelector(".pv-a a[download]");   // the head may have been drawn again since the click
            if (r.ok) { it.dlno = null; const n = live()?.nextElementSibling; if (n && n.classList.contains("pv-dlno")) n.remove(); location.href = it.dl; return; }
            const why = await r.json().then(j => j.error, () => "") || r.statusText;
            it.dlno = why; const l = live();
            if (l && !l.nextElementSibling?.classList.contains("pv-dlno")) l.after(h("span", { class: "meta pv-dlno", role: "status" }, why));
          }, () => {});
          return;
        }
        const ed = P.body.querySelector(".pv-ed"); if (!ed || !ed._ed || !P.blob) return;
        URL.revokeObjectURL(P.blob); P.blob = a.href = URL.createObjectURL(new Blob([ed._ed.text()], { type: "text/plain" }));
      } }, "Download") : null,
      dl && it.dlno ? h("span", { class: "meta pv-dlno", role: "status" }, it.dlno) : null,
      r?.node?._print ? button("Print", e => P.body.querySelector(".pv-page")?._print?.(e.currentTarget), { size: "s", kind: "quiet", cls: "pv-print", title: "Print this page" }) : null,
      kindOf(it.name) === "html" && can("post") && !GUESTPV() ? button("Share", () => sharePageFile(it), { size: "s", kind: "quiet", cls: "pv-share", title: "Share this page: a link that opens just this page, running" }) : null,
      kindOf(it.name) === "html" && matchMedia("(max-width:699px)").matches && !(GUESTPV() && it.kb) ? h("a", { class: "btn", "data-size": "s", "data-kind": "quiet", href: pageHref(it), title: "Open full screen" }, "Open") : null));   // a phone: a page opens full screen inside the app, with a way back (views/page.js)
  if (was && document.activeElement !== was) {   // moved or drawn anew: the kept button, or the new head's control of the same kind
    const cls = [...was.classList].filter(c => c.startsWith("pv-")), sel = cls.length ? "." + cls.join(".") + (was.dataset.v ? `[data-v="${was.dataset.v}"]` : "")
      : was.matches("a[download]") ? "a[download]" : was.title ? `[title="${CSS.escape(was.title)}"]` : null;
    const to = was.isConnected && P.head.contains(was) ? was : sel && P.head.querySelector(sel);
    if (to) to.focus({ preventScroll: true });
  }
}

// E376: Share this page for an html file: the page as the preview runs it (a Knowledge file comes redacted, R111) behind a link of its own.
async function sharePageFile(it) {
  const m = await import("./share.js"), th = decodeURIComponent((/^#comms\/([^/?#]+)/.exec(location.hash) || [])[1] || "");
  let html = "";
  try { const r = await fetch(viewHref(it), { credentials: "same-origin" }); if (r.ok) html = await r.text(); } catch (e) {}
  return m.sharePageDialog({ html, title: it.label || it.name.replace(/\.html?$/i, ""), thread: th, src: "file:" + viewHref(it) });
}

// The file's text as it stands: the editor's when the Edit tab shows, so Copy, Download and Save as take your edits.
const textNow = r => { const ed = P.body && P.body.querySelector(".pv-ed"); return ed && ed._ed ? ed._ed.text() : r.text; };

// Save as: Markdown (the text as shown), Word and PDF (the rendered document). Only for a shown Markdown or text file.
function saveAs(it, r) {
  if (!r || r.text == null || !["md", "text"].includes(kindOf(it.name)) && !/\.(md|markdown|txt)$/i.test(it.name)) return null;
  let md = null;   // a note exports from its text, whichever view shows (pages, text or the editor)
  const doc = () => md ? md(textNow(r)) : P.body.querySelector(".pv-md") || P.body.querySelector(".pv-doc") || P.body;
  const go = f => (e, b) => { b.closest("details").open = false;   /* b: the button (h()'s handlers are delegated, so e.currentTarget is not it) */ Promise.all([import("../preview/docexport.js"), r.md ? import("./markdown.js") : null]).then(([m, x]) => { md = x && x.markdown; f(m); }); };
  const item = (label, f) => h("button", { type: "button", class: "pv-mi", role: "button", onclick: go(f) }, label);
  return h("details", { class: "pv-save" },
    h("summary", { class: "btn", "data-size": "s", "data-kind": "quiet", title: "Save this document" }, icon("download"), h("span", null, "Save as")),
    h("div", { class: "pv-menu pv-sv", role: "group", "data-keep": "data-flip" },
      item("PDF", m => m.savePdf(it.name, doc())), item("Word (.doc)", m => m.saveWord(it.name, doc())), item("Markdown (.md)", () => import("../preview/docexport.js").then(m => m.saveMarkdown(it.name, textNow(r))))));
}

// An agent often writes only the end of a project file's path (tools/a.py, in projects/x), and nothing is there. Then the server looks in the folders the
// post names, and after that in all its conversation names, the newest first, and answers with the file if just one fits (dash.py kb_near).
const TOPS = ["projects", "kb", "modules", "core", "tools", "investigations"];   // ROOTS in core/fullpath.py
function* foldersIn(posts) {
  const seen = new Set();
  for (const p of posts) for (const w of String(p.text || "").split(/[^\w\/.@+~-]/)) {
    const all = w.split("/"), i = all[0] === "~" ? 1 : w.startsWith("/home/") ? 3 : 0; if (all.length < i + 2 || !TOPS.includes(all[i])) continue;
    const at = all.slice(i, i + 16), end = at.length - 1; at[end] = at[end].replace(/\.\.?\.?$/, "");   // a full stop, or three, after the path
    if (/\.[a-z]/i.test(at[end].slice(at[end].lastIndexOf(".")))) at.pop();   // the file itself
    for (let n = at.length; n > (at[0] === "core" || at[0] === "kb" ? 0 : 1); n--) { const d = at.slice(0, n).join("/"); if (at[n - 1] && !seen.has(d)) { seen.add(d); yield d; } }
  }
}
async function nearby(it, signal) {
  if (GUESTPV() || !it.kb || it.ref || it.sought) return null;
  it.sought = true;   // once for each press: live() asks again every few seconds
  const by = S.byId[it.post], th = by ? by.th : shelfThread(); if (th) await fillThread(th);   // an old post may name the folder past its start
  const posts = (S.threads.get(th) || {}).posts || [], own = by || posts[it.seq];
  for (const from of [own ? [own] : [], posts.slice().reverse()]) {
    const q = KB_API + "open?path=" + encodeURIComponent(it.kb); let ask = q;
    for (const d of foldersIn(from)) { ask += "&in=" + encodeURIComponent(d).replaceAll("%2F", "/"); if (ask.length > 4000) break; }
    const r = ask === q ? null : await fetch(ask, { cache: "no-store", signal }).catch(() => null);
    const d = r && r.ok ? await r.json().catch(() => null) : null;   // a broken answer: the next place to look
    if (d && d.path) { return d.path === it.kb ? { ...it } : { ...it, kb: d.path, as: it.kb }; }
  }
  return null;
}

// A project file stays live: while it is open the panel asks for it again every few seconds and redraws when it changed,
// keeping your place. The head says when it last changed.
const LIVE_MS = 3000;
function live(it, my, known) {
  clearTimeout(P.live);
  if (!it.kb || it.ref || isDesign(it) && MODE.get(keyOf(it)) !== "src") return;   // the design viewer follows its design itself, and keeps your place (preview/design.js)
  const tick = async () => {
    if (my !== P.seq || !P.root || P.list) return;
    const w = P.head && P.head.querySelector(".pv-live");
    if (w && known.t) w.textContent = tr("changed " + ago(known.t * 1000));
    if (document.hidden) { P.live = setTimeout(tick, LIVE_MS); return; }
    try {
      const r = await fetch(KB_API + "open?path=" + encodeURIComponent(it.kb), { cache: "no-store" });
      if (my !== P.seq) return;
      if (r.status === 404 && !known.t) {   // a picture, a PDF or a page: what reads as text was looked for in show()
        const at = await nearby(it, P.ctl && P.ctl.signal); if (my !== P.seq || !P.root || P.list) return;
        if (at) { P.items[P.i] = at; return show(P.i, true); }
      }
      if (r.ok) {
        const d = await r.json();
        const broken = !d.version && P.body.querySelector(".pv-ed");   // no version: a broken answer, so the editor waits for the next one
        if (known.t && !broken && (d.t !== known.t || d.size !== known.size)) {
          Object.assign(known, { t: d.t, size: d.size });
          const ed = P.body.querySelector(".pv-ed");   // the Edit tab: your own save, or a change under clean text, updates it in place
          if (ed && ed._ed) {
            if (d.version !== ed._ed.version() && !ed._ed.reload(d.text, d.version)) { const w4 = P.head.querySelector(".pv-live"); if (w4) w4.textContent = tr("changed on disk while you edit"); }
            P.live = setTimeout(tick, LIVE_MS); return;
          }
          const top = P.body.scrollTop, m = await import("../preview/render.js");
          const x = await m.render(it, { source: MODE.get(keyOf(it)) === "src", mode: modeOf(it) });
          if (my !== P.seq || !P.root || P.list) return;
          header(it, x); P.body.replaceChildren(x.node); P.body.scrollTop = top; P.mk && P.mk.refresh && P.mk.refresh();
          const w2 = P.head.querySelector(".pv-live"); if (w2) { w2.textContent = tr("changed just now"); w2.dataset.fresh = ""; setTimeout(() => w2.isConnected && delete w2.dataset.fresh, 4000); }
        } else if (!known.t) { Object.assign(known, { t: d.t, size: d.size }); const w3 = P.head.querySelector(".pv-live"); if (w3) w3.textContent = tr("changed " + ago(d.t * 1000)); }
      }
    } catch (e) {}
    P.live = setTimeout(tick, LIVE_MS);
  };
  tick();
}

// Expand gives the file the whole width, like Claude's expanded artifact; pressed again it goes back beside the chat.
export function fullBtn() {
  const on = () => document.body.hasAttribute("data-pv-full");
  const b = button(on() ? "Back to the side" : "Expand", () => {
    document.body.toggleAttribute("data-pv-full", !on());
    b.setAttribute("aria-pressed", String(on())); b.title = tr(on() ? "Back to the side" : "Expand"); b.setAttribute("aria-label", b.title);
  }, { kind: "icon", icon: "expand", size: "s", cls: "pv-full" });
  b.setAttribute("aria-pressed", String(on()));
  return b;
}

// The end of every panel's head, in one order (design pass 12-11, findings 8-10; 12-30, B11): Expand, open it elsewhere,
// Copy link, Close. open: a link (newTab() for a new tab) or null; link: () => the address Copy link copies, or null for none.
export function headEnd({ open = null, link = null, close = closePreview, esc = true } = {}) {   // esc: false on the chat's own panel, which Escape leaves alone
  return h("span", { class: "pv-end" },
    fullBtn(),
    open,
    link && !GUESTPV() ? button("Copy link", (e, b) => copyPress(b, link()), { kind: "icon", icon: "link", size: "s", cls: "pv-link" }) : null,
    button(esc ? "Close (Esc)" : "Close", close, { kind: "icon", icon: "close", size: "s", cls: "pv-x" }));
}
/** A new-tab link for a panel's head: one quiet icon everywhere; a web page adds the words beside it (the person, 112514142c42: "an obvious
 *  open in other tab button"), and on a phone only the icon shows (look-a.css). */
export const newTab = (to, { words = false, rel = "noopener" } = {}) => h("a", { class: "btn pv-newtab", "data-size": "s", "data-kind": words ? "quiet" : "icon",
  href: to, target: "_blank", rel, title: tr("Open in a new browser tab"), "aria-label": tr("Open in new tab") }, icon("open"), words ? h("span", { class: "pv-nt-l" }, tr("Open in new tab")) : null);
/** Copy link's address for `it` when it has a ?panel= one (a document, a side chat, the tools, the Files list). */
export const panelLink = v => v ? () => { const u = new URL(location.href); u.searchParams.set("panel", v); return u.href; } : null;
// A file's open-elsewhere link: a page in the dashboard's full page (views/page.js), where comment mode and notes to this conversation
// work too; a project file in Knowledge (the person, feedback 2026-11-25: in a new tab, so the chat stays); any other file on its own.
// A phone opens a page full screen inside the app instead (the Open button in the second row): a new tab there has no way back.
function openOf(it) {
  const page = kindOf(it.name) === "html";
  if (GUESTPV() && it.kb) return null;
  if (page) return matchMedia("(max-width:699px)").matches ? null : newTab(location.pathname + pageHref(it), { words: true });
  if (it.ref && !mergedPdf(it)) return newTab(panelLink(panelParam(it))());   // a merged text: Knowledge reads the folder, which hasn't got it
  return it.kb && !mergedPdf(it) ? newTab(location.pathname + "#knowledge/" + encodeURIComponent(it.kb)) : newTab(viewHref(it), { rel: "noopener noreferrer" });
}

// The file name is a switcher, like the title of Claude's artifact view: it lists the files you can move between here (the
// ones opened together, then the rest of this conversation's) and opens the one you pick.
function switcher(it) {
  const k = keyOf(it), seen = new Set(P.items.filter(x => x.as).map(x => "kb:" + x.as)), list = [];
  const mine = new Set(P.items.map(verKey).filter(Boolean));   // an older copy open here stands for its file: the newest is a press away, not a second line
  for (const x of [...P.items, ...threadFiles().filter(x => !mine.has(verKey(x)))]) { const kx = keyOf(x); if (!seen.has(kx)) { seen.add(kx); list.push(x); } }
  const name = h("span", { class: "pv-fn", title: it.label || it.name }, it.label || it.name);
  if (list.length < 2) return name;
  const menu = h("div", { class: "pv-menu menu", role: "menu", hidden: true }), sc = scrim(() => shut());
  sc.hidden = true;
  menu._shut = () => { shut(); b.focus(); };
  const shut = () => { menu.hidden = true; sc.hidden = true; b.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", away, true); };
  const away = e => { if (!b.parentNode.contains(e.target)) shut(); };
  const b = h("button", { type: "button", class: "pv-sw", "aria-haspopup": "menu", "aria-expanded": "false", title: "Switch file", onclick: () => {
    if (!menu.hidden) return shut();
    menu.replaceChildren(...list.map(x => { const what = whatIs(x); return h("button", { type: "button", role: "menuitemradio", class: "pv-mi menu-i", "aria-checked": String(keyOf(x) === k), onclick: () => {
      shut(); const j = P.items.findIndex(y => keyOf(y) === keyOf(x));
      if (j >= 0) show(j); else openPreview(list, list.indexOf(x));
    } }, kindIcon(what), h("span", null, lit(x.name)), h("span", { class: "menu-i-r" }, what.word)); }));
    menu.hidden = false; sc.hidden = false; b.setAttribute("aria-expanded", "true"); addEventListener("pointerdown", away, true);
    (menu.querySelector("[aria-checked=true]") || menu.firstChild).focus();
  } }, name, icon("chevron-down"));
  menu.addEventListener("keydown", e => {
    const all = [...menu.children], i = all.indexOf(document.activeElement), d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (d) { e.preventDefault(); e.stopPropagation(); all[(i + d + all.length) % all.length].focus(); }
  });
  return h("span", { class: "pv-swb pop" }, b, sc, menu);
}

async function show(k, sure) {
  if (!sure && !leaveOk()) return;
  const n = P.items.length; P.i = ((k % n) + n) % n;
  const it = P.items[P.i], my = ++P.seq;
  if (it.chat) P.root.dataset.chat = it.chat; else delete P.root.dataset.chat;   // the conversation shown here: its row in the list doesn't call your words in it a left draft (views/comms.js)
  P.ctl && P.ctl.abort(); P.ctl = new AbortController(); clearTimeout(P.live);
  newerNote();
  if (it.doc) { unmark(); addr(); return showDoc(it); }
  if (it.tools === true) { sideLeave(); unmark(); return showTools(it); }   // true marks Your tools (mcptry.js ITEM); a conversation's tools is its header buttons function (quick.js openConv), not this panel (12-11 nightly: Comment drew Your tools and threw)
  if (it.chat) {   // a side chat about this conversation (ui/sidechat.js): the person, 11251257161d
    sideLeave(); unmark();
    P.root.dataset.kind = "chat"; P.foot.hidden = false;
    mark();
    return import("./sidechat.js").then(m => { if (my === P.seq && P.root && !P.list) m.showChat(it, { head: P.head, body: P.body, foot: P.foot, root: P.root, alive: () => my === P.seq && !!P.root && !P.list, go: d => show(P.i + d), items: P.items, i: P.i, mark }); });
  }
  sideLeave();
  if (P.mk && P.mk.k !== keyOf(it)) unmark();
  const page = isPage(it); let own = page || isDesign(it) && MODE.get(keyOf(it)) !== "src";   // own: it brings a head of its own
  P.root.setAttribute("aria-label", tr(page ? "Designs" : "Preview of " + it.name));
  P.root.dataset.kind = own ? "design" : kindOf(it.name);
  own ? ownHead(it) : header(it, null);
  P.body.replaceChildren(h("div", { class: "pv-wait meta" }, "Loading…"));
  P.body.scrollTop = 0;
  mark();
  let r;
  try {
    if (!own && isZip(it)) {   // a set of Gerbers is a zip like any other until the server has looked inside
      await askSet(it, P.ctl.signal); if (my !== P.seq || !P.root || P.list) return;
      if (own = isDesign(it)) { P.root.dataset.kind = "design"; ownHead(it); }
    }
    const m = await import("../preview/render.js");
    r = await m.render(it, { source: MODE.get(keyOf(it)) === "src", mode: modeOf(it), signal: P.ctl.signal });
  } catch (e) {
    if (e && e.name === "AbortError" || my !== P.seq) return;
    const at = e && e.status === 404 ? await nearby(it, P.ctl && P.ctl.signal) : null; if (my !== P.seq || !P.root || P.list) return;
    if (at) { P.items[P.i] = at; return show(P.i, true); }
    r = { node: h("div", { class: "pv-err" }, h("p", null, tr("Couldn't show this file") + ": " + tr(String(e && e.message || e))),
      it.kb && (GUESTPV() || it.ref) ? null : it.kb ? h("a", { class: "btn", "data-size": "s", href: "#knowledge/" + encodeURIComponent(it.kb) }, "Open in Memory") : h("a", { class: "btn", "data-size": "s", href: fileHref(it), download: it.name }, "Download it")) };
  }
  if (my !== P.seq || !P.root || P.list) return;
  if (own && r.node._head) {
    ownHead(it, r.node._head); P.body.replaceChildren(r.node); unmark();
    r.node.addEventListener("dgn-moved", () => { if (my === P.seq && P.root && !P.list) mark(); });   // over to a newer copy of the same design: the address follows
    return;
  }
  if (own) { P.root.dataset.kind = kindOf(it.name); page ? 0 : header(it, r); } else header(it, r);
  P.body.replaceChildren(r.node);
  if (it.onshown && r.text != null && !r.node.querySelector(".pv-cut")) it.onshown(r.node);   // all of its text is here: not a file that failed, and not a part of one (ui/stepask.js; message.js opens its fold)
  if (page) return;
  marks(it, r); P.mk && P.mk.refresh && P.mk.refresh();
  live(it, my, { t: 0, size: 0 });
}

// A design, or a project's page of them, has one row: its own head (name, revision, tabs) and the panel's end. Where the file is and what can be
// done with it (download, copy the path, its text) are under Details.
function ownHead(it, head) {
  P.foot.hidden = true; if (P.blob) { URL.revokeObjectURL(P.blob); P.blob = null; }
  const n = P.items.length, was = P.head.contains(document.activeElement);
  P.head.replaceChildren(h("div", { class: "pv-t" },
    head || h("div", { class: "cad-top dgn-head" }, h("div", { class: "dgn-ttl" }, h("b", { class: "dgn-nm" }, it.title || it.name))),
    n > 1 ? h("span", { class: "pv-nav" },
      button("Previous file", () => show(P.i - 1), { kind: "icon", icon: "chevron", size: "s", cls: "pv-prev" }),
      h("span", { class: "meta" }, `${P.i + 1} / ${n}`),
      button("Next file", () => show(P.i + 1), { kind: "icon", icon: "chevron", size: "s", cls: "pv-next" })) : null,
    headEnd({ link: () => panelLink(panelParam(it))?.() || new URL(viewHref(it), location.href).href })));
  if (was) P.root.focus({ preventScroll: true });
}
/** The open design as text (Details, Open as text), or back to its drawing. */
export function asText(it, on = true) { if (on) MODE.set(keyOf(it), "src"); else MODE.delete(keyOf(it)); const i = P.items.indexOf(it); if (P.root && !P.list && i >= 0) show(i); }

// Text a file shows in the panel can be marked up, the notes sent to this conversation (preview/markup.js), and a web page in its
// frame can be boxed (markup.js asks the page what is under the box). Media and PDFs use a viewport overlay; a
// library document has its own viewer (showDoc).
const NOMARK = new Set(DESIGNS);   // the design viewer has its own comments
function marks(it, r) {
  const th = hashThread(), k = keyOf(it);
  if (P.mk && P.mk.k === k && P.mk.th === th) return;
  unmark();
  if (!th || NOMARK.has(kindOf(it.name)) || !r || !r.node) return;
  const my = P.seq;
  import("../preview/markup.js").then(m => {
    if (my !== P.seq || !P.root || P.list || P.mk) return;
    const where = it.kb ? it.kb + (it.ref ? " on " + it.ref : "") : it.id ? "attached to post " + it.id : it.name;
    P.mk = Object.assign(m.markup(it, th, { root: P.root, body: P.body, key: k, where }), { k, th });
    P.root.insertBefore(P.mk.bar, P.foot);
    // ink on its pages (ink/onfile.js, rung 11b): a Pencil, or the mouse with the pen on, draws on a page
    const mk = P.mk, body = P.body;
    import("../ink/onfile.js").then(o => { if (P.mk === mk && P.body === body) mk.ink = o.inkOnFile(it, th, { body, key: k }); });
  });
}
function unmark() { if (P.mk) { P.mk.stop(); if (P.mk.ink) P.mk.ink(); P.mk = null; } }

// A library document (it.doc, its id) opens in the Documents viewer, to mark up here: select text or draw a box, and the notes go
// to the conversation it was opened from (it.thread) and its agent (ui/docviewer.js sideViewer). The person, 112122559e33.
function showDoc(it) {
  P.root.setAttribute("aria-label", tr("Mark up " + it.name)); P.root.dataset.kind = "doc";
  P.foot.hidden = true;
  // The head every panel has (header()): all files, what it is, the title, then open on the Documents page (a new tab, so the chat stays),
  // Copy link, Expand, Close; the second row holds the revision picker, zoom and download. The viewer fills the title, mounts the picker
  // and the download in their slots and wires the zoom button (ui/docviewer.js sideViewer).
  const title = h("span", { class: "pv-fn", title: it.name }, it.name), rev = h("span", { class: "pv-revslot" });
  const zoom = button("Fit", () => {}, { kind: "quiet", size: "s", cls: "pv-zoom" }), dl = h("span", { class: "pv-dlslot" });
  P.head.replaceChildren(
    h("div", { class: "pv-t" },
      button("All files", () => openFiles(), { kind: "icon", icon: "folder", size: "s", cls: "pv-files" }),
      fileTile(DOCUMENT),
      h("div", { class: "pv-n" }, title),
      headEnd({ open: newTab(location.pathname + href("docs", it.doc)), link: panelLink(panelParam(it)) })),
    h("div", { class: "pv-a" }, rev, h("span", { class: "pv-sp" }), zoom, dl));
  P.body.replaceChildren(sideViewer(it.doc, it.thread, { title, rev, zoom, dl }));
  P.body.scrollTop = 0;
  mark();
}
// Your tools (ui/mcptry.js): run a connected tool's tools by hand, on this panel like a file, so it has the same header, copy link,
// grab handle and ?panel=tools:<server> address (design pass 12-11, findings 3-5). it.body(update) draws the tools; it.server follows
// the server open in it.
function showTools(it) {
  P.root.setAttribute("aria-label", tr("Your tools")); P.root.dataset.kind = "tools"; delete P.root.dataset.chat;
  P.foot.hidden = true;
  const my = P.seq;
  P.head.replaceChildren(
    h("div", { class: "pv-t" },
      fileTile(icon("plug")),
      h("div", { class: "pv-n" }, h("span", { class: "pv-fn" }, tr("Your tools")), h("span", { class: "meta pv-tools-sv" }, it.server || tr("Tools your agents connected"))),
      headEnd({ link: panelLink(panelParam(it)) })));
  const draw = () => {
    if (my !== P.seq || !P.root || P.list) return;
    const tree = it.body(draw), sv = P.head.querySelector(".pv-tools-sv");
    if (sv) sv.textContent = it.server || tr("Tools your agents connected");
    mount(P.body, tree);
    addr();
  };
  P.body.replaceChildren();
  P.body.scrollTop = 0;
  draw();
  mark();
  return draw;
}
const hashThread = () => { const m = /^#comms\/([^/?]+)/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };
/** Open library document `id` beside the conversation, its notes going to `thread` (the one on screen). */
export function openDoc(id, name, thread = hashThread()) { if (thread) openPreview([{ doc: id, name: name || "Document " + id, thread }], 0); }

// Capture, so Escape closes the preview and doesn't reach the view under it. A window open on top gets it first; so does
// the agent panel and a full-screen figure when they're open (they close first, then a second Escape closes this).
addEventListener("keydown", e => {
  if (e.key !== "Escape" || !P.root || document.querySelector("dialog[open]") || document.querySelector("aside.panel") || document.querySelector(".rc-fig[data-full]")) return;   // a full-screen figure is on top: its own Escape handler closes it first
  if (document.fullscreenElement) return;
  if (!e.target.closest?.("aside.pv") && [...document.querySelectorAll("[aria-haspopup]:not([aria-haspopup=false])[aria-expanded=true]")].some(b => !b.closest("aside.pv") && b.getClientRects().length)) return;   // a menu open on the page (a thread's title menu over the auto Files card): it closes first (design pass 12-11, finding 1)
  if (document.querySelector(".avs-w:hover:not([data-shut]), .avs-w:focus-within:not([data-shut])")) return;   // an avatar stack's list is open under the pointer or focus: it closes first (refs.js, WCAG 1.4.13)
  if (P.list && P.auto && !P.hand && sideOn() && !P.root.querySelector(".pv-menu:not([hidden])")) return;   // the chat's own panel is part of the page: its × or the head's button closes it
  if (e.target.closest && e.target.closest(".pv-ed")) return;   // in the editor: Escape is the editor's (it never closes the panel over your text)
  if (P.root.querySelector(".cad-pane:not([hidden])>[data-sel]:not(.m3d), .cad[data-cmp], .cad[data-room], .cad[data-studio], .dgn-name[aria-expanded=true]")) return;   // a design has something selected or marked, two revisions compared, its drawer or its list of designs open: its Escape clears that first (preview/design.js, cad.js)
  if (P.root.querySelector("[data-boxing]")) return;   // a box being drawn: markup.js's Escape stops drawing first
  const nb = [...P.root.querySelectorAll(".m3d-hint:not([hidden]),.m3d-ask,.m3d-edit,.m3d-morew:has(>.m3d-menu:not([hidden]))")].find(x => x._shut && x.getClientRects().length);
  if (nb) { e.preventDefault(); e.stopPropagation(); nb._shut(); return; }   // a comment on a board or 3D model being written, or its spot being picked, or a 3D model's More menu open: Escape shuts that first (preview/notebox.js, model3d.js)
  if (document.body.hasAttribute("data-sc-box") || document.querySelector(".sc-menu")) return;   // a side chat's box being drawn, or its menu open (sidechat.js): those close first
  const cv = P.items && P.items[P.i] && P.items[P.i].conv, cpt = e.target.closest?.("aside.pv .cp-t");
  const bare = cv && cpt && !cpt.value && !P.root.querySelector(".cp .pop > .menu, .cp-ac, .cp-files > *");   // a row's conversation opened by Comment or Answer, nothing typed: one Escape closes it (the quote it was opened with goes with it)
  if (!bare && e.target.closest?.("aside.pv .cp-t, aside.pv .cp input")) return;   // typing in a side chat's box: Escape drops what's open there first, then closes (composer.js onEsc)
  if (!e.target.closest?.("aside.pv") && e.target.closest?.(".cp")?.querySelector(".cp-int, .cp-quote, .cp-reply, .cp-ac, .pop > .menu")) return;   // in the page's own box with Interrupt armed (its button is in This chat), a quote, a reply, the @ list or the menu up: its Escape drops that first, then the next one closes this (look A nightly 12-01)
  if (P.root.querySelector(".cp .pop > .menu, .cp-ac")) return;   // the chat box's menu or @ list is open: it closes first (composer.js)
  const m3 = [...P.root.querySelectorAll(".m3d[data-sel]")].find(x => x._esc && x.getClientRects().length);
  if (m3) { e.preventDefault(); e.stopPropagation(); m3._esc(); return; }   // a part selected or a distance being measured on a 3D model: Escape lets go of it first
  if (P.root.querySelector(".dv-card,.dv[data-boxing],.dv[data-side] .dv-count[aria-expanded=true]")) return;   // a note being written or a box being drawn: the viewer's Escape cancels that first
  const mc = P.root.querySelector(".pv-mk-card:not([hidden])"), mg = P.root.querySelector(".pv-mk-go:not([hidden])");
  if (mc || mg) { e.stopPropagation(); if (mc) { if (mc._shut) mc._shut(); else mc.hidden = true; } else { mg.hidden = true; getSelection().removeAllRanges(); } return; }   // a file note being written, or the Note button up: Escape drops that first
  e.stopPropagation();
  const m = P.root.querySelector(".pv-menu:not([hidden]):not(.pv-sv)");
  if (m) m._shut(); else closePreview();
}, true);
addEventListener("hashchange", () => {
  if (P.root && P.list && !/^#comms\/./.test(location.hash)) { closePreview(); if (sideOn()) autoFor = null; return; }   // the chat's own panel is there again when you come back
  if (P.root && location.hash.split("?")[0] === "#comms/~new") { const l = P.list; closePreview(); if (l && sideOn()) autoFor = null; return; }   // New chat is a clean page: the old chat's file took half of it (everyday E522)
  if (P.root && P.list && SHEET.matches) { closePreview(); return; }   // a phone's sheet covers the page: a chat opened from it is behind it
  const it = P.root && !P.list && P.items[P.i];
  if (it && it.doc && hashThread() !== it.thread) { closePreview(); return; }   // its notes are for the conversation it was opened from
  if (it && it.conv && (location.hash.split("?")[0] !== it.from || hashThread() === it.chat)) { closePreview(); return; }   // a waiting item's conversation (ui/quick.js openConv) stays while its page does
  if (it && it.chat && !it.conv && hashThread() !== it.main) { closePreview(); return; }   // a side chat belongs to the conversation it is about
  if (it && P.mk && P.mk.th !== hashThread()) marks(it, { node: P.body });   // notes and ink on the open file go to the conversation now shown
  if (P.root) mark();
});

// A library document linked in a message ([title](#docs/<id>)) opens beside the conversation, to mark up there.
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest('#main a[href^="#docs/"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const th = hashThread(), id = decodeURIComponent(a.getAttribute("href").slice(6)).split(/[?#/]/)[0];
  if (!th || !id || !a.closest(".msg,.md")) return;
  e.preventDefault();
  const name = a.textContent.trim().replace(/^#docs\/\S+$/, "") || "Document " + id;
  openDoc(id, name, th);
});   // the Files list belongs to a conversation: leaving it closes it

// A project path in a message (markdown.js: data-kind=kbfile) opens the live panel on that file.
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest("a.ref[data-kind=kbfile]");
  if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const kb = a.dataset.pvKb, post = a.closest("article.msg")?.dataset.key; openPreview([{ kb, name: kb.split("/").pop(), post, ...(a.dataset.pvMark ? { mark: a.dataset.pvMark } : {}) }], 0);   // #mark=U3&net=GND: what an agent points at in a KiCad file
});

// A file link in a message (markdown.js draws them with data-pv-key) opens here, with the message's other file links as Prev/Next.
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest("a.ref[data-kind=file]");
  if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const box = a.closest(".msg,.md") || a.parentNode, seen = new Set(), items = [];
  for (const x of box.querySelectorAll("a.ref[data-kind=file]")) {
    if (seen.has(x.dataset.pvKey)) continue; seen.add(x.dataset.pvKey);
    const [id, ...rest] = x.dataset.pvKey.split("/"); items.push({ id, name: rest.join("/") });
  }
  openPreview(items, Math.max(0, [...seen].indexOf(a.dataset.pvKey)));
});
