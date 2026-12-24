// The writer (views/docs.js, #docs/w/<path>): the person's Markdown and LaTeX documents, edited in the dashboard with every version kept
// (the person, k3424: "a place to write LaTeX and Markdown documents, with versions and collaboration with the Hive"; k3426: Markdown and
// LaTeX together in one .md, drawn as it is typed, with autocomplete). The file on disk is the document: the server (library/writing.py
// through dash.py /api/write) keeps a version on every save, refuses a save that didn't start from the text on disk (409, with that text),
// and builds the PDF. An agent asked from here edits the same file in place; the poll picks its change up, or shows the clash when the
// person has typed meanwhile. One live element, kept across the app's redraws: docs.js returns a bare stand-in (data-own) carrying _real.
// A Markdown document is one page: what is typed turns into the finished text where it is typed (livemd.js; the person, 12232130faa3), and
// "Show the Markdown text" in the ⋯ menu gives the plain text field. A .tex has the text and its PDF side by side.
import { h, mount } from "../core/dom.js";
import { jget, post } from "../core/store.js";
import { ago, plural } from "../core/format.js";
import { href, threadHref, go } from "../core/router.js";
import { boxOrigin, boxTakes } from "./rootbox.js";
import { aimReply, DOC_FROM, ITEM } from "./composer.js";
import { button, seg, scrim, icon } from "./kit.js";
import { threadTitle } from "../core/model.js";

const isMac = /Mac|iP(hone|ad)/.test(navigator.platform || navigator.userAgent);
const MOD = isMac ? "⌘" : "Ctrl+";
const SAVE_MS = 1500, POLL_MS = 5000;
const enc = encodeURIComponent, MD = /\.(md|markdown)$/i;
const NARROW = 700;   // under this the page shows one side at a time (the text, or what it makes)
const VIEW = "dash.write.view";   // how the person last had a .tex on a wide screen: write, both or read
const LEFT = "dash.write.left:";   // and a path: words left there unsaved
const PLAIN = "dash.write.plain";   // "1": they last had Markdown documents open as plain text
const plainKept = () => { try { return localStorage.getItem(PLAIN) === "1"; } catch (e) { return false; } };
const viewKept = () => { try { const v = localStorage.getItem(VIEW); return ["write", "both", "read"].includes(v) ? v : "both"; } catch (e) { return "both"; } };

let W = null;

/** The live writer for path, or its stand-in when it is already on the page. */
export function writer(path, ctx) {
  const fresh = !W || W.path !== path;
  if (fresh) { writerLeave(); W = make(path); }
  W.ctx = ctx;
  if (fresh) paint(W);   // the name and the way back at once, before the file is in
  if (!W.el.isConnected) return W.el;
  const c = W.el.cloneNode(false); c._real = W.el; return c;
}
/** Off the writer: timers stop and unsaved text is saved. */
export function writerLeave() {
  if (!W) return;
  const w = W, text = w.ta.value; W = null; w.again = false;
  clearInterval(w.pollT); clearTimeout(w.saveT); w.sizeO.disconnect();
  removeEventListener("beforeunload", w.unload); document.removeEventListener("keydown", w.esc);
  // A save on its way gives this one its base: sent at once, it would be refused. What can't be saved comes back when the document is opened here again.
  const send = () => {
    if (!w.d || text === w.saved) return;
    if (w.conflict) keep(w, text); else post("/api/write", { do: "save", path: w.path, text: outText(w, text), base: w.base }).catch(() => keep(w, text));
  };
  if (w.saving) w.saving.then(send); else send();
  if (w.live) w.live.leave();
}

function make(path) {
  const ta = h("textarea", { class: "wr-ta", spellcheck: "true", "aria-label": "Document text", "aria-autocomplete": "list", "aria-controls": "wr-ac", "aria-expanded": "false" });
  const ac = h("ul", { class: "wr-ac", id: "wr-ac", role: "listbox", "aria-label": "Suggestions", hidden: "" });
  const head = h("div", { class: "wr-head" }), bar = h("div", { class: "wr-bar" }), vbar = h("div", { class: "wr-vbar" }), pane = h("div", { class: "wr-pane" });
  const edit = h("div", { class: "wr-edit" }, ta, ac), view = h("div", { class: "wr-view" }, vbar, pane);
  const body = h("div", { class: "wr-body" }, edit, view);
  const el = h("div", { class: "wr", "data-own": "", "data-sig": path, "data-key": "wr:" + path }, head, bar, body);
  const w = { path, el, ta, txt: ta, ac, head, bar, vbar, paneEl: pane, edit, body, live: null, d: null, base: "", saved: "", saving: false, again: false, err: null, note: null,
    conflict: null, buildRes: null, building: false, pane: null, cmp: null, tab: "write", view: viewKept(), narrow: innerWidth < NARROW, menu: null, gen: 0, acOpen: null, ask: "", asked: false, sending: false, keepName: null };
  w.unload = e => { if (W === w && dirty(w)) { keep(w, w.ta.value); e.preventDefault(); e.returnValue = ""; } };
  addEventListener("beforeunload", w.unload);
  ta.addEventListener("input", () => typed(w));
  ta.addEventListener("keydown", e => keys(w, e));
  ta.addEventListener("blur", () => acClose(w));
  ta.addEventListener("click", () => acClose(w));
  ta.addEventListener("scroll", () => acClose(w));
  w.sizeO = new ResizeObserver(() => { const n = el.clientWidth < NARROW; if (el.clientWidth && n !== w.narrow) { w.narrow = n; w.menu = null; paint(w); } });
  w.sizeO.observe(el);
  // on the document: opening the menu redraws its button, and with the focus gone from the page's own box a listener there never heard the key
  w.esc = e => { if (e.key === "Escape" && W === w && el.isConnected && w.menu && !e.defaultPrevented) { e.preventDefault(); shut(w); } };
  document.addEventListener("keydown", w.esc);
  w.pollT = setInterval(() => { if (W === w && el.isConnected && document.visibilityState === "visible") refresh(w); }, POLL_MS);
  load(w);
  return w;
}

