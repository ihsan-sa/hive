// DOM helpers. Everything h() builds goes in as text. A few files do set innerHTML (calls, tours, map, diagrams; `grep -rn innerHTML web/js` lists them):
// words from outside must go through an escape there.
// h() builds elements; morph() applies a freshly built tree onto the live one, so a poll
// changes only what changed and scroll, focus, hover and selection survive.

import "./langtables.js";   // everything that can call h() or tr() imports this file, so it waits for the chosen language's words

const SVGNS = "http://www.w3.org/2000/svg";

function set(e, props) {
  for (const k in props) {
    const v = props[k];
    if (k === "checked") { if (v != null) { e._c = !!v; e.checked = !!v; if (v) e.setAttribute("checked", ""); } continue; }   // false too: morph puts a box back to off (2026-11-20)
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") (e._on ||= {})[k.slice(2).toLowerCase()] = v;
    else if (k === "class") e.setAttribute("class", Array.isArray(v) ? v.filter(Boolean).join(" ") : v);
    else if (k === "value") { e._v = String(v); e.value = String(v); }
    else e.setAttribute(k, v === true ? "" : lang && typeof v === "string" && LANG_ATTRS.has(k) ? lang(v) : v);
  }
}
// The interface language (core/lang.js): a lookup for the app's own words, applied as elements are built, so a re-render never flips them back.
let lang = null;
const LANG_ATTRS = new Set(["placeholder", "title", "aria-label"]);
/** f looks a string up; en, when given, says whether a string that came back unchanged is one of the app's own words with no
 *  translation yet (core/lang-left.js), so it's marked lang="en" and a screen reader doesn't read English with a Spanish voice
 *  (WCAG 3.1.2). Words agents and the person write aren't in that list, so they're left alone. */
export const setLang = (f, en) => { lang = f; enLeft = en || null; };
let enLeft = null;
const NOSPAN = new Set(["OPTION", "TEXTAREA", "TITLE", "STYLE", "SCRIPT"]);   // text only inside: the mark goes on the element
/** The same lookup for words set outside h() (setAttribute, textContent, title =). */
export const tr = t => lang && typeof t === "string" ? lang(t) : t;
/** "No" as an answer to a question. The tables read a bare "No" as a count ("No agents", so "Kein" in German). */
export const answerNo = () => { const t = tr("No (answer)"); return t === "No (answer)" ? "No" : t; };
let textMap = null;
/** Optional display rewrite for every text node (the names easter egg). */
export const setTextMap = f => { textMap = f; };
function add(e, kids, only = kids.length === 1) {
  for (const c of kids) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) { add(e, c, only && c.length === 1); continue; }
    if (c.nodeType) { e.append(c); continue; }
    const s = String(c), t = lang ? lang(s) : s, n = document.createTextNode(textMap ? textMap(t) : t);
    if (enLeft && t === s && enLeft(s)) {
      if (only || NOSPAN.has(e.tagName) || e.namespaceURI === SVGNS) { if (!e.hasAttribute("lang")) e.setAttribute("lang", "en"); e.append(n); }
      else { const w = document.createElement("span"); w.setAttribute("lang", "en"); w.append(n); e.append(w); }
    } else e.append(n);
  }
}

/** Words that are data (what a person or an agent wrote, a title, a file's name, code): text nodes, drawn as written. add() looks every
 *  plain string up in the interface's word list, so a message that says "Stop" read "Stoppen" in German (cloud tester, 2026-12-24). */
export const lit = s => s == null || typeof s === "boolean" ? null : Array.isArray(s) ? s.map(lit) : s.nodeType ? s : document.createTextNode(textMap ? textMap(String(s)) : String(s));
/** A chat's title: somebody's words, but for the ones the app gives a chat with no name of its own (model.js baseTitle), which are looked up. */
export const titled = t => (/^(A conversation|Hive upkeep|Hive watch)$/.test(t) ? tr(t) : /^Aside: /.test(t) ? [tr("Aside:"), " ", lit(t.slice(7))] : lit(t));

/** h("div", {class, style, onclick, "data-key"}, ...children) */
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) set(e, props);
  add(e, kids);
  if (tag === "select") choose(e, e._v);
  return e;
}
/** Put a menu on its value once its options are in: set() ran before there were any, so the menu showed its first choice until the
 *  next re-render. A value that isn't one of the choices leaves the menu as it is, not blank. */
function choose(e, v) {
  if (v === undefined || e.value === v) return;
  const i = e.selectedIndex; e.value = v;
  if (e.selectedIndex < 0) e.selectedIndex = i;
}
/** Same for SVG. */
export function s(tag, props, ...kids) {
  const e = document.createElementNS(SVGNS, tag);
  if (props) set(e, props);
  add(e, kids);
  return e;
}
/** A fragment-like array, flattened by h(). */
export const join = (items, sep) => items.flatMap((x, i) => (i ? [sep, x] : [x]));

