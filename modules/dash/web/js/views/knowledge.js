// Knowledge: everything the Hive keeps, to browse, search and read: notes, modules, scripts, core, projects and post files.
// #knowledge/<home-relative path> opens a folder or a file, and <path>::<line> jumps to a line. The server decides what can be seen and
// redacts all text; this view only reads, except a project's goals.md, saved through /api/plan with the plans right. On a phone the list and a file take turns.
import { h, titled } from "../core/dom.js";
import { S, can, fullEnded, FULL_KEPT, unreached, getPref, jget, post, setPref, kept, keep, KEPT_NOTE } from "../core/store.js";
import { inRest, textVer } from "../core/oldtext.js";
import { ago, plural, stamp, fix, int } from "../core/format.js";
import { href, postHref } from "../core/router.js";
import { labelCodes, threadTitle } from "../core/model.js";
import { backBeside, button, empty, skeleton, waiting, field, fieldErr, input, invalid, list, needFull, copyPress, seg } from "../ui/kit.js";
import { icon } from "../ui/icons.js";
import { fileKind, kindIcon } from "../ui/filekind.js";
import { mayEdit } from "../ui/kbapi.js";
import { markdown } from "../ui/markdown.js";
import { markWords } from "../ui/message.js";
import { kbChat } from "./kbchat.js";
import { oneKeyOn } from "../core/onekey.js";
import { lookA } from "../ui/looka.js";

const K = { map: null, mapAt: 0, topics: new Set(), allTopics: false, home: null, seen: new Map(), failed: new Map(), q: "", res: null, timer: 0, worktrees: false, limit: 300, view: { path: "", v: "" }, edit: null, shown: null, placed: null, memo: {}, mentions: { key: "", v: [] } };
const open = (path, line) => href("knowledge", line ? `${path}::${line}` : path);
const parse = arg => { const m = /^(.*)::(\d+)$/.exec(arg || ""), path = (m ? m[1] : arg || "").replace(/\/+$/, ""); return { path, line: m ? +m[2] : 0 }; };   // a trailing slash names the same folder (kb/ is kb), so it draws the same page: no empty last crumb
const parent = p => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const bytes = n => (n == null ? "" : n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : fix((n / 1048576), 1) + " MB");

async function fetchPath(path, ctx) {
  try { const r = await jget("/api/kb/open?path=" + encodeURIComponent(path)); if (!r.path) throw Error("404"); K.seen.set(path, r); K.failed.delete(path); }
  catch (e) { if (e.status === 404 || e.message === "404" || !K.seen.has(path)) { K.seen.delete(path); K.failed.set(path, e.status === 404 || e.message === "404" ? "404" : e.message); } }   // a blip while reading leaves the page as it was
  ctx.update();
}
async function loadHome(ctx) { try { K.home = await jget("/api/kb/home"); } catch (e) { K.home = K.home || { failed: true }; } ctx.update(); }
// "old": the server is still reading the notes and sent the list it had. Ask again when it has had time to finish, three times at most: the first read after a restart took up to 19 s (Jan 2).
function askAgain(ctx, old) {
  const wait = old && [5000, 10000, 20000][K.mapOld || 0];
  if (wait) setTimeout(() => { K.mapAt = 0; loadMap(ctx); }, wait);
  K.mapOld = old ? (K.mapOld || 0) + 1 : 0;
}
// The notes map: every note under ~/kb with its topic, size, age and links. The server keeps it a minute; so does this page.
async function loadMap(ctx) {
  if (Date.now() - K.mapAt < 60000) return;
  K.mapAt = Date.now();
  try { const m = await jget("/api/kb/map"); K.map = { ...m, notes: m.notes || [], by: new Map((m.notes || []).map(n => [n.path, n])) }; askAgain(ctx, m.old); } catch (e) { K.mapAt = 0; K.map = K.map || { notes: [], sources: [], by: new Map(), failed: e.message }; }
  ctx.update();
}
// Recently opened, on this device only.
const RECENT = "kb.recent";
function remember(d) {
  const was = getPref(RECENT, []).filter(r => r.path !== d.path);
  const title = d.type === "md" ? (K.map && K.map.by.get(d.path)?.title) || d.name : d.name;
  try { setPref(RECENT, [{ path: d.path, title, at: Date.now() }, ...was].slice(0, 8)); } catch (e) { /* storage full or off: nothing to keep */ }
}
function refresh(ctx) {
  const { path } = parse(ctx.arg);
  if (!path || path.startsWith("kb/")) loadMap(ctx);
  if (!path) return loadHome(ctx);
  fetchPath(path, ctx);
  for (let a = parent(path); a; a = parent(a)) if (!K.seen.has(a)) fetchPath(a, ctx);   // the sidebar tree shows every folder above the open one
}
// One search box: it finds file names and searches inside them (ranked passages and lines).
function search(ctx) {
  clearTimeout(K.timer);
  const q = K.q.trim();
  if (q.length < 2) { K.res = null; return; }
  // Names and ranked passages come back in tens of ms and draw at once; the lines inside files follow (up to a few seconds cold).
  K.timer = setTimeout(async () => {
    const url = part => "/api/kb/search?part=" + part + "&q=" + encodeURIComponent(q);
    try { const r = await jget(url("fast")); if (K.q.trim() !== q) return; K.res = { names: [], hits: [], ...r }; }   // a reply without one of the lists still draws (no crash on the way back)
    catch (e) { if (K.q.trim() === q) { K.res = { q, names: [], hits: [], failed: e.message }; ctx.update(); } return; }
    ctx.update();
    if (K.res.lines !== "later") return;   // a tag search, or a server that answered in one go
    let more;
    try { more = await jget(url("lines")); } catch (e) { more = { hits: [] }; }
    if (K.q.trim() !== q || !K.res) return;
    K.res = { ...K.res, hits: more.hits || [], more: !!more.more, busy: !!more.busy, lines: null };
    ctx.update();
  }, 250);
}