/** After an edit made here: save soon, suggest, redraw the controls. */
function typed(w) { if (w.inserting || W !== w) return; w.note = null; w.asked = false; later(w); acCheck(w); paint(w); }

// A file whose lines all end the Windows way is written in without the \r, and saved with it again.
const inText = (w, t) => (w.crlf = /\r\n/.test(t) && !/(^|[^\r])\n/.test(t)) ? t.replace(/\r\n/g, "\n") : t;
const outText = (w, t) => w.crlf ? t.replace(/\n/g, "\r\n") : t;
/** The live text of a Markdown document, or null when its files can't be read: the plain text field then stays, and a line says so. */
async function liveText(w, text) {
  try {
    const { liveMd } = await import("./livemd.js");
    if (W !== w) return null;
    const live = liveMd({ text, label: "Document text", onInput: () => typed(w), onKey: e => keys(w, e) }), ta = live.ta;
    for (const [k, v] of [["aria-autocomplete", "list"], ["aria-controls", "wr-ac"], ["aria-expanded", "false"]]) ta.setAttribute(k, v);
    ta.addEventListener("blur", () => acClose(w)); ta.addEventListener("click", () => acClose(w)); live.view.scrollDOM.addEventListener("scroll", () => acClose(w), { passive: true });
    return live;
  } catch (e) { w.note = "Couldn't load the page that shows the finished text, so this is the Markdown text. Reload the page to try again."; return null; }
}
/** Which of the two the person writes in: the finished text or the Markdown text. The words, the caret and what is unsaved go along. */
async function writeIn(w, plain) {
  const old = w.ta, text = old.value, at = [old.selectionStart, old.selectionEnd], had = w.el.contains(document.activeElement);
  if (!plain && !w.live) { w.live = await liveText(w, text); if (W !== w) return; }
  const next = !plain && w.live ? w.live.ta : w.txt; if (next === old) return paint(w);
  if (next === w.txt) next.value = old.value; else w.live.swap(old.value);
  acClose(w); w.ta = next; old.hidden = true; next.hidden = false;
  if (w.live && !w.live.el.isConnected) w.edit.prepend(w.live.el);
  paint(w); next.setSelectionRange(...at);
  if (had) { next.focus({ preventScroll: true }); seeCaret(w); }
}

async function load(w) {
  try {
    const got = jget("/api/write/open?path=" + enc(w.path)), code = MD.test(w.path) && !plainKept() ? import("./livemd.js").catch(() => null) : null;   // both at once: the text shows when the slower one is in
    const d = await got; await code;
    if (W !== w) return;
    d.text = inText(w, d.text);
    if (d.kind === "md" && !plainKept() && !w.live) {
      w.live = await liveText(w, d.text); if (W !== w) return;
      if (w.live) { const had = document.activeElement === w.txt; w.edit.prepend(w.live.el); w.ta = w.live.ta; w.txt.hidden = true; if (had) w.ta.focus(); }
    }
    if (w.ta === w.txt) w.ta.value = d.text;
    w.d = d; w.saved = w.ta.value; w.base = d.base; w.loadErr = null;
    const k = kept(w);
    if (k && k.text !== w.saved) { put(w, k.text); if (k.base === d.base) later(w); else w.conflict = { disk: w.saved, base: d.base }; }
  } catch (e) { w.loadErr = e.status === 404 ? "There's no such document, or it was moved." : "Couldn't open it: " + e.message; }
  paint(w);
}

/** Words that were left behind unsaved, on this device: put aside, and taken back once. */
function keep(w, text) { try { localStorage.setItem(LEFT + w.path, JSON.stringify({ text, base: w.base })); } catch (e) {} }
function kept(w) { try { const k = JSON.parse(localStorage.getItem(LEFT + w.path)); localStorage.removeItem(LEFT + w.path); return k; } catch (e) { return null; } }
const dirty = w => !!w.d && w.ta.value !== w.saved;
function later(w) { clearTimeout(w.saveT); w.saveT = setTimeout(() => save(w), SAVE_MS); }

/** Save the text now; resolves when it is on disk (or refused). */
async function save(w) {
  clearTimeout(w.saveT);
  if (!w.d || w.conflict) return;
  if (w.saving) { w.again = true; return w.saving; }
  if (!dirty(w)) return;
  const text = w.ta.value;
  w.gen++;
  const run = (async () => {
    try {
      const fresh = w.fresh; w.fresh = false;
      const r = await post("/api/write", { do: "save", path: w.path, text: outText(w, text), base: w.base, ...(fresh ? { fresh: true } : {}) });
      w.base = r.base; w.saved = text; w.err = null; kept(w);
      if (r.versions) w.d.versions = r.versions;
    } catch (e) {
      if (e.status === 409 && e.body && typeof e.body.disk === "string") w.conflict = { disk: inText(w, e.body.disk), base: e.body.base };
      else w.err = "Couldn't save: " + e.message;
    }
  })();
  w.saving = run; paint(w);
  await run;
  w.saving = false; w.gen++;
  if (W === w) paint(w);
  if (w.again) { w.again = false; if (dirty(w)) return save(w); }
}