// ---- morph ----
// Keys: children with data-key are matched by key (reordered, not rebuilt).
// data-own: the element manages its own children (charts, canvases); they are replaced only when data-sig changes.
// data-own="morph": long lists. Nothing is built or touched until data-sig changes; then the children are morphed by key.
export function morph(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName ||
      (a.nodeType === 1 && a.getAttribute("data-key") !== b.getAttribute("data-key"))) {
    b = live(b); a.replaceWith(b); return b;
  }
  if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return a; }
  if (a.nodeType !== 1) return a;
  const own = b.hasAttribute("data-own"), sigChanged = own && a.getAttribute("data-sig") !== b.getAttribute("data-sig");
  // data-keep="style data-w": attributes the element's own code sets by hand (the composer's Markdown layer copies the box's font and width), kept through a re-render.
  const keep = b.getAttribute("data-keep"), kept = keep ? keep.split(" ") : null;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(kept && kept.includes(name)) && !(name === "open" && a._pend) && name !== "data-ok" && name !== "data-fail" && name !== "data-shut") a.removeAttribute(name);   // a copy button's moment of feedback and an Escape-closed agent list (refs.js), set by hand: a poll's re-render mustn't wipe them
  // a copy button saying "Copied" or "Couldn't copy" (copyPress) keeps its word and title through a poll's re-render: the Codex sign-in polls every 1.5 s and put "Copy link" back at once
  const said = a._was && (a.hasAttribute("data-ok") || a.hasAttribute("data-fail")) ? a.title : null;
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value && !(name === "open" && a._pend)) a.setAttribute(name, value);
  a._on = b._on;
  if (said !== null) { a._was.title = b.title; a.title = said; return a; }
  const menu = a.nodeName === "SELECT", had = menu ? a.value : null;   // a menu waits for its choices (below)
  if (b._v !== undefined && !menu && document.activeElement !== a && a.value !== b._v) a.value = b._v;
  // A box shows the app's state even with focus (a click leaves it focused), so one turned off another way, or refused, shows off;
  // only while its own handler still works (_busy, set in delegate) does it keep the person's tick (fw-bench goals, 2026-11-20).
  if (b._c !== undefined) { a._c = b._c; if (!a._busy) a.checked = b._c; }
  if (own) { if (sigChanged) { if (b.getAttribute("data-own") === "morph") morphKids(a, b); else a.replaceChildren(...b.childNodes); } return a; }
  morphKids(a, b);
  if (menu) choose(a, document.activeElement === a ? had : b._v);   // the one the person is in keeps its choice, also when the list around it changed
  return a;
}
// data-ext: an element another module put in (a side chat's marks in a message, ui/sidechat.js; ink, ink/over.js). Morph steps over it and
// leaves it in place: a re-render of the message mustn't drop the marks and make them flicker back.
const ext = n => n && n.nodeType === 1 && n.hasAttribute("data-ext");
const real = n => { while (ext(n)) n = n.nextSibling; return n; };
function morphKids(a, b) {
  const next = [...b.childNodes], keyed = new Map(), kept = new Set();
  for (const c of next) if (c.nodeType === 1 && c.hasAttribute("data-key")) kept.add(c.getAttribute("data-key"));
  // Drop what's going first: otherwise the nodes after it get moved in front of it, and moving a node takes focus out of it.
  for (const c of [...a.childNodes]) if (c.nodeType === 1 && c.hasAttribute("data-key") && !ext(c)) { const k = c.getAttribute("data-key"); if (kept.has(k)) keyed.set(k, c); else c.remove(); }
  let cur = real(a.firstChild);
  for (const nb of next) {
    const k = nb.nodeType === 1 ? nb.getAttribute("data-key") : null;
    let m = null;
    if (k != null) { m = keyed.get(k) || null; if (m) keyed.delete(k); }
    else if (cur && !(cur.nodeType === 1 && cur.hasAttribute("data-key"))) m = cur;
    if (m) { if (m !== cur) a.insertBefore(m, cur); cur = real(morph(m, nb).nextSibling); }
    else a.insertBefore(live(nb), cur);
  }
  while (cur) { const n = real(cur.nextSibling); cur.remove(); cur = n; }
}
/** Morph the container's children into nodes, matched by data-key: what didn't change stays the same node, so a picture, maths or a
 *  chart already drawn isn't drawn again and the reader's place doesn't move (the chat's full redraw, views/comms.js paint). */
export function morphInto(container, nodes) {
  const b = container.cloneNode(false); b.append(...nodes);
  morphKids(container, b);
}
/** Put tree into container, morphing over what is there. */
export function mount(container, tree) {
  if (container.firstChild && !container.firstChild.nextSibling) morph(container.firstChild, tree);
  else replaceKeep(container, tree);
}
/** container.replaceChildren(...nodes), but each live element a bare stand-in names (ui/pybox.js: a copy carrying _real) is moved into
 * its stand-in's place before the old children go: with moveBefore a running frame keeps its page and state. A full redraw of the chat
 * (views/comms.js paint, on every new post) used to leave the empty copies in place, and the person's Python box vanished (111720446fc3). */
