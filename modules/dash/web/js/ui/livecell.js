// Typing in a finished table on the document page (livemd.js). The cell with the caret holds an editor of its own, one row high. The text stays the one source:
// what is typed in the cell goes there at once and the text's caret stands where the cell's does, so Undo, saving and the suggestions need to know nothing of cells.
import { h, tr } from "../core/dom.js";
import { icon, scrim } from "./kit.js";
import { markdown, mdRules } from "./markdown.js";
import { mathScan } from "../rich/mathscan.js";
import { Annotation, EditorSelection, EditorState, EditorView, Prec, StateEffect, StateField, Transaction, isolateHistory, keymap, redo, standardKeymap, undo } from "../../vendor/codemirror/codemirror.js";

// ---- a table's text -----------------------------------------------------------------------------------------------------------------------
/** The cells of a table's line: a to z lies between two |, from to to are the words in it. own: where the words being typed stand, see asOne(). */
export const spans = (t, own) => (own ? around(t, ...own) : mdRules.cellsAt(t)).map(c => {
  const w = t.slice(c.a, c.z), n = w.trim().length, from = n ? c.a + w.search(/\S/) : Math.min(c.a + 1, c.z);
  return { ...c, from, to: from + n };
});
/** A line cut with the words from a to z as one cell, so that no ` or $ in them pairs with one outside. */
function around(t, a, z) {
  const left = t.slice(0, a), right = t.slice(z), m = right.search(/\S/);
  return [...mdRules.cellsAt(left), { a: left.trimEnd().length || a, z: m < 0 ? t.trimEnd().length : z + m }, ...mdRules.cellsAt(right).map(c => ({ a: c.a + z, z: c.z + z }))];
}
/** A table while the words own.from to own.to of one cell are being typed: what isn't closed there yet, like `co on the way to `code`, takes no other cell along. */
export function asOne(b, own) {
  const l = b && own && b.text.find((l, i) => i !== 1 && own.from >= l.at && own.to <= l.at + l.t.length); if (!l) return b;
  const a = own.from - l.at, z = own.to - l.at, w = l.t.slice(a, z), [pre, post] = w.trim() ? [/(^|\|)\s*$/, /^\s*(\||$)/] : [/\|\s*$/, /^\s*\|/];   // without words it is a cell only between two |
  if (w.trim() && mdRules.cellsAt("|" + w + " |").length !== 1 || !pre.test(l.t.slice(0, a)) || !post.test(l.t.slice(z))) return b;
  return { ...b, text: b.text.map(x => x === l ? { ...l, own: [a, z] } : x) };
}
/** What makes the signs that a cell's words leave open plain letters: [place, what goes in there]. shut: a | follows directly. A \ or an address at the end would take it along, so a space can go between them. */
function loose(w, shut) {
  const out = [], ms = mathScan(w);
  for (let i = 0; i < w.length; i++) {
    const m = ms.find(m => m.from === i), k = w[i];
    if (m) { const n = lone(w.slice(i, m.to)); if (n >= 0) out.push([i + n, "\\"]); i = m.to - 1; }   // a formula with one ` in it
    else if (k === "`" && w.includes("`", i + 1)) i = w.indexOf("`", i + 1);
    else if (k === "`" || k === "$" || k === "\\" && w[i + 1] === "(") { out.push([i, "\\"]); if (k === "\\") i++; }
    else if (k === "\\") i++;
  }
  if (shut && /\S$/.test(w)) out.push([w.length, " "]);
  return out;
}
/** What has to go into a line so that these are its cells, each a place from, to in it: [{ at, put, own }]. As little as will do, and in own before any other cell.
    bars: what may go before and after it. Without a | it is no row of a table, and a | at its beginning cuts off no cell. */