/** The poll: the file as it is on disk. A change made outside (an agent, another tab) comes in when nothing is typed here; else the clash shows. */
async function refresh(w) {
  if (!w.d || w.saving || w.building) return;
  const g = w.gen;
  let d; try { d = await jget("/api/write/open?path=" + enc(w.path)); } catch (e) { return; }
  if (W !== w || g !== w.gen || w.saving) return;
  w.d.versions = d.versions; w.d.built = d.built;
  if (d.base !== w.base && !w.conflict) {
    d.text = inText(w, d.text);
    if (!dirty(w)) { put(w, d.text); w.base = d.base; w.saved = w.ta.value; w.note = "The file changed outside the editor, so this shows the new text. The old one is under Versions."; }
    else w.conflict = { disk: d.text, base: d.base };
  }
  paint(w);
}
/** Replace the editor's text, keeping the caret where it was as far as the text allows. */
function put(w, text) {
  if (w.live && w.ta === w.live.ta) return w.live.swap(text);   // it changes only what differs, and its own place holds
  const ta = w.ta, a = ta.selectionStart, b = ta.selectionEnd, top = ta.scrollTop;
  ta.value = text;
  if (document.activeElement === ta) ta.setSelectionRange(Math.min(a, text.length), Math.min(b, text.length));
  ta.scrollTop = top;
}

function keys(w, e) {
  if (w.acOpen && acKeys(w, e)) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(w); }
  else if (mod && e.key === "Enter") { e.preventDefault(); build(w); }
  else if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.isComposing && kindOf(w) === "md" && w.ta === w.txt && nextItem(w)) e.preventDefault();
}
/** Enter in a Markdown list starts the next item, with the next number; on an empty item it ends the list. As in the message box
 *  (composer.js listEnter), but undo still works and an item can be split in the middle. */
function nextItem(w) {
  const ta = w.ta, v = ta.value, at = ta.selectionStart;
  if (at !== ta.selectionEnd) return false;
  const start = v.lastIndexOf("\n", at - 1) + 1, m = ITEM.exec(v.slice(start, at));
  if (!m) return false;
  const [, ind, bul, num, sep, rest] = m, box = /^\[[ xX]\](?:\s+|$)/.exec(rest), said = box ? rest.slice(box[0].length) : rest;
  if (said.trim()) return document.execCommand("insertText", false, "\n" + ind + (bul || (+num + 1) + sep) + " " + (box ? "[ ] " : ""));
  if (v[at] && v[at] !== "\n") return false;
  ta.setSelectionRange(start, at);
  return document.execCommand("delete");
}

async function build(w) {
  if (!w.d || w.building) return;
  await save(w);
  if (w.conflict) return;
  w.building = true; w.menu = null; showPane(w, "pdf");
  try {
    const r = await post("/api/write", { do: "build", path: w.path });
    w.buildRes = r;
    if (r.built) w.d.built = r.built;
    else if (!r.ok && w.d.built) w.d.built = { ...w.d.built, fresh: false };   // the PDF shown is now the last one that built, not this text's
  } catch (e) { w.buildRes = { ok: false, errors: [{ line: null, text: e.message }] }; }
  w.building = false;
  if (W === w) paint(w);
}

function goLine(w, n) {
  const ta = w.ta, ls = ta.value.split("\n"), at = ls.slice(0, Math.max(0, n - 1)).reduce((s, l) => s + l.length + 1, 0);
  w.tab = "write"; if (w.view === "read") w.view = "both"; if (w.narrow && kindOf(w) === "md") w.pane = null; paint(w);
  ta.focus(); ta.setSelectionRange(at, at + (ls[n - 1] || "").length);
  seeCaret(w);
}
/** Bring the caret into sight, a third of the way down. */
function seeCaret(w) {
  if (w.ta !== w.txt) return w.live.show(w.ta.selectionStart);
  w.ta.scrollTop = Math.max(0, caretAt(w, w.ta.selectionStart).top - w.ta.clientHeight / 3);
}

