// The document page's live text (k4939, the person, 12232130faa3): one page where Markdown turns into the finished text where it is typed.
// The file stays plain Markdown: this only dresses what is written, it never rewrites it. `# ` makes the line a heading and goes out of sight,
// `**bold**` loses its marks when the caret leaves it, a formula is drawn, and its source opens when the caret goes in. A table is typed in cell by
// cell (ui/livecell.js).
//
//   scan(text)       reads the Markdown by the app's own rules (ui/markdown.js mdRules), but says WHERE each mark stands instead of building nodes
//   build(...)       turns that and the selection into decorations: line looks, marks out of sight, drawn blocks
//   liveMd(o)        the editor. Its .ta is the editable element, with what ui/writer.js uses of a textarea (value, selectionStart, focus, …)
//
// The editing itself (selection, undo, input methods, long texts) is CodeMirror's, in vendor/codemirror; ui/writer.js loads this file the
// first time a Markdown document is opened, and keeps its plain text field when it can't.
import {
  Annotation, Decoration, EditorSelection, EditorState, EditorView, Prec, StateEffect, StateField, Transaction, WidgetType,
  history, isolateHistory, keymap, redo, standardKeymap, undo,
} from "../../vendor/codemirror/codemirror.js";
import { h, tr } from "../core/dom.js";
import { markdown, mdStream, mdRules } from "./markdown.js";
import { tableCells, tableMore, cellAt, cellFor, cellOf, colsOf, isRaw, asOne, spans, wordsIn, fromCell } from "./livecell.js";
import { mathScan, opensDisplay, displayMath } from "../rich/mathscan.js";
import { inlineMath } from "../rich/math.js";
import { drawnFence } from "../rich/blocks.js";

const { FENCE, TASK, HEAD, HR, QUOTE, ITEM, FOOT, INLINE, indent, isTable, startsBlock } = mdRules;

// ---- reading ----------------------------------------------------------------------------------------------------------------------------
// A row is one line of the file: from, to its ends; start where its own text begins, after the marks (a quote's >, a list's bullet, a heading's #);
// d and q how deep it stands in lists and quotes; marks what those marks are, outermost first; of the list item it belongs to.

/** Read a text. rows: one per line. drawn: the blocks shown as a drawing (tables, formulas, charts). codes: plain code blocks. toks: words with marks. */
export function scan(src) {
  const rows = [], drawn = [], codes = [], paras = [], ls = [];
  let at = 0;
  for (const t of src.split("\n")) {
    const n = rows.length;
    rows.push({ n, from: at, to: at + t.length, start: at, qe: at, kind: "blank", d: 0, q: 0, ql: 0, marks: [], item: null, of: null, block: null, tail: null });
    ls.push({ t, at, n }); at += t.length + 1;
  }
  const set = (x, kind, c, start = x.at) => { const r = rows[x.n]; r.kind = kind; r.d = c.d; r.q = c.q; r.ql = c.ql; r.of = c.of; r.start = start; return r; };

  // A block that is drawn takes whole lines. One that starts on a list item's own line can't, so it stays as it is written.
  function block(kind, lines, c) {
    const a = rows[lines[0].n], z = rows[lines[lines.length - 1].n], b = { kind, a: a.n, z: z.n, from: a.from, to: z.to, src: lines.map(x => x.t).join("\n"), d: c.d, q: c.q, ql: c.ql, text: lines };
    const whole = !a.marks.some(m => m.k === "li");
    for (const x of lines) set(x, "src", c).block = whole ? b : null;
    if (whole) drawn.push(b);
  }

  function walk(ls, c) {
    const T = ls.map(x => x.t);
    let i = 0;
    while (i < ls.length) {
      const x = ls[i], l = x.t; let m;
      if (!l.trim()) { set(x, "blank", c); i++; continue; }
      if ((m = l.match(FENCE))) {
        const pad = indent(l), end = new RegExp("^ *" + m[1][0] + "{" + m[1].length + ",}[ \\t]*$");
        let j = i + 1; while (j < ls.length && !end.test(T[j])) j++;
        const shut = j < ls.length;
        if (shut && drawnFence(m[2])) { block("fence", ls.slice(i, j + 1), c); i = j + 1; continue; }
        const last = shut ? j : ls.length - 1, code = { a: x.n, z: ls[last].n, from: x.at, to: rows[ls[last].n].to, shut, tick: m[1], info: m[2].trim() };
        codes.push(code);
        for (let k = i; k <= last; k++) set(ls[k], k === i ? "open" : shut && k === j ? "shut" : "code", c, ls[k].at + Math.min(pad, indent(T[k]))).code = code;
        i = last + 1; continue;
      }
      if (opensDisplay(l) && (m = displayMath(T, i))) { block("math", ls.slice(i, m.end), c); i = m.end; continue; }
      if (isTable(l, T[i + 1])) {
        let j = i + 2; while (j < ls.length && T[j].trim() && T[j].includes("|")) j++;
        block("table", ls.slice(i, j), c); i = j; continue;
      }
      if ((m = l.match(HEAD))) {
        const n = m[1].length, p = l.match(/^ {0,3}#{1,6}[ \t]+/)[0].length, e = p + m[2].length, r = set(x, "h" + n, c, x.at + p);
        r.marks.push({ k: "h", from: x.at, to: x.at + p });
        if (l.slice(e).includes("#")) r.tail = [x.at + e, x.at + l.length];
        if (m[2]) paras.push([{ t: m[2], at: x.at + p }]);
        i++; continue;
      }
      if (HR.test(l)) { set(x, "hr", c); i++; continue; }
      if ((m = mdRules.spaceOf(l)) != null) { set(x, "space", c).tall = m; i++; continue; }
      if (QUOTE.test(l)) {
        const q = [];
        for (; i < ls.length && QUOTE.test(T[i]); i++) {
          const w = T[i].match(QUOTE)[0].length, y = ls[i];
          rows[y.n].marks.push({ k: "q", from: y.at, to: y.at + w }); rows[y.n].qe = y.at + w;
          q.push({ t: T[i].slice(w), at: y.at + w, n: y.n });
        }
        walk(q, { d: c.d, q: c.q + 1, ql: c.q ? c.ql : c.d, of: c.of });
        continue;
      }
      if ((m = l.match(ITEM))) {
        const ord = /\d/.test(m[2]), pad = m[1].length;
        let num = ord ? parseInt(m[2], 10) : 0, prev = null;
        while (i < ls.length) {
          const y = ls[i], k = y.t.match(ITEM);
          if (!k || /\d/.test(k[2]) !== ord || k[1].length > pad + 1 || HR.test(y.t)) break;
          const width = k[1].length + k[2].length + k[3].length, task = k[4].match(TASK), skip = width + (task ? task[0].length : 0);
          const item = { n: y.n, ord, num, mark: k[2], from: y.at + k[1].length, text: y.at + width, start: y.at + skip, up: c.of, prev, task: task ? { at: y.at + width + 1, done: task[1] !== " " } : null };
          rows[y.n].marks.push({ k: "li", from: y.at, to: y.at + skip, item }); rows[y.n].item = item;
          const body = [{ t: k[4].slice(task ? task[0].length : 0), at: y.at + skip, n: y.n }];
          for (i++; i < ls.length; i++) {
            const v = ls[i];
            if (v.t.trim()) { if (indent(v.t) <= k[1].length) break; const cut = Math.min(width, indent(v.t)); body.push({ t: v.t.slice(cut), at: v.at + cut, n: v.n }); continue; }
            let j = i; while (j < ls.length && !T[j].trim()) j++;
            if (j >= ls.length || indent(T[j]) <= k[1].length) break;
            body.push({ t: "", at: v.at + v.t.length, n: v.n });
          }
          walk(body, { d: c.d + 1, q: c.q, ql: c.ql, of: item });
          prev = item; if (ord) num++;
          while (i < ls.length && !T[i].trim()) set(ls[i++], "blank", c);
        }
        continue;
      }
      const para = [x]; set(x, "p", c);
      for (i++; i < ls.length && T[i].trim() && !startsBlock(T, i); i++) { para.push(ls[i]); set(ls[i], "p", c); }
      paras.push(para);
    }
  }

  // Footnotes come out first, as they do in a finished page; here they stay where they are written, in a quieter look.
  const top = { d: 0, q: 0, ql: 0, of: null };
  let body = ls;
  if (src.includes("[^")) {
    body = []; let open = null;
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i].t, f = l.match(FENCE);
      if (open) { if (f && f[1][0] === open[0] && f[1].length >= open.length && !f[2].trim()) open = null; } else if (f) open = f[1];
      const m = !open && !f ? l.match(FOOT) : null;
      if (!m) { body.push(ls[i]); continue; }
      set(ls[i], "foot", top); const p = l.length - m[2].length;
      paras.push([{ t: m[2], at: ls[i].at + p }]);
      while (ls[i + 1] && /^ {2,}\S/.test(ls[i + 1].t)) { i++; set(ls[i], "foot", top); paras.push([ls[i]]); }
    }
  }
  walk(body, top);
  const toks = [];
  for (const p of paras) words(p, toks);
  toks.sort((a, b) => a.from - b.from || b.to - a.to);
  return { rows, drawn, codes, toks, src };
}