function rowOf(t, cs, own = [0, 0], bars = [["", ""], ["| ", " |"], ["| ", ""], ["", " |"]]) {
  const words = (c, list) => put(t.slice(c.from, c.to), list.flatMap(x => x.at >= c.from && x.at < c.to ? [{ ...x, at: x.at - c.from }] : [])).trim();
  const fits = ([a, z], list) => { const x = a + put(t, list) + z, now = spans(x); return x.includes("|") && now.length === cs.length && now.every((c, i) => x.slice(c.from, c.to) === words(cs[i], list)); };
  let list = [], ends = bars.find(e => fits(e, list));
  if (!ends) {
    list = cs.flatMap(c => loose(t.slice(c.from, c.to), t[c.to] === "|").map(([i, put]) => ({ at: c.from + i, put, own: c.from >= own[0] && c.to <= own[1] })));
    ends = bars.find(e => fits(e, list)); if (!ends) return [];
    for (const x of [...list.filter(x => !x.own), ...list.filter(x => x.own)]) { const less = list.filter(y => y !== x); if (fits(ends, less)) list = less; }
  }
  return [{ at: 0, put: ends[0] }, ...list, { at: t.length, put: ends[1] }].filter(x => x.put);
}
/** The same for the words at own, once they are finished, see asOne(). */
export const mends = (t, own) => rowOf(t, spans(t, own), own, [["", ""]]);
const put = (t, list) => list.reduceRight((t, x) => t.slice(0, x.at) + x.put + t.slice(x.at), t);
/** A table's text as it will be once the cell being typed in is finished. */
export const srcOf = b => b.text.map(l => l.own ? put(l.t, mends(l.t, l.own)) : l.t).join("\n");
export const colsOf = b => spans(b.text[0].t, b.text[0].own).length;
const lastRow = b => b.text.length - 2;
const mac = /Mac/.test(navigator.platform), android = /Android/.test(navigator.userAgent);   // there the editor makes its Backspace key out of beforeinput, so that must not be stopped
/** Cell col of a table's row in the text; row 0 is the heading. pre and post: what has to go in with the first letter so that it stays a cell. none: its row is too short to have it. */
export function cellAt(b, row, col) {
  const l = b.text[row && row + 1], cs = spans(l.t, l.own), c = cs[col], end = l.t.trimEnd().length;
  if (c) return { from: l.at + c.from, to: l.at + c.to, pre: !col && !/^\s*\|/.test(l.t) ? "| " : c.a === c.z ? " " : "", post: c.z === end ? " |" : c.from === c.z ? " " : "" };
  const shut = l.t[end - 1] === "|" && !(cs.length && cs[cs.length - 1].z === end);
  return { from: l.at + end, to: l.at + end, pre: (shut ? "" : " |") + "  |".repeat(col - cs.length) + " ", post: " |", none: true };
}
/** The cell a place in a table belongs to: row, col. One in the line under the heading belongs to the heading, one past the end of a row to its last cell, or to the first one it doesn't have. */
export function cellOf(b, p) {
  let i = b.text.length - 1; while (i && b.text[i].at > p) i--;
  const l = b.text[i], cs = spans(l.t, l.own), k = i === 1 ? 0 : cs.findIndex(c => p <= l.at + c.z);
  return { row: i < 2 ? 0 : i - 1, col: Math.max(0, Math.min(k < 0 ? cs.length : k, colsOf(b) - 1)) };
}
/** Changes to a table's cells, and what has to go in besides so that its cells stay the ones they were: with the words between them gone, the $ in $5 and the one in US$ would pair. k: the column that goes. */
export function apart(state, b, changes, k = -1) {
  const doc = changes.apply(state.doc);
  return changes.compose(EditorState.create({ doc }).changes(b.text.flatMap(l => {
    const at = changes.mapPos(l.at, -1), cs = spans(l.t, l.own).flatMap((c, i) => i === k ? [] : [{ from: changes.mapPos(l.at + c.from, 1) - at, to: changes.mapPos(l.at + c.to, -1) - at }]);
    return rowOf(doc.sliceString(at, changes.mapPos(l.at + l.t.length, 1)), cs).map(x => ({ from: at + x.at, insert: x.put }));
  })));
}
/** What takes column k out of a table. A row that ends before it stays as it is. */
export const without = (state, b, k) => apart(state, b, state.changes(b.text.flatMap(l => {
  const c = spans(l.t, l.own)[k], bar = c && l.t[c.z] === "|"; return c ? [{ from: l.at + (bar || !c.a ? c.a : c.a - 1), to: l.at + (bar ? c.z + 1 : c.z) }] : [];
})), k);
/** Is this table shown as text? raw is a place in the one that is. */
export const isRaw = (b, raw) => raw != null && raw >= b.from && raw <= b.to;
/** The cell a choice stands in, when it is a caret in a drawn table or lies within the words of one cell: b, row, col. own: the words being typed. */
export function cellFor(sc, raw, s, own) {
  const b = asOne(sc.drawn.find(b => b.kind === "table" && s.from >= b.from && s.to <= b.to), own); if (!b || isRaw(b, raw)) return null;
  const at = cellOf(b, s.from); if (s.empty || b.text.some(l => l.own) && s.from >= own.from && s.to <= own.to) return { b, ...at };
  const c = cellAt(b, at.row, at.col); return s.from >= c.from && s.to <= c.to ? { b, ...at } : null;
}
/** Where words drawn in a cell stand in its source: the ones after nth others, or -1 when the source hasn't them `of` times as the drawing has. */
export function wordsIn(src, words, nth = 0, of = 1) { const cuts = src.split(words); return cuts.length === of + 1 ? cuts.slice(0, nth + 1).join(words).length : -1; }
/** Where a ` stands that nothing closes, or -1. */
export function lone(t) {
  let at = -1;
  for (let i = 0; i < t.length; i++) if (t[i] === "\\" && at < 0) i++; else if (t[i] === "`") at = at < 0 ? i : -1;
  return at;
}
const line = t => t.replace(/\r\n?|[\n\t]/g, " "), cuts = t => mdRules.cellsAt("|" + t + " |").slice(0, -1).map(c => c.z - 1);   // where a | would cut the words of a cell
/** Words as a cell can hold them: one line, and no | that would cut it. */
export const oneCell = t => cuts(t = line(t)).reduceRight((t, i) => t.slice(0, i) + "\\" + t.slice(i), t);
/** What becomes of a cell's words after an edit: { s, head, ours }. ours: the \ that were put before a | here. parts: the places a deletion went up to. One half of a \| goes with the other, a | that would cut the words
    gets a \, and one of ours goes again when code or a formula has closed around it: in a formula \| is another sign. */
export function tidied(s, head, ours, parts = []) {
  const cut = p => { s = s.slice(0, p) + s.slice(p + 1); if (head > p) head--; ours = ours.flatMap(o => o === p ? [] : [o > p ? o - 1 : o]); };
  for (const p of parts.reverse()) cut(p);
  head = line(s.slice(0, head)).length; s = line(s); ours = ours.filter(p => s.slice(p, p + 2) === "\\|").sort((a, b) => a - b);
  for (const p of [...ours].reverse()) if (!cuts(s.slice(0, p) + s.slice(p + 1)).includes(p)) cut(p);
  for (const i of cuts(s).reverse()) { s = s.slice(0, i) + "\\" + s.slice(i); if (head > i) head++; ours = [...ours.map(o => o >= i ? o + 1 : o), i]; }
  return { s, head, ours };
}

// ---- the cell with the caret --------------------------------------------------------------------------------------------------------------
/** The ⋯ beside a drawn table. It stands outside the table's own box, which cuts off what is wider than the page. press gets true for a press by key. */
export function tableMore(press) {
  const n = h("span", { class: "lmd-more" },
    h("button", { type: "button", class: "btn", "data-kind": "icon", "aria-haspopup": "menu", "aria-expanded": "false", "aria-keyshortcuts": "Alt+F10", "aria-label": "Table options", title: "Table options", onclick: e => press(!e.detail) }, icon("more")));
  n.addEventListener("mousedown", e => e.preventDefault()); return n;   // the keyboard stays where it is
}