// ---- drawing ----
const kindOf = w => w.d ? w.d.kind : /\.tex$/.test(w.path) ? "tex" : "md";
const mainPane = w => kindOf(w) === "md" ? null : "pdf";   // what stands beside the text by itself; the versions, a comparison and a Markdown's PDF open there too
/** Which sides show: "write", "both" or "read". Something opened beside the text always shows, over it on a phone. */
function showing(w) {
  if (kindOf(w) === "md") return !w.pane ? "write" : w.narrow ? "read" : "both";
  const over = w.pane && w.pane !== mainPane(w);
  return w.narrow ? (w.tab === "view" ? "read" : "write") : over && w.view === "write" ? "both" : w.view;
}
function setView(w, v) {
  if (w.narrow) w.tab = v === "read" ? "view" : "write";
  else { w.view = v; try { localStorage.setItem(VIEW, v); } catch (e) {} }
  w.pane = null; w.cmp = null; paint(w);
}
function showPane(w, pane) {
  w.pane = pane; w.cmp = null; w.tab = "view";
  if (pane === mainPane(w) && w.view === "write") w.view = "both";   // for now only: the kept choice stays
  paint(w);
}
function shut(w) { w.menu = null; paint(w); }
function paint(w) {
  if (W !== w) return;
  const d = w.d, kind = kindOf(w), name = w.path.split("/").pop(), from = fromOf(w.path);
  w.pane ||= mainPane(w);
  const show = showing(w), p = w.pane;
  w.el.dataset.show = show; w.el.dataset.kind = kind;
  const st = !d ? null : w.err ? ["bad", "Not saved"] : w.conflict ? ["warn", "Changed in two places"] : w.saving ? ["quiet", "Saving…"] : dirty(w) ? ["quiet", "Edited"] : ["good", "Saved"];
  mount(w.head, h("div", { class: "wr-h" },
    h("a", { class: "wr-back", href: from ? threadHref(from) : href("docs") }, from ? "‹ Back to the chat" : "‹ Documents"),
    h("div", { class: "wr-title" }, h("h1", { class: "wr-name", title: "~/" + w.path }, name),
      st ? h("span", { class: "wr-st", "data-tone": st[0], role: "status" }, st[1]) : null),
    d ? h("div", { class: "wr-acts" },
      kind === "md" ? null : seg([["write", "Write"], w.narrow ? null : ["both", "Both"], ["read", "PDF"]].filter(Boolean), show, v => setView(w, v), { label: "Show" }),
      askButton(w), moreButton(w)) : null));
  mount(w.bar, h("div", { class: "wr-notes" },
    w.loadErr ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.loadErr) : null,
    w.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.err, " ", button("Try again", () => { w.err = null; save(w); }, { kind: "quiet", size: "s" })) : null,
    w.conflict ? h("div", { class: "fmsg wr-clash", "data-tone": "warn", role: "alert" },
      h("span", null, "The file changed outside the editor while you were typing here."),
      h("span", { class: "wr-clash-b" },
        button("Compare", () => showPane(w, "theirs"), { kind: "quiet", size: "s" }),
        button("Take theirs", () => { put(w, w.conflict.disk); kept(w); w.saved = w.ta.value; w.base = w.conflict.base; w.conflict = null; if (w.pane === "theirs") w.pane = null; paint(w); }, { size: "s" }),
        button("Keep mine", () => { w.base = w.conflict.base; w.conflict = null; if (w.pane === "theirs") w.pane = null; save(w); }, { size: "s", kind: "primary" }))) : null,
    w.askErr && w.menu !== "ask" ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.askErr) : null,
    w.asked && d ? h("p", { class: "fmsg", role: "status" }, "Sent. An agent edits this file and its change shows up here. ", h("a", { href: threadHref(askThread(w)) }, "Open the conversation")) : null,
    w.note ? h("p", { class: "fmsg", role: "status" }, w.note) : null));
  w.ta.hidden = !d;
  if (!d) { mount(w.vbar, h("span")); mount(w.paneEl, w.loadErr ? h("span") : h("p", { class: "muted" }, "Reading…")); return; }
  mount(w.vbar, p ? paneHead(w) : h("span"));
  mount(w.paneEl, p === "pdf" ? pdfPane(w) : p === "versions" ? versionsPane(w) : p === "compare" ? comparePane(w) : p === "theirs" ? theirsPane(w) : h("span"));
}

/** The line over what shows beside the text: its name, what can be done with it, and the way back to the text alone. */
function paneHead(w) {
  const p = w.pane, b = w.d.built;
  return h("div", { class: "wr-ph" }, h("h2", { class: "wr-ph-t" }, p === "pdf" ? "PDF" : p === "theirs" ? "Compare" : "Versions"),
    p === "pdf" && b && b.pages ? pdfLink(w.path, b.t) : null,
    p === "pdf" ? button(w.building ? "Building…" : "Build PDF", () => build(w), { size: "s", busy: w.building, title: `Build the PDF (${MOD}Enter)`, cls: "wr-build" }) : null,
    p !== mainPane(w) ? button("Close", () => { w.pane = null; w.cmp = null; w.tab = "write"; paint(w); }, { kind: "icon", size: "s", icon: "close", cls: "wr-ph-x" }) : null);
}

/** Everything used now and then, behind one button: the PDF, the versions, where the file is. */
function moreButton(w) {
  const open = w.menu === "more", b = w.d.built, n = (w.d.versions || []).length;
  const item = (label, onclick, right) => h("button", { type: "button", class: "menu-i", role: "menuitem", onclick: () => { w.menu = null; onclick(); } }, label, right ? h("span", { class: "menu-i-r" }, right) : null);
  return h("span", { class: "wr-more pop" },
    h("button", { type: "button", class: "btn", "data-kind": "icon", "aria-haspopup": "menu", "aria-expanded": String(open), "aria-label": "More", title: "More", onclick: () => { w.menu = open ? null : "more"; paint(w); } }, icon("more")),
    open ? [scrim(() => shut(w)), h("div", { class: "menu", role: "menu", "data-side": "bottom-end", "data-w": "wide", "aria-label": "More" },
      item("Build PDF", () => build(w), w.narrow ? null : MOD + "Enter"),
      b && b.pages ? h("a", { class: "menu-i", role: "menuitem", href: pdfHref(w.path, b.t), target: "_blank", rel: "noopener", onclick: () => setTimeout(() => shut(w)) }, "Open PDF") : null,
      item("Versions", () => showPane(w, "versions"), n ? String(n) : null),
      kindOf(w) === "md" ? item(w.ta === w.txt ? "Show the finished text" : "Show the Markdown text", () => {
        const plain = w.ta !== w.txt; try { if (plain) localStorage.setItem(PLAIN, "1"); else localStorage.removeItem(PLAIN); } catch (e) {}
        writeIn(w, plain); }) : null,
      h("div", { class: "menu-sep" }),
      h("a", { class: "menu-i", role: "menuitem", href: threadHref(askThread(w)) }, "Open the conversation"),
      fromOf(w.path) ? h("button", { type: "button", class: "menu-i wr-ask-own", role: "menuitem", onclick: () => { dropFrom(w.path); shut(w); } }, "Ask in its own conversation instead") : null,
      h("div", { class: "menu-h wr-path", translate: "no" }, "~/" + w.path))] : null);
}