// A paragraph's words are read joined, as markdown.js does (bold may run over a line break), and each place is taken back to the file.
const seen = new Map();
function words(p, out) {
  const s = p.length === 1 ? p[0].t : p.map(x => x.t).join("\n");
  if (!/[\\`*_~[\]$#/.]|[0-9a-f]{12}/.test(s)) return;
  let ts = seen.get(s);
  if (!ts) { if (seen.size > 3000) seen.clear(); seen.set(s, ts = inline(s)); }
  if (!ts.length) return;
  const starts = []; let o = 0; for (const x of p) { starts.push(o); o += x.t.length + 1; }
  const at = q => { let k = starts.length - 1; while (starts[k] > q) k--; return p[k].at + q - starts[k]; };
  for (const t of ts) out.push({ ...t, from: at(t.from), to: at(t.to), marks: t.marks.map(([a, b]) => [at(a), at(b)]) });
}
const FILL = "\uE000";
function inline(s) {
  const out = []; let t = s;
  if (s.includes("$") || s.includes("\\(")) for (const m of mathScan(s)) {
    out.push({ k: "math", from: m.from, to: m.to, marks: [], tex: m.tex, src: s.slice(m.from, m.to) });
    t = t.slice(0, m.from) + FILL.repeat(m.to - m.from) + t.slice(m.to);
  }
  (function run(t, off) {
    let at = 0;
    const pair = (k, a, b, n, body) => { out.push({ k, from: a, to: b, marks: [[a, a + n], [b - n, b]] }); if (body != null) run(body, a + n); };
    for (const m of t.matchAll(INLINE)) {
      if (m.index < at) continue;
      const a = off + m.index; let b = a + m[0].length;
      at = m.index + m[0].length;
      if (m[1] != null) out.push({ k: "esc", from: a, to: b, marks: [[a, a + 1]] });
      else if (m[3] != null) pair("code", a, b, m[2].length, null);
      else if (m[5] != null) {
        const w = a + m[0].indexOf("[") + 1, e = w + m[4].length;
        out.push({ k: "link", from: a, to: b, marks: [[a, w], [e, b]], src: m[0] }); run(m[4], w);
      }
      else if (m[6] != null || m[7] != null) pair("b", a, b, 2, m[6] ?? m[7]);
      else if (m[8] != null || m[9] != null) pair("i", a, b, 1, m[8] ?? m[9]);
      else if (m[10] != null) pair("s", a, b, 2, m[10]);
      else if (m[11] != null) out.push({ k: "fn", from: a, to: b, marks: [[a, a + 2], [b - 1, b]] });
      else if (/^https?:/.test(m[0])) {
        let u = m[0].replace(/[.,;:!?'"*_`\]]+$/, "");
        while (u.endsWith(")") && u.match(/\)/g).length > (u.match(/\(/g) || []).length) u = u.slice(0, -1);
        at = m.index + u.length; b = a + u.length;
        out.push({ k: "link", from: a, to: b, marks: [], src: u });
      }
      else if (door(m[0])) out.push({ k: "link", from: a, to: b, marks: [], src: m[0] });   // a file, a chat or a post the app knows
    }
  })(t, 0);
  return out;
}
/** The link the app itself would make of these words, or null: a web address, a file, a chat. Its own click does what it does anywhere else. */
const door = src => markdown(src).querySelector("a[href],button");

// ---- drawing ----------------------------------------------------------------------------------------------------------------------------

/** What stands before a line's own words: its bullets, numbers and boxes. */
class Marks extends WidgetType {
  constructor(items, words) { super(); this.items = items; this.words = words; this.key = items.map(i => i.task ? "t" + (i.task.done ? 1 : 0) : i.ord ? i.num + "." : "-").join(" ") + (items.some(i => i.task) ? words : ""); }
  eq(o) { return o.key === this.key; }
  fill(el, view) {
    el.style.setProperty("--k", this.items.length);
    el.replaceChildren(...this.items.map((i, k) => i.task   // a click leaves the keyboard in the text
      ? h("button", { type: "button", class: "lmd-box", role: "checkbox", "aria-checked": String(i.task.done), onclick: () => tick(view, el, k) })
      : h("span", { class: "lmd-b" + (i.ord ? " lmd-n" : ""), "aria-hidden": "true" }, i.ord ? i.num + "." : "•")));
    this.name(el);
  }
  name(el) { for (const b of el.querySelectorAll(".lmd-box")) b.setAttribute("aria-label", this.words || tr("Item")); }   // set here, not through h(): these are the document's words
  toDOM(view) {
    const el = h("span", { class: "lmd-marks" }); this.fill(el, view);
    el.addEventListener("mousedown", e => { if (e.target.closest(".lmd-box")) e.preventDefault(); });   // a tick leaves the keyboard in the text
    return el;
  }
  updateDOM(el, view) {   // a tick keeps its button, so the keyboard stays on it
    const kids = [...el.children], its = this.items;
    if (kids.length !== its.length || !its.some(i => i.task) || kids.some((c, k) => its[k].task ? !c.matches(".lmd-box") : c.textContent !== (its[k].ord ? its[k].num + "." : "•"))) return false;
    kids.forEach((c, k) => { if (its[k].task) c.setAttribute("aria-checked", String(its[k].task.done)); }); this.name(el);
    return true;
  }
  ignoreEvent(e) { return !!e.target.closest?.(".lmd-box"); }
}
function tick(view, el, k) {
  const row = rowAt(view.state.field(live).sc, view.posAtDOM(el)), m = row.marks.filter(m => m.k === "li")[k], t = m && m.item.task;
  if (t) view.dispatch({ changes: { from: t.at, to: t.at + 1, insert: t.done ? " " : "x" }, userEvent: "input" });
}
class Rule extends WidgetType { eq() { return true; } toDOM() { return h("span", { class: "lmd-rule" }); } ignoreEvent() { return false; } }
class Space extends WidgetType {   // \vspace{2cm}: the room itself, until they are on its line
  constructor(n) { super(); this.n = n; } eq(o) { return o.n === this.n; }
  toDOM() { return h("span", { style: `display:inline-block;vertical-align:top;height:${this.n}px` }); } ignoreEvent() { return false; }
}
class Word extends WidgetType {   // a code block's language
  constructor(t) { super(); this.t = t; } eq(o) { return o.t === this.t; }
  toDOM() { const e = h("span", { class: "lmd-lang" }); e.textContent = this.t; return e; } ignoreEvent() { return false; }
}
/** The editor places a click, and the arrow keys, by the heights it has noted, and it notes them again only when the text changes or the whole
    text gets taller. A text shorter than its pane never does. So whatever is drawn late (a formula once its library is here, a chart) says so. */