/** Marks a change of the text that came from the cell, and says where the cell's words stand after it: from, to. */
export const fromCell = Annotation.define();
const synced = Annotation.define();   // and one of the cell that came from the text

/** The cells of one text. kit: what livemd.js lends (its state and the keys that work in both). */
export function tableCells(view, kit) {
  const { live, setHold, setRaw } = kit, field = () => view.state.field(live), active = v => document.activeElement === v.contentDOM;
  let on = null, left = null, busy = false, home = null, lost = false, mid = false;   // mid: the next cell opened comes to the middle of the page, as the page was changed over and the caret didn't move. on: { el, td, row, col, from, to, pre, post, none, view, home, and for bar(): fresh, bar, held }; left: the words of a cell whose table went away before they were finished; lost: it went away under the keyboard; home: the column a run of Tab began in, where Enter goes on

  const tableOf = p => field().sc.drawn.find(b => b.kind === "table" && p >= b.from && p <= b.to), blockOf = el => asOne(tableOf(view.posAtDOM(el)), on);
  const elOf = b => [...view.contentDOM.querySelectorAll(":scope > .lmd-draw[data-kind=table]")].find(el => view.posAtDOM(el) === b.from);
  const tdOf = (el, row, col) => el.querySelector("table")?.rows[row]?.cells[col];

  /** Draw a table again cell by cell. Only what changed is touched, and the cell with the caret never. */
  function redraw(el, b, all) {
    const src = srcOf(b); if (!all && el._drawn === src) return;
    const cut = src => src.split("\n").filter((_, i) => i !== 1).map(l => spans(l).map(c => l.slice(c.from, c.to)));
    const old = cut(el._drawn), now = cut(src), box = el.querySelector("table"), rows = [...markdown(src).querySelector("table").rows], body = box.tBodies[0] || box.createTBody();
    el._drawn = src;
    rows.forEach((r, i) => {
      const was = box.rows[i]; if (!was) return void body.append(r);
      const cells = [...r.cells];
      cells.forEach((c, k) => { const td = was.cells[k]; if (!td) was.append(c); else if (!(on && on.td === td) && (td._stale || old[i]?.[k] !== now[i]?.[k])) td.replaceWith(c); });
      while (was.cells.length > cells.length) was.lastElementChild.remove();
    });
    while (box.rows.length > rows.length) box.deleteRow(-1);
  }

  // What is typed in the cell goes to the text.
  function send(trs, cv) {
    cv.update(trs); if (!on || on.view !== cv) return;
    for (const t of trs) {
      if (t.annotation(synced) || !t.docChanged && !t.selection) continue;
      const { from, to } = on, changes = [], s = t.newSelection.main;
      if (t.docChanged) {
        if (on.pre) changes.push({ from, insert: on.pre });
        t.changes.iterChanges((a, b, _c, _d, insert) => changes.push({ from: from + a, to: from + b, insert }));
        if (on.post) changes.push({ from: to, insert: on.post });
        on.from += on.pre.length; on.to = on.from + t.newDoc.length; on.pre = on.post = ""; on.none = false; if (on.last != null) on.last = t.changes.mapPos(on.last, -1);
      }
      busy = true;
      try { view.dispatch({ changes, selection: EditorSelection.single(on.from + s.anchor, on.from + s.head), annotations: fromCell.of({ from: on.from, to: on.to }), userEvent: t.annotation(Transaction.userEvent) || "select" }); }
      finally { busy = false; }
      if (!on || !on.el.isConnected) return place();
    }
  }
  // And what changed in the text comes to the cell.
  function bring(scroll) {
    const { view: cv, from, to } = on, was = cv.state.doc.toString(), text = view.state.sliceDoc(from, to), m = view.state.selection.main, s = cv.state.selection.main;
    const cap = p => Math.max(0, Math.min(p - from, text.length)), a = cap(m.anchor), b = cap(m.head);
    if (was !== text || s.anchor !== a || s.head !== b) cv.dispatch({ ...was !== text && { changes: kit.changesOf(was, text) }, selection: EditorSelection.single(a, b), annotations: synced.of(true), scrollIntoView: scroll });
  }
  /** Where the open cell stands after the text changed. A space just typed at its end is still being typed: it stays part of the cell. */
  function fit(b) {
    const c = cellAt(b, on.row, on.col), blank = (a, z) => !view.state.sliceDoc(a, z).trim();
    if (!(on.from <= c.from && on.to >= c.to && c.to > c.from && blank(on.from, c.from) && blank(c.to, on.to))) { on.from = c.from; on.to = c.to; }
    on.pre = c.pre; on.post = c.post; on.none = !!c.none;
  }

  /** The caret's cell gets the editor, whatever moved the caret. */
  function place(scroll = false) {
    if (lost) { lost = false; view.focus(); }
    const { sc, hold, raw, own } = field(), m = view.state.selection.main; if (hold !== undefined || busy) return;
    const still = !!on && m.from >= on.from && m.to <= on.to, was = left; left = null;
    if (!still && mend() || was && !own && mend(was)) return place(scroll);
    const mine = !!on && (!!menu || active(on.view)), keys = mine || active(view), c = keys && !kit.inDrawing(view) ? cellFor(sc, raw, m, still ? on : own) : null, el = c && elOf(c.b);
    if (!el) return close(mine || !!c);
    if (on && on.el === el && c.row === on.row && (c.col === on.col || m.empty && (x => x.none && x.from === m.head)(cellAt(c.b, on.row, on.col)))) {   // the open one stays open when its row became too short to have it
      fit(c.b); bring(scroll); redraw(el, c.b); if (!mine) on.view.focus();
    }
    else open(el, c.b, c.row, c.col);
  }
  function open(el, b, row, col, at) {
    shutMenu();
    redraw(el, b);
    const was = on, td = tdOf(el, row, col), c = cellAt(b, row, col), doc = view.state.sliceDoc(c.from, c.to), m = view.state.selection.main, cap = p => Math.max(0, Math.min(p - c.from, doc.length));
    if (!td) return close(true);
    const cv = new EditorView({ dispatchTransactions: send, state: EditorState.create({ doc, selection: EditorSelection.single(cap(m.anchor), cap(m.head)), extensions: parts(b, col) }) });
    cv.contentDOM.addEventListener("mousedown", e => kit.press(cv, e), true);
    on = { ...c, el, td, row, col, view: cv, home: home ?? col, fresh: !doc.trim() }; home = null;   // fresh: it was empty when it was opened
    td.replaceChildren(cv.dom); td.classList.add("lmd-on"); el.setAttribute("data-cell", "");
    const p = at ? at(cv) : null;   // its words stand where they were drawn, so the place under the pointer is right
    cv.focus(); cv.dispatch({ ...p != null && { selection: { anchor: p } }, effects: [kit.setFocus.of(true), EditorView.scrollIntoView(p ?? cv.state.selection.main, { y: mid ? "center" : "nearest" })], userEvent: "select" }); mid = false;
    const s = cv.state.selection.main, a = on.from + s.anchor, z = on.from + s.head, now = view.state.selection.main;
    if (now.anchor !== a || now.head !== z) view.dispatch({ selection: EditorSelection.single(a, z), annotations: fromCell.of({ from: on.from, to: on.to }), userEvent: "select" });
    if (was) shut(was); view.requestMeasure(beside);
  }
  /** Into a cell, also one its row doesn't have yet. at: takes the cell's editor and says where the caret goes; side -1: before its words, else after them. */
  function enter(el, row, col, { at, side = 1, keep } = {}) {
    mid = false;
    mend(); const b = tableOf(view.posAtDOM(el)); if (!b) return true;
    const c = cellAt(b, row, col), effects = [setHold.of(undefined)], raw = isRaw(b, field().raw); if (raw) effects.push(setRaw.of(null));
    home = keep ? on.home : null; busy = true;
    try { view.dispatch({ selection: { anchor: side < 0 ? c.from : c.to }, effects, userEvent: "select" }); } finally { busy = false; }
    if (raw) { el = elOf(b); at = null; }   // drawn again, so the pointer is over other words now
    if (el) open(el, b, row, col, at);
    return true;
  }
  /** The words of a cell are finished: a sign left open there that would take other cells along becomes a plain letter. Says whether that changed the text. */
  function mend(r = on) {
    const cut = !!r && unbar(r), l = r && asOne(tableOf(r.from), r)?.text.find(l => l.own), need = l ? mends(l.t, l.own) : [];
    let at = need.map(x => l.at + x.at), { from, to } = r || {};
    for (const own of [false, true]) {   // what other cells need stays when the typing is undone; what these words need goes with it
      const changes = view.state.changes(need.flatMap((x, i) => x.own === own ? { from: at[i], insert: x.put } : [])); if (changes.empty) continue;
      at = at.map(p => changes.mapPos(p)); from = changes.mapPos(from, -1); to = changes.mapPos(to, 1);
      view.dispatch({ changes, annotations: [fromCell.of({ from, to }), Transaction.addToHistory.of(own)], userEvent: own ? "input.type.compose" : "input" });
    }
    if (need.length && on === r) { on.from = from; on.to = to; bring(); }
    return cut || need.length > 0;
  }
  function shut(o) {
    o.view.destroy(); if (on?.el !== o.el) o.el.removeAttribute("data-cell"); if (!o.el.isConnected || !o.td.isConnected) return;
    o.td._stale = true; const b = blockOf(o.el); if (b) redraw(o.el, b, true);
  }
  /** Finish the cell. back: the text takes the keyboard. */
  function close(back) {
    if (!on) return; shutMenu(); mend();
    const o = on; on = null; if (back) view.focus(); shut(o); kit.onAway();
  }

  // ---- keys ---------------------------------------------------------------------------------------------------------------------------------
  /** The second step tells the history where the caret went: Redo would otherwise put it where it was before, one cell too early. */
  const write = spec => { view.dispatch({ userEvent: "input", ...spec }); if (spec.changes && spec.selection) view.dispatch({ selection: view.state.selection }); return true; };
  const empty = (b, row) => !spans(b.text[row && row + 1].t).some(c => c.to > c.from);
  function addRow(b, after, col, keep) {   // after row `after`, with the caret in its cell col
    const { sc } = field(), l = b.text[after + 1], at = l.at + l.t.length, head = "\n" + kit.carry(sc, sc.rows[b.a + after + 1]) + "|";
    home = keep ? on.home : null;
    return write({ changes: { from: at, insert: head + "  |".repeat(colsOf(b)) }, selection: { anchor: at + head.length + 3 * col + 1 } });
  }
  function dropRow(b, row, p) { const { sc } = field(), r = sc.rows[b.a + row + 1]; return write({ changes: { from: r.from - 1, to: r.to }, selection: { anchor: p }, userEvent: "delete" }); }
  function dropAll(b) { return write({ changes: { from: b.text[0].at, to: field().sc.rows[b.z].to }, selection: { anchor: b.text[0].at }, userEvent: "delete" }); }
  function step(by) {   // Tab: the next cell, and after the last one a new row
    const b = blockOf(on.el), cols = colsOf(b), n = on.row * cols + on.col + by, row = Math.floor(n / cols);
    return n < 0 || (row > lastRow(b) ? (mend(), addRow(blockOf(on.el), lastRow(b), 0, true)) : enter(on.el, row, n % cols, { keep: true }));
  }
  function down() {   // Enter: the cell below. In the last row it makes a new one, and from an empty last row it goes on under the table
    mend(); const b = blockOf(on.el), { sc } = field(), l = b.text[on.row + 1];
    if (on.row < lastRow(b)) return enter(on.el, on.row + 1, on.home, { keep: true });
    if (!on.row || !empty(b, on.row)) return addRow(b, on.row, on.home, true);
    const next = "\n" + kit.carry(sc, sc.rows[b.a + on.row + 1]);
    return write({ changes: { from: l.at, to: l.at + l.t.length, insert: next }, selection: { anchor: l.at + next.length }, scrollIntoView: true });
  }
  function leave(by) {   // to the line before or after the table. Where the text begins or ends with the table, it makes one
    mend(); const b = blockOf(on.el), { sc } = field(), r = sc.rows[by > 0 ? b.z + 1 : b.a - 1], at = by > 0 ? view.state.doc.length : 0;
    if (r) return write({ selection: { anchor: by > 0 ? r.start : r.to }, scrollIntoView: true, userEvent: "select" });
    return write({ changes: { from: at, insert: "\n\n" }, selection: { anchor: at && at + 2 }, scrollIntoView: true });
  }
  const flat = (cv, p) => { const s = cv.state.selection.main; return s.empty && s.head === p; };
  const side = by => cv => {   // Left and Right at the ends of the words
    if (!flat(cv, by < 0 ? 0 : cv.state.doc.length)) return false;
    const b = blockOf(on.el), cols = colsOf(b), n = on.row * cols + on.col + by;
    return n < 0 ? leave(-1) : n >= (lastRow(b) + 1) * cols ? leave(1) : enter(on.el, Math.floor(n / cols), n % cols, { side: -by });
  };
  const updown = by => cv => {   // Up and Down past the first or last line of the words
    const s = cv.state.selection.main, c = s.empty && cv.coordsAtPos(s.head, s.assoc || 1), z = c && cv.coordsAtPos(by < 0 ? 0 : cv.state.doc.length, by < 0 ? 1 : -1);
    if (!z || (by < 0 ? c.top > z.top + 3 : c.bottom < z.bottom - 3)) return false;
    const row = on.row + by; return row < 0 || row > lastRow(blockOf(on.el)) ? leave(by) : enter(on.el, row, on.col, { at: near(c.left, by) });
  };
  const near = (x, by) => cv => { const r = cv.contentDOM.getBoundingClientRect(); return cv.posAtCoords({ x, y: by > 0 ? r.top + 4 : r.bottom - 4 }, false); };
  function back(cv, e) {   // Backspace right after a | typed by hand takes that back (`bar`), in an empty row it takes the row away, and in an empty table the table
    if (!flat(cv, 0)) return false;
    if (on.bar && !cv.state.doc.length) { const k = on.col - 1; on.bar = false; if (k >= 0) { enter(on.el, on.row, k, { keep: true }); if (on) Object.assign(on, { fresh: true, bar: k > 0 }); } return true; }
    const b = blockOf(on.el); if (e.repeat || !empty(b, on.row) || cv.state.doc.length) return true;
    if (on.row) { const c = cellAt(b, on.row - 1, colsOf(b) - 1); return dropRow(b, on.row, c.to); }
    if (b.text.some((_, i) => i !== 1 && !empty(b, i && i - 1))) return true;
    return dropAll(b);
  }
  /** A row typed by hand, `| one | two |`, from the first cell of an empty row on: its first | isn't needed, a | after the words goes on to the next cell, and its last one goes again when the cell
      is left (`unbar`). Everywhere else a | is a letter: in a row with words in another cell, among words, in brackets, code or a formula. */
  function bar(cv, from, to, text) {
    if (on?.view !== cv) return true;
    const { el, row, col, bar: by } = on, t = cv.state.doc.toString(), b = blockOf(el), last = colsOf(b) - 1, has = k => (c => c.to > c.from)(cellAt(b, row, k));
    if (!t && text === " ") return true;
    if (!on.fresh || text !== "|" || t.startsWith("\\|") || !by && (col || Array.from({ length: last }, (_, k) => k + 1).some(has))) return false;
    if (t && (from !== to || from !== t.length || t[from - 1] === "\\" || lone(t) >= 0 || /[([{][^)\]}]*$|(^|[^A-Za-z0-9$])\$(?![\d\s])[^$\s]*$/.test(t))) return false;
    if (t && col === last) { if (by) on.last = from; return false; }
    const go = (t || by) && col < last; if (go && has(col + 1)) return false;
    // First it is written as a letter, with the row's first one, and then taken out again in a step of its own: so Undo gives back what was typed.
    const lead = by && !col ? 1 : 0, n = t.trimEnd().length;
    cv.dispatch({ changes: [{ from: 0, insert: "|".repeat(lead) }, { from: t.length, insert: "|" }], selection: { anchor: lead + t.length + 1 }, userEvent: "input.type" });
    write({ changes: [{ from: on.from, to: on.from + 2 * lead }, { from: on.from + 2 * lead + n, to: on.to }], annotations: isolateHistory.of("full"), userEvent: "delete" });
    if (go) enter(el, row, col + 1, { keep: true });
    if (on) on.bar = true; return true;
  }
  function unbar(r) {
    const t = view.state.sliceDoc(r.from, r.to), k = r.last; r.last = null; if (k == null || t.slice(k).trim() !== "\\|") return false;
    const to = r.from + t.slice(0, k).trimEnd().length;
    view.dispatch({ changes: { from: to, to: r.to }, annotations: [fromCell.of({ from: r.from, to }), Transaction.addToHistory.of(false)], userEvent: "delete" });
    r.to = to; if (on === r) bring(); return true;
  }
  const inText = f => () => { view.focus(); f(view); return true; }, std = k => standardKeymap.find(b => b.key === k).run;
  const all = cv => { const s = cv.state.selection.main; if (!s.from && s.to === cv.state.doc.length) return write({ selection: { anchor: 0, head: view.state.doc.length }, userEvent: "select" }); cv.dispatch({ selection: { anchor: 0, head: cv.state.doc.length }, userEvent: "select" }); return true; };
  const KEYS = [
    { key: "Enter", run: down, shift: down }, { key: "Tab", run: () => step(1), shift: () => step(-1) }, { key: "Escape", run: () => leave(1) }, { key: "Alt-F10", run: () => options(on.el, true) },
    { key: "ArrowLeft", run: side(-1) }, { key: "ArrowRight", run: side(1) }, { key: "ArrowUp", run: updown(-1) }, { key: "ArrowDown", run: updown(1) },
    { key: "Mod-Home", run: () => write({ selection: { anchor: 0 }, scrollIntoView: true, userEvent: "select" }) }, { key: "Mod-End", run: () => write({ selection: { anchor: view.state.doc.length }, scrollIntoView: true, userEvent: "select" }) },
    { key: "PageUp", run: inText(std("PageUp")) }, { key: "PageDown", run: inText(std("PageDown")) },
    { key: "Mod-a", run: all }, { key: "Mod-b", run: kit.wrap("**", "b") }, { key: "Mod-i", run: kit.wrap("*", "i") }, { key: "Mod-k", run: kit.link },
    ...[["Mod-z", undo], ["Mod-y", redo], ["Mod-Shift-z", redo]].map(([key, f]) => ({ key, run: () => { f(view); return true; }, preventDefault: true })),
  ];

  // ---- the menu beside a table --------------------------------------------------------------------------------------------------------------
  let menu = null;   // the open one: its table, its button, what had the keyboard before, and its parts
  /** Where the ⋯ stands: right of the heading row. With no room there, as on a phone, above the table's right corner. */
  function corner(el) {
    const more = el.querySelector(":scope>.lmd-more"), t = el.querySelector("table"), box = view.scrollDOM; if (!more || !t) return null;
    const d = el.getBoundingClientRect(), r = t.getBoundingClientRect(), head = t.rows[0].getBoundingClientRect(), w = more.offsetWidth, n = more.offsetHeight, right = Math.min(r.right, d.right), room = box.getBoundingClientRect().left + box.clientWidth - right > w + 6;
    return { more, x: right - d.left + (room ? 4 : -w), y: r.top - d.top + (room ? (head.height - n) / 2 : -n) };
  }
  const at = (n, x, y) => { n.style.setProperty("--x", Math.round(x) + "px"); n.style.setProperty("--y", Math.round(y) + "px"); }, stand = c => { if (c) at(c.more, c.x, c.y); };
  const beside = { key: "lmd-more", read: () => on && corner(on.el), write: stand };
  function shutMenu(back) {   // back: the keyboard goes where it was
    if (!menu) return; const m = menu; menu = null; m.parts.forEach(n => n.remove()); m.btn.setAttribute("aria-expanded", "false");
    if (back && m.was?.isConnected && m.was !== document.body) m.was.focus({ preventScroll: true });
  }
  /** With a cell open it is about that cell's row and column, else about the whole table. */
  function options(el, keys) {
    if (menu) { shutMenu(true); return true; }
    const btn = el.querySelector(":scope>.lmd-more>button"), cell = on?.el === el; if (!btn || !blockOf(el)) return true;
    const item = (words, run, tone) => h("button", { type: "button", class: "menu-i", role: "menuitem", "data-tone": tone || null, onclick: () => {
      shutMenu(); (on?.el === el ? on.view : view).focus(); mend();
      const b = el.isConnected && blockOf(el), c = on?.el === el ? on : null; if (b && (c || !cell)) run(b, c || { row: lastRow(b), col: colsOf(b) - 1 });
    } }, words), line = () => h("div", { class: "menu-sep", role: "separator" });
    const box = h("div", { class: "menu lmd-menu", role: "menu", tabindex: "-1", "aria-label": "Table options", onkeydown: e => { if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); shutMenu(true); } } },
      item("Add row", (b, c) => addRow(b, c.row, 0)), item("Add column", (b, c) => addCol(b, c.col)), cell ? [line(), item("Delete row", (b, c) => cutRow(b, c.row, c.col)), item("Delete column", (b, c) => cutCol(b, c.row, c.col))] : null,
      line(), item("Edit as text", asText), item("Delete table", dropAll, "bad"));
    menu = { el, btn, was: document.activeElement, parts: [scrim(() => shutMenu(true)), box] };
    view.dom.append(...menu.parts); btn.setAttribute("aria-expanded", "true");   // outside the text, which lies under the phone's bottom bar
    const o = view.dom.getBoundingClientRect(), r = btn.getBoundingClientRect(), n = box.offsetHeight, low = Math.min(o.bottom, innerHeight) - 4, y = r.bottom + 6 + n <= low ? r.bottom + 6 : r.top - 6 - n >= o.top ? r.top - 6 - n : low - n;
    at(box, Math.max(4, Math.min(r.left, o.right - 8 - box.offsetWidth) - o.left), Math.max(4, y - o.top));
    (keys ? box.querySelector(".menu-i") : box).focus({ preventScroll: true }); return true;
  }
  /** A new column after column k, with the caret in its head. A row that ends before it stays as it is. */
  function addCol(b, k) {
    const mark = b.text.map(l => { const c = spans(l.t)[k]; return c && { l, c, bar: l.t[c.z] === "|" }; }), { l, c, bar } = mark[0];
    return write({ changes: mark.flatMap((m, i) => m ? { from: m.l.at + (m.bar ? m.c.z + 1 : m.c.to), insert: (m.bar ? "" : " |") + (i === 1 ? " --- |" : "  |") } : []), selection: { anchor: l.at + (bar ? c.z + 2 : c.to + 3) } });
  }
  function cutCol(b, row, k) {
    const cols = colsOf(b); if (cols < 2) return dropAll(b);
    const changes = without(view.state, b, k);
    return write({ changes, selection: { anchor: changes.mapPos(cellAt(b, row, k + 1 < cols ? k + 1 : k - 1).from, 1) }, userEvent: "delete" });
  }
  /** Without its heading row a table takes the row under it as the heading. */
  function cutRow(b, row, col) {
    const last = lastRow(b); if (!last) return dropAll(b);
    if (row) { const r = field().sc.rows[b.a + row + 1], below = row < last; return dropRow(b, row, cellAt(b, below ? row + 1 : row - 1, col).from - (below ? r.to - r.from + 1 : 0)); }
    const { t } = b.text[2], { t: old, at: p } = b.text[0], under = b.text[1], r = field().sc.rows[b.a + 2], cols = colsOf(b), w = spans(t).map(c => t.slice(c.from, c.to)), more = Math.max(0, w.length - cols);   // more: words past the last column get columns of their own
    const head = "| " + Array.from({ length: cols + more }, (_, i) => w[i] || "").join(" | ") + " |", end = under.t.trimEnd(), shut = end.endsWith("|");
    return write({ changes: [{ from: p, to: p + old.length, insert: head }, { from: under.at + end.length, insert: (shut ? " --- |" : " | ---").repeat(more) }, { from: r.from - 1, to: r.to }], selection: { anchor: p + spans(head)[col].from }, userEvent: "delete" });
  }
  function asText(b) {   // until the caret leaves it
    const { head } = view.state.selection.main, p = head >= b.text[0].at && head <= b.to ? head : b.text[0].at;
    return write({ selection: { anchor: p }, effects: [setHold.of(undefined), setRaw.of(p)], scrollIntoView: true, userEvent: "select" });
  }

  const setOurs = StateEffect.define(), oursOf = StateField.define({ create: () => [], update: (l, t) => t.effects.reduce((l, e) => e.is(setOurs) ? e.value : l, t.docChanged ? l.map(p => t.changes.mapPos(p, 1)) : l) });
  const tidy = EditorState.transactionFilter.of(t => {
    if (!t.docChanged || t.annotation(synced)) return t;
    const was = t.startState.doc.toString(), now = t.newDoc.toString(), old = t.startState.field(oursOf), parts = [], half = p => p > 0 && was.slice(p - 1, p + 1) === "\\|";
    t.changes.iterChanges((a, z, from, to) => { if (z > a) { if (half(a)) parts.push(from - 1); if (half(z)) parts.push(to); } });
    const { s, head, ours } = tidied(now, t.newSelection.main.head, old.map(p => t.changes.mapPos(p, 1)), parts);
    return s === now && !ours.length && !old.length ? t : [t, { ...s !== now && { changes: kit.changesOf(now, s), selection: { anchor: head } }, effects: setOurs.of(ours), sequential: true }];
  });
  const parts = (b, col) => [
    live.init(kit.first(true)), oursOf, tidy, EditorView.lineWrapping, EditorState.lineSeparator.of("\n"), EditorView.inputHandler.of(bar),
    EditorView.clipboardOutputFilter.of(t => t.replaceAll("\\|", "|")), EditorView.clipboardInputFilter.of(t => t.replace(/[\r\n]+$/, "")),
    Prec.highest(EditorView.domEventHandlers({
      keydown(e, cv) { if (on?.view !== cv) return true;   // an iPhone holds Enter and Backspace back for a moment: the cell may be closed by then
        if (!e.isComposing) { kit.onKey(e); if (!e.defaultPrevented && e.key === "Backspace" && !e.altKey && back(cv, e)) e.preventDefault(); } return e.defaultPrevented; },
      beforeinput(e, cv) {
        const f = e.inputType === "historyUndo" ? undo : e.inputType === "historyRedo" ? redo : null; if (f) { e.preventDefault(); f(view); return true; }
        // On an iPhone the browser takes the letter away before the key gets here, and from the edge of a cell it goes on into the text around the table
        const by = /^delete.*(?:(Back)|For)ward$/.exec(e.inputType); if (android || !by || !flat(cv, by[1] ? 0 : cv.state.doc.length)) return false;
        e.preventDefault(); return true;
      },
      dragstart() { on.drag = true; }, dragend() { if (on) on.drag = false; },
      blur(_, cv) { setTimeout(() => { if (on && on.view === cv && !active(cv) && !active(view) && !on.el.contains(document.activeElement) && !menu) close(false); }, 10); return false; },
    })),
    Prec.high(EditorView.domEventHandlers({ copy: kit.take(false), cut: kit.take(true), paste: kit.paste, mousedown: kit.follow })), Prec.high(keymap.of(KEYS)), keymap.of(standardKeymap),
    EditorView.focusChangeEffect.of((_, is) => kit.setFocus.of(is)), EditorView.domEventHandlers({ focus: kit.keyboard, blur: kit.keyboard }),
    EditorView.editorAttributes.of({ class: "lmd-cell" }), EditorView.scrollMargins.of(() => ({ top: 8, bottom: 8 })),   // brought into view with its frame
    EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences", writingsuggestions: "true", "aria-label": markdown(srcOf({ text: b.text.slice(0, 2) })).querySelector("table")?.rows[0].cells[col]?.textContent.trim() || kit.label }),
  ];

  return {
    enter, options, spot: el => stand(corner(el)),
    /** After every change of the text. One that came from the cell needs only the ⋯ put right: a longer word makes the table wider. */
    moved(u) {
      if (on) view.requestMeasure(beside); if (u.transactions.length && u.transactions.every(t => t.annotation(fromCell))) return;
      let cut = false;
      for (const r of [on, left]) if (r) for (const t of u.transactions) if (t.docChanged && !t.annotation(fromCell)) {
        if (r === on && !t.selection) t.changes.iterChanges((a, z) => { if (a <= r.from && z >= r.to && t.startState.sliceDoc(a, z).includes("\n")) cut = true; });
        r.from = t.changes.mapPos(r.from, -1); r.to = t.changes.mapPos(r.to, 1);
      }
      // Another hand took the row away: what is typed next goes under the table (or over it, when it ends the text), not into the row that moved up.
      const b = cut && blockOf(on.el), { rows } = field().sc, z = b && rows[b.z + 1], r = b && (z || rows[b.a - 1]);
      if (r) { on.last = null; view.dispatch({ selection: { anchor: z ? z.start : r.to }, userEvent: "select" }); }
      place(u.transactions.some(t => t.scrollIntoView));
    },
    /** From the line above or below a table, into the cell under x. */
    from(b, by, x) {
      const el = elOf(b), row = by > 0 ? 0 : lastRow(b), cells = el ? [...tdOf(el, row, 0).parentElement.cells] : []; if (!cells.length) return false;
      const k = cells.findIndex(td => x < td.getBoundingClientRect().right); return enter(el, row, k < 0 ? cells.length - 1 : k, { at: near(x, by) });
    },
    /** Words chosen with the mouse from cell a to another: the caret goes into the first of those cells, and with wipe the chosen words go. A cell chosen in part whose words can't be told apart in its source stays as it is.
        keep: gets them before that as they stand in the source, a line for each row, and says whether it has them. */
    over(el, g, a, wipe, keep) {
      const part = document.createRange(), picks = [...el.querySelectorAll("td,th")].flatMap(td => {
        if (!g.intersectsNode(td)) return []; part.selectNodeContents(td); const all = String(part).trim();
        if (td.contains(g.startContainer)) part.setStart(g.startContainer, g.startOffset); if (td.contains(g.endContainer)) part.setEnd(g.endContainer, g.endOffset);
        const words = String(part).trim(); return words ? [{ row: td.parentElement.rowIndex, col: td.cellIndex, words, all: words === all, nth: kit.nthIn(td, part.startContainer, part.startOffset, words) }] : [];
      });
      const at = (b, p) => { const c = cellAt(b, p.row, p.col), i = p.all ? 0 : wordsIn(view.state.sliceDoc(c.from, c.to), p.words, ...p.nth); return p.all ? c : i < 0 ? null : { from: c.from + i, to: c.from + i + p.words.length, pre: "", post: "" }; };
      if (keep) { const b = blockOf(el), rows = []; for (const p of picks) { const c = at(b, p); (rows[p.row] ||= []).push(c ? view.state.sliceDoc(c.from, c.to).replaceAll("\\|", "|") : p.words); } if (!keep(rows.flatMap(r => r ? [r.join("\t")] : []).join("\n"))) wipe = false; }
      enter(el, ...picks[0] ? [picks[0].row, picks[0].col] : [a.parentElement.rowIndex, a.cellIndex]);
      if (wipe) { const b = blockOf(el); write({ changes: apart(view.state, b, view.state.changes(picks.flatMap(p => { const c = at(b, p); return c && c.to > c.from ? [{ from: c.from, to: c.to, insert: c.pre + c.post }] : []; }))), userEvent: "delete" }); }
    },
    /** Words dragged out of the open cell into the text. The cell is an editor of its own, so without this they would stand in both. */
    drop(e) {
      if (!on?.drag) return false;
      const { from, to } = on.view.state.selection.main, at = view.posAtCoords({ x: e.clientX, y: e.clientY }, false), t = on.view.state.sliceDoc(from, to), copy = mac ? e.altKey : e.ctrlKey;
      const changes = view.state.changes([{ from: at, insert: tableOf(at) ? t : t.replaceAll("\\|", "|") }, ...copy ? [] : [{ from: on.from + from, to: on.from + to }]]);
      write({ changes, selection: { anchor: changes.mapPos(at, -1), head: changes.mapPos(at, 1) }, userEvent: "move.drop" }); view.focus(); return true;
    },
    /** Does this drawing hold the open cell? It then draws itself again only when the cell says so. */
    has: el => !!on && on.el === el,
    gone(el) { if (menu?.el === el) shutMenu(); if (on && on.el === el) { const o = on; on = null; left = { from: o.from, to: o.to, last: o.last }; lost = active(o.view); o.view.destroy(); } },
    /** The page is about to go: finish the words, the keyboard stays where it is. */
    settle: () => void mend(),
    /** The keyboard goes to the caret's cell, when it stands in one. */
    focus() { if (on) { on.view.focus(); return true; } const { sc, raw, own } = field(), c = cellFor(sc, raw, view.state.selection.main, own), el = c && elOf(c.b); if (el) open(el, c.b, c.row, c.col); return !!el; },
    /** Where a place in the text stands on the screen, when it is in the open cell. */
    coords: p => on && p >= on.from && p <= on.to ? on.view.coordsAtPos(p - on.from) : null,
    /** A place in the open cell is scrolled to by the cell: the text sees the whole table as one thing. */
    show(p) {
      if (!on || p < on.from || p > on.to) { const { sc, raw, own } = field(); mid = !!cellFor(sc, raw, view.state.selection.main, own); return false; }   // its cell opens in a moment, and then in the middle
      view.requestMeasure({ key: "lmd-show", read: () => 0, write: () => on && on.view.dispatch({ effects: EditorView.scrollIntoView(on.view.state.selection.main, { y: "center" }), annotations: synced.of(true) }) }); return true;
    },
    /** A key pressed while the text had the keyboard, when the caret has just gone to a cell. */
    key(e) { if (!on || !active(on.view)) return false; const same = new KeyboardEvent("keydown", { key: e.key, code: e.code, keyCode: e.keyCode, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: false, cancelable: true }); if (!on.view.contentDOM.dispatchEvent(same)) e.preventDefault(); return true; },
    leave() { if (on) { on.view.destroy(); on = null; } },
  };
}