const pdfHref = (path, t) => "/api/write/pdf?path=" + enc(path) + "&t=" + t;
function pdfLink(path, t) {
  const a = button("Open PDF", null, { kind: "quiet", size: "s", href: pdfHref(path, t), title: "The last built PDF, in a new tab" });
  a.target = "_blank"; a.rel = "noopener"; return a;
}
function pdfPane(w) {
  const d = w.d, b = d.built, r = w.buildRes;
  const errs = r && !r.ok ? r.errors || [] : [];
  return h("div", { class: "wr-pdf" },
    w.building ? h("p", { class: "muted", role: "status" }, "Building the PDF…") : null,
    errs.length ? h("div", { class: "fmsg wr-errs", "data-tone": "bad", role: "alert" },
      h("b", null, "The build stopped:"),
      h("ul", null, errs.map((e, i) => h("li", { "data-key": "e" + i },
        e.line ? h("button", { type: "button", class: "wr-line", onclick: () => goLine(w, e.line), title: "Go to this line" }, "Line " + e.line) : null, e.line ? " " : null, e.text)))) : null,
    r && !r.ok && !errs.length ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, "The build stopped without saying why.") : null,
    r && !r.ok && r.log ? h("details", { class: "wr-log" }, h("summary", null, "The build's last lines"), h("pre", null, r.log)) : null,
    b && b.pages ? [
      !b.fresh && !w.building ? h("p", { class: "meta wr-old" }, errs.length ? "The last PDF that built, " + ago(b.t * 1000) + ", from an older text." : "Built " + ago(b.t * 1000) + " from an older text. Build PDF makes it again.") : h("p", { class: "meta" }, plural(b.pages, "page") + ", built " + ago(b.t * 1000)),
      h("div", { class: "wr-pages" }, Array.from({ length: b.pages }, (_, i) => h("img", { "data-key": "p" + (i + 1) + "@" + b.t, class: "wr-page", loading: "lazy", alt: "Page " + (i + 1),
        src: `/api/write/page?path=${enc(w.path)}&p=${i + 1}&t=${b.t}` })))]
      : !w.building && !errs.length ? h("p", { class: "muted" }, `No PDF yet. Build PDF (${MOD}Enter) makes one from this text.`) : null);
}

function versionsPane(w) {
  const vs = [...(w.d.versions || [])].reverse();
  if (!vs.length) return h("p", { class: "muted" }, "No versions yet. Every save keeps one.");
  return h("ul", { class: "wr-vers" }, vs.map((v, i) => h("li", { "data-key": "v" + v.n },
    h("button", { type: "button", class: "wr-ver", onclick: () => openCompare(w, v.n) },
      h("b", null, v.name || (i === 0 ? "Now" : "Version " + v.n)), h("span", { class: "muted" }, who(v.who) + " · " + ago(v.t * 1000)), h("span", { class: "meta" }, sizeWord(v.size))))));
}
const who = x => x === "you" ? "You" : x === "on disk" ? "Changed outside the editor" : x || "Saved";
const sizeWord = n => n >= 1024 ? Math.round(n / 1024) + " KB" : n + " characters";

async function openCompare(w, n) {
  await save(w);
  w.cmp = { a: n, lines: null, err: null }; w.keepName = null; w.pane = "compare"; paint(w);
  try { const r = await jget(`/api/write/compare?path=${enc(w.path)}&a=${n}`); if (w.cmp && w.cmp.a === n) w.cmp.lines = r.lines; }
  catch (e) { if (w.cmp) w.cmp.err = "Couldn't compare: " + e.message; }
  paint(w);
}
function comparePane(w) {
  const c = w.cmp; if (!c) return h("span");
  const v = (w.d.versions || []).find(x => x.n === c.a) || { n: c.a };
  const same = c.lines && !c.lines.some(l => l.op === "add" || l.op === "del");
  return h("div", { class: "wr-cmp" },
    h("div", { class: "wr-cmp-h" },
      button("‹ Versions", () => { w.pane = "versions"; w.cmp = null; paint(w); }, { kind: "quiet", size: "s" }),
      h("b", null, (v.name ? v.name + " (version " + v.n + ")" : "Version " + v.n) + ", against now"),
      h("span", { class: "wr-cmp-b" },
        same ? null : button("Restore", () => restore(w, c.a), { size: "s", title: "Put this version's text back; the text now stays under Versions" }),
        w.keepName == null ? button(v.name ? "Rename" : "Keep this version", () => { w.keepName = v.name || ""; paint(w); requestAnimationFrame(() => w.paneEl.querySelector(".wr-keep input")?.focus()); }, { size: "s", kind: "quiet" }) : null)),
    w.keepName != null ? h("form", { class: "wr-keep", onsubmit: e => { e.preventDefault(); keepAs(w, c.a, e.target.querySelector("input").value); } },
      h("input", { class: "input", type: "text", maxlength: "80", placeholder: "A name, like Sent to the journal", "aria-label": "Name for this version", value: w.keepName, "data-key": "kn" }),
      button("Keep", null, { type: "submit", size: "s", kind: "primary" }), button("Cancel", () => { w.keepName = null; paint(w); }, { size: "s", kind: "quiet" })) : null,
    c.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, c.err) : !c.lines ? h("p", { class: "muted", role: "status" }, "Comparing…")
      : same ? h("p", { class: "muted" }, "Same text as now.") : diffView(c.lines));
}
async function restore(w, n) {
  try {
    const r = await jget(`/api/write/version?path=${enc(w.path)}&n=${n}`);
    put(w, inText(w, r.text)); w.fresh = true; w.note = "Version " + n + " is back. The text before it is under Versions."; w.pane = null; w.cmp = null;
    await save(w);
  } catch (e) { w.err = "Couldn't restore: " + e.message; }
  paint(w);
}
async function keepAs(w, n, name) {
  try { const r = await post("/api/write", { do: "keep", path: w.path, n, name }); if (r.versions) w.d.versions = r.versions; w.keepName = null; }
  catch (e) { if (w.cmp) w.cmp.err = "Couldn't name it: " + e.message; }
  paint(w);
}