// Paths in a note become links inside this page. Only home-relative paths under the shelves do; the server still judges each one.
const ROOTS = "kb|modules|core|projects|investigations|archive";
const IN_TEXT = new RegExp(`\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)|~/((?:${ROOTS}|tools|files)(?:/[\\w.-]+)*)`, "g");
const IN_CODE = new RegExp(`^(?:~/)?((?:${ROOTS}|tools|files)(?:/[\\w.-]+)*)/?$|^(${ROOTS})(/[\\w.-]+)+$`);
function relative(from, to) {
  if (/^[a-z]+:|^#/i.test(to)) return null;
  to = to.replace(/[#?].*$/, "");
  if (to.startsWith("~/")) to = to.slice(2);
  else if (to.startsWith("/")) return null;
  else to = `${parent(from)}/${to}`;
  const out = [];
  for (const part of to.split("/")) { if (part === "..") { if (!out.length) return null; out.pop(); } else if (part && part !== ".") out.push(part); }
  return new RegExp(`^(${ROOTS}|tools|files)$`).test(out[0] || "") ? out.join("/") : null;
}
function linkPaths(root, from) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest("a,pre")) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const text = n.nodeValue;
    if (n.parentElement.tagName === "CODE") {
      const m = IN_CODE.exec(text.trim());
      if (m) { const p = (m[1] || text.trim()).replace(/\/$/, ""); n.replaceWith(h("a", { href: open(p) }, text)); }
      continue;
    }
    let at = 0, out = null;
    for (const m of text.matchAll(IN_TEXT)) {
      const p = m[3] ? m[3].replace(/\.$/, "") : relative(from, m[2]);
      if (!p) continue;
      out = out || [];
      out.push(text.slice(at, m.index), h("a", { href: open(p) }, m[1] || `~/${p}`));
      at = m.index + m[0].length - (m[3] && m[3].endsWith(".") ? 1 : 0);
    }
    if (out) n.replaceWith(...out, text.slice(at));
  }
  return root;
}
// Bodies can be half a megabyte: built once per version, and left alone between refreshes.
function once(sig, build) { if (K.memo.sig !== sig) { K.memo.node?._stop?.(); K.memo = { sig, node: build() }; } return K.memo.node; }
// The node can only live in one place: while it's on the page, the new tree gets an empty twin, and morph keeps the one that's there.
// If morph used the twin after all (the layout around it changed), the node moves into it.
function own(cls, sig, build) {
  const node = once(sig, build), box = h("div", { class: cls, "data-own": "", "data-sig": sig });
  if (!node.isConnected) box.append(node);
  else queueMicrotask(() => { if (box.isConnected && !box.firstChild && K.memo.node === node) box.append(node); });
  return box;
}

function codeBody(text, line) {
  const n = (text.match(/\n/g) || []).length + (text.endsWith("\n") || !text ? 0 : 1);
  const nums = Array.from({ length: Math.max(n, 1) }, (_, i) => i + 1), at = Math.min(line, nums.length);
  // The bar sits in the numbers themselves, in front of its own, with no top of its own: a place worked out from the row height slid off it in a long file.
  return h("div", { class: "kb-code" },
    h("pre", { class: "kb-gutter", "aria-hidden": "true" }, at ? [nums.slice(0, at - 1).map(i => i + "\n").join(""), h("span", { class: "kb-code-at" }), nums.slice(at - 1).join("\n")] : nums.join("\n")),
    h("pre", { class: "kb-src" }, text));
}
const mdBody = (text, from) => linkPaths(markdown(text, null, null, { anchors: true, dated: true, base: from ? String(from).replace(/\/?[^/]*$/, "") : null }), from);
// A file's ways to show, as in the side panel (ui/preview.js header): a note as pages (paged.js), as flowing text, as its source,
// and in the editor (preview/edit.js) when the server says it may be edited; a text file as itself, and editable the same way.
// A build guide opens in its player, as it does from a chat (preview/guide.js).
const isGuide = d => d.type === "text" && !d.truncated && /\.guide\.json$/i.test(d.path) && can("files");
const viewsOf = d => isGuide(d) ? [["", "Guide"], ["src", "Text"], ...(d.editable && mayEdit(S.app) ? [["edit", "Edit"]] : [])] : d.type === "md" ? [["", "Page"], ["text", "Text"], ["src", "Source"], ...(d.editable && mayEdit(S.app) ? [["edit", "Edit"]] : [])]
  : d.type === "text" ? [["", "Text"], ...(d.editable && mayEdit(S.app) ? [["edit", "Edit"]] : [])] : [];
