// What the person had the mouse on, the cursor in and marked, kept as it looks while the feedback overlay is open. A modal window takes all three from the
// page under it, so what shows only under the mouse vanished, the ring round a text box went, and marked words were unmarked for good. Held here in one place, for
// every rule and script on the page, so a new button that shows on hover needs nothing of its own:
// - the elements under the mouse and round the cursor carry data-held="hover focus ...", and every :hover and :focus rule in the page's style sheets answers to it too;
// - the marked words are drawn as a highlight in the same colour, and marked again on closing;
// - the page's scripts don't hear the mouse or the cursor leave, or the marking go, so a card or list that shuts on that stays.
// The picture that is sent copies the attributes and the rewritten rules with the page; heldText() gives it the marked words (snapshot.js).
const PSEUDO = /(?<!\\):(hover|focus-visible|focus-within|focus)(?![\w-])/g;
const ROUND = ["mouseover", "mouseout", "mouseenter", "mouseleave", "pointerover", "pointerout", "pointerenter", "pointerleave", "focus", "blur", "focusin", "focusout", "selectionchange", "scroll"];

/** Every rule that waits for the mouse or the cursor also takes the mark. The two weigh the same, so no rule starts to win over another. Run at each opening: a
 *  sheet may have come since, and a rule done once is skipped. A selector the browser won't take that way (some after a pseudo-element) stays as it was. */
function teach(rules) {
  for (const r of rules) {
    if (r.selectorText && r.selectorText.includes(":") && !r.selectorText.includes("data-held")) {
      const s = r.selectorText.replace(PSEUDO, (m, k) => `:is(${m},[data-held~="${k}"])`);
      if (s !== r.selectorText) r.selectorText = s;
    }
    try { const in_ = r.styleSheet ? r.styleSheet.cssRules : r.cssRules; if (in_ && in_.length) teach(in_); } catch {}
  }
}
let top = null;     // the overlay, while it's open
let ending = null;  // takes the last closing's marks off, while that waits; returns what was under the mouse
// Set once as the page loads, not at each opening: listeners on the window run in the order they were added, and a list that shuts when the page scrolls adds its own as it opens. A selectionchange is stopped from the overlay's own box too: the page would look, and find its words unmarked.
for (const t of ROUND) addEventListener(t, e => { if (top && e.target !== window && (e.type === "selectionchange" || e.target === document || !top.contains(e.target))) e.stopImmediatePropagation(); }, true);
let words = null;   // the marked words' range, while held
/** The marked text while it's held: [[text node, from, to]]. */
export function heldText() {
  if (!words) return [];
  const root = words.commonAncestorContainer, out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = root.nodeType === 3 ? root : w.nextNode(); n; n = n === root ? null : w.nextNode()) {
    if (!words.intersectsNode(n)) continue;
    const a = n === words.startContainer ? words.startOffset : 0, b = n === words.endContainer ? words.endOffset : n.length;
    if (b > a && n.data.slice(a, b).trim()) out.push([n, a, b]);
  }
  return out;
}

/** Hold all three under `over` (the overlay, about to open). Returns the function that gives them back, to call once it has closed. */
export function holdPointer(over) {
  // Opened again at once: the mouse hasn't moved since, and the browser may not have found again what's under it.
  const under = ending ? ending(true).filter(el => el.isConnected) : [...document.querySelectorAll(":hover")], at = document.activeElement !== document.body ? document.activeElement : null, sel = getSelection();
  const kinds = new Map(under.map(el => [el, ["hover"]])), add = (el, k) => kinds.set(el, [...(kinds.get(el) || []), k]);
  if (at) for (const k of ["focus", "focus-visible"]) if (at.matches(":" + k)) add(at, k);
  for (let el = at; el; el = el.parentElement) add(el, "focus-within");
  if (kinds.size) for (const s of document.styleSheets) try { teach(s.cssRules); } catch {}   // a sheet from elsewhere can't be read
  for (const [el, k] of kinds) el.setAttribute("data-held", k.join(" "));

  let ends = null;
  if (sel.rangeCount && !sel.isCollapsed && sel.toString()) {
    ends = [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset];
    words = sel.getRangeAt(0).cloneRange();
    if (window.CSS && CSS.highlights) CSS.highlights.set("held", new Highlight(words));
  }
  top = over;

  return () => {
    top = null;
    if (window.CSS && CSS.highlights) CSS.highlights.delete("held");
    words = null;
    if (ends && ends[0].isConnected && ends[2].isConnected && getSelection().isCollapsed) try { getSelection().setBaseAndExtent(...ends); } catch {}   // from the end it was dragged from, so Shift goes on from there
    const send = (el, C, type, bubbles) => el.dispatchEvent(new C(type, { bubbles, composed: true, ...(C === PointerEvent ? { pointerType: "mouse" } : {}) }));
    if (at && document.activeElement !== at && at.isConnected) { send(at, FocusEvent, "blur", false); send(at, FocusEvent, "focusout", true); }
    // The browser finds what's under the mouse again at its next frame or move: until then the mark stays, so nothing blinks. What the mouse has left by then is told.
    const done = again => {
      clearTimeout(t); removeEventListener("pointermove", done, true); ending = null;
      for (const el of kinds.keys()) el.removeAttribute("data-held");
      if (again === true) return under;
      const left = under.filter(el => el.isConnected && !el.matches(":hover")), last = left[left.length - 1];
      if (last) { send(last, PointerEvent, "pointerout", true); send(last, MouseEvent, "mouseout", true); }
      for (const el of left.reverse()) { send(el, PointerEvent, "pointerleave", false); send(el, MouseEvent, "mouseleave", false); }
    };
    const t = setTimeout(done, 150); addEventListener("pointermove", done, true); ending = done;
  };
}