function theirsPane(w) {
  const c = w.conflict;
  if (!c) return h("p", { class: "muted" }, "Nothing to compare: the clash is settled.");
  return h("div", { class: "wr-cmp" }, h("div", { class: "wr-cmp-h" }, h("b", null, "The file on disk, against your text"),
    h("span", { class: "meta" }, "Red is only on disk, green only here.")), diffView(lineDiff(c.disk, w.ta.value)));
}
const diffView = lines => h("div", { class: "wr-diff", role: "table", "aria-label": "Changes" }, lines.map((l, i) => h("div", { class: "wr-dl", "data-op": l.op, role: "row", "data-key": "l" + i },
  h("span", { class: "wr-dm", "aria-label": l.op === "add" ? "added" : l.op === "del" ? "removed" : null }, l.op === "add" ? "+" : l.op === "del" ? "−" : ""),
  h("span", { class: "wr-dt" }, l.op === "skip" ? l.text.split(" ")[0] + " lines the same" : l.text || " "))));

/** Line changes from a to b, as writing.py changes() gives them: a plain LCS, with long same runs folded. Big texts fall back to whole blocks. */
export function lineDiff(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  let s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const xm = x.slice(s, x.length - e), ym = y.slice(s, y.length - e), mid = [];
  if (xm.length * ym.length > 4e6) { xm.forEach(t => mid.push({ op: "del", text: t })); ym.forEach(t => mid.push({ op: "add", text: t })); }
  else {
    const n = xm.length, m = ym.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = xm[i] === ym[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) { if (xm[i] === ym[j]) { mid.push({ op: "same", text: xm[i] }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) mid.push({ op: "del", text: xm[i++] }); else mid.push({ op: "add", text: ym[j++] }); }
    while (i < n) mid.push({ op: "del", text: xm[i++] }); while (j < m) mid.push({ op: "add", text: ym[j++] });
  }
  const all = x.slice(0, s).map(t => ({ op: "same", text: t })).concat(mid, x.slice(x.length - e).map(t => ({ op: "same", text: t }))), out = [];
  for (let k = 0; k < all.length;) {
    if (all[k].op !== "same") { out.push(all[k++]); continue; }
    let r = k; while (r < all.length && all[r].op === "same") r++;
    const run = all.slice(k, r);
    if (run.length > 6) out.push(...run.slice(0, 3), { op: "skip", text: run.length - 6 + " lines" }, ...run.slice(-3)); else out.push(...run);
    k = r;
  }
  return out;
}

// A document started from a chat's + menu (composer.js newDoc) remembers that chat: its Send goes back there, with or without a note.
function fromOf(path) { try { return JSON.parse(localStorage.getItem(DOC_FROM) || "{}")[path] || null; } catch (e) { return null; } }
// The tie is kept, so a second draft goes to the same chat as the first, and shown: the label names the chat, and "Ask in its own
// conversation instead" lets it go (review of 12-13, finding 4). composer.js newDoc keeps the 50 newest.
function dropFrom(path) { try { const all = JSON.parse(localStorage.getItem(DOC_FROM) || "{}"); delete all[path]; localStorage.setItem(DOC_FROM, JSON.stringify(all)); } catch (e) {} }
// Send goes only with the text on disk: save() never throws (a clash or an error is kept on w and shown), and a save already on its way
// is waited for, then the one typed after it. w.isSaved: nothing left unsaved, no clash, no error (review of 12-13, finding 3).
async function saved(w) {
  for (let i = 0; i < 3; i++) {
    await save(w);
    while (w.saving) await w.saving;
    if (w.err || w.conflict || !dirty(w)) break;
  }
  w.isSaved = !w.err && !w.conflict && !dirty(w);
}
function askThread(w) { return fromOf(w.path) || w.d.thread; }   // an empty Send's words go to the agent as the person's, in English (template literal, like tutor.js's)
/** The one main button: the document goes to the chat it was started in, or to its own conversation. */
function askButton(w) {
  const th = askThread(w), from = !!fromOf(w.path), label = from ? "Send to the chat" : "Ask the Hive";
  // With root's signed box on, the ask is written there, in the file's conversation, so it counts as the person's word; the dash attaches
  // the file's path under it once it posts (aff3f 1201122454c8: "a path is context, not an instruction"; dash.py focus attach, kind "file").
  if (boxOrigin() && boxTakes(th)) return button(w.sending ? "Saving…" : label, () => askBox(w), { kind: "primary", busy: w.sending, cls: "wr-ask-box", title: from ? threadTitle(th) : null });
  const open = w.menu === "ask";
  return h("span", { class: "wr-ask pop" },
    h("button", { type: "button", class: "btn wr-ask-b", "data-kind": "primary", "aria-haspopup": "dialog", "aria-expanded": String(open), onclick: () => {
      w.menu = open ? null : "ask"; w.asked = false; paint(w); if (!open) w.head.querySelector(".wr-ask-in")?.focus(); } }, label),
    open ? [scrim(() => shut(w)), h("form", { class: "menu wr-askf", role: "dialog", "aria-label": label, "data-side": "bottom-end", onsubmit: e => { e.preventDefault(); ask(w); } },
      h("label", { class: "wr-ask-l", for: "wr-ask-in" }, from ? ["Send to the chat", ": ", threadTitle(th)] : "Ask the Hive"),
      h("textarea", { class: "input wr-ask-in", id: "wr-ask-in", rows: "3", placeholder: from ? "Add a note, or just send it" : "Write the conclusion from my notes, fix the build…", "data-key": "ask", value: w.ask,
        oninput: e => { w.ask = e.target.value; }, onkeydown: e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ask(w); } } }),
      w.askErr ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.askErr) : null,
      h("div", { class: "wr-ask-row" }, button(w.sending ? "Sending…" : "Send", null, { type: "submit", kind: "primary", size: "s", busy: w.sending })))] : null);
}
async function askBox(w) {
  if (w.sending) return;
  w.sending = true; w.askErr = null; paint(w);
  try { await saved(w); } catch (e) { w.askErr = "Couldn't save: " + e.message; w.sending = false; paint(w); return; }
  w.sending = false;
  if (!w.isSaved) { w.askErr = "Not sent: the document isn't saved yet"; paint(w); return; }
  const f = "~/" + w.path;
  aimReply(askThread(w), null, { who: "File editor", where: f, text: f, kind: "file" }, true);
  go("comms", askThread(w));
}
async function ask(w) {
  const from = fromOf(w.path), q = w.ask.trim() || (from ? `Here's my document.` : ""); if (!q || w.sending) return;
  w.sending = true; w.askErr = null; paint(w);
  try {
    await saved(w);
    if (!w.isSaved) { w.askErr = "Not sent: the document isn't saved yet"; w.sending = false; paint(w); return; }
    await post("/api/post", { text: q + "\n\n" + (from ? "(~/" + w.path + ", written in the dash editor. If you change it, edit the file in place; the editor keeps every version.)"
      : "(About ~/" + w.path + ", open in the dash editor. Edit the file in place; the editor picks up the change and keeps every version.)"), thread: askThread(w) });
    w.ask = ""; w.asked = true; w.menu = null;
  } catch (e) { w.askErr = "Couldn't send: " + e.message; }
  w.sending = false;
  if (from && w.asked) { go("comms", from); return; }
  paint(w);
}

