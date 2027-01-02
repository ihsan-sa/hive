// Post text as DOM nodes, never an HTML string: any HTML in a post stays visible text, only http(s) links are made,
// and images stay links because this page loads nothing from elsewhere. Single line breaks are kept, as the board means them.
// Emphasis is stricter than GFM on purpose: `*` has to open after a space or bracket, so globs and products stay as written.
// A plain post costs what it always did: maths, footnotes and fences build only light placeholders; js/rich/ draws them near the screen.
import { h, morph, copyText, tr, lit } from "../core/dom.js";
import { icon } from "./icons.js";
import { FOLDER, kindIcon } from "./filekind.js";
import { S } from "../core/store.js";
import { threadHref, postHref, chatAddress } from "../core/router.js";
import { threadTitle, labelCodes, agentLabel, isAgent } from "../core/model.js";
import { jump } from "./message.js";
import { fenceBlock } from "../rich/blocks.js";
import { equation, inlineMath } from "../rich/math.js";
import { mathScan, opensDisplay, displayMath } from "../rich/mathscan.js";
import { utcTimes, localLabel } from "../core/localtime.js";

// What the preview panel can show from a project: text, and the images and PDFs the Knowledge API gives as bytes. From tsv to exit: what
// chip tools, code and papers are written in (the endings dash.py LIVE_FILE_TEXT opens on a live link).
const KBEXT = "(?:md|markdown|txt|csv|json|ya?ml|py|sh|html|tsv|v|sv|vh|spice|sp|cir|tcl|sdc|toml|mk|lef|def|rst|log|c|h|cc|cpp|hpp|js|css|tex|bib|mag|cfg|ini|xml|ext|dat|inc|il|ys|smtc|smt2|ywa?|out|d|sby|sdf|spef|f|vvp|tech|drc|lvs|lib|lyrdb|rpt|gtkw|nodes|sim|info|mcy|lock|exit|pdf|png|jpe?g|gif|webp|svg|kicad_pcb|kicad_sch|(?:gds|oas)(?:\\.gz)?|diff|patch|jsonl)";   // core/fullpath.py EXT has the same kinds
// A KiCad file can carry what an agent points at: boards/x.kicad_pcb#mark=U3,R5&net=GND (preview/cad.js shows it, the person dismisses it).
const MARKFR = "(?:#mark=[\\w.,=&%+/~-]+)?";
// What a pair of marks may hold: a paragraph's lines arrive joined by a newline, and a file is written hard-wrapped, so bold, code
// and struck-out words run over a line break. Italic takes one break only: a lone * or _ is often just a glob or a name.
const ACROSS = "([\\s\\S]+?)", ACROSS1 = "(.+?(?:\\n.+?)?)";
// Where [words](address) may point besides the web: a project's file or a post's file, written as 13 to 15 below read them bare.
const OWN = "(?:~\\/|\\/home\\/[\\w.-]+\\/)?(?:files\\/[0-9a-f]{12}\\/[A-Za-z0-9_][A-Za-z0-9_.-]*[A-Za-z0-9_]|(?:projects|kb|modules|core|tools|investigations)\\/[\\w.-]+(?:\\/[\\w.-]+)*\\." + KBEXT + MARKFR + ")";
const INLINE = new RegExp([
  "\\\\([\\\\`*_~\\[\\]()#>|!$-])",                                        // 1 escaped character
  "(`+)(?!`)" + ACROSS + "(?<!`)\\2(?!`)",                                          // 2,3 code
  "!?\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+|#[\\w@][^\\s)]*|" + OWN + ")(?:\\s+\"[^\"]*\")?\\)",  // 4,5 link or image; [words](projects/x/NOTES.md) is a file the preview opens; [title](#docs/ID) is a library document, [words](#comms/THREAD) a conversation
  "\\*\\*(?=\\S)" + ACROSS + "(?<=\\S)\\*\\*",                                      // 6 bold
  "(?<![A-Za-z0-9_])__(?=\\S)" + ACROSS + "(?<=\\S)__(?![A-Za-z0-9_])",             // 7 bold
  "(?<![^\\s(\\[\"'>])\\*(?=[^\\s*])" + ACROSS1 + "(?<=[^\\s*/])\\*(?![A-Za-z0-9*])", // 8 italic
  "(?<![A-Za-z0-9_])_(?=[^\\s_])" + ACROSS1 + "(?<=[^\\s_])_(?![A-Za-z0-9_])",       // 9 italic
  "~~(?=\\S)" + ACROSS + "(?<=\\S)~~",                                              // 10 struck out
  "https?:\\/\\/[^\\s<>]+",                                                // bare link
  "\\[\\^([^\\]\\s]+)\\]",                                                  // 11 footnote reference
  "(?<![\\w&#/])#([A-Za-z0-9][\\w.-]*[A-Za-z0-9_]|[A-Za-z0-9])",                // 12 #thread
  "(?<![\\w/.-])(?:(?:~|\\/home\\/[\\w.-]+)?\\/)?files\\/([0-9a-f]{12})\\/([A-Za-z0-9_][A-Za-z0-9_.-]*[A-Za-z0-9_])",  // 13,14 a post's file
  "(?<![\\w/.-])(?:~\\/|\\/home\\/[\\w.-]+\\/)?((?:projects|kb|modules|core|tools|investigations)\\/[\\w.-]+(?:\\/[\\w.-]+)*\\." + KBEXT + ")" + MARKFR + "(?![\\w/-]|\\.\\w)",  // 15 a project's file (and an agent's #mark=, read from m[0])
  "(?<![\\w/.~-])([A-Za-z0-9_][\\w.-]*\\.[A-Za-z0-9]{1,8})(?![\\w/-]|\\.\\w)",  // 16 a bare file name: a link if this conversation knows it
  "(?<![\\w/.~#-])([0-9a-f]{12})(?![\\w/-])",                                  // 17 a bare post or thread id: a link if the board has it
].join("|"), "g");
// Knowledge only (opts.anchors): [text](#heading-slug) also makes a link, to a heading of the same file. Chat keeps INLINE as it was.
const INLINE_A = new RegExp(INLINE.source.replace("\\((https?:\\/\\/[^\\s)]+|", "\\(((?:https?:\\/\\/|#)[^\\s)]+|"), "g");
// A note shown as a file (opts.base, its folder): [text](T1.zip), [text](T1/) or [text](sheets/x.pdf) is an attachment, a chip that
// opens the file in the preview and downloads it; a folder or a .zip downloads as a zip, its text redacted (dash.py kb_download).
// It also takes a picture with no words, ![](badge.svg): a README often starts with a row of them.
const INLINE_R = new RegExp(INLINE.source.replace("\\((https?:\\/\\/[^\\s)]+|", "\\(([^\\s)]+|").replace("!?\\[([^\\]\\n]+)\\]", "(?:!\\[|\\[(?!\\]))([^\\]\\n]*)\\]"), "g");
let rx = INLINE, anchors = false, slugs = null, base = null;
function under(dir, to) {   // the home-relative path [text](to) names, from a note in dir; null if it leaves the kb roots or isn't a path
  if (/^[a-z][\w+.-]*:|^[#?]|^\/(?!home\/)/i.test(to)) return null;
  let t = to.replace(/[?#].*$/, ""); try { t = decodeURIComponent(t); } catch { return null; }
  const abs = /^(?:~\/|\/home\/[\w.-]+\/)/.exec(t);
  const parts = abs ? t.slice(abs[0].length).split("/") : [...dir.split("/"), ...t.split("/")], out = [];
  for (const x of parts) { if (x === "..") { if (!out.length) return null; out.pop(); } else if (x && x !== ".") out.push(x); }
  return out.length > 1 && /^(projects|kb|modules|core|tools|investigations)$/.test(out[0]) ? out.join("/") : null;
}
// ![block diagram](block.svg) in a project's note: the picture itself, as in any Markdown reader; a press opens it in the preview. Only ever an
// <img> (an SVG's scripts and links can't run in one), from the server's sandboxed copy. One that won't load is the file chip it was before.
const PIC = /\.(?:png|jpe?g|gif|webp|svg)$/i;
function picture(path, alt, chip) {
  const a = kbRef(path, h("img", { src: "/api/kb/raw?path=" + encodeURIComponent(path) + (/\.svg$/i.test(path) ? "&view=1" : ""), alt }));
  a.firstChild.addEventListener("error", () => a.replaceWith(chip()));   // not h()'s onerror: those are caught at the page's root, where an error never arrives
  a.classList.add("md-pic");
  return a;
}
// ![](x.svg), a picture with no words: the picture, or its file's name when it won't load or is on another site. One outside the folders
// shown here (GitHub's own ../../workflows/…/badge.svg) has nothing to show, so it is left out.
function bare(to, base) {
  const web = /^https?:\/\//.test(to), p = web ? null : under(base, to), name = (web ? to.split(/[?#]/)[0] : p || "").split("/").filter(Boolean).pop() || to;
  if (web) return link(to, [name]);
  return !p ? "" : PIC.test(p) ? picture(p, "", () => attach(p, false, [name])) : attach(p, false, [name]);
}
function attach(path, folder, kids) {
  const name = path.split("/").pop(), zip = folder || /\.zip$/i.test(name), k = !folder && KBREF.exec(path), pic = () => kindIcon(folder ? FOLDER : name);
  const dl = "/api/kb/download?path=" + encodeURIComponent(path), as = zip ? name.replace(/\.zip$/i, "") + ".zip" : name;
  return h("span", { class: "md-att", "data-kind": folder ? "folder" : zip ? "zip" : "file" },
    k ? kbRef(path, pic(), h("span", null, ...kids)) : h("span", { class: "md-att-n", title: path }, pic(), h("span", null, ...kids)),
    h("a", { class: "md-att-dl", href: dl, download: as, title: "Download " + as + (zip ? " (text with secrets hidden)" : ""), "aria-label": "Download " + as }, icon("download")));
}
// A quote in a note (a prompt to paste, PROMPTS.md): a Copy button copies its text as written, without the "> ".
function quoteCopy(q) {
  const raw = q.join("\n");
  return h("blockquote", { class: "md-q" }, h("button", { class: "md-qcopy", type: "button", title: "Copy this text", "aria-label": "Copy this text",
    onclick: (e, b) => copyText(raw).then(() => { b.dataset.done = ""; b.title = tr("Copied"); setTimeout(() => { delete b.dataset.done; b.title = tr("Copy this text"); }, 1500); }, () => {}) }, icon("copy")), blocks(q));
}
// A quote made with Quote (composer.js quotePrefix: "> Hive, 10:31 AM:" then its lines) reads as a card: who in bold and when, the
// words held to three lines, and a drawing the quote names by fenceWords ("(ink)") as a chip, so a quoted tutor reply reads as its
// words with "ink" where it drew (study design pass 12-13 #13). A quote with no such first line stays a plain quote.
const QHEAD = /^([^,\n]{1,40}), ((?:[^\n]{0,24}\d{1,2}[:.h]\d{2}[^\n]{0,8})|summary):[ \t]*$/;
function quoteCard(q) {
  const m = q.length > 1 && QHEAD.exec(q[0].trim());
  if (!m || !q.slice(1).some(l => l.trim())) return null;
  const t = h("div", { class: "q-t", dir: "auto" }, blocks(q.slice(1)));
  inkChips(t);
  if (qRO) qRO.observe(t);
  // data-you, not data-own: morph (core/dom.js) reads data-own as "leave my children alone" and would keep an edited quote's old words
  // Show more opens a card the three lines cut (qRO marks it data-cut); data-keep holds what the click set through a re-render
  return h("blockquote", { class: "q-ag", "data-keep": "data-open data-cut", ...(/^(you|person)$/i.test(m[1]) || m[1] === tr("You") ? { "data-you": "" } : {}) },
    h("span", { class: "q-who" }, h("b", null, lit(says ? labelCodes(m[1]) : m[1])), lit(" · " + (m[2] === "summary" ? tr("summary") : m[2]))), t,
    h("button", { type: "button", class: "q-more", "aria-expanded": "false", "data-keep": "aria-expanded", onclick: (e, b) => {
      const bq = b.closest("blockquote"), open = !bq.hasAttribute("data-open"); bq.toggleAttribute("data-open", open); b.setAttribute("aria-expanded", String(open)); } },
      h("span", { class: "q-more-a" }, tr("Show more")), h("span", { class: "q-more-b" }, tr("Show less"))));
}
// a card whose words run past three lines says so with Show more (a long quote, or notes typed as "> Lecture, 10:30:" that read as a card)
const qRO = typeof ResizeObserver === "function" ? new ResizeObserver(es => { for (const { target: t } of es) {
  const bq = t.parentNode; if (bq && !bq.hasAttribute("data-open")) bq.toggleAttribute("data-cut", t.scrollHeight > t.clientHeight + 1); } }) : null;
// "(ink)" or (ink, "title"), as fenceWords names the tutor's marks, becomes a small pen chip
function inkChips(el) {
  const w = tr("ink"), re = new RegExp("\\(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:, \"[^\"\\n]*\")?\\)", "g");
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), hits = [];
  for (let n; (n = walk.nextNode());) { re.lastIndex = 0; if (re.test(n.data) && !n.parentNode.closest("code,pre,.katex")) hits.push(n); }   // "(ink)" in code stays code
  for (const n of hits) {
    const parts = []; let at = 0;
    n.data.replace(re, (x, i) => { parts.push(n.data.slice(at, i), h("span", { class: "q-ink" }, icon("pen"), w)); at = i + x.length; return x; });
    parts.push(n.data.slice(at));
    n.replaceWith(...parts.filter(x => x !== ""));
  }
}
const slugOf = s => s.toLowerCase().replace(/[`*_~]|\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
const here = (slug, ...kids) => h("a", { href: "#" + slug, onclick: (e, a) => { e.preventDefault(); const t = [...(a.closest(".md") || document).querySelectorAll("[data-anchor]")].find(x => x.dataset.anchor === slug); if (t) t.scrollIntoView({ block: "start", behavior: "smooth" }); } }, ...kids);
// A post's file, written as ~/files/<post id>/<name>, or without the ~/: a link that opens it in the preview panel (preview.js handles the click).
const FILE = /^(?:(?:~|\/home\/[\w.-]+)?\/)?files\/([0-9a-f]{12})\/([A-Za-z0-9_][A-Za-z0-9_.-]*)$/;
const fileRef = (id, name, ...kids) => h("a", { class: "ref", "data-kind": "file", "data-pv-key": id + "/" + name, href: `/files/${id}/${encodeURIComponent(name)}`, title: "Preview " + name }, lit(kids));

// A file in a project or the kb, written as projects/x/plan.md: opens in the preview panel, which keeps showing its newest revision.
const KBREF = new RegExp("^(?:~\\/|\\/home\\/[\\w.-]+\\/)?((?:projects|kb|modules|core|tools|investigations)\\/[\\w.-]+(?:\\/[\\w.-]+)*\\." + KBEXT + ")(" + MARKFR + ")$");
const markOf = s => ((/#(mark=[^\s]*)$/.exec(s) || [])[1] || null);
const kbRef = (path, ...kids) => h("a", { class: "ref", "data-kind": "kbfile", "data-pv-kb": path, "data-pv-mark": markOf(String(kids[0]?.textContent ?? kids[0] ?? "")), "data-pv-key": "kb:" + path, href: "#knowledge/" + encodeURIComponent(path), title: "Open " + path + " (live)" }, lit(kids));

const KBNAMED = new RegExp(KBREF.source.slice(1, -1) + "(?![\\w/-]|\\.\\w)", "g");
// A file named without its folder ("REPORT.md is updated"): the conversation's own earlier mention or attachment says which one.
// known: name -> { kb: path } or { id: post id }, set for the length of one markdown() call.
let ours = false;   // a note the Hive itself posts (starter, dash): its sentences are the app's own words, so they stay in the word list
let known = null, inLink = false, says = false, postAt = null, dated = false;   // says: a post's words, where an agent's code reads as its name in the app look (E10); a note or a file keeps what it wrote
const codeName = c => (says && !inLink && S.app && S.app.app && (/^@?a(?=[0-9a-f]*\d)[0-9a-f]{4}$/.test(c) || (/^@?[a-vx-z][0-9a-f]{4}$/.test(c) && isAgent(c.replace("@", "")))) ? agentLabel(c.replace("@", "")) : null);
const namedRef = (name, ...kids) => { const k = known && !inLink && known.get(name); return !k ? null : k.kb ? kbRef(k.kb, ...kids) : fileRef(k.id, name, ...kids); };

// A thread or post the text names by id ("the results thread (110819468566)"): the thread opens under its title,
// a post opens in its conversation at that message. An id the board doesn't hold stays plain text.
const HEXID = /^[0-9a-f]{12}$/;
/** Pages a post may name as #word, registered by the page itself (views/board.js: #plug): word -> (query) => its link's title, or "" while it isn't offered. A thread of that name wins. */
export const pageRefs = new Map();
// A page ref may carry a query, #plug?fw=hello&id=0123abcd: plain words only, so a sentence's full stop stays outside it.
const PAGEQ = /^\?[a-z]+=[\w-]+(?:&[a-z]+=[\w-]+)*/;
const thLink = (th, mark) => h("a", { class: "ref", "data-kind": "thread", href: threadHref(th), title: "Open the conversation " + th }, lit(mark + (HEXID.test(th) ? threadTitle(th) || th : th)));
function idRef(id, mark, written) {
  if (inLink) return null;
  if (S.threads && S.threads.has(id)) return thLink(id, mark);
  const p = S.byId && S.byId[id];
  if (!p) return null;
  return h("a", { class: "ref", "data-kind": "post", "data-post": id, href: threadHref(p.th || p.thread),
    title: `Open ${p.from === "person" ? "your" : p.from + "'s"} message in ${threadTitle(p.th || p.thread) || "its conversation"}, at that message`,
    onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); jump(id); } }, lit(written));
}

// [words](#comms/THREAD), [words](#thread/THREAD) or [words](#THREAD): the conversation, under the words the post gave it. An id that
// is a post's opens its conversation at that message. A conversation not loaded yet links too: opening it loads it.
// In a document with headings of its own, #NAME is a heading, even when a conversation has the same name.
function chatTo(to) {
  const c = chatAddress(to) || (!anchors && S.threads && S.threads.has(to.slice(1)) ? { th: to.slice(1), post: null } : null);
  if (!c || c.post || (S.threads && S.threads.has(c.th))) return c;
  const p = HEXID.test(c.th) && S.byId && S.byId[c.th];
  return p ? { th: p.th || p.thread, post: c.th } : c;
}
function chatLink(c, kids) {
  const was = inLink; inLink = true;
  try { return h("a", { class: "ref", "data-kind": "thread", href: postHref(c.th, c.post), title: "Open the conversation " + (threadTitle(c.th) || c.th) }, kids()); } finally { inLink = was; }
}

const link = (href, ...kids) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, lit(kids));

// While inline text runs, maths sits behind a placeholder (a private-use character and its index), so the emphasis and link
// rules can't reach into a formula. `\uE000` in a post itself turns the scan off, in mathScan.
const SLOT = /\uE000(\d+)\uE001/g;
const raw = (s, ms) => (ms ? s.replace(SLOT, (_, n) => ms[+n].src) : s);
function text(s, ms) {
  if (says && !inLink) s = labelCodes(s);
  if (!ms || !s.includes("\uE000")) return timed(s);
  const out = []; let at = 0;
  for (const m of s.matchAll(SLOT)) { out.push(timed(s.slice(at, m.index)), inlineMath(ms[+m[1]].tex, ms[+m[1]].src)); at = m.index + m[0].length; }
  out.push(timed(s.slice(at)));
  return out;
}
// In a post, a UTC time an agent wrote reads in the reader's zone, the written time on hover (core/localtime.js). Code spans keep it
// as written; a reader on UTC sees the text unchanged. A file opened to read (opts.dated) does the same for times that carry their
// date: one without a date has no post time to be nearest to, so it stays as written (thread meta-moving, moving.md § 12).
function timed(s) {
  if (!(says || dated) || !/\d:\d\d|\dZ|\d\s?[ap]\.?m|noon|midnight/i.test(s)) return s;
  const ref = postAt ?? Date.now();
  if (new Date(ref).getTimezoneOffset() === 0) return s;
  const parts = utcTimes(s, ref, true, !says);
  if (parts.every(p => typeof p === "string")) return s;
  return parts.map(p => typeof p === "string" ? p
    : h("time", { class: "md-utc", datetime: new Date(p.t).toISOString(), title: p.src.replace(/\s?Z$/, " UTC") + " as written" }, lit(localLabel(p.t, p.plain ? p.t : ref, p.t2))));
}

function ownLink(to, words, ms) {   // [The guide](projects/x/GUIDE.md) in a post: its words, opening the file in the preview
  const f = FILE.exec(to), k = !f && KBREF.exec(to), was = inLink; inLink = true;
  const kids = run(words, ms); inLink = was;
  if (f) return fileRef(f[1], f[2], ...[kids].flat());
  if (!k) return null;
  const a = kbRef(k[1], ...[kids].flat()), mark = markOf(to);
  if (mark) a.setAttribute("data-pv-mark", mark);
  return a;
}

function run(s, ms) {
  const out = []; let at = 0;
  for (const m of s.matchAll(rx)) {
    if (m.index < at) continue;
    let end = m.index + m[0].length, node, rest = null;
    if (m[1] != null) node = m[1];
    else if (m[3] != null) { let c = raw(m[3], ms).replace(/\n/g, " "); c = /^ .*[^ ].* $|^ [^ ] $/.test(c) ? c.slice(1, -1) : c; const said = codeName(c), f = !said && !inLink && FILE.exec(c), k = !said && !inLink && !f && KBREF.exec(c); node = said ? said : f ? fileRef(f[1], f[2], h("code", null, lit(c))) : k ? kbRef(k[1], h("code", null, lit(c))) : namedRef(c, h("code", null, lit(c))) || HEXID.test(c) && idRef(c, "", h("code", null, lit(c))) || h("code", null, lit(c)); }
    else if (m[5] != null && !m[4]) node = bare(raw(m[5], ms), base);
    else if (m[5] != null && /^#docs\/[\w.-]+$/.test(m[5])) node = h("a", { class: "ref", "data-kind": "doc", "data-pv-key": "doc:" + m[5].slice(6), href: m[5], title: "Open the document " + m[5].slice(6) }, icon("doc"), run(m[4], ms));   // the chat opens it in the side panel (ui/preview.js)
    else if (m[5] != null && m[5][0] === "#" && chatTo(m[5])) node = chatLink(chatTo(m[5]), () => run(m[4], ms));
    else if (m[5] != null && !anchors && !inLink && m[5][0] === "#" && pageRefs.has(m[5].slice(1)) && pageRefs.get(m[5].slice(1))("")) { inLink = true; try { node = h("a", { class: "ref", "data-kind": "page", href: m[5], title: pageRefs.get(m[5].slice(1))("") }, run(m[4], ms)); } finally { inLink = false; } }   // [Orders](#orders)
    else if (m[5] != null && anchors && m[5][0] === "#") node = here(m[5].slice(1), run(m[4], ms));
    else if (m[5] != null && base && !/^https?:\/\//.test(m[5])) { const to = raw(m[5], ms), p = under(base, to); node = p && m[0][0] === "!" && PIC.test(p) ? picture(p, m[4], () => attach(p, false, run(m[4], ms))) : p ? attach(p, /\/$/.test(to) || !/\.[A-Za-z0-9]{1,8}$/.test(p), run(m[4], ms)) : run(m[4], ms); }
    else if (m[5] != null && !/^(?:https?:\/\/|#)/.test(m[5])) node = ownLink(m[5], m[4], ms) || m[0];
    else if (m[5] != null && m[5][0] === "#") node = run(m[4], ms);   // an address this app doesn't have: the words alone, never the raw marks
    else if (m[5] != null) { const was = inLink; inLink = true; node = link(raw(m[5], ms), run(m[4], ms)); inLink = was; }
    else if (m[6] != null || m[7] != null) node = h("strong", null, run(m[6] ?? m[7], ms));
    else if (m[8] != null || m[9] != null) node = h("em", null, run(m[8] ?? m[9], ms));
    else if (m[10] != null) node = h("del", null, run(m[10], ms));
    else if (m[11] != null) node = footRef(m[11]) || m[0];
    else if (m[13] != null) node = fileRef(m[13], m[14], m[0]);
    else if (m[15] != null) node = inLink ? m[0] : kbRef(m[15], m[0]);
    else if (m[16] != null) node = namedRef(m[16], m[0]) || m[0];
    else if (m[12] != null) {
      const q = !inLink && pageRefs.has(m[12]) && !(S.threads && S.threads.has(m[12])) ? (PAGEQ.exec(s.slice(end)) || [""])[0] : "";   // #plug?fw=NAME: the page with what it should show
      if (q) end += q.length;
      node = (S.threads && S.threads.has(m[12]) ? thLink(m[12], "#") : !inLink && pageRefs.has(m[12]) && pageRefs.get(m[12])(q) ? h("a", { class: "ref", "data-kind": "page", href: "#" + m[12] + q, title: pageRefs.get(m[12])(q) }, lit(m[0] + q)) : HEXID.test(m[12]) && idRef(m[12], "#", m[0])) || m[0];
    }
    else if (m[17] != null) node = idRef(m[17], "", m[0]) || m[0];
    else {
      // A bare link: leave sentence punctuation and an unmatched ) outside it.
      let u = bareEnd(m[0]);
      while (u.endsWith(")") && u.match(/\)/g).length > (u.match(/\(/g) || []).length) u = u.slice(0, -1);
      end = m.index + u.length; if (FAREND.test(m[0])) rest = run(s.slice(end), ms);   // the sentence goes on in what the match took
      u = raw(u, ms); node = link(u, u);
    }
    if (m.index > at) out.push(text(s.slice(at, m.index), ms));
    out.push(node); at = end;
    if (rest) { out.push(...[rest].flat()); at = s.length; break; }
  }
  if (at < s.length) out.push(text(s.slice(at), ms));
  tie(out);
  return ours ? out : lit(out);
}
/** Where a bare link ends. Chinese and Japanese go on with no space after it, so their comma, full stop or bracket ends it too. */
const FAREND = /[\u3001\u3002\u300a-\u3011\uff08\uff09\uff0c\uff1b].*$/;
const bareEnd = s => s.replace(FAREND, "").replace(/[.,;:!?'"*_`\]\u060c\u061b\u061f\uff01\uff1a\uff1f]+$/, "");
/** A comma or full stop after a long link or path stays with its last piece. The path breaks at its slashes; if it could break anywhere, the mark alone would open the next line. A file's chip leaves room for it. */
function tie(out) {
  for (let i = 0; i + 1 < out.length; i++) {
    const e = out[i], t = out[i + 1], m = e?.nodeType === 1 && typeof t === "string" && /^[,.;:!?]+/.exec(t);
    if (!m || !/^\S{12}$/.test(e.textContent.slice(-12))) continue;
    const chip = e.classList.contains("md-att"), n = (e.querySelector("code") || e).firstChild;
    if (!chip && (n.nodeType !== 3 || n.data !== e.textContent)) continue;
    if (!chip) n.replaceWith(...n.data.match(/[^\s\/]{1,16}[\s\/]*|[\s\/]+/g).flatMap(p => [h("wbr"), p]).slice(1));
    out[i] = h("span", { class: "md-tie" }, e, m[0]); out[i + 1] = t.slice(m[0].length);
  }
}

function inline(s) {
  if (!s.includes("$") && !s.includes("\\(")) return run(s, null);  // what almost every line takes
  const spans = mathScan(s);
  if (!spans.length) return run(s, null);
  const ms = []; let t = "", at = 0;
  for (const m of spans) { t += s.slice(at, m.from) + "\uE000" + ms.length + "\uE001"; ms.push({ tex: m.tex, src: s.slice(m.from, m.to) }); at = m.to; }
  return run(t + s.slice(at), ms);
}

// ---- footnotes: only a post that holds `[^` looks for them ----
let notes = null;
function footRef(id) {
  const n = notes && notes.get(id);
  if (!n) return null;
  // A note that is only a link is a source: the number opens it, as the chat apps' citations do, and names it on hover.
  if (n.src) return h("sup", null, h("a", { class: "rc-fn rc-cite", href: n.src.url, target: "_blank", rel: "noopener noreferrer", title: n.src.host + ": " + n.src.title, "aria-label": `Source ${n.at}: ${n.src.title}, ${n.src.host}` }, String(n.at)));
  return h("sup", null, h("button", { type: "button", class: "rc-fn", "aria-label": "Footnote " + n.at, onclick: (e, b) => {
    b.closest(".md, .pv-pg")?.querySelector(`[data-fn="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } }, String(n.at)));
}
// `[Title](https://…)` or a bare https link, alone in the note (a short tail such as a date is kept as the card's second line).
const SRC = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)[ \t]*(?:[.,;:\u2014-][ \t]*)?(.{0,80})$|^<?(https?:\/\/[^\s<>]+?)>?[.,;]?$/;
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
function sourceOf(body) {
  if (body.length !== 1) return null;
  const m = body[0].trim().match(SRC); if (!m) return null;
  const url = m[2] || m[4], host = hostOf(url);
  let bare = host; try { const u = new URL(url); bare = (host + decodeURIComponent(u.pathname)).replace(/\/$/, ""); } catch {}
  return host ? { url, host, title: (m[1] || bare).trim(), more: (m[3] || "").trim() } : null;
}
function sourceCard(n) {
  const s = n.src;
  return h("a", { class: "rc-src", href: s.url, target: "_blank", rel: "noopener noreferrer", title: s.url },
    h("span", { class: "rc-src-t", dir: "auto" }, lit(s.title)), h("span", { class: "rc-src-d" }, lit(s.host + (s.more ? " \u00b7 " + s.more : ""))));
}
const FOOT = /^\[\^([^\]\s]+)\]:[ \t]+(.*)$/;
/** Take the definitions out of the lines, outside fences. Returns the lines left. */
function takeNotes(ls) {
  const out = []; let open = null;
  for (let i = 0; i < ls.length; i++) {
    const f = ls[i].match(FENCE);
    if (open) { if (f && f[1][0] === open[0] && f[1].length >= open.length && !f[2].trim()) open = null; }
    else if (f) open = f[1];
    const m = !open && !f ? ls[i].match(FOOT) : null;
    if (!m) { out.push(ls[i]); continue; }
    const body = [m[2]];
    while (ls[i + 1] != null && /^ {2,}\S/.test(ls[i + 1])) body.push(ls[++i].trim());
    notes.set(m[1], { at: notes.size + 1, body, src: sourceOf(body) });
  }
  return out;
}
/** A text without its footnotes, and each footnote as it has to be written: message.js draws a message in two parts and gives each part the ones it uses. */
export function cutNotes(said) {
  const was = notes; notes = new Map();
  try { const t = takeNotes(said.split("\n")).join("\n"); return { t, notes: [...notes].map(([id, n]) => ({ id, src: `[^${id}]: ` + n.body.join("\n  ") })) }; }
  finally { notes = was; }
}

// A reply that ends with a "Sources:" line (or a "Sources" line over a list) of links only, with no footnotes, gets the same Sources list.
const SRCHEAD = /^ {0,3}(?:#{1,6}[ \t]+)?(?:\*\*|__)?(?:Sources?|References?)(?:\*\*|__)?[ \t]*(?::[ \t]*)?(?:(?:\*\*|__)[ \t]*)?(.*)$/i;
function takeSourcesLine(ls) {
  let e = ls.length; while (e && !ls[e - 1].trim()) e--;
  for (let k = e - 1; k >= 0 && k >= e - 12; k--) {
    const m = ls[k].match(SRCHEAD); if (!m) continue;
    if (k && ls[k - 1].trim() && !m[1]) return ls;  // a "Sources" line inside a paragraph isn't the end list
    const parts = m[1] ? m[1].split(/[ \t]*(?:,|;|\u00b7|\|)[ \t]*/) : [];
    for (const l of ls.slice(k + 1, e)) parts.push(l.replace(/^ *(?:[-*+]|\d{1,9}[.)])[ \t]+/, ""));
    const items = parts.map(x => x.trim()).filter(Boolean), srcs = items.map(x => sourceOf([x]));
    if (!srcs.length || !srcs.every(Boolean)) return ls;
    notes ||= new Map(); srcs.forEach((src, i) => notes.set("src" + (i + 1), { at: i + 1, body: [items[i]], src }));
    return ls.slice(0, k);
  }
  return ls;
}

const FENCE = /^ *(`{3,}(?=[^`]*$)|~{3,})(.*)$/, TASK = /^\[( |x|X)\][ \t]+/, HEAD = /^ {0,3}(#{1,6})[ \t]+(?![ \t])(.*?)(?:(?<![ \t])[ \t]+#+)?(?:(?<![ \t])[ \t]+)?$/, HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/, QUOTE = /^ {0,3}> ?/,
  ITEM = /^( *)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/, TSEP = /^(?: *\|)?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*(?:\|[ \t]*)?$/;
const indent = l => l.match(/^ */)[0].length;

// Where a table's line is cut into cells: a and z are the ends of what stands between two |. One after a \ doesn't cut, nor one inside code or a formula.
// A ` that is never closed is only a letter, so it can't take the cells after it along.
function cellsAt(l) {
  const out = [], end = l.trimEnd().length; let a = l.search(/\S/), tick = false; if (a < 0) return out;
  if (l[a] === "|") a++;
  const o = a, ms = l.includes("$") || l.includes("\\(") ? mathScan(l.slice(o, end)) : null, inMath = i => ms && ms.some(m => i - o > m.from && i - o < m.to);
  for (let i = a, esc = false; i < end; i++) {   // esc: the \ before this letter is not itself written \\
    const k = l[i];
    if (k === "\\") { if (l[i + 1] === "|") { i++; esc = false; } else esc = !esc; continue; }
    if (k === "`") tick = !tick && !esc && l.indexOf("`", i + 1) > 0;
    else if (k === "|" && !tick && !inMath(i)) { out.push({ a, z: i }); a = i + 1; }
    esc = false;
  }
  if (l.slice(a, end).trim()) out.push({ a, z: end });
  return out;
}
const cells = l => cellsAt(l).map(c => l.slice(c.a, c.z).trim().replace(/`[^`]+`/g, code => code.replaceAll("\\|", "|")));   // in code the \ of a \| is only there for the table
const isTable = (l, n) => l.includes("|") && n != null && n.includes("-") && n.includes("|") && TSEP.test(n);
/** A line that is only \vspace{2cm} is that much empty space, as in LaTeX: its height in pixels, a page's at most. null for any other line. */
const UNIT = { mm: 3.78, cm: 37.8, in: 96, pt: 1.33, px: 1, em: 16, ex: 8 };
const spaceOf = l => {
  const s = l.trim(), a = s.startsWith("\\vspace{") ? 8 : s.startsWith("\\vspace*{") ? 9 : 0; if (!a || !s.endsWith("}")) return null;
  const v = s.slice(a, -1).trim(), n = Number(v.slice(0, -2).trim() || NaN), u = UNIT[v.slice(-2)]; return u && Number.isFinite(n) ? Math.min(Math.max(n * u, 0), 1100) : null;
};
const startsBlock = (ls, i) => { const l = ls[i]; return FENCE.test(l) || spaceOf(l) != null || HEAD.test(l) || HR.test(l) || QUOTE.test(l) || ITEM.test(l) || isTable(l, ls[i + 1]) || (opensDisplay(l) && displayMath(ls, i)); };
/** The line and word rules above, for the document page's live text (ui/livemd.js): it dresses the Markdown where it is typed and has to read it
 *  as this file does. Read only: nothing here is changed from there. */
export const mdRules = { FENCE, TASK, HEAD, HR, QUOTE, ITEM, FOOT, INLINE, spaceOf, indent, isTable, startsBlock, cellsAt };

function blocks(ls) {
  const out = []; let i = 0;
  while (i < ls.length) {
    const l = ls[i]; let m;
    if (!l.trim()) { i++; continue; }
    if ((m = l.match(FENCE))) { // an unclosed fence runs to the end
      const pad = indent(l), end = new RegExp("^ *" + m[1][0] + "{" + m[1].length + ",}[ \\t]*$"), code = [];
      for (i++; i < ls.length && !end.test(ls[i]); i++) code.push(ls[i].slice(Math.min(pad, indent(ls[i]))));
      i++; out.push(fenceBlock(m[2], code.join("\n"))); continue;
    }
    if (opensDisplay(l) && (m = displayMath(ls, i))) { out.push(equation(m.tex)); i = m.end; continue; }
    if (isTable(l, ls[i + 1])) {
      const head = cells(l), rows = [];
      for (i += 2; i < ls.length && ls[i].trim() && ls[i].includes("|"); i++) rows.push(cells(ls[i]));
      // Words and prices stay whole ("$89.9/9" was one price cut in two, 122421268222); only a cell with a word too long for a column (a path, a hash) may break it
      const cell = (tag, src) => { const c = h(tag, null, inline(src)); if (/\S{25}/.test(c.textContent)) c.dataset.long = ""; else if (FAR.test(src) && c.textContent.length < 8) c.dataset.short = ""; return c; };
      out.push(h("div", { class: "md-tw" }, h("table", null,
        h("thead", null, h("tr", null, head.map(c => cell("th", c)))),
        h("tbody", null, rows.map(r => h("tr", null, head.map((_, k) => cell("td", r[k] || ""))))))));
      continue;
    }
    if ((m = l.match(HEAD))) { const hd = h("h" + Math.min(m[1].length + 1, 6), { class: "md-h" + m[1].length }, inline(m[2])); if (slugs) { const b = slugOf(m[2]), n = slugs.get(b) || 0; slugs.set(b, n + 1); hd.dataset.anchor = n ? b + "-" + n : b; } out.push(hd); i++; continue; }   // one level down: the page or file around it owns the h1 (WCAG 1.3.1); md-hN keeps the look of the level written
    if (HR.test(l)) { out.push(h("hr")); i++; continue; }
    if ((m = spaceOf(l)) != null) { out.push(h("div", { class: "md-space", style: `height:${m}px` })); i++; continue; }
    if (QUOTE.test(l)) { const q = []; for (; i < ls.length && QUOTE.test(ls[i]); i++) q.push(ls[i].replace(QUOTE, "")); out.push(base ? quoteCopy(q) : quoteCard(q) || h("blockquote", null, blocks(q))); continue; }
    if ((m = l.match(ITEM))) {
      const ord = /\d/.test(m[2]), pad = m[1].length, items = [];
      while (i < ls.length) {
        const k = ls[i].match(ITEM);
        if (!k || /\d/.test(k[2]) !== ord || k[1].length > pad + 1 || HR.test(ls[i])) break;
        const width = k[1].length + k[2].length + k[3].length, task = k[4].match(TASK), body = [task ? k[4].slice(task[0].length) : k[4]];
        for (i++; i < ls.length; i++) {
          const x = ls[i];
          if (x.trim()) { if (indent(x) <= k[1].length) break; body.push(x.slice(Math.min(width, indent(x)))); continue; }
          let j = i; while (j < ls.length && !ls[j].trim()) j++; // blank lines stay in the item only if indented text follows
          if (j >= ls.length || indent(ls[j]) <= k[1].length) break;
          body.push("");
        }
        const done = task && task[1] !== " ";
        items.push(task ? h("li", { class: "rc-task", "data-done": done ? "" : null }, h("span", { class: "rc-tk", role: "img", "aria-label": done ? "done" : "to do" }, done ? "✓" : "○"), h("div", null, blocks(body))) : h("li", null, blocks(body)));
        let j = i; while (j < ls.length && !ls[j].trim()) j++; i = j;
      }
      const start = ord ? parseInt(m[2], 10) : 1;
      out.push(h(ord ? "ol" : "ul", start !== 1 ? { start } : null, items));
      continue;
    }
    const para = [l];
    for (i++; i < ls.length && ls[i].trim() && !startsBlock(ls, i); i++) para.push(ls[i]);
    out.push(h("p", null, inline(para.join("\n"))));
  }
  return out;
}

/** markdown(text, files): a div.md of DOM nodes. files: what a bare file name in it links to (filesNamed). opts.dated: a file shown
 * to read, whose dated UTC times read in the reader's zone (an export renders without it, so it keeps what the file says).
 * opts.ours: a post the Hive wrote itself. opts.say: what the whole text is in, when this is one part of it (mdStream). Each block at the
 * top takes its own direction (turn), and what sits inside it follows: a list keeps its marks, a table its columns, on the side its words start. */
export function markdown(text, files, post, opts) {
  ours = !!(opts && opts.ours); known = files || null; says = !!post; postAt = typeof post === "number" ? post : null;   // post: true, or the post's time in ms
  anchors = !!(opts && opts.anchors); dated = !!(opts && opts.dated); base = opts && opts.base ? String(opts.base).replace(/^\/+|\/+$/g, "") : null;
  rx = base ? INLINE_R : anchors ? INLINE_A : INLINE; slugs = anchors ? new Map() : null;
  const t = String(text ?? "").replace(/\r\n?/g, "\n");
  let ls = t.split("\n");
  notes = t.includes("[^") ? new Map() : null;
  if (notes) ls = takeNotes(ls);
  if (!notes || !notes.size) { if (notes && !notes.size) notes = null; if (/sources?|references?/i.test(t)) ls = takeSourcesLine(ls); }
  const say = (opts && opts.say) || sayOf(t), body = blocks(ls);
  for (const b of body.flat(9)) if (b && b.nodeType === 1 && !/\brc-(block|eq)\b/.test(b.className)) turn(b, say);
  const got = notes && notes.size ? [...notes] : null;
  const allSrc = got && got.every(([, n]) => n.src);
  const end = got ? h("div", { class: "rc-fns" + (allSrc ? " rc-srcs" : "") }, allSrc ? h("div", { class: "rc-srcs-h" }, "Sources") : null,
    h("ol", null, got.map(([id, n]) => { const li = h("li", { "data-fn": id }, n.src ? sourceCard(n) : blocks(n.body)); if (!n.src) turn(li, say); return li; }))) : null;
  notes = known = slugs = postAt = base = null; says = anchors = dated = ours = false; rx = INLINE;
  return h("div", { class: "md", "data-rich": "" }, body, end);
}

/** A reply still being written (rethink slice 1, thread 11281131e5a7): draw text into md, a div.md, changing only what changed since the
 *  last call. The text is cut into parts at blank lines outside a fence or a $$ formula where no list item, quote or indented line
 *  carries on (mdParts); a part whose text is the same as last time is not parsed or touched, and the rest is drawn again and morphed
 *  over what is there, so a finished paragraph is never replaced and a selection in it survives. Footnotes refer across parts: a text
 *  with any is drawn whole, still morphed in place. md._st keeps the parts and their nodes. */
export function mdStream(md, text) {
  const t = String(text ?? "").replace(/\r\n?/g, "\n"), st = md._st ||= { parts: [] };
  const srcs = t.includes("[^") ? [t] : mdParts(t), old = st.parts;
  let i = 0; while (i < srcs.length && i < old.length && old[i].src === srcs[i] && i < srcs.length - 1) i++;
  const was = old.slice(i).flatMap(x => x.nodes), say = sayOf(t), fresh = srcs.slice(i).map(src => ({ src, nodes: [...markdown(src, null, false, { say }).childNodes] })), flat = fresh.flatMap(x => x.nodes);
  const at = was.length ? was[was.length - 1].nextSibling : null, put = [];
  for (let j = 0; j < flat.length; j++) put.push(j < was.length ? morph(was[j], flat[j]) : md.insertBefore(flat[j], at));
  for (let j = flat.length; j < was.length; j++) was[j].remove();
  let k = 0; for (const x of fresh) { x.nodes = put.slice(k, k + x.nodes.length); k += x.nodes.length; }
  st.parts = old.slice(0, i).concat(fresh);
  return md;
}
/** What a text is in: rtl, it is mostly Arabic or Hebrew; lang, Japanese, Korean or Chinese, which share letters that each draws its own
 *  way, so the browser has to be told which fonts to take. null for a text with none of them, which is nearly every one. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, FAR = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const rtlShare = t => { const ls = t.match(/\p{L}/gu) || []; let n = 0; for (const c of ls) if (RTL.test(c)) n++; return ls.length ? n / ls.length : 0; };
const noUrls = t => t.replace(/https?:\/\/\S+/g, " ");
function sayOf(t) {
  if (!RTL.test(t) && !FAR.test(t)) return null;
  return { rtl: RTL.test(t) && rtlShare(noUrls(t).replace(/```[^`]*```|`[^`\n]*`/g, " ")) >= .4, lang: /[\u3040-\u30ff]/.test(t) ? "ja" : /[\uac00-\ud7af]/.test(t) ? "ko" : FAR.test(t) ? "zh" : null };
}
/** A block's direction. Its first letter alone is wrong for "USB-C" opening an Arabic sentence (its full stop went to the far end), so where
 *  that letter goes against the rest of the text, the letters are counted; code, links and drawings don't count. */
function turn(b, say) {
  b.setAttribute("dir", "auto"); if (!say) return;
  if (say.lang && FAR.test(b.textContent)) b.setAttribute("lang", say.lang);
  if (!RTL.test(b.textContent)) return;
  const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let t = "";
  for (let n; (n = tw.nextNode());) if (!n.parentElement.closest("code,pre,.rc-block,.katex,button")) t += n.nodeValue + " ";
  t = noUrls(t); const c = t.match(/\p{L}/u); if (!c) return;
  const first = RTL.test(c[0]); b.setAttribute("dir", (first === say.rtl ? first : rtlShare(t) >= (say.rtl ? .3 : .5)) ? "rtl" : "ltr");
}
const DOLLARS = /^ {0,3}\$\$[ \t]*$/;
export function mdParts(t) {
  const ls = t.split("\n"), out = []; let from = 0, fence = null, math = false;
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i], m = math ? null : l.match(FENCE);
    if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null; continue; }
    if (m) { fence = m[1]; continue; }
    if (DOLLARS.test(l)) { math = !math; continue; }
    if (math || l.trim() || i === from) continue;
    const nx = ls[i + 1];
    if (nx == null || !nx.trim() || /^[ \t]/.test(nx) || ITEM.test(nx) || QUOTE.test(nx)) continue;
    out.push(ls.slice(from, i).join("\n")); from = i + 1;
  }
  out.push(ls.slice(from).join("\n"));
  return out;
}

/** The files a list of posts names by full path or attaches, by bare name; a later mention wins. */
export function filesNamed(posts) {
  const out = new Map();
  for (const p of posts) {
    for (const m of String(p.text || "").matchAll(KBNAMED)) out.set(m[1].split("/").pop(), { kb: m[1] });
    for (const f of p.files || []) out.set(f.name, { id: p.id });
  }
  return out;
}

/** The files and web links a text names, in the order it names them: { kb }, { id, name } (a post's file by path) or { url, title }.
 *  A fenced block is an example, not a link, and so is a URL in `code`; a path in `code` is one (the chat links it too). */
export function linksNamed(text) {
  let fence = null;
  const body = String(text || "").split("\n").filter(l => {
    const m = l.match(FENCE);
    if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null; return false; }
    if (m) { fence = m[1]; return false; }
    return true;
  }).join("\n");
  const out = [], code = [...body.matchAll(/(`+)(?!`).+?(?<!`)\1(?!`)/g)].map(m => [m.index, m.index + m[0].length]);
  const inCode = i => code.some(([a, b]) => i >= a && i < b);
  for (const m of body.matchAll(KBNAMED)) if (!(m.index && /[\w/.-]/.test(body[m.index - 1]))) out.push({ at: m.index, kb: m[1] });
  for (const m of body.matchAll(/(?<![\w/.-])(?:~|\/home\/[\w.-]+)?\/files\/([0-9a-f]{12})\/([A-Za-z0-9_][A-Za-z0-9_.-]*[A-Za-z0-9_])/g)) out.push({ at: m.index, id: m[1], name: m[2] });
  const web = (at, url, title) => {
    if (inCode(at)) return;
    let host = ""; try { host = new URL(url).hostname; } catch (e) { return; }
    if (!host.includes(".") || /^(127\.|0\.0\.0\.0$)/.test(host)) return;   // a test server, or a placeholder
    out.push({ at, url, title, host: host.replace(/^www\./, "") });
  };
  const rest = body.replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g, (s, title, url, at) => { web(at, url, title.replace(/`|\*\*/g, "")); return " ".repeat(s.length); }).replace(/[\u3001\u3002\u300a-\u3011\uff08\uff09\uff0c\uff1b\u060c\u061b\u061f\uff01\uff1a\uff1f]/g, " ");   // a link ends at their comma or bracket too (bareEnd)
  for (const m of rest.matchAll(/https?:\/\/[^\s<>]+/g)) {
    const bare = s => s.replace(/[.,;:!?'"*_`\]]+$/, "");
    let u = bare(m[0]); while (u.endsWith(")") && u.split(")").length > u.split("(").length) u = bare(u.slice(0, -1));
    web(m.index, u);
  }
  return out.sort((a, b) => a.at - b.at);
}

// Which fence a text ends inside, if any.
function openFence(s) {
  let at = 0, open = null, openAt = -1;
  for (const l of s.split("\n")) {
    const m = l.match(FENCE);
    if (open) { if (m && m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim()) open = null; }
    else if (m) { open = m[1]; openAt = at; }
    at += l.length + 1;
  }
  return open ? { open, openAt } : null;
}

/** The collapsed view of a long post: cut on a line end if one is near, and close any bold or code the cut left open. */
export function mdCut(s, n) {
  let c = s.slice(0, n); const nl = c.lastIndexOf("\n");
  if (nl > n / 2) c = c.slice(0, nl); else { const sp = c.lastIndexOf(" "); if (sp > n / 2) c = c.slice(0, sp); }
  const f = openFence(c);
  if (f) {  // never cut a fence in half: stop before it, or if it comes early, take all of it (a long one folds itself)
    if (f.openAt > n / 4) c = s.slice(0, f.openAt);
    else {
      const close = new RegExp("^ *" + f.open[0] + "{" + f.open.length + ",}[ \\t]*$", "m"), m = close.exec(s.slice(c.length + 1));
      if (!m) return s;
      const to = c.length + 1 + m.index + m[0].length;
      return to >= s.length - 1 ? s : s.slice(0, to) + "\n…";
    }
  }
  c = c.trimEnd().replace(/[.,;:]+$/, "");
  const last = c.slice(c.lastIndexOf("\n") + 1);
  if (!FENCE.test(last)) { const odd = x => (last.split(x).length - 1) % 2 === 1; if (odd("`")) c += "`"; if (odd("**")) c += "**"; }
  return c + "…";
}
