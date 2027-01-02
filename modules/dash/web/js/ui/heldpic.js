// A picture the person adds or sends is loaded once, here, and that one element is moved into each place that draws it: the bubble, then the saved
// post. A new <img> shows nothing until it has loaded, also from an address this page just used: under the service worker Chrome reads it again. On a
// busy computer that was an empty box for 0.2 s at Send and 0.5 s when the saved post took over (01010838a246, 0101115178d3; drive_sent_picture).
const BY = new Map(), WARM = new Map();   // address -> its loaded element; File -> the address made for it before it was sent
/** An address for this picture, loading now. */
export function newPic(file) {
  const u = URL.createObjectURL(file), im = new Image(); im.src = u; BY.set(u, im);
  if (BY.size > 40) BY.delete(BY.keys().next().value);   // only its element: the address still works, and loads as any picture does
  return u;
}
export function dropPic(u) { BY.delete(u); URL.revokeObjectURL(u); }
/** A picture added to root's box, which draws it itself: loaded here for the bubble that Send will show. */
export function warmPic(file) {
  if (WARM.has(file)) return; WARM.set(file, newPic(file));
  if (WARM.size > 20) { const [f, u] = WARM.entries().next().value; WARM.delete(f); dropPic(u); }
}
/** That address, for one send only: each message frees its own. */
export function takePic(file) { const u = WARM.get(file); WARM.delete(file); return u || newPic(file); }
/** img, just made for a redraw. Once it is on the page, and before the screen is drawn, the loaded element takes its place. If that one still stands
 *  somewhere else (the same chat in a side panel), img goes there. A redraw that kept the old element leaves img off the page: nothing moves. */
export function heldPic(img) {
  const u = img.getAttribute("src"); if (!BY.has(u)) return img;
  const put = () => {
    const k = BY.get(u); if (!k || k === img) return true; if (!img.isConnected) return false;
    for (const { name } of [...k.attributes]) if (name !== "src" && !img.hasAttribute(name)) k.removeAttribute(name);
    for (const { name, value } of img.attributes) if (name !== "src") k.setAttribute(name, value);
    const at = k.parentNode, next = k.nextSibling; img.replaceWith(k); if (at) at.insertBefore(img, next);
    return true;
  };
  queueMicrotask(() => put() || requestAnimationFrame(put));
  return img;
}