// ---- autocomplete: LaTeX commands, environments, the document's own labels and commands ----
// "|" marks where the caret goes.
// template literals, not quoted strings: they are LaTeX, never shown as words (test/lang_left.mjs reads only double-quoted strings)
const CMDS = `section{|} subsection{|} subsubsection{|} paragraph{|} chapter{|} textbf{|} textit{|} emph{|} underline{|} texttt{|} textsc{|} frac{|}{} sqrt{|}
  sum_{|}^{} int_{|}^{} prod_{|}^{} lim_{|} label{|} ref{|} eqref{|} cite{|} footnote{|} url{|} href{|}{} begin{|} end{|} item_|
  includegraphics[width=\\linewidth]{|} caption{|} centering usepackage{|} documentclass{|} newcommand{\\|}{} title{|} author{|} date{|} maketitle
  tableofcontents newpage clearpage vspace{|} hspace{|} mathbf{|} mathrm{|} mathbb{|} mathcal{|} text{|} operatorname{|} hat{|} bar{|} vec{|} dot{|}
  overline{|} binom{|}{} left( right) cdot times leq geq neq approx equiv sim propto infty partial nabla pm mp ldots cdots rightarrow Rightarrow
  leftarrow Leftarrow leftrightarrow mapsto to in notin subset subseteq cup cap forall exists neg land lor prime log ln exp sin cos tan max min arg det
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega Gamma
  Delta Theta Lambda Xi Pi Sigma Phi Psi Omega quad qquad hline toprule midrule bottomrule small large Large input{|} include{|} bibliography{|}
  bibliographystyle{|} noindent`.trim().split(/\s+/).map(s => s.replace("_|", " |"));
