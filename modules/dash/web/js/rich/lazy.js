// Draw expensive things only near the screen, a few at a time, when the browser is idle.
// <rc-lazy data-kind=K> costs nothing in a tree that is built and thrown away (each poll builds one): only an element that
// reaches the page is watched, so a thread with no code or maths never starts any of this.
// Wrap it in a [data-own][data-sig] element: morph() then leaves what was drawn alone until the source changes.
const KINDS = {}, QUICK = {}, queue = [];
let io = null, busy = false;

// quick(el): an optional synchronous draw from what was drawn before (math.js keeps each drawn formula). When it returns true the
// element is drawn the moment it reaches the page: a full redraw of the chat then puts the maths back as it was, not as source to be
// drawn again a few at a time (the person, 12081153c83b: "it just keeps re rendering").
export const lazyKind = (kind, draw, quick) => { KINDS[kind] = draw; if (quick) QUICK[kind] = quick; };

const idle = ms => new Promise(r => (self.requestIdleCallback ? requestIdleCallback(r, { timeout: ms }) : setTimeout(r, 30)));

// What is on the screen goes first, then what is nearest to it: a fast scroll puts hundreds of formulas in the queue, and the ones it
// stopped at used to wait behind all it had passed (af12f, 01011426ad97). One read of their places for each turn, before anything is drawn.
// Tells how many of them are on the screen.
function nearest() {
  const H = innerHeight, far = new Map();
  for (const el of queue) { const r = el.isConnected && !el._drawn ? el.getBoundingClientRect() : null; far.set(el, !r ? Infinity : r.bottom < 0 ? -r.bottom : r.top > H ? r.top - H : 0); }
  queue.sort((a, b) => far.get(a) - far.get(b));
  return queue.filter(el => far.get(el) === 0).length;
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    let here = 1;
    while (queue.length) {
      await idle(here > 0 ? 30 : 100);   // a busy page has no idle time: what someone is looking at doesn't wait for it
      here = nearest();
      const t = performance.now() + (here ? 8 : 0);   // twice the time for what is on the screen
      while (queue.length && performance.now() - t < 8) {
        const el = queue.shift(); here--;
        if (!el.isConnected || el._drawn) continue;
        el._drawn = true;
        try { await KINDS[el.dataset.kind]?.(el); } catch (e) { console.warn("rich: couldn't draw", el.dataset.kind, e); }
      }
    }
  } finally { busy = false; }
}

function seen(entries) {
  for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); }
  if (queue.length) pump();
}

class RcLazy extends HTMLElement {
  connectedCallback() {
    if (this._drawn || this.querySelector("mark")) return;  // search marks live in the source text: leave it as it is
    if (QUICK[this.dataset.kind]?.(this)) { this._drawn = true; return; }
    (io ||= new IntersectionObserver(seen, { rootMargin: "800px", scrollMargin: "800px" })).observe(this);
  }
  disconnectedCallback() { io?.unobserve(this); }
}
if (!customElements.get("rc-lazy")) customElements.define("rc-lazy", RcLazy);