const again = view => { view.viewState.mustMeasureContent = true; view.requestMeasure(); };
class Formula extends WidgetType {
  constructor(tex, src) { super(); this.tex = tex; this.src = src; } eq(o) { return o.src === this.src; }
  toDOM(view) {
    const el = h("span", { class: "lmd-tex" }, inlineMath(this.tex, this.src));
    new MutationObserver((_, o) => { o.disconnect(); again(view); }).observe(el, { childList: true, subtree: true });   // a size observer sees nothing of an inline element
    return el;
  }
  ignoreEvent() { return false; }
}
/** After a link the caret is in: the way to open it, since a click on its words puts the caret there. */
class Open extends WidgetType {
  constructor(src) { super(); this.src = src; } eq(o) { return o.src === this.src; }
  toDOM() {
    const a = door(this.src); if (!a) return h("span");
    a.classList.add("lmd-open"); a.replaceChildren(tr("Open link")); a.removeAttribute("aria-label");
    return h("span", { class: "lmd-openw" }, a);
  }
  ignoreEvent() { return true; }
}
/** A table, formula or chart, drawn by the same code as in a chat. */
const grid = new WeakMap();   // by editor: the cells of its tables (livecell.js)
class Drawn extends WidgetType {
  constructor(b, open) { super(); this.b = b; this.src = b.src; this.open = open; this.key = [b.d, b.q, b.ql, open ? 1 : 0, b.src].join("\u0001"); }
  eq(o) { return o.key === this.key; }
  get estimatedHeight() { return this.b.kind === "table" ? (this.b.z - this.b.a) * 26 + 12 : this.b.kind === "math" ? 60 : 240; }
  dress(el) { el.style.cssText = `--d:${this.b.d};--q:${this.b.q};--ql:${this.b.ql}`; el.toggleAttribute("data-open", this.open); }
  toDOM(view) {
    const md = h("div", { class: "md", "data-rich": "" }), el = h("div", { class: "lmd-draw", "data-kind": this.b.kind }, md);
    this.dress(el); mdStream(md, this.src); el._src = el._drawn = this.src; el._view = view;
    el.addEventListener("click", e => into(view, el, e));
    const cells = () => grid.get(view);
    if (this.b.kind === "table") { el.append(tableMore(keys => cells().options(el, keys))); el.addEventListener("pointerenter", () => cells().spot(el)); }
    (el._size = new ResizeObserver(() => { again(view); cells()?.spot(el); })).observe(el);
    return el;
  }
  updateDOM(el, view) {   // while its source is being typed it is drawn again when the typing pauses, and at once when the caret leaves
    if (el.dataset.kind !== this.b.kind) return false;
    this.dress(el); el._src = this.src; clearTimeout(el._t);
    if (!this.open && grid.get(view)?.has(el)) return true;   // the cell with the caret draws the rest of its table
    const draw = () => { if (el._drawn !== el._src) { el._drawn = el._src; mdStream(el.firstChild, el._src); } };
    if (this.open) el._t = setTimeout(draw, 250); else draw();
    return true;
  }
  destroy(el) { clearTimeout(el._t); el._size.disconnect(); grid.get(el._view)?.gone(el); }
  ignoreEvent() { return true; }
}
// A click on a drawing puts the caret in its source; in a table, in the cell that was clicked, and the table stays a table. Its own buttons and links do what they say, but a link in a cell is a word of the text: Ctrl+click opens it.
function into(view, el, e) {
  const td = el.dataset.kind === "table" && (e.target.closest("td,th") || beside(el, e)), link = td && e.target.closest("a[href]");
  if (e.defaultPrevented || e.target.closest((link ? "" : "a,button,input,select,textarea,summary,label,[role=button],iframe,video,audio,") + ".lmd-cell,.lmd-more") || String(getSelection()) || link && (e.ctrlKey || e.metaKey)) return;
  if (link) { e.preventDefault(); e.stopPropagation(); }
  const p = source(view, el, td || e.target); if (!p) return;
  opened.set(view, under(view, el, e) || p);
  if (td) grid.get(view).enter(el, td.parentElement.rowIndex, td.cellIndex, { at: cv => cv.posAtCoords({ x: e.clientX, y: e.clientY }, false) }); else goTo(view, p[1], p[1]);
}
/** The cell next to a click beside a table that is narrower than the text. */
function beside(el, { clientX: x, clientY: y }) {
  const box = c => c.getBoundingClientRect(), rows = [...el.querySelectorAll("tr")], cells = [...(rows.findLast(r => box(r).top <= y) || rows[0])?.cells || []];
  return cells.find(c => x < box(c).right) || cells.at(-1);
}
const opened = new WeakMap();   // by editor: the source of the word under the click that opened a drawing. The second press of a double click has other text under it by then, so it takes that word
/** The word under the pointer in a drawing, as its place in the source, or null. */
function under(view, el, { clientX: x, clientY: y, target }) {
  const p = document.caretPositionFromPoint?.(x, y), r = !p && document.caretRangeFromPoint?.(x, y), n = p ? p.offsetNode : r && r.startContainer, o = p ? p.offset : r && r.startOffset, td = target.closest("td,th");
  const w = td && n && n.nodeType === 3 && td.contains(n) && [...n.data.matchAll(/[\p{L}\p{N}_]+(?:['’][\p{L}\p{N}_]+)*/gu)].find(m => m.index <= o && m.index + m[0].length >= o); if (!w) return null;
  return source(view, el, td, w[0], ...nthIn(td, n, w.index, w[0]));
}
/** Words that begin at a place in a cell: how many of the same stand before them, and how many the cell has. */
function nthIn(td, n, o, words) { const g = document.createRange(); g.setStart(td, 0); g.setEnd(n, o); return [String(g).split(words).length - 1, td.textContent.split(words).length - 1]; }
/** Choose from a to b in the source, open what they stand in, and give the text the keyboard. */
function goTo(view, a, b) {
  view.focus();
  view.dispatch({ selection: EditorSelection.single(a, b), effects: [setHold.of(undefined), setFocus.of(true)], scrollIntoView: true, userEvent: "select" });
}
/** Where a place in a drawing stands in its source: from, to. With words, those words when its cell has them `of` times, the one after `nth` others; else from is to. */
function source(view, el, at, words, nth = 0, of = 1) {
  const { sc, own } = view.state.field(live), p = view.posAtDOM(el), b = asOne(sc.drawn.find(b => p >= b.from && p <= b.to), own); if (!b) return null;
  const td = at.closest("td,th"), line = b.kind === "table" && td && b.text[td.tagName === "TH" ? 0 : td.parentElement.sectionRowIndex + 2];
  if (!line) { const x = b.text[b.text.length > 2 && b.kind !== "table" ? 1 : 0], q = x.at + x.t.length; return [q, q]; }
  const c = spans(line.t, line.own)[td.cellIndex], i = words && c ? wordsIn(line.t.slice(c.from, c.to), words, nth, of) : -1, q = line.at + (i >= 0 ? c.from + i : c ? c.to : line.t.trimEnd().length);
  return [q, i < 0 ? q : q + words.length];
}
// Words chosen in a drawing aren't the editor's own selection, so a key would do its work where the caret was last. It goes to the same words in the source; when they can't be told apart there, it only opens the source. Over several cells the chosen words go from each, and a letter goes into the first.
function picked(view, e) {
  const s = getSelection(), at = inDrawing(view), el = at && at.closest(".lmd-draw");
  if (!el || !(/^(Backspace|Delete|Enter|Tab)$/.test(e.key) || e.key.length === 1 && (typed(e) || /^[bikvx]$/i.test(e.key)))) return false;
  const g = s.getRangeAt(0), cell = n => (n.nodeType === 1 ? n : n.parentElement).closest("td,th"), a = cell(g.startContainer), z = cell(g.endContainer), words = String(s).trim();
  if (el.dataset.kind === "table" && a !== z && el.contains(a) && el.contains(z)) {
    const cut = /^x$/i.test(e.key) && !typed(e), put = typed(e) || /^v$/i.test(e.key);
    grid.get(view).over(el, g, a, cut || put || /^(Backspace|Delete)$/.test(e.key), cut && copy); if (!put) e.preventDefault(); return !put;
  }
  const p = source(view, el, at, words, ...a && a === z && words ? nthIn(a, g.startContainer, g.startOffset, words) : []); if (!p) return false;
  goTo(view, p[0], p[1]);
  if (p[0] === p[1]) e.preventDefault();
  return p[0] === p[1];
}
/** Copy this text in place of what is chosen on the page. Says whether that worked. */
function copy(text) {
  let done = false; const f = e => { e.preventDefault(); e.stopImmediatePropagation(); e.clipboardData.setData("text/plain", text); done = true; };
  addEventListener("copy", f, true); try { document.execCommand("copy"); } finally { removeEventListener("copy", f, true); } return done;
}
/** The element in a drawing where the browser's selection begins, or null. */
function stands(view) {
  const n = getSelection()?.anchorNode, at = n && (n.nodeType === 1 ? n : n.parentElement);
  const d = at && at.closest(".lmd-draw"); return d && view.dom.contains(d) && !at.closest(".lmd-cell") ? at : null;
}
/** The same, when words are chosen there. */
const inDrawing = view => getSelection()?.isCollapsed ? null : stands(view);
/** Words chosen in a drawing are the browser's own. The editor knows that when it hears of them, but not when it measures, nor just after the keyboard came to the text: there it took them for its caret, or put its caret back while the mouse still chose. */
function leaveDrawings(view) {
  const { observer, docView } = view, read = observer.readSelectionRange, write = docView.updateSelection;
  observer.readSelectionRange = () => { const was = observer.selectionChanged, now = read.call(observer); if (now && !was && stands(view)) observer.selectionChanged = false; return now; };
  docView.updateSelection = (...a) => { if (view.state.field(live).hold === undefined || !stands(view)) write.apply(docView, a); };
}
const typed = e => e.key.length === 1 && (!e.ctrlKey && !e.metaKey || e.ctrlKey && e.altKey);   // a key that writes something; Ctrl+Alt is how AltGr arrives
/** Whole lines chosen, from the start of one to the start of another: from, to, and the first of them. The first line's mark goes with it, the mark of the line after them stays. */
function lines(sc, s) {
  const a = rowAt(sc, s.from), z = rowAt(sc, s.to);
  return a !== z && s.from <= a.start && (s.to === z.start || s.to === z.from) ? { from: a.from, to: z.from, a } : null;
}

const HIDE = Decoration.replace({}), DIM = Decoration.mark({ class: "lmd-mark" }), LOOK = {
  b: Decoration.mark({ class: "lmd-strong" }), i: Decoration.mark({ class: "lmd-em" }), s: Decoration.mark({ class: "lmd-del" }),
  code: Decoration.mark({ class: "lmd-code1" }), link: Decoration.mark({ class: "lmd-link" }), fn: Decoration.mark({ class: "lmd-fn" }), math: Decoration.mark({ class: "lmd-src1" }),
};
const lineOf = new Map();
function lineDeco(cls, r) {   // the same look is the same object: the editor then sees at once that nothing changed
  const lv = /^h[1-6]$/.test(r.kind) ? +r.kind[1] : 0, key = cls + "|" + r.d + "|" + r.q + "|" + r.ql;
  let d = lineOf.get(key);
  if (!d) {
    const attributes = {};
    if (r.d || r.q) attributes.style = `--d:${r.d};--q:${r.q};--ql:${r.ql}`;
    if (lv) { attributes.role = "heading"; attributes["aria-level"] = String(Math.min(lv + 1, 6)); }   // one level down, as markdown.js does: the page around it owns the h1
    lineOf.set(key, d = Decoration.line({ class: cls, attributes }));
  }
  return d;
}

/** near: the selection whose marks are shown, or null when the text doesn't have the keyboard (then everything is finished text). raw: a place in the table shown as its text. own: the words of the cell being typed in. */
function build(sc, near, raw, own) {
  const out = [], { rows } = sc, main = near && near.main;
  const inside = (a, b) => !!main && main.from >= a && main.to <= b;
  const text = b => isRaw(b, raw) || !main.empty && !cellFor(sc, null, main, own) && !(main.from === b.from && main.to === b.to);   // a table is typed in cell by cell. Words chosen over several cells show its text
  const openB = new Set(sc.drawn.filter(b => inside(b.from, b.to) && (b.kind !== "table" || text(b)))), openC = new Set(sc.codes.filter(c => inside(c.from, c.to)));
  for (const r of rows) {
    const b = r.block;
    if (b && !openB.has(b)) { if (r.n === b.a) out.push(Decoration.replace({ widget: new Drawn(b, false), block: true }).range(b.from, b.to)); continue; }
    const cls = [], li = r.marks.filter(m => m.k === "li");
    if (r.d || r.q) cls.push("lmd-in"); if (r.q) cls.push("lmd-q");
    if (/^h[1-6]$/.test(r.kind)) cls.push("lmd-h", "lmd-" + r.kind);
    else if (r.kind === "code" || r.kind === "open" || r.kind === "shut") {
      cls.push("lmd-code"); if (r.n === r.code.a) cls.push("lmd-code-a"); if (r.n === r.code.z) cls.push("lmd-code-z"); if (r.kind !== "code") cls.push("lmd-fence");
    }
    else if (r.kind === "src") { cls.push("lmd-srcline"); if (b && r.n === b.a) cls.push("lmd-src-a"); if (b && r.n === b.z) cls.push("lmd-src-z"); }
    else if (r.kind === "hr") cls.push("lmd-hr");
    else if (r.kind === "foot") cls.push("lmd-foot");
    else if (r.kind === "blank" && !li.length && r.n < rows.length - 1 && !(r.n && rows[r.n - 1].kind === "blank" && !rows[r.n - 1].marks.some(m => m.k === "li"))) cls.push("lmd-gap");
    if (li.length) cls.push("lmd-li");
    if (cls.length) out.push(lineDeco(cls.join(" "), r).range(r.from));
    if (r.start > r.from && r.kind !== "src" || li.length || r.kind === "src" && r.q) {   // its marks go out of sight; bullets, numbers and boxes are drawn
      const to = r.kind === "src" ? r.marks.length ? r.marks[r.marks.length - 1].to : r.from : r.start;
      if (to > r.from) out.push((li.length ? Decoration.replace({ widget: new Marks(li.map(m => m.item), sc.src.slice(r.start, Math.min(r.to, r.start + 120)).trim()) }) : HIDE).range(r.from, to));
    }
    if (r.tail && r.tail[1] > r.tail[0]) out.push((inside(r.tail[0], r.tail[1]) ? DIM : HIDE).range(r.tail[0], r.tail[1]));
    if (r.kind === "hr" && r.to > r.start && !inside(r.start, r.to)) out.push(Decoration.replace({ widget: new Rule() }).range(r.start, r.to));
    if (r.kind === "space" && r.to > r.start && !inside(r.start, r.to)) out.push(Decoration.replace({ widget: new Space(r.tall) }).range(r.start, r.to));
    if ((r.kind === "open" || r.kind === "shut") && r.to > r.start) out.push((openC.has(r.code) ? DIM : r.kind === "open" && r.code.info ? Decoration.replace({ widget: new Word(r.code.info.split(/\s/)[0]) }) : HIDE).range(r.start, r.to));
  }
  for (const b of openB) out.push(Decoration.widget({ widget: new Drawn(b, true), block: true, side: 1 }).range(b.to));
  for (const t of sc.toks) {
    const on = inside(t.from, t.to);
    if (t.k === "math") { if (on) out.push(LOOK.math.range(t.from, t.to)); else if (!sc.src.slice(t.from, t.to).includes("\n")) out.push(Decoration.replace({ widget: new Formula(t.tex, t.src) }).range(t.from, t.to)); continue; }
    if (LOOK[t.k]) out.push(LOOK[t.k].range(t.from, t.to));
    for (const [a, b] of t.marks) if (b > a && (on || !sc.src.slice(a, b).includes("\n"))) out.push((on ? DIM : HIDE).range(a, b));
    if (on && t.k === "link" && main.empty) out.push(Decoration.widget({ widget: new Open(t.src), side: 1 }).range(t.to));
  }
  return Decoration.set(out, true);
}

// ---- the editor's own state ----------------------------------------------------------------------------------------------------------------
const setFocus = StateEffect.define(), setHold = StateEffect.define(), setRaw = StateEffect.define(), quiet = Annotation.define();
/** The words of a table's cell: one line, where no mark makes a heading or a list. */
function oneLine(src) {
  const toks = []; words([{ t: src, at: 0 }], toks); toks.sort((a, b) => a.from - b.from || b.to - a.to);
  return { rows: [{ n: 0, from: 0, to: src.length, start: 0, qe: 0, kind: "p", d: 0, q: 0, ql: 0, marks: [], item: null, of: null, block: null, tail: null }], drawn: [], codes: [], toks, src };
}
const first = one => state => { const sc = (one ? oneLine : scan)(state.doc.toString()); return { sc, one, focus: false, hold: undefined, raw: null, own: null, deco: build(sc, null, null, null) }; };
const tableAt = (sc, p) => sc.drawn.find(b => b.kind === "table" && p >= b.from && p <= b.to);
/** Which table is shown as its text after a change: the one being typed by hand, until the caret leaves it. */
function rawAfter(v, sc, raw, t) {
  const { main } = t.newSelection, typing = t.docChanged && !t.annotation(fromCell) && (t.isUserEvent("input") && !t.isUserEvent("input.paste") || t.isUserEvent("delete"));
  if (raw == null && typing && tableAt(sc, main.head)) { let at = null; t.changes.iterChangedRanges(a => { at ??= a; }); if (!tableAt(v.sc, at)) raw = main.head; }
  const b = raw != null && tableAt(sc, raw); return b && main.from >= b.from && main.to <= b.to ? raw : null;
}
/** The words of the cell being typed in, until the caret leaves them. The cell says where they stand; a change by other means (Undo, a button) that stays in one cell leaves it one cell. */
function ownAfter(v, raw, t) {
  const { main } = t.newSelection; let own = t.annotation(fromCell) || v.own;
  if (t.docChanged && !t.annotation(fromCell)) {
    let a = Infinity, z = -1; t.changes.iterChangedRanges((x, y) => { a = Math.min(a, x); z = Math.max(z, y); });
    const b = asOne(tableAt(v.sc, a), v.own), p = b && z <= b.to && cellOf(b, a), q = p && cellOf(b, z), c = q && p.row === q.row && p.col === q.col && cellAt(b, p.row, p.col);
    own = c && { from: t.changes.mapPos(Math.min(c.from, a), -1), to: t.changes.mapPos(Math.max(c.to, z), 1) };
  }
  return own && raw == null && main.from >= own.from && main.to <= own.to ? own : null;
}
/** hold: the selection whose marks stay shown while the mouse button is down, so the words don't move under a drag. undefined: none. raw: a place in the table shown as its text, or null. one: this is the text of one cell. */
const live = StateField.define({
  create: first(false),
  update(v, t) {
    let { sc, one, focus, hold, raw, own } = v, again = t.docChanged || !!t.selection;
    if (t.docChanged) { sc = (one ? oneLine : scan)(t.newDoc.toString()); if (hold) hold = hold.map(t.changes); if (raw != null) raw = t.changes.mapPos(raw, 1); }
    for (const e of t.effects) { if (e.is(setFocus)) { focus = e.value; again = true; } if (e.is(setHold)) { hold = e.value; again = true; } if (e.is(setRaw)) { raw = e.value; again = true; } }
    if (again && hold === undefined) raw = rawAfter(v, sc, raw, t);
    if (again) own = ownAfter(v, raw, t);
    return again ? { sc, one, focus, hold, raw, own, deco: build(sc, hold !== undefined ? hold : focus ? t.newSelection : null, raw, own) } : v;
  },
  provide: f => EditorView.decorations.from(f, v => v.deco),
});
function rowAt(sc, p) {
  let a = 0, z = sc.rows.length - 1;
  while (a < z) { const m = (a + z + 1) >> 1; if (sc.rows[m].from <= p) a = m; else z = m - 1; }
  return sc.rows[a];
}
// The caret never stands before a bullet or a heading's # that is out of sight: what is typed there would break the mark.
const keepIn = EditorState.transactionFilter.of(t => {
  if (!t.selection && !t.docChanged) return t;
  const st = t.docChanged ? t.state : t.startState, { sc } = st.field(live), r = t.newSelection.main;
  if (t.newSelection.ranges.length > 1 || !r.empty && r.from === 0 && r.to === sc.src.length) return t;   // the whole text is the whole text
  const fix = p => { const w = rowAt(sc, p); return p < w.start && !w.block ? w.start : p; }, a = fix(r.anchor), b = fix(r.head);
  return a === r.anchor && b === r.head ? t : [t, { selection: EditorSelection.single(a, b), sequential: true }];
});

// ---- keys ---------------------------------------------------------------------------------------------------------------------------------
const put = (view, changes, anchor, head = anchor, event = "input") => { view.dispatch({ changes, selection: EditorSelection.single(anchor, head), scrollIntoView: true, userEvent: event }); return true; };
const rawBefore = (sc, item) => sc.src.slice(sc.rows[item.n].from, item.from);   // what stands before an item's bullet: its indentation, a quote's >
/** Take whole chosen lines away. */
function lift(view) { const w = lines(view.state.field(live).sc, view.state.selection.main); return !!w && put(view, { from: w.from, to: w.to }, w.from, undefined, "delete"); }
/** What is written over whole chosen lines stays a line of its own, after the first one's mark. */
function over(view) { const w = lines(view.state.field(live).sc, view.state.selection.main); if (w) view.dispatch({ selection: EditorSelection.single(w.a.start, w.to - 1), userEvent: "select" }); }
/** Inside a formula with a blank line, or none yet: those have no drawing, and an odd number of $$ stands above. */
const openMath = (sc, r) => sc.rows.slice(0, r.n).filter(w => !w.block && !w.code && sc.src.slice(w.start, w.to).trim() === "$$").length % 2 === 1;
/** The start of a line that goes on inside the same item or quote. */
function carry(sc, r) {
  let s = sc.src.slice(r.from, r.start);
  for (const m of r.marks) if (m.k === "li" && m.item.task) s = s.slice(0, m.item.text - r.from) + s.slice(m.item.start - r.from);
  else if (m.k === "h") s = s.slice(0, m.from - r.from);
  return s.replace(/[^>\s]/g, " ");
}
/** The start of a new item after this one. */
const nextItem = (sc, it) => rawBefore(sc, it).replace(/[^>\s]/g, " ") + (it.ord ? it.num + 1 + it.mark.slice(-1) : it.mark) + " " + (it.task ? "[ ] " : "");

function enter(view) {
  const { state } = view, { sc } = state.field(live), { main: s } = state.selection, r = rowAt(sc, s.from), line = sc.src.slice(r.start, r.to);
  const nl = t => put(view, { from: s.from, to: s.to, insert: "\n" + t }, s.from + 1 + t.length);
  if (r.kind === "open" && !r.code.shut && s.empty && s.head === r.to) {   // an open code block gets its end at once, or the rest of the text would turn into code
    const c = carry(sc, r); return put(view, { from: s.head, insert: "\n" + c + "\n" + c + r.code.tick }, s.head + 1 + c.length);
  }
  if (s.empty && s.head === r.to && line.trim() === "$$" && !r.block && !openMath(sc, r)) { const c = carry(sc, r); return put(view, { from: s.head, insert: "\n" + c + "\n" + c + "$$" }, s.head + 1 + c.length); }
  if (["open", "code", "shut"].includes(r.kind)) return nl(carry(sc, r) + (r.kind === "code" ? line.match(/^[ \t]*/)[0].slice(0, Math.max(0, s.from - r.start)) : ""));
  if (r.block && r.block.kind === "table" && r.n === r.block.a + 1 && r.n === r.block.z && s.empty && s.head === r.to) {   // the line under a heading is finished: its first row comes, and the caret goes into it
    const head = "\n" + carry(sc, r) + "|"; view.dispatch({ changes: { from: s.head, insert: head + "  |".repeat(colsOf(r.block)) }, selection: { anchor: s.head + head.length + 1 }, effects: setRaw.of(null), scrollIntoView: true, userEvent: "input" }); return true;
  }
  if (r.kind === "src") return nl(carry(sc, r));
  const bare = s.empty && !line.trim(), last = r.marks[r.marks.length - 1];
  if (bare && last && last.k === "li") return last.item.up && last.item.up.n !== r.n ? shift(view, last.item, -1) : leave(view, sc, r, last.from);
  if (bare && last && last.k === "q") return leave(view, sc, r, last.from);
  if (last && last.k === "h" && s.empty && s.head === r.start && line) return put(view, { from: last.from, insert: "\n" + sc.src.slice(r.from, last.from).replace(/[^>\s]/g, " ") }, s.head + 1 + last.from - r.from);
  if (bare && r.to === r.from) return nl("");   // a blank line between an item's paragraphs
  if (r.of || r.item) return nl(nextItem(sc, r.item || r.of));
  return nl(r.q ? carry(sc, { ...r, marks: r.marks.filter(m => m.k !== "h") }) : "");
}
// An empty item or quote line ends the list: its mark goes, and a blank line stays between the list and what comes next.
function leave(view, sc, r, from) {
  const keep = sc.src.slice(r.from, from), above = r.n && !sc.rows[r.n - 1].kind.startsWith("blank"), t = above ? keep.trimEnd() + "\n" + keep : keep;
  return put(view, { from: r.from, to: r.to, insert: t }, r.from + t.length);
}
function softBreak(view) {   // Shift+Enter: a new line in the same item
  const { sc } = view.state.field(live), { main: s } = view.state.selection, r = rowAt(sc, s.from), c = r.kind[0] === "h" && r.kind !== "hr" ? "" : carry(sc, r);
  return put(view, { from: s.from, to: s.to, insert: "\n" + c }, s.from + 1 + c.length);
}
function backspace(view) {
  const { state } = view, { sc } = state.field(live), { main: s } = state.selection;
  if (!s.empty) return lift(view);
  const r = rowAt(sc, s.head), up = sc.rows[r.n - 1];
  if (r.start === r.from && s.head === r.from && up && up.block && r.block !== up.block && r.to > r.from) return put(view, [], up.to, up.to, "select");   // into the table above, not joined to its last row
  if (s.head !== r.start || r.start === r.from || r.kind === "src") return false;
  const m = r.marks[r.marks.length - 1];
  if (!m || m.to < r.start) return put(view, { from: m ? m.to : r.from, to: r.start }, m ? m.to : r.from, undefined, "delete");
  if (m.k === "li" && m.item.up && m.item.up.n !== r.n) return shift(view, m.item, -1);
  return put(view, { from: m.from, to: r.start }, m.from, undefined, "delete");
}
function del(view) {
  const { state } = view, { sc } = state.field(live), { main: s } = state.selection, r = rowAt(sc, s.head), next = sc.rows[r.n + 1];
  if (!s.empty) return lift(view);
  if (s.head !== r.to || !next || r.block && r.block === next.block) return false;
  if (next.block) return r.to === r.from ? put(view, { from: r.from, to: next.from }, r.from, undefined, "delete") : put(view, [], next.from, undefined, "select");
  return next.start > next.from ? put(view, { from: s.head, to: next.start }, s.head, undefined, "delete") : false;
}
/** Back to the start of the line on the screen, not over the line's mark. */
function backAll(view) {
  const { sc } = view.state.field(live), { main: s } = view.state.selection, r = rowAt(sc, s.head); if (!s.empty || s.head <= r.start) return backspace(view);
  const a = Math.max(r.start, view.moveToLineBoundary(s, false).head); return put(view, { from: a, to: s.head }, a, undefined, "delete");
}
// In or out one level, with everything under the item.
function shift(view, its, by) {
  const { state } = view, { sc } = state.field(live), ch = [];
  for (const it of [its].flat()) { const m = moves(sc, it, by); if (!m) { if (!ch.length) return true; continue; } ch.push(...m); }
  const set = state.changes(ch), s = state.selection.main;
  view.dispatch({ changes: set, selection: EditorSelection.single(set.mapPos(s.anchor, 1), set.mapPos(s.head, 1)), scrollIntoView: true, userEvent: "input" });
  return true;
}
/** The changes that move one item, or null when it can't go there. */
function moves(sc, it, by) {
  const r = sc.rows[it.n], qe = r.qe > it.from ? r.from : r.qe, col = it.from - qe;
  const to = by > 0 ? it.prev && it.prev.n !== it.n ? it.prev.from - Math.min(it.prev.from, sc.rows[it.prev.n].qe) + it.prev.mark.length + 1 : -1 : it.up ? it.up.from - Math.min(it.up.from, sc.rows[it.up.n].qe) : -1;
  if (to < 0) return null;
  const inIt = w => { for (let k = w.of; k; k = k.up) if (k === it) return true; return false; };
  const ch = [{ from: qe, to: it.from, insert: " ".repeat(to) }], d = to - col;
  if (it.ord && by > 0 && !sc.rows.some(w => w.item && w.item.up === it.prev && w.item.ord)) ch.push({ from: it.from, to: it.from + it.mark.length, insert: "1" + it.mark.slice(-1) });
  for (let n = it.n + 1; n < sc.rows.length; n++) {
    const w = sc.rows[n];
    if (w.kind === "blank" && !w.item) continue;
    if (!inIt(w)) break;
    const at = r.q ? Math.min(w.qe, w.from + (qe - r.from)) : w.from;   // after a quote's >
    if (d > 0) ch.push({ from: at, insert: " ".repeat(d) }); else { const n = Math.min(-d, /^ */.exec(sc.src.slice(at, w.to))[0].length); if (n) ch.push({ from: at, to: at + n }); }
  }
  return ch;
}
const tab = by => view => {
  const { sc } = view.state.field(live), { main: s } = view.state.selection, r = rowAt(sc, s.head), a = rowAt(sc, s.from), z = rowAt(sc, s.to);
  if (a !== z) {   // several lines: every item in them, each with what is under it
    const its = [], under = it => { for (let k = it.up; k; k = k.up) if (its.includes(k)) return true; return false; };
    for (const w of sc.rows.slice(a.n, z.n + (s.to > z.start ? 1 : 0))) { const it = w.item || (w === a ? w.of : null); if (it && !w.code && !w.block && !its.includes(it) && !under(it)) its.push(it); }
    return its.length ? shift(view, its, by) : false;
  }
  if (["open", "code", "shut", "src"].includes(r.kind) || !(r.item || r.of)) return false;   // elsewhere Tab leaves the text, as in any field
  return shift(view, r.item || r.of, by);
};
/** Ctrl+B, Ctrl+I: put the marks around the words, or take them away. Several lines get them each, since a mark doesn't run from one paragraph to the next. */
const wrap = (mark, k) => view => {
  const { state } = view, { sc } = state.field(live); let { from, to } = state.selection.main;
  const on = sc.toks.find(t => t.k === k && t.from <= from && t.to >= to && t.marks.length === 2);
  if (on) { const set = state.changes(on.marks.map(([from, to]) => ({ from, to }))); view.dispatch({ changes: set, userEvent: "input" }); return true; }
  if (from === to) { const w = state.wordAt(from); if (w) ({ from, to } = w); }
  if (from === to) return put(view, { from, insert: mark + mark }, from + mark.length);
  const ch = [], one = [];
  for (let r = rowAt(sc, from); r && r.from <= to; r = sc.rows[r.n + 1]) {
    if (["open", "code", "shut", "src", "hr", "space"].includes(r.kind)) continue;
    let a = Math.max(from, r.start), b = Math.min(to, r.to);
    while (a < b && /\s/.test(sc.src[a])) a++; while (b > a && /\s/.test(sc.src[b - 1])) b--;
    if (b > a) { ch.push({ from: a, insert: mark }, { from: b, insert: mark }); one.push(a, b); }
  }
  if (!ch.length) return true;
  const set = state.changes(ch);
  view.dispatch({ changes: set, selection: EditorSelection.single(set.mapPos(one[0], 1), set.mapPos(one[one.length - 1], -1)), userEvent: "input" });
  return true;
};
function link(view) {   // Ctrl+K: [words](address), the caret where the address goes
  const { state } = view; let { from, to } = state.selection.main;
  if (from === to) { const w = state.wordAt(from); if (w) ({ from, to } = w); }
  const t = state.sliceDoc(from, to); if (t.includes("\n")) return true;
  const s = "[" + t + "]()"; return put(view, { from, to, insert: s }, t ? from + s.length - 1 : from + 1);
}
const toEnd = (extend) => view => {   // Left from the first letter goes to the end of the line above, over the marks
  const { sc } = view.state.field(live), { main: s } = view.state.selection, r = rowAt(sc, s.head);
  if (!extend && !s.empty || s.head !== r.start || r.start === r.from || !r.n || r.block) return false;
  view.dispatch({ selection: EditorSelection.single(extend ? s.anchor : r.from - 1, r.from - 1), scrollIntoView: true, userEvent: "select" }); return true;
};
const upDown = by => view => {   // Up and Down go into a drawing's source, line by line, instead of over it
  const { sc } = view.state.field(live), { main: s } = view.state.selection; if (!s.empty) return false;
  const r = rowAt(sc, s.head), to = view.moveVertically(s, by > 0).head;
  const b = sc.drawn.find(b => b !== r.block && (by > 0 ? b.from > s.head && b.from <= to : b.to < s.head && b.to >= to) && (by > 0 ? b.a === r.n + 1 : b.z === r.n - 1));
  if (!b || rowAt(sc, to) === r) return false;
  if (b.kind === "table" && grid.get(view)?.from(b, by, view.coordsAtPos(s.head)?.left ?? 0)) return true;
  return put(view, [], by > 0 ? b.from : b.to, undefined, "select");
};
const KEYS = [
  { key: "Enter", run: enter, shift: softBreak }, { key: "Backspace", run: backspace, shift: backspace }, { key: "Delete", run: del },
  { key: "Mod-Backspace", mac: "Alt-Backspace", run: backspace }, { key: "Mod-Delete", mac: "Alt-Delete", run: del }, { mac: "Mod-Backspace", run: backAll },
  { key: "Tab", run: tab(1), shift: tab(-1) }, { key: "Mod-b", run: wrap("**", "b") }, { key: "Mod-i", run: wrap("*", "i") }, { key: "Mod-k", run: link },
  { key: "ArrowLeft", run: toEnd(false), shift: toEnd(true) }, { key: "Mod-ArrowLeft", mac: "Alt-ArrowLeft", run: toEnd(false), shift: toEnd(true) },
  { key: "ArrowDown", run: upDown(1) }, { key: "ArrowUp", run: upDown(-1) },
  { key: "Mod-z", run: undo, preventDefault: true }, { key: "Mod-y", mac: "Mod-Shift-z", run: redo, preventDefault: true }, { key: "Mod-Shift-z", run: redo, preventDefault: true },
];

// An end typed by hand takes the place of the one Enter put there, or what follows would turn into code.
const oneEnd = EditorView.inputHandler.of((view, from, to, text) => {
  const { sc } = view.state.field(live), r = rowAt(sc, from), z = sc.rows[r.n + 1], own = w => sc.src.slice(w.start, w.to).trim();
  if (!z || to > r.to || !/[`~$]$/.test(text)) return false;
  const now = (sc.src.slice(r.start, from) + text + sc.src.slice(to, r.to)).trim();
  if (now !== own(z) || !/^(`{3,}|~{3,}|\$\$)$/.test(now)) return false;
  if (!(r.kind === "code" ? r.code.shut && r.code.z === z.n : r.block ? r.block.kind !== "table" && r.block.z === z.n : now === "$$" && openMath(sc, r))) return false;
  view.dispatch({ changes: [{ from, to, insert: text }, { from: r.to, to: z.to }], selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: "input.type" });
  return true;
});
const MARKED = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]|^ {0,3}#{1,6}[ \t]/;   // text that brings a line's mark along
const take = cut => (e, view) => {   // with nothing chosen nothing is taken; whole lines go with their marks
  const { main: s } = view.state.selection, w = lines(view.state.field(live).sc, s);
  if (s.empty) { e.preventDefault(); return true; }
  if (!w || !e.clipboardData) return false;
  e.preventDefault(); e.clipboardData.clearData(); e.clipboardData.setData("text/plain", view.state.sliceDoc(w.from, w.to));
  return cut ? put(view, { from: w.from, to: w.to }, w.from, undefined, "delete.cut") : true;
};
function paste(e, view) {
  const { state } = view, { sc } = state.field(live), { main: s } = state.selection, r = rowAt(sc, s.from), w = lines(sc, s), was = state.sliceDoc(s.from, s.to);
  const t = (e.clipboardData?.getData("text/plain") || "").replace(/\r\n?/g, "\n"), full = t.endsWith("\n"), url = t.trim(), raw = !!(r.code || r.block);
  const set = (from, to, insert) => { e.preventDefault(); return put(view, { from, to, insert }, from + insert.length, undefined, "input.paste"); };
  if (!t) return false;
  // an address pasted over chosen words makes them a link
  if (!s.empty && !raw && /^https?:\/\/[^\s)]+$/.test(url) && !/[\n[\]]|^https?:/.test(was) && !sc.toks.some(k => /^(code|math|link)$/.test(k.k) && k.from < s.to && k.to > s.from)) return set(s.from, s.to, "[" + was + "](" + url + ")");
  const at = state.field(live).one ? null : w ? w.a : s.from === r.start ? r : null;
  if (!raw && at && MARKED.test(t)) {   // its mark takes the place of the line's own
    const m = at.marks[at.marks.length - 1], own = !m || m.k === "q" ? at.start : m.k === "li" ? m.item.from : m.from;
    const text = t.replace(/\n(?=[^\n])/g, "\n" + sc.src.slice(at.from, own).replace(/[^>\s]/g, " "));
    if (w) return set(own, full ? w.to : w.to - 1, text);
    return full && s.to < rowAt(sc, s.to).to ? set(own, s.to, text + sc.src.slice(at.from, at.start)) : set(own, s.to, full ? text.slice(0, -1) : text);
  }
  return w ? set(w.a.start, full ? w.to : w.to - 1, t) : false;
}
/** Ctrl+click opens a link, as in other editors. */
function follow(e, view) {
  if (e.button || !(e.ctrlKey || e.metaKey) || !e.target.closest(".lmd-link")) return false;
  const p = view.posAtCoords({ x: e.clientX, y: e.clientY }), t = p != null && view.state.field(live).sc.toks.find(t => t.k === "link" && t.from <= p && t.to >= p), a = t && door(t.src); if (!a) return false;
  e.preventDefault(); a.hidden = true; view.dom.append(a); a.click(); a.remove(); return true;
}
const mouse = EditorView.domEventHandlers({ copy: take(false), cut: take(true), paste, mousedown: follow, drop: (e, view) => !!grid.get(view)?.drop(e) });
/** Where a choice from a to b ends. One that takes a drawing's last row with its line end ends with that row: a letter further on the drawing closes, and the choice can't be seen. */
const lastRow = (sc, a, b) => sc.drawn.some(d => a >= d.from && a <= d.to && b === d.to + 1) ? b - 1 : b;
let pressed = null;   // the word under the last first press in a text or a cell: its editor, from, to, and the text it stood in
/** Signs show and hide right after a click, so the second press can have other text under it, or a cell that got shorter can end above it: then this is the word that the first one was on, [from, to, editor]. For a third press: when another row is under it. */
function met(view, e) {
  const { pos: p, assoc } = view.posAndSideAtCoords({ x: e.clientX, y: e.clientY }, false), { doc } = view.state, on = w => p > w.from && p < w.to || p === w.from && assoc > 0 || p === w.to && assoc < 0;
  if (e.detail < 2) { const w = !view.contentDOM.contains(e.target.closest(".lmd-draw")) && view.state.wordAt(p); if (w && on(w)) pressed = { view, from: w.from, to: w.to, doc }; return null; }
  const w = pressed; if (!w || w.view.state.doc !== w.doc || !w.view.dom.isConnected || e.shiftKey) return null;
  return w.view === view && (e.detail > 2 ? doc.lineAt(p).from === doc.lineAt(w.from).from : on(w)) ? null : [w.from, w.to, w.view];
}
/** Under a drawing that ends the text, and over one that begins it, a press makes an empty line to write on. The text's end or beginning is in the drawing there. */
function room(view, e) {
  const { firstElementChild: a, lastElementChild: z } = view.contentDOM, { drawn } = view.state.field(live).sc, end = view.state.doc.length;
  const at = e.clientY > z.getBoundingClientRect().bottom && drawn.some(b => b.to === end) ? end : e.clientY < a.getBoundingClientRect().top && drawn.some(b => !b.from) ? 0 : -1;
  if (at >= 0) view.dispatch({ changes: { from: at, insert: "\n\n" }, selection: { anchor: at && at + 2 }, userEvent: "input" });
}
/** While the mouse button is down everything stays as it was drawn, so nothing moves away under a click or a drag. */
function press(view, e) {
  if (e.detail < 2) { opened.delete(view); pressed = null; }
  let o = e.detail > 1 && !e.button && opened.get(view); const cell = e.target.closest(".lmd-cell");
  if (cell && cell !== view.dom && !(o && e.detail === 2)) return;   // the cell with the caret sees to its own
  again(view);   // the click is placed by the heights of this moment
  if (!e.button) o ||= met(view, e);
  if (o) { e.preventDefault(); e.stopImmediatePropagation(); const v = o[2] || view, end = v.state.doc.length, l = v.state.doc.lineAt(Math.min(o[0], end)); return e.detail > 2 ? goTo(v, l.from, lastRow(v.state.field(live).sc, l.from, Math.min(l.to + 1, end))) : goTo(v, o[0], o[1]); }   // three: the whole row with its line end, as the library does in other text
  if (e.button || view.state.field(live).hold !== undefined) return;
  if (grid.get(view) && !e.shiftKey) room(view, e);
  const { focus } = view.state.field(live);
  view.dispatch({ effects: setHold.of(focus ? view.state.selection : null) });
  const up = () => { removeEventListener("mouseup", up, true); removeEventListener("dragend", up, true); setTimeout(go); }, go = () => {
    if (!view.dom.isConnected) return;
    const s = getSelection(), words = inDrawing(view) && [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];
    const { anchor: a, head: b, from, to } = view.state.selection.main, z = lastRow(view.state.field(live).sc, from, to);
    view.dispatch({ effects: setHold.of(undefined), ...z < to && { selection: EditorSelection.single(Math.min(a, z), Math.min(b, z)) } }); if (words && words[0].isConnected && words[2].isConnected) s.setBaseAndExtent(...words);   // a change puts the editor's caret back: the words chosen in a drawing stay chosen
  };
  addEventListener("mouseup", up, true); addEventListener("dragend", up, true);
}
// Whether the text has the keyboard, read again a moment after it came or went: the library's own report is lost when it goes and comes straight back, as in a tap on a formula.
const keyboard = (_, view) => { setTimeout(() => { const on = view.hasFocus; if (on !== view.state.field(live).focus) view.dispatch({ effects: setFocus.of(on) }); }, 10); return false; };
// Whole lines copied from their first letter take that line's # or - with them.
const copied = EditorView.clipboardOutputFilter.of((t, state) => {
  const { main: s } = state.selection, r = rowAt(state.field(live).sc, s.from);
  return !s.empty && s.from === r.start && s.to > r.to && r.start > r.from ? state.sliceDoc(r.from, r.start) + t : t;
});

const LINES = /(?<=\n)/, WORDS = /(?<=[^\p{L}\p{N}_])|(?=[^\p{L}\p{N}_])/u;
/** What differs between two texts, line by line and in a changed line word by word, so a change in two places leaves the caret and Undo between them alone. at: where both begin in the whole text. */
export function changesOf(was, text, at = 0, by = LINES) {
  let a = 0, z = 0; const n = Math.min(was.length, text.length);
  while (a < n && was[a] === text[a]) a++;
  while (z < n - a && was[was.length - 1 - z] === text[text.length - 1 - z]) z++;
  const old = was.slice(a, was.length - z), neu = text.slice(a, text.length - z), x = old.split(by), y = neu.split(by), N = x.length, M = y.length, W = M + 1; at += a;
  if (!old || !neu || by === WORDS && N * M < 2 || N * M > (by === LINES ? 1.6e7 : 1e6)) return old || neu ? [{ from: at, to: at + old.length, insert: neu }] : [];
  const L = new Uint16Array((N + 1) * W), out = [];   // L: how many lines, or words, the rests of both still share
  for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) L[i * W + j] = x[i] === y[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  let i = 0, j = 0, p = 0, from = 0, ins = "";
  const cut = () => { const o = old.slice(from, p); if (by === LINES) out.push(...changesOf(o, ins, at + from, WORDS)); else if (o !== ins) out.push({ from: at + from, to: at + p, insert: ins }); };
  while (i < N || j < M) {
    if (i < N && j < M && x[i] === y[j]) { cut(); p += x[i].length; from = p; ins = ""; i++; j++; }
    else if (j >= M || i < N && L[(i + 1) * W + j] >= L[i * W + j + 1]) p += x[i++].length;
    else ins += y[j++];
  }
  cut(); return out;
}

const WHOLE = 4000;   // up to this many lines the whole text is on the page, so the browser's own Find sees every word; past it, what is near the screen

/** The live text. o: text; label; onInput() after the person's own edits; onKey(e) before the editor's keys, true or preventDefault when it took it.
 *  Returns { el, ta, view, swap(text), insert(from, to, text), caret(p, box), settle(), leave() }. ta is the editable element and answers as a textarea does. */
export function liveMd(o) {
  let cells = null;
  const mine = t => !!t.annotation(quiet);
  const view = new EditorView({
    state: EditorState.create({ doc: o.text, extensions: [
      live, keepIn, oneEnd, history(), EditorView.lineWrapping, copied, EditorState.lineSeparator.of("\n"), EditorView.clipboardInputFilter.of(t => t.replace(/\r\n?/g, "\n")),
      Prec.highest(EditorView.domEventHandlers({ keydown: (e, view) => {
        if (!e.isComposing) { if (picked(view, e)) return true; if (cells.key(e)) return e.defaultPrevented; if (typed(e) || e.key === "Enter" && !e.ctrlKey && !e.metaKey) over(view); }
        o.onKey(e); return e.defaultPrevented;
      } })), Prec.high(mouse), Prec.high(keymap.of(KEYS)), keymap.of(standardKeymap),
      EditorView.focusChangeEffect.of((_, on) => setFocus.of(on)), EditorView.domEventHandlers({ focus: keyboard, blur: keyboard }),
      EditorView.contentAttributes.of({ class: "wr-ta", spellcheck: "true", autocorrect: "on", autocapitalize: "sentences", writingsuggestions: "true", "aria-label": o.label }),
      EditorView.updateListener.of(u => { cells?.moved(u); if (u.docChanged && !u.transactions.some(mine)) o.onInput(); }),
    ] }),
  });
  const ta = view.contentDOM, box = view.scrollDOM, whole = () => { if (view.state.doc.lines <= WHOLE) { view.viewState.printing = true; view.requestMeasure(); } };
  whole(); addEventListener("afterprint", whole); ta.addEventListener("mousedown", e => press(view, e), true);
  const sizes = new ResizeObserver(() => again(view)); sizes.observe(ta);   // a narrower pane folds the lines anew
  leaveDrawings(view);
  cells = tableCells(view, { live, setHold, setRaw, setFocus, first, inDrawing, changesOf, carry, wrap, link, take, nthIn, paste, press, follow, keyboard, onKey: o.onKey, onAway: o.onAway || (() => {}), label: o.label }); grid.set(view, cells);

  /** Change only what differs, so the caret, the page's place and Undo stay. */
  function swap(text, notes = []) {
    const was = view.state.doc.toString(); if (was === text) return;
    view.dispatch({ changes: changesOf(was, text), annotations: [quiet.of(true), ...notes] });
  }
  const insert = (from, to, text) => put(view, { from, to, insert: text }, from + text.length);
  const own = (k, get, set) => Object.defineProperty(ta, k, { get, set, configurable: true, enumerable: false });
  const sel = () => view.state.selection.main, len = () => view.state.doc.length, cap = p => Math.max(0, Math.min(p, len()));
  own("value", () => view.state.doc.toString(), v => swap(String(v)));
  own("selectionStart", () => sel().from, p => ta.setSelectionRange(p, Math.max(p, sel().to)));
  own("selectionEnd", () => sel().to, p => ta.setSelectionRange(Math.min(p, sel().from), p));
  own("scrollTop", () => box.scrollTop, v => { box.scrollTop = v; }); own("scrollLeft", () => box.scrollLeft, v => { box.scrollLeft = v; });
  own("scrollHeight", () => box.scrollHeight); own("clientHeight", () => box.clientHeight); own("clientWidth", () => box.clientWidth);
  own("hidden", () => view.dom.hidden, v => { view.dom.hidden = v; });
  ta.setSelectionRange = (a, b) => view.dispatch({ selection: EditorSelection.single(cap(a), cap(b ?? a)) });
  ta.setRangeText = (t, a = sel().from, b = sel().to) => insert(cap(a), cap(b), t);
  let inside = false;   // in Safari the editor's own focus() calls this one again, with no options
  ta.focus = opt => { if (inside || opt && opt.preventScroll) return HTMLElement.prototype.focus.call(ta, opt); if (cells.focus()) return; inside = true; try { view.focus(); } finally { inside = false; } };
  ta.addEventListener("input", e => { if (!e.isTrusted) o.onInput(); });   // a script that set .value says so this way, as with a textarea
  return {
    el: view.dom, ta, view,
    /** A picked suggestion. In a table's row it stays on the line. */
    insert: (from, to, text) => insert(from, to, rowAt(view.state.field(live).sc, from).block?.kind === "table" ? text.replaceAll("\n", " ") : text),
    /** An edit made somewhere else, a version brought back: it isn't the person's typing, so Undo doesn't take it away. */
    swap: text => swap(text, [Transaction.addToHistory.of(false), isolateHistory.of("full")]),
    /** Where a place in the text stands on the screen, from the corner of box. */
    caret(p, from) { const c = cells.coords(cap(p)) || view.coordsAtPos(cap(p)) || ta.getBoundingClientRect(), b = from.getBoundingClientRect(); return { left: c.left - b.left, top: c.top - b.top, h: c.bottom - c.top }; },
    show: p => cells.show(cap(p)) || view.dispatch({ effects: EditorView.scrollIntoView(cap(p), { y: "center" }) }),
    /** Before the last save: what is half typed in a cell is finished. */
    settle() { cells.settle(); },
    leave() { cells.leave(); sizes.disconnect(); removeEventListener("afterprint", whole); view.destroy(); },
  };
}