const ENVS = `equation equation* align align* gather itemize enumerate description figure table tabular center abstract quote verbatim minipage matrix pmatrix bmatrix cases proof theorem lemma document split multline`.split(" ");
const ENV_ARG = { tabular: "{ll}", minipage: "{\\linewidth}", figure: "[h]", table: "[h]" };
const REFS = /\\(?:ref|eqref|autoref|cref|Cref|pageref)\{([^{}\s]*)$/;

function acCheck(w) {
  const ta = w.ta, c = ta.selectionStart;
  if (c !== ta.selectionEnd) return acClose(w);
  const v = ta.value, before = v.slice(Math.max(0, c - 120), c);
  let m, items = [], from = c, whole = false;   // whole: a command that needs nothing more is written out
  if ((m = before.match(/\\(begin|end)\{([A-Za-z*]*)$/))) {
    const p = m[2], end = m[1] === "end";
    const open = end ? [...v.slice(0, c).matchAll(/\\begin\{([A-Za-z*]+)\}/g)].map(x => x[1]).reverse() : [];
    items = [...new Set(open.concat(ENVS))].filter(e => e.startsWith(p) && e !== p).map(e => ({ label: e, ins: end ? e + "}|" : e + "}" + (ENV_ARG[e] || "") + "\n|\n\\end{" + e + "}" }));
    from = c - p.length;
  } else if ((m = before.match(REFS))) {
    const p = m[1];
    items = [...new Set([...v.matchAll(/\\label\{([^{}]+)\}/g)].map(x => x[1]))].filter(l => l.startsWith(p) && l !== p).map(l => ({ label: l, ins: l + "}|" }));
    from = c - p.length;
  } else if ((m = before.match(/\\cite[tp]?\{(?:[^{}]*,)?\s*([^{},\s]*)$/))) {
    const p = m[1];
    items = [...new Set([...v.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^{}]+)\}/g)].map(x => x[1]))].filter(l => l.startsWith(p) && l !== p).map(l => ({ label: l, ins: l + "|" }));
    from = c - p.length;
  } else if ((m = before.match(/(?:^|[^\\])\\([A-Za-z]+)$/))) {
    const p = m[1], own = [...v.matchAll(/\\(?:re)?newcommand\*?\{?\\([A-Za-z]+)\}?|\\def\\([A-Za-z]+)|\\DeclareMathOperator\*?\{\\([A-Za-z]+)\}/g)].map(x => x[1] || x[2] || x[3]);
    const all = own.map(n => n).concat(CMDS), seen = new Set();
    whole = all.includes(p);
    for (const s of all) {
      const name = s.match(/^[A-Za-z]+/)[0];
      if (seen.has(name) || !name.startsWith(p) || (name === p && s === name)) continue;
      seen.add(name); items.push({ label: "\\" + name, hint: s.slice(name.length).replace("|", "").replace(/\{\}/g, "{…}") || null, ins: s.includes("|") ? s : s + "|" });
    }
    from = c - p.length;
  }
  items = items.slice(0, 8);
  if (!items.length) return acClose(w);
  // indent a block snippet like the line it starts on
  const ind = (v.slice(0, from).split("\n").pop().match(/^[ \t]*/) || [""])[0];
  for (const it of items) if (ind) it.ins = it.ins.replace(/\n/g, "\n" + ind);
  w.acOpen = { items, from, to: c, whole, i: Math.min(w.acOpen && w.acOpen.from === from ? w.acOpen.i : 0, items.length - 1) };
  acDraw(w);
}
function acDraw(w) {
  const o = w.acOpen, ac = w.ac, ta = w.ta;
  mount(ac.firstChild ? ac : ac, h("span"));
  ac.replaceChildren(...o.items.map((it, i) => h("li", { id: "wr-ac-" + i, role: "option", "aria-selected": String(i === o.i),
    onmousedown: e => e.preventDefault(), onclick: () => { o.i = i; acPick(w); } }, h("span", { class: "wr-ac-n" }, it.label), it.hint ? h("span", { class: "wr-ac-h" }, it.hint) : null)));
  ac.hidden = false;
  ta.setAttribute("aria-expanded", "true"); ta.setAttribute("aria-activedescendant", "wr-ac-" + o.i);
  let top, left;
  if (ta !== w.txt) { const c = w.live.caret(o.from, w.edit); top = c.top + c.h + 4; left = c.left; }
  else { const at = caretAt(w, ta.selectionStart); top = ta.offsetTop + at.top - ta.scrollTop + (parseFloat(getComputedStyle(ta).lineHeight) || 20); left = ta.offsetLeft + at.left - ta.scrollLeft; }
  ac.style.top = top + "px"; ac.style.left = Math.max(0, Math.min(left, w.edit.clientWidth - ac.offsetWidth)) + "px";
}
function acClose(w) {
  if (!w.acOpen) return;
  w.acOpen = null; w.ac.hidden = true; w.ac.replaceChildren();
  w.ta.setAttribute("aria-expanded", "false"); w.ta.removeAttribute("aria-activedescendant");
}
function acKeys(w, e) {
  const o = w.acOpen, ta = w.ta;
  // the caret has left the word, or leaves it with this key: a pick would now take the words in between with it
  if (ta.selectionStart !== o.to || ta.selectionEnd !== o.to || /^(ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(e.key)) { acClose(w); return false; }
  if (e.key === "Enter" && o.whole && !o.moved) { acClose(w); return false; }   // a finished command and Enter: a new line, not the next longer command
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); o.moved = true; o.i = (o.i + (e.key === "ArrowDown" ? 1 : o.items.length - 1)) % o.items.length; acDraw(w); return true; }
  if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); acPick(w); return true; }
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); acClose(w); return true; }
  return false;
}
function acPick(w) {
  const o = w.acOpen, it = o.items[o.i], ta = w.ta, to = ta.selectionStart, caret = it.ins.indexOf("|"), text = it.ins.replace("|", "");
  acClose(w);
  ta.focus();
  w.inserting = true;
  try {
    if (ta !== w.txt) w.live.insert(o.from, to, text);
    else {
      ta.setSelectionRange(o.from, to);
      let done = false; try { done = document.execCommand("insertText", false, text); } catch (e) {}
      if (!done) ta.setRangeText(text, o.from, to, "end");
    }
  } finally { w.inserting = false; }
  const at = o.from + (caret < 0 ? text.length : caret);
  ta.setSelectionRange(at, at);
  w.note = null; later(w); paint(w); acCheck(w);
}
/** Where character i of the textarea sits, from its top-left corner (a mirror div with the same box and type). */
function caretAt(w, i) {
  const ta = w.ta, cs = getComputedStyle(ta), m = w.mirror ||= document.createElement("div");
  for (const p of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "tabSize", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "boxSizing", "wordSpacing"]) m.style[p] = cs[p];
  Object.assign(m.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", top: "0", left: "-9999px", width: ta.offsetWidth + "px", borderStyle: "solid" });
  m.textContent = ta.value.slice(0, i);
  const s = document.createElement("span"); s.textContent = ta.value.slice(i, i + 1) || "."; m.append(s);
  document.body.append(m);
  const r = { top: s.offsetTop, left: s.offsetLeft };
  m.remove();
  return r;
}