export function replaceKeep(container, ...nodes) {
  const old = [...container.childNodes];
  container.append(...nodes);
  for (const g of container.querySelectorAll("[data-own]")) {
    const r = g._real; if (!r || r === g) continue;
    if (r.isConnected && g.parentNode.moveBefore) try { g.parentNode.moveBefore(r, g); } catch (e) { g.parentNode.insertBefore(r, g); }
    else g.parentNode.insertBefore(r, g);
    g.remove();
  }
  const keep = new Set(nodes);
  for (const n of old) if (n.parentNode === container && !keep.has(n)) n.remove();
}
// A bare stand-in for a live element (ui/pybox.js: a copy carrying _real) is only for morph to meet and keep the real one. When a
// new subtree goes in whole, put the live element in each stand-in's place, never the empty copy (the person, 111720: the box vanished).
function live(n) {
  if (n._real) return n._real;
  if (n.nodeType === 1) for (const g of n.querySelectorAll("[data-own]")) if (g._real) g.replaceWith(g._real);
  return n;
}

// ---- events: one delegated listener per type; handlers live on nodes as _on and survive morph ----
const TYPES = ["click", "input", "change", "keydown", "submit", "paste", "dragstart", "dragend", "dragover", "dragleave", "drop", "focusout", "toggle", "pointerdown", "dblclick"];
export function delegate(root = document) {
  // A fold opened or shut by a click changes at once, but its toggle event (where every view saves the state) comes a task later. A
  // re-render in that gap (a poll) used to put the old state back and undo the click (preview sweep 2026-11-21, then drive_app_churn
  // found it on Now, Agents' Filters and Settings' folds). So a <details> is "pending" from its summary's click to its toggle event,
  // and morph leaves its open attribute alone meanwhile. Registered before the handlers, so a toggle handler's re-render sees it cleared.
  root.addEventListener("toggle", ev => { ev.target._pend = false; }, true);
  for (const type of TYPES) root.addEventListener(type, ev => {
    for (let n = ev.target; n && n !== root; n = n.parentNode) {
      const f = n._on && n._on[type];
      if (f) {
        if (type === "click" && n.tagName === "BUTTON" && n._going) { ev.preventDefault(); break; }   // its last click is still working: a double click can't send it twice
        const r = f(ev, n);
        if (type === "click" && n.tagName === "BUTTON" && r && typeof r.then === "function") {
          n._going = true;
          const done = () => { n._going = false; clearTimeout(cap); }, cap = setTimeout(done, 20000);   // a handler that never settles can't lock its button for good
          r.then(done, done);
        } else if ((type === "change" || type === "click") && n.tagName === "INPUT" && (n.type === "checkbox" || n.type === "radio") && r && typeof r.then === "function") {
          // its handler is still working (asking the server): the box keeps the person's tick until it ends, then shows the app's state,
          // so a refusal unticks it; capped, so a handler that never settles can't hold it for good
          n._busy = (n._busy || 0) + 1; let once = false;
          const done = () => { if (once) return; once = true; clearTimeout(cap); n._busy--; if (!n._busy && n._c !== undefined) n.checked = n._c; }, cap = setTimeout(done, 20000);
          r.then(done, done);
        }
        if (ev.cancelBubble) break;
      }
    }
  }, type === "toggle"); // toggle doesn't bubble, so catch it on the way down
  // After the handlers, so one that cancels the click (no toggle will come) is seen; capped, so a lost toggle can't pin a fold for good.
  root.addEventListener("click", ev => {
    if (ev.defaultPrevented || !ev.target.closest) return;
    const sm = ev.target.closest("summary"), d = sm && sm.parentElement;
    if (!d || d.tagName !== "DETAILS" || d.querySelector(":scope>summary") !== sm) return;
    d._pend = true; clearTimeout(d._pendT); d._pendT = setTimeout(() => { d._pend = false; }, 1000);
  });
}

/** True while the person has text selected on the page: views hold still so the selection isn't lost. */
export function selecting() { const s = getSelection(); return !!(s && !s.isCollapsed && s.toString().trim()); }

/** Copy text; returns a promise. Falls back to a hidden textarea when the clipboard is refused; rejects with a plain message if both fail. */
export function copyText(t) {
  const old = () => {
    const x = h("textarea", { style: "position:fixed;opacity:0" }); x.value = t; document.body.append(x); x.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; } finally { x.remove(); }
    return ok ? Promise.resolve() : Promise.reject(new Error("Couldn't copy. Select the text and copy it by hand."));
  };
  if (!navigator.clipboard) return old();
  return navigator.clipboard.writeText(t).catch(old);
}