// A note nobody has picked a view for opens as text on a phone, as in the side panel (ui/preview.js modeOf): a Letter page at 390 px has letters 6 px high.
const PHONE = matchMedia("(max-width:700px)");
const viewOf = d => { const v = K.view.path === d.path ? K.view.v : null; return viewsOf(d).some(([k]) => k === v) ? v : PHONE.matches && d.type === "md" ? "text" : ""; };
const edOf = () => { const n = K.memo.node; return n && n._kbed ? n._kbed._ed : null; };
const leaveEd = () => { const ed = edOf(); return !ed || !ed.dirty() || confirm("Your edits aren't saved. Leave them?"); };
// Built later (a module to load): an empty holder now, filled when it's ready.
function later(load) { const box = h("div", { class: "kb-later" }); load().then(n => { box.replaceChildren(n); box._kbed = n._ed ? n : null; }); return box; }
function viewBody(d, line) {
  const v = line ? "src" : viewOf(d);
  if (d.type === "md" && v === "") return own("kb-pages", `${d.path}|${d.t}|page`, () => later(() => import("../preview/paged.js").then(m => m.paged(d.text, { cut: d.truncated, md: mdBody(d.text, d.path) }))));   // mdBody: [x](deep/other.md) and ~/kb paths link within Knowledge, as in Text
  if (isGuide(d) && v === "") return own("kb-guide", `${d.path}|${d.t}|guide`, () => {
    const off = new AbortController(), box = later(() => import("../preview/render.js").then(async m => (await m.render({ kb: d.path, name: d.name }, { signal: off.signal })).node));
    box._stop = () => off.abort(); return box;   // once() stops the 3D view when another file takes its place
  });
  if (v === "edit") {   // keyed without the time: your own save, or the 30 s refresh, mustn't wipe what's being typed
    return own("kb-edwrap", `${d.path}|edit`, () => later(() => import("../preview/edit.js").then(m => m.editor({ kb: d.path, name: d.name }, d.text, d.version))));
  }
  return docBody(d, line, v === "src");
}
// The text as it is now: the editor's, when it's open, else the file's.
const textNow = d => { const ed = viewOf(d) === "edit" && edOf(); return ed ? ed.text() : d.text; };
const SAVE = { open: false };
function saveMenu(d) {
  const doc = async () => { const { markdown: md } = await import("../ui/markdown.js"); return h("div", { class: "pv-md" }, md(textNow(d))); };
  const go = f => (e, b) => { SAVE.open = false; b.closest("details").open = false; import("../preview/docexport.js").then(async m => f(m, d.type === "md" ? await doc() : null)); };
  const item = (label, f) => h("button", { type: "button", class: "pv-mi", onclick: go(f) }, label);
  return h("details", { class: "pv-save kb-save", open: SAVE.open ? "" : null, ontoggle: (e, n) => { if (e.target === n) SAVE.open = n.open; } },
    h("summary", { class: "btn", "data-size": "s", "data-kind": "quiet", title: "Save this document" }, icon("download"), h("span", null, "Save as")),
    h("div", { class: "pv-menu pv-sv", role: "group", "data-keep": "data-flip" },
      d.type === "md" ? item("PDF", (m, n) => m.savePdf(d.name, n)) : null,
      d.type === "md" ? item("Word (.doc)", (m, n) => m.saveWord(d.name, n)) : null,
      item(d.type === "md" ? "Markdown (.md)" : "Text file", m => d.type === "md" ? m.saveMarkdown(d.name, textNow(d)) : dl(d.name, textNow(d)))));
}
function dl(name, text) { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function docBody(d, line, src) {
  const asCode = line || src || d.kind === "text" || d.type === "text";
  const sig = `${d.path}|${d.t}|${asCode ? "code" + line : "md"}`;
  return own(asCode ? "kb-codewrap" : "kb-body", sig, () => (asCode ? codeBody(d.text, line) : mdBody(d.text, d.path)));
}

function mentions(path) {
  const key = path + "|" + S.posts.length + "|" + textVer();
  if (K.mentions.key !== key) {
    const found = [];
    for (let i = S.posts.length - 1; i >= 0 && found.length < 6; i--) if ((S.posts[i].text || "").includes(path) || inRest(S.posts[i], path)) found.push(S.posts[i]);
    K.mentions = { key, v: found };
  }
  return K.mentions.v;
}
const noteLink = p => { const n = K.map && K.map.by.get(p); return h("a", { class: "kb-link", href: open(p), "data-key": p }, h("b", null, (n && n.title) || p.split("/").pop()), h("span", { class: "meta" }, p)); };
function related(d) {
  const posts = mentions(d.path), note = K.map && K.map.by.get(d.path), out = note ? note.links : [], back = note ? note.back : [];
  const linked = (d.linked || []).filter(p => !back.includes(p));
  if (!posts.length && !linked.length && !out.length && !back.length) return null;
  return h("div", { class: "kb-rel" },
    out.length ? h("section", { class: "sec", "data-key": "out" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Links to"), h("span", { class: "sec-n" }, plural(out.length, "note"))), h("div", { class: "kb-links" }, out.map(noteLink))) : null,
    back.length ? h("section", { class: "sec", "data-key": "back" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Linked from"), h("span", { class: "sec-n" }, plural(back.length, "note"))), h("div", { class: "kb-links" }, back.map(noteLink))) : null,
    linked.length ? h("section", { class: "sec", "data-key": "linked" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Named in"), h("span", { class: "sec-n" }, plural(linked.length, "note"))),
      h("div", { class: "kb-links" }, linked.map(p => h("a", { class: "kb-link", href: open(p), "data-key": p }, h("b", null, p.split("/").pop()), h("span", { class: "meta" }, p))))) : null,
    posts.length ? h("section", { class: "sec", "data-key": "threads" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, S.app.app ? "Conversations" : "Threads"), h("span", { class: "sec-n" }, "latest")),
      h("div", { class: "kb-links" }, posts.map(p => h("a", { class: "kb-link", href: postHref(p.thread, p.id), "data-key": p.id }, h("b", null, titled(threadTitle(p.thread))), h("span", { class: "meta" }, p.from))))) : null);
}

// A project's plan. The text to edit comes unredacted from /api/plans, so a save can't write "[hidden]" over a real line.
const projectOf = path => { const m = /^projects\/([^/]+)(\/goals\.md)?$/.exec(path); return m ? m[1] : null; };
async function startEdit(name, ctx) {
  try {
    const all = await jget("/api/plans"), p = all.find(x => x.name === name) || {};
    K.edit = { at: parse(ctx.arg).path, name, isNew: false, text: p.text || "", version: p.version || null, say: null };
  } catch (e) { K.edit = { at: parse(ctx.arg).path, name, text: "", failed: `Couldn't open this to edit: ${e.message}` }; }
  ctx.update();
}
async function saveEdit(start, ctx) {
  const e = K.edit, name = e.isNew ? e.name.trim() : e.name;
  const wasNew = e.isNew;
  if (e.saving) return;   // a double click would post twice, and with "Save and start" start a second agent
  e.bad = name ? "" : "Give the project a name first, like garden-sensor.";   // beside the box and marked on it (WCAG 3.3.1)
  if (!name) { e.say = ""; ctx.update(); return; }
  e.saving = true; e.say = ""; ctx.update();
  try {
    const r = await post("/api/plan", { name, text: e.text, version: e.version, start });
    keep("plan", null);
    Object.assign(e, { name, version: r.version, isNew: false, say: start ? "Saved, and an agent is starting on it." : "Saved. Nothing was started.", tone: "good" });
    K.seen.delete(`projects/${name}`); K.seen.delete(`projects/${name}/goals.md`); K.seen.delete("projects");
    if (wasNew) { e.at = `projects/${name}`; location.hash = open(e.at); return; }   // the new project's own page, with the editor still open
    refresh(ctx);
  } catch (err) {
    e.lost = fullEnded(err); e.say = e.lost ? FULL_KEPT : err.message; e.tone = "bad"; e.conflict = !e.isNew && /changed since you opened/i.test(err.message);
    // Full mode ended, or the Save never reached the Hive (no network): the draft is kept for a reload too (WCAG 2.2.5).
    if (e.lost || unreached(err)) keep("plan", { at: e.at, name: e.name, isNew: !!e.isNew, text: e.text, version: e.version });
    // Changed elsewhere: the typed text is kept (a reload brings it back), but not the version it was opened at, which can only fail again.
    else if (e.conflict) { e.say = CONFLICT; keep("plan", { at: e.at, name: e.name, isNew: false, text: e.text, version: null, conflict: true }); }
    ctx.update();
  } finally { e.saving = false; }
}
const CONFLICT = "This plan changed since you opened it. What you typed is kept here: load the plan as it is now to compare, then Save.";
// The way out of a conflict: the plan as it is now, with its version, shown above the typed text, which stays in the editor. Save then
// writes the editor over that version (and meets the check again if it changed once more).
async function loadCurrent(ctx) {
  const e = K.edit;
  try {
    const p = (await jget("/api/plans")).find(x => x.name === e.name);
    if (!p) throw new Error("the plan isn't there any more");
    Object.assign(e, { theirs: p.text || "", version: p.version || null, conflict: false, tone: null,
      say: "Above is the plan as it is now. Your text is still in the editor: change it as you need, then Save writes it over the plan." });
    if (kept("plan")) keep("plan", { at: e.at, name: e.name, isNew: false, text: e.text, version: e.version });
  } catch (err) { e.say = `Couldn't load the plan as it is now: ${err.message}`; e.tone = "bad"; }
  ctx.update();
}
function editor(ctx) {
  const e = K.edit;
  if (e.failed) return empty(e.failed, { kind: "error" });
  return h("section", { class: "kb-edit", "data-key": "edit" },
    h("h2", { class: "kb-t" }, e.isNew ? "New project" : `Plan for ${e.name}`),
    e.isNew ? field("Name", input({ value: e.name, autocomplete: "off", ...invalid("err-pname", e.bad), oninput: (ev, n) => { e.name = n.value; } })) : null,
    e.isNew ? fieldErr("err-pname", e.bad) : null,
    e.theirs != null ? field("The plan as it is now", h("textarea", { class: "input", rows: 8, readonly: true, value: e.theirs, "data-key": "theirs" })) : null,
    h("textarea", { class: "input", rows: 20, "aria-label": e.theirs != null ? "Your plan" : "Plan", value: e.text, oninput: (ev, n) => { e.text = n.value; } }),
    // A conflict's words and its way out sit in their own row just above Save, so both are beside it at any width (WCAG 3.3.1, 3.3.4).
    e.conflict ? h("div", { class: "frow", "data-key": "conflict" }, h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, e.say),
      button("Load the plan as it is now", () => loadCurrent(ctx), { size: "s" })) : null,
    h("div", { class: "frow", "data-key": "acts" }, button("Save", () => saveEdit(false, ctx), { kind: "primary", busy: e.saving }), button("Save and start an agent", () => saveEdit(true, ctx), { disabled: e.saving }),
      button("Close", () => { keep("plan", null); K.edit = null; ctx.update(); }, { kind: "quiet" }),
      e.say && !e.conflict ? h("p", { class: "fmsg", "data-tone": e.tone, role: "status" }, e.say) : null,
      e.say && e.tone === "bad" ? backBeside() : null));
}

function crumbs(path) {
  const parts = path ? path.split("/") : [];
  if (!parts.length) return null;   // at the top the page's own title says where you are (the person, 2026-11-04, post 110401017e29)
  return h("nav", { class: "kb-crumbs", "aria-label": "Where you are" },
    h("a", { href: href("knowledge"), "data-key": "home" }, "Memory"),
    parts.flatMap((p, i) => [h("span", { "aria-hidden": "true", "data-key": "s" + i }, "/"),
      i === parts.length - 1 ? h("span", { "aria-current": "page", "data-key": "c" + i }, p) : h("a", { href: open(parts.slice(0, i + 1).join("/")), "data-key": "c" + i }, p)]));
}

const words = () => (K.res && K.res.ranked && K.res.ranked.words) || K.q.toLowerCase().split(/\s+/).filter(Boolean);
const passageHref = x => (x.thread ? postHref(x.thread, x.post) : open(x.path, x.line));
const passageTitle = x => (x.thread ? threadTitle(x.thread) : x.title || x.path.split("/").pop());
const passagePlace = x => (x.thread ? "board" : x.source === "kb" ? parent(x.path).replace(/^kb\/?/, "notes/").replace(/\/$/, "") || "notes" : parent(x.path));
const passages = () => (K.res && K.res.ranked && K.res.ranked.passages) || [];
// Ranked matches as full cards for the main pane: the snippet shows why each one came up.
function resultsView() {
  const r = K.res, ws = words(), best = passages(), old = r && r.q && r.q !== K.q.trim();   // the last search's results stay until the new ones are in, under their own words
  if (!r) return h("div", { class: "kb-note", "data-key": "results" }, empty("Searching…", { kind: "loading" }));
  return h("div", { class: "kb-note", "data-key": "results" },
    h("header", { class: "kb-h" }, h("h1", { class: "kb-t" }, `Results for “${old ? r.q : K.q.trim()}”`),
      h("p", { class: "meta" }, old ? "Searching…" : r.ranked ? `${plural(best.length, "best match", "best matches")} of ${plural(r.ranked.total, "passage")}${S.app.app ? "" : ", ranked the way agents' kb find ranks them"}` : "Plain matches: the ranked index isn't ready here.",
        !old && r.ranked && r.ranked.spelling ? ` · also tried ${r.ranked.spelling}` : "")),
    best.length ? h("section", { class: "sec", "data-key": "best" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Best matches")),
      h("ol", { class: "kb-hits" }, best.map(x => h("li", { "data-key": `${x.path}:${x.line}` }, h("a", { class: "kb-hit", href: passageHref(x) },
        h("span", { class: "kb-hit-t" }, h("b", null, markWords(passageTitle(x), ws)), h("span", { class: "kb-src-tag", "data-src": x.source }, x.source)),
        h("span", { class: "kb-hit-x" }, markWords(x.text, ws)),
        h("span", { class: "meta" }, x.thread ? `post ${x.post}` : `~/${x.path}${x.line ? ":" + x.line : ""}`, x.date ? ` · ${x.date}` : "")))))) : null,
    r.names.length || r.hits.length || r.lines === "later" ? h("section", { class: "sec", "data-key": "plain" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Exact names and lines")),
      h("div", { class: "kb-plain" }, plainRows(r, ws))) : null,
    !best.length && !r.names.length && !r.hits.length && !r.failed && r.lines !== "later" ? empty("Nothing found. Fewer or other words often help.") : null);
}
function plainRows(r, ws) {
  const names = list(r.names.map(n => ({ key: "n:" + n.path, href: open(n.path), ...what(n.path), title: markWords(n.path.split("/").pop(), ws), text: parent(n.path), meta: ago(n.t * 1e3).replace(" ago", "") })), { dense: true, limit: 30 });
  const hits = list(r.hits.map(x => ({ key: `h:${x.path}:${x.line}`, href: open(x.path, x.line), title: x.path, text: markWords(x.text.trim(), ws), meta: String(x.line) })), { dense: true, limit: 100 });
  return [r.names.length ? h("h2", { class: "kb-sub", "data-key": "nh" }, "File names") : null, r.names.length ? names : null,
    r.hits.length ? h("h2", { class: "kb-sub", "data-key": "hh" }, r.more ? "Inside files, first matches" : "Inside files") : null, r.hits.length ? hits : null,
    r.lines === "later" ? h("p", { class: "kb-sub", "data-key": "lines" }, "Searching inside files…") : null];
}
function searchRows() {
  const r = K.res, ws = words(), best = passages();
  const top = list(best.map(x => ({ key: `r:${x.path}:${x.line}`, href: passageHref(x), title: markWords(passageTitle(x), ws), text: markWords(x.text, ws), meta: passagePlace(x) })), { dense: true, limit: 12 });
  return [
    r.failed ? empty(r.failed, { kind: "error" }) : null,
    r.busy ? h("p", { class: "kb-sub", "data-key": "busy" }, "Other searches are running. These are names only.") : null,
    best.length ? h("h2", { class: "kb-sub", "data-key": "bh" }, "Best matches") : null, best.length ? top : null,
    ...plainRows(r, ws),
    !best.length && !r.names.length && !r.hits.length && !r.failed && r.lines !== "later" ? empty("Nothing found.") : null,
  ];
}
function folderRows(dir, cur, ctx) {
  const all = dir.entries || [], hidden = all.length - all.filter(e => !e.worktree).length;
  // Nested tree: from the top folder above the open page, each folder on the way down opens in place.
  const here = dir.path || parent(cur), top = here.split("/")[0], root = K.seen.get(top);
  const rows = [];
  const walk = (d, depth) => (d.entries || []).filter(e => K.worktrees || !e.worktree).forEach(e => {
    const onPath = e.dir && (cur === e.path || cur.startsWith(e.path + "/")) || e.dir && here === e.path;
    rows.push({ key: e.path, href: open(e.path), current: cur === e.path, depth, ...(e.dir ? { lead: icon("folder"), meta: age(e.t) } : what(e.name, bytes(e.size))), title: e.name + (e.dir ? "/" : ""), text: e.title || (e.worktree ? "worktree" : "") });
    const kids = onPath && K.seen.get(e.path);
    if (kids && kids.type === "dir" && kids.path === e.path) walk(kids, depth + 1);   // only a listing of that folder: one that answers for another path (the preview's one fixture) looped until the stack ran out
  });
  // A phone shows a folder's own files alone: the crumbs above lead back up, and the tree put every other project before them.
  const own = dir.path === cur && matchMedia("(max-width: 640px)").matches;
  walk(root && root.type === "dir" && top !== here && !own ? root : dir, 0);
  return [
    list(rows, { empty: "Nothing to show here.", dense: true, limit: K.limit, onMore: () => { K.limit += 500; ctx.update(); } }),
    hidden ? button(K.worktrees ? "Hide worktrees" : `Show ${plural(hidden, "worktree")}`, () => { K.worktrees = !K.worktrees; ctx.update(); }, { kind: "quiet", size: "s", cls: "kb-more" }) : null,
    dir.more ? h("p", { class: "kb-sub", "data-key": "cut" }, `Showing the first ${all.length}.`) : null,
  ];
}
const age = t => ago(t * 1e3).replace(" ago", "");
const what = (name, more) => ({ lead: kindIcon(name), sub: more ? [fileKind(name).word, ` · ${more}`] : fileKind(name).word });   // a file's row: its drawing, and what it is
function recentRows() {
  const rows = getPref(RECENT, []);
  return rows.length ? list(rows.map(r => ({ key: "o:" + r.path, href: open(r.path), ...what(r.path), title: r.title, text: parent(r.path), meta: ago(r.at).replace(" ago", "") })), { dense: true }) : null;
}
const TOPIC = { general: "Other notes", history: "History of the hives", _drafts: "Drafts, not checked", _dropped: "Dropped" };
export const topicName = (t, folder) => TOPIC[t] || (folder ? t + "/" : (t[0].toUpperCase() + t.slice(1)).replace(/-+$/, "") + " notes");
// Notes grouped by topic (their folder, or a name prefix two or more share). Each row: a bar for its size, shaded for how recent it is.
function mapView(ctx) {
  const m = K.map;
  if (!m) return skeleton("topics");
  if (!m.notes.length) return m.failed ? empty(`Couldn't read the notes: ${m.failed}`, { kind: "error" }) : empty("No notes yet.");
  const groups = new Map(), now = Date.now() / 1e3, big = Math.log(Math.max(...m.notes.map(n => n.size), 2));
  for (const n of m.notes) { if (!groups.has(n.topic)) groups.set(n.topic, []); groups.get(n.topic).push(n); }
  // Drafts nobody checked and dropped notes are the biggest folders and the least use: they come after everything else.
  const last = t => t[0] === "_" ? 2 : t === "general" ? 1 : 0;
  const order = [...groups].sort((a, b) => last(a[0]) - last(b[0]) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  // On a phone the topics stack one card a row (about 350 px each with 6 notes): 56 of them made Knowledge 15009 px at 390 (R-1124-c), so the
  // biggest 6 show with their 3 newest notes, and the rest are one tap away (the page's Show all, or a topic's own).
  const phone = order.length > 10 && matchMedia("(max-width: 640px)").matches, cut = phone && !K.allTopics, few = cut ? 3 : 6;
  return [h("div", { class: "kb-map" }, (cut ? order.slice(0, 6) : order).map(([t, ns]) => {
    ns.sort((a, b) => b.t - a.t);
    const all = K.topics.has(t), shown = all ? ns : ns.slice(0, few), folder = ns[0].path.split("/").length > 2;
    return h("section", { class: "kb-topic", "data-key": "t:" + t },
      h("header", { class: "kb-topic-h" }, folder ? h("a", { href: open("kb/" + t) }, topicName(t, true)) : h("span", null, topicName(t)), h("span", { class: "meta" }, `${ns.length} · ${age(ns[0].t)}`)),
      h("ul", { class: "kb-notes" }, shown.map(n => {
        const days = (now - n.t) / 86400, fresh = days < 2 ? 3 : days < 7 ? 2 : days < 30 ? 1 : 0;
        return h("li", { "data-key": n.path }, h("a", { class: "kb-nr", "data-fresh": days < 2 ? "" : null, href: open(n.path), title: `~/${n.path} · ${bytes(n.size)} · changed ${age(n.t)} ago` + (n.back.length ? ` · linked from ${n.back.length}` : "") },
          h("span", { class: "kb-nr-t" }, labelCodes(n.title) || n.path.split("/").pop()),
          h("span", { class: "meta" }, age(n.t))));
      })),
      ns.length > few ? button(all ? "Show fewer" : `Show all ${ns.length}`, () => { all ? K.topics.delete(t) : K.topics.add(t); ctx.update(); }, { kind: "quiet", size: "s", cls: "kb-more" }) : null);
  })), phone ? button(cut ? `Show all ${order.length} topics` : "Show fewer", () => { K.allTopics = !K.allTopics; ctx.update(); }, { kind: "quiet", size: "s", cls: "kb-more kb-topics-more" }) : null];
}
const linkHere = n => (n === 1 ? "1 note links here" : `${n} notes link here`);
function hubRows() {
  const hubs = (K.map ? K.map.notes : []).filter(n => n.back.length + n.links.length >= 2).sort((a, b) => b.back.length - a.back.length || b.links.length - a.links.length).slice(0, 8);
  return hubs.length ? list(hubs.map(n => ({ key: "hub:" + n.path, href: open(n.path), title: n.title || n.path, text: parent(n.path), meta: `${linkHere(n.back.length)} · links to ${n.links.length}` })), { dense: true }) : null;
}
const SOURCE = { kb: "Your notes", board: "Board posts", projects: "Projects", modules: "Module notes", core: "Core", docs: "Old docs", dispatch: "Dispatch", slack: "Slack", journals: "Journals", boards: "Old boards", mail: "Mail", box: "Box" };
function sourcesView() {
  const ss = (K.map && K.map.sources) || [];
  if (!ss.length) return null;
  return h("ul", { class: "kb-cover" }, ss.map(s => h("li", { "data-key": s.source }, h("b", null, int(s.files)), h("span", null, SOURCE[s.source] || s.source))));
}
// A card names its place in words, not as a folder path (punch list item 4): kb/ is "Your notes", kb/history/ is "History of the hives".
const placeName = p => { const d = parent(p), t = d.split("/").pop(); if (!d || d === "kb") return "Your notes"; return TOPIC[t] || (t[0].toUpperCase() + t.slice(1)).replace(/[-_]+/g, " "); };
// R7: before anything is picked, the notes changed last as cards: folder · when, the title, and how it sits among the others.
// TODO(server): /api/kb/map has no author or first line yet; "who" and the first line join the card once it sends them (n.by, n.first).
const newest = () => (K.map && !K.map.failed ? [...K.map.notes].sort((a, b) => b.t - a.t).slice(0, 6) : []);
function latelyCards() {
  if (!K.map) return h("section", { class: "sec kb-lately", "data-key": "lately" }, skeleton("cards"));
  const ns = newest();
  if (!ns.length) return null;
  const week = K.map.notes.filter(n => Date.now() / 1e3 - n.t < 7 * 86400).length;
  return h("section", { class: "sec kb-lately", "data-key": "lately" },
    h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Lately learned"), h("span", { class: "sec-n" }, week ? `${plural(week, "note")} changed this week` : "")),
    h("div", { class: "kb-cards" }, ns.map(n => h("a", { class: "card kb-card", href: open(n.path), "data-key": n.path, title: "~/" + n.path },
      h("span", { class: "meta" }, [placeName(n.path), age(n.t) + " ago", n.by].filter(Boolean).join(" · ")),
      h("b", { class: "kb-card-t" }, labelCodes(n.title) || n.path.split("/").pop()),
      h("span", { class: "kb-card-x" }, n.first || (n.back.length ? linkHere(n.back.length) : "No other note links here yet"))))));
}
// The home page below its title: what you opened, the map, the hubs, what changed, what search covers. On a phone it sits under the shelves.
const homeSections = ctx => [
  latelyCards(),
  recentRows() ? h("section", { class: "sec", "data-key": "opened" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Recently opened"), h("span", { class: "sec-n" }, "on this device")), recentRows()) : null,
  h("section", { class: "sec", "data-key": "map" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Notes by topic"), h("span", { class: "sec-n" }, K.map && !K.map.failed ? plural(K.map.notes.length, "note") : ""), button("Over time", null, { kind: "quiet", size: "s", icon: "clock", href: href("kbtime"), cls: "kb-time", title: "How the notes grew, linked and changed, from the backup history" })), mapView(ctx)),
  hubRows() ? h("section", { class: "sec", "data-key": "hubs" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Most connected notes"), h("span", { class: "sec-n" }, "how many notes link to each, and it to others")), hubRows()) : null,
  h("section", { class: "sec", "data-key": "changed" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "Changed lately")), K.home ? changedRows() : skeleton(3)),
  sourcesView() ? h("section", { class: "sec", "data-key": "cover" }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, "What search covers"), h("span", { class: "sec-n" }, "files and posts in the index")), sourcesView()) : null];
// The app look lists what the Hive wrote down, not its own workings: the core and modules folders, which the developer look keeps. A user's own code under projects/ stays listed.
const hiveCode = p => !!S.app.app && /^(core|modules)(\/|$)/.test(p);
function changedRows() {
  if (K.home.failed) return empty("Couldn't read what changed lately. It keeps trying.", { kind: "error" });
  const up = new Set(newest().map(n => n.path));   // already on a card under "Lately learned"
  return list((K.home.recent || []).filter(f => !hiveCode(f.path) && !up.has(f.path)).map(f => ({ key: f.path, href: open(f.path), title: f.title || f.name, text: parent(f.path), meta: ago(f.t * 1e3).replace(" ago", "") })), { empty: "Nothing yet." });
}
// Look A, the home: the shelves sit under the title, so the page needs no file column beside the pages' own sidebar.
function shelves() {
  const ss = K.home && !K.home.failed ? (K.home.shelves || []).filter(s => !hiveCode(s.path)) : [];
  return ss.length ? h("nav", { class: "kb-shelves", "aria-label": "Shelves", "data-key": "shelves" }, ss.map(s => h("a", { href: open(s.path), "data-key": s.path, title: s.about || null }, icon("folder"), h("span", null, s.label), h("span", { class: "kb-shelf-n" }, int(s.n))))) : null;
}
function sideBody(path, ctx) {
  if (!path) {
    if (!K.home || K.home.failed) return waiting(K.home && K.home.failed, "Reading…", "your notes", "side");
    return [list((K.home.shelves || []).filter(s => !hiveCode(s.path)).map(s => ({ key: s.path, href: open(s.path), lead: icon("folder"), title: s.label, text: s.about, meta: int(s.n) })), { empty: "Nothing here yet." }),
      h("div", { class: "kb-phone kb-home", "data-key": "recent" }, homeSections(ctx))];
  }
  const cur = K.seen.get(path), dir = cur && cur.type === "dir" ? cur : K.seen.get(parent(path));
  if (dir) return folderRows(dir, path, ctx);
  if (K.failed.has(path) && parent(path)) return null;
  return empty("Reading…", { kind: "loading" });
}

function fileHead(d, line, ctx) {
  const name = projectOf(d.path), isMd = d.type === "md", views = viewsOf(d), now = line ? (views.some(([k]) => k === "src") ? "src" : "") : viewOf(d), txt = isMd || d.type === "text", raw = "/api/kb/raw?path=" + encodeURIComponent(d.path);
  return h("header", { class: "kb-h" },
    h("a", { class: "btn kb-back", href: open(parent(d.path)), "data-kind": "quiet", "data-size": "s" }, icon("chevron-left"), parent(d.path).split("/").pop() || "Memory"),
    h("div", { class: "kb-hcrumbs" }, crumbs(d.path)),
    h("h1", { class: "kb-t" }, d.name),
    h("p", { class: "meta" }, fileKind(d.name).word, " · ", h("code", null, "~/" + d.path), d.size != null ? ` · ${bytes(d.size)}` : "", " · changed ", h("span", { title: stamp(d.t * 1e3) }, ago(d.t * 1e3))),
    h("div", { class: "frow" },
      button("All notes", null, { kind: "quiet", size: "s", icon: "chevron-left", href: open("kb"), cls: "kb-all" }),
      button("Copy path", (e, b) => copyPress(b, "~/" + d.path), { kind: "quiet", size: "s" }),
      d.path.startsWith("kb/") && isMd ? button("History", null, { kind: "quiet", size: "s", href: href("kbtime", d.path), title: "How this note changed, from the backup history" }) : null,
      name && can("plans") ? button("Edit plan", () => startEdit(name, ctx), { size: "s" }) : null),
    views.length > 1 || d.type === "pdf" || txt ? h("div", { class: "frow kb-views", "data-key": "views" },
      views.length > 1 ? seg(views, now, v => { if (v === now || (now === "edit" && !leaveEd())) return; K.view = { path: d.path, v }; if (line) location.hash = open(d.path); else ctx.update(); }, { label: "Show" }) : null,
      d.type === "pdf" ? button("Download", null, { kind: "quiet", size: "s", icon: "download", href: raw }) : null,
      txt ? button("Copy", (e, b) => copyPress(b, textNow(d)), { kind: "quiet", size: "s", icon: "copy", title: "Copy the text" }) : null,
      txt ? saveMenu(d) : null,
      h("a", { class: "btn", "data-kind": "icon", "data-size": "s", href: d.type === "pdf" ? raw + "&view=1" : href("knowledge", d.path), target: "_blank", rel: "noopener", title: "Open in a new tab", "aria-label": "Open in a new tab" }, icon("open"))) : null);
}
function fileView(d, line, ctx) {
  const box = h("article", { class: "kb-note kb-file", "data-key": "file:" + d.path }, fileHead(d, line, ctx),
    d.truncated ? h("p", { class: "meta", "data-key": "cut" }, `Showing the first ${bytes(d.text.length)} of ${bytes(d.size)}.`) : null,
    d.type === "md" || d.type === "text" ? viewBody(d, line) : null,
    d.type === "image" ? h("img", { class: "kb-img", src: "/api/kb/raw?path=" + encodeURIComponent(d.path), alt: d.name }) : null,
    d.type === "pdf" ? h("iframe", { class: "kb-pdf", "data-key": "pdf", src: "/api/kb/raw?view=1&path=" + encodeURIComponent(d.path), title: d.name }) : null,
    d.type === "binary" ? empty("This is a binary file, so it stays on the machine and isn't shown here.") : null,
    related(d));
  return box;
}
// A folder's plan buttons (Write a plan, New project): in the folder's header, and on a phone, where a folder shows only its list, above that list.
function folderActs(d, ctx, cls) {
  const name = projectOf(d.path);
  return can("plans") && (name || d.path === "projects") ? h("div", { class: ["frow", cls], "data-key": "acts" },
    name ? button(d.doc && d.doc.name === "goals.md" ? "Edit plan" : "Write a plan", () => startEdit(name, ctx), { size: "s" }) : null,
    d.path === "projects" ? button("New project", () => { K.edit = { at: "projects", name: "", isNew: true, text: "", version: null }; ctx.update(); }, { size: "s" }) : null) : null;
}
function folderView(d, ctx) {
  return h("article", { class: "kb-note", "data-key": "dir:" + d.path },
    h("header", { class: "kb-h" }, h("h1", { class: "kb-t" }, d.name), h("p", { class: "meta" }, h("code", null, "~/" + d.path), ` · ${plural((d.entries || []).length, "item")}`),
      folderActs(d, ctx)),
    d.doc ? h("section", { class: "kb-doc", "data-key": "doc:" + d.doc.path }, h("a", { class: "meta", href: open(d.doc.path) }, d.doc.name), docBody(d.doc, 0))
      : empty(d.path === "projects" ? "Pick a project from the list." : "This folder has no README. Pick a file from the list."));
}

// "/" or ⌘K / Ctrl+K goes to the search box. Only while the Knowledge page is up and nothing is being typed into.
addEventListener("keydown", e => {
  if (!document.querySelector(".kb") || e.altKey) return;
  const k = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k", slash = e.key === "/" && !e.metaKey && !e.ctrlKey;
  if (!k && !slash) return;
  const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  if (slash && (typing || !oneKeyOn())) return;
  const box = [...document.querySelectorAll("input[data-kb-all]")].find(i => i.offsetParent);
  if (box) { e.preventDefault(); box.focus(); box.select(); }
});
export default {
  title: a => { const { path } = parse(a); if (!path) return null; let p = path; try { p = decodeURIComponent(path); } catch (e) {} return p.replace(/\/+$/, "").split("/").pop(); },   // the tab's title (app.js where): the file or folder open, by its path
  id: "knowledge", label: "Memory", about: "notes, modules, scripts and files", tab: () => !!S.app.app && can("files"),
  enter(ctx) { if (can("files")) refresh(ctx); },
  poll: { every: 30000, run(ctx) { if (can("files")) refresh(ctx); } },
  render(ctx) {
    // Full mode ended while a plan was being written: the page keeps the editor, with what was typed and the way back beside Save (WCAG 3.3.1, 2.2.5).
    if (!can("files")) return K.edit && K.edit.lost ? h("div", { class: "page", "data-width": "narrow", "data-key": "kb-lost" }, h("div", { class: "kb-note" }, editor(ctx))) : needFull("Memory");
    // A plan typed before full mode ended comes back in its editor after the sign-in, on the page it was written on (store.js keep).
    const back = kept("plan");
    if (back && !K.edit && !K.back && back.at === parse(ctx.arg).path) { K.back = true; K.edit = { at: back.at, name: String(back.name || ""), isNew: !!back.isNew, text: String(back.text || ""), version: back.version ?? null, say: KEPT_NOTE + " Press Save to keep it, or Close to drop it." };
      if (back.conflict) Object.assign(K.edit, { conflict: true, version: null, say: CONFLICT, tone: "bad" }); }
    const { path, line } = parse(ctx.arg), d = path ? K.seen.get(path) : null, isFile = !!d && d.type !== "dir", editing = K.edit && K.edit.at === path;
    const find = (kbd = "/") => h("label", { class: "kb-q" }, icon("search"), input({ type: "search", value: K.q, placeholder: matchMedia("(max-width: 699px)").matches ? "Search memory" : "Search everything: notes, files, posts", "aria-label": "Search memory", "data-kb-all": "", autocomplete: "off", oninput: (e, n) => { K.q = n.value; K.qPath = path; search(ctx); ctx.update(); } }), kbd ? h("kbd", null, kbd) : null);   // the phone has no "/" key to show
    const searching = K.q.trim().length >= 2 && K.qPath === path;
    const side = h("nav", { class: "kb-side", "aria-label": "Files" },
      h("div", { class: "kb-top" },
        crumbs(path)),
      h("div", { class: "kb-phone kb-find", "data-key": "pfind" }, find("")),
      !path && !searching && matchMedia("(max-width: 640px)").matches ? h("div", { class: "kb-phone kb-ask-p", "data-key": "pask" }, kbChat(ctx)) : null,
      searching ? h("div", { class: "kb-phone kb-phone-results", "data-key": "pres" }, resultsView()) : null,
      d && !isFile && !searching ? folderActs(d, ctx, "kb-phone kb-acts-p") : null,
      h("div", { class: "kb-list", "data-hide-phone": searching ? "" : null }, sideBody(path, ctx)));
    const box = h("div", { class: "kb-find kb-wide", "data-key": "find" }, find());
    const main = h("div", { class: "kb-main", "data-key": "main" }, editing ? null : box,
      editing ? h("div", { class: "kb-note" }, editor(ctx))
        : K.q.trim().length >= 2 && K.qPath === path ? resultsView()
        : !path ? h("div", { class: "kb-note", "data-key": "home" }, h("header", { class: "kb-h kb-home-h" }, h("h1", { class: "kb-t" }, "Memory"), h("p", { class: "meta" }, "What the Hive has written down and built."), lookA() ? shelves() : null),
          kbChat(ctx), homeSections(ctx))
        : K.failed.has(path) ? h("div", { class: "kb-note", "data-key": "gone" }, h("a", { class: "btn kb-back", href: open(parent(path)), "data-kind": "quiet", "data-size": "s" }, icon("chevron-left"), parent(path).split("/").pop() || "Memory"), empty(K.failed.get(path) === "404" ? `~/${path} isn't here, or isn't shown here. Dotfiles and anything named like a key stay hidden.` : `Couldn't read ~/${path}.`, { kind: K.failed.get(path) === "404" ? "empty" : "error" }))
        : !d ? h("div", { class: "kb-none", "data-key": "wait" }, empty("Reading…", { kind: "loading" }))
        : [kbChat(ctx, { compact: true, cur: path }), isFile ? fileView(d, line, ctx) : folderView(d, ctx)]);
    const want = `${path}::${line}`;
    if (d && K.shown !== want) {
      K.shown = want;
      if (isFile) remember(d);
      requestAnimationFrame(() => {
        const box = document.querySelector(".kb-main"), mark = box && box.querySelector(".kb-code-at");
        if (box) { box.scrollTop = 0; if (mark) mark.scrollIntoView({ block: "center" }); }
      });
    }
    // The open row comes into view once per page, after every folder above it is read: each one that arrives pushes the row further down.
    const above = path.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"));
    if (d && K.placed !== path && above.every(p => K.seen.has(p) || K.failed.has(p))) {
      K.placed = path;
      if (isFile || !matchMedia("(max-width: 640px)").matches) requestAnimationFrame(() => {
        const row = document.querySelector(".kb-list [aria-current]"); if (!row) return;
        const kids = [...document.querySelectorAll(".kb-list .lr")].filter(e => (e.dataset.key || "").startsWith(path + "/"));
        if (kids.length) kids[kids.length - 1].scrollIntoView({ block: "nearest" });   // a folder's files first, then the folder: with a long folder its name ends up on top
        row.scrollIntoView({ block: "nearest" });
      });
    }
    if (!path) K.placed = null;
    return h("div", { class: "kb", "data-key": "kb", "data-home": !path && !searching && !editing && lookA() ? "" : null, "data-in": isFile || editing || (path && K.failed.has(path)) ? "" : null }, side, main);
  },
};
