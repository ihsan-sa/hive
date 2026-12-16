// Messages scrolled far off screen are not drawn (content-visibility:auto), each with its own measured height held in its place, so
// nothing moves: the browser skips their layout and paint while a long chat scrolls. An iPad-paced scroll up a 125-message chat
// with ink spent 6.2 s blocked; 3.0 s with this (the person, 120623062462: "scrolling chat is still slow"). Only a message already
// drawn once is switched over, with the height it was drawn at, so an estimate never makes the page jump (Safari may not correct
// a jump the way Chrome's scroll anchoring does). A message that later changes size while on screen keeps its new size (auto).
// Only far ones: content-visibility:auto also clips a message to its own box, on screen too, so a chip's 44 px touch area, a widened
// ink sheet or a menu that reaches past the box lost its outer part (Dec 15 nightly, 7 checks; a1831). Within NEAR px of the box a message is
// drawn in full ([data-cv] off); past it, it is switched over at the height it had on leaving.
const NEAR = 1200;
let pending = false, io = null, root = null;
// the size held is the content's own: the box's padding and border come on top, so they are taken off (a4ce3: held 12 px too tall before)
// Snapped to layout's 1/64 px: the computed height is a 6-digit string (47.453125 reads "47.4531"), and a size held 1/64 px short
// changed the message by that much as it was switched over mid-scroll, which the chat's ResizeObserver took for growth and pinned
// a card's glide back to the bottom (drive_ink, Dec 16, aabe2).
const px = v => parseFloat(v) || 0, inner = a => { const c = getComputedStyle(a);
  return Math.round((px(c.height) - (c.boxSizing === "border-box" ? px(c.paddingTop) + px(c.paddingBottom) + px(c.borderTopWidth) + px(c.borderBottomWidth) : 0)) * 64) / 64; };
const seen = es => { const far = [];
  for (const e of es) { const a = e.target;
    if (e.isIntersecting) a.removeAttribute("data-cv"); else if (a.isConnected && !a.hasAttribute("data-cv")) far.push(a); }
  const hs = far.map(inner);   // one read for the lot
  far.forEach((a, i) => { if (hs[i] > 0) { a.style.containIntrinsicSize = `auto ${hs[i]}px`; a.setAttribute("data-cv", ""); } }); };
export function cvSync() {
  if (pending) return; pending = true;
  requestAnimationFrame(() => setTimeout(() => {
    pending = false;
    const box = document.querySelector("#main .cm-msgs"); if (!box) return;
    if (box !== root) { io?.disconnect(); root = box; io = new IntersectionObserver(seen, { root: box, rootMargin: `${NEAR}px 0px` }); }
    for (const a of box.querySelectorAll(":scope > article.msg")) if (a.__cv !== io) { a.__cv = io; io.observe(a); }
  }, 0));
}
