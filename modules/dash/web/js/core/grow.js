// The write boxes that grow with what's typed (field-sizing:content in the CSS), for browsers without it: phones with iOS before 26.2.
// A new box of this kind goes on the list too (test/test_floor.mjs looks for its class here). max-height stays the CSS's.
const BOXES = ".cp-t,.fp-steer-in,.dv-gfield,.kb-ask-in";
if (!CSS.supports("field-sizing", "content")) {
  const seen = new WeakSet();
  const fit = n => {
    if (!n.isConnected || !n.clientWidth) return;
    const was = n.style.height, top = n.scrollTop;
    n.style.height = "auto";
    const c = getComputedStyle(n), rows = n.scrollHeight + (c.boxSizing === "border-box" ? parseFloat(c.borderTopWidth) + parseFloat(c.borderBottomWidth) : -parseFloat(c.paddingTop) - parseFloat(c.paddingBottom));
    n.style.height = rows + "px"; if (n.style.height === was) n.scrollTop = top;
  };
  // A redraw takes the height off again (dom.js drops a style the new copy doesn't have): put it back before the next paint.
  const redrawn = new MutationObserver(l => { for (const n of new Set(l.map(m => m.target))) if (!n.style.height) fit(n); });
  const box = e => { const n = e.target; return n && n.nodeName === "TEXTAREA" && n.matches(BOXES) ? n : null; };
  const on = e => { const n = box(e); if (!n) return; if (!seen.has(n)) { seen.add(n); redrawn.observe(n, { attributes: true, attributeFilter: ["style"] }); } fit(n); };
  // First in line (capture), so the box has its height before the composer lays its Markdown over it.
  addEventListener("input", on, true); addEventListener("focusin", on, true);
  // Sending empties the box from code, which fires no input event.
  const later = () => { const n = document.activeElement; if (n && seen.has(n)) setTimeout(() => fit(n), 60); };
  addEventListener("keyup", later, true); addEventListener("click", e => { const f = e.target.closest?.(".cp,.fp-steer,.dv-general,.kb-ask-f"); if (f) setTimeout(() => f.querySelectorAll(BOXES).forEach(n => seen.has(n) && fit(n)), 60); }, true);
}
