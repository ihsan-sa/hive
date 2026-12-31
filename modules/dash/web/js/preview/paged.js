// A Markdown file as printed pages: the rendered document set on US Letter sheets (8.5 × 11 in at 96 px an inch, 0.5 in margins),
// in a book face, numbered at the foot, scaled to fit the panel. The preview panel's Page tab (js/ui/preview.js), the Edit tab's live
// side (edit.js) and file markup's boxes (markup.js, which finds the .pg-sheet elements) use it. Save as → PDF prints the same pages.
// The person, 1122104123fb: "view MDs in PDF render where it renders them nicely as a PDF and then I can comment and box on those".
// The person (k3427): "pinch and zoom and click buttons etc and we shouldnt have much margin everywhere": thin margins on the
// paper and round it, and a pinch, Ctrl/⌘ + wheel (a trackpad pinch) or a double-tap zooms in past the fit; links and boxes still click.
// paged(text) → node (.pv-pg). The split into pages happens once the node is in the document, since it needs measuring.
import { h, tr } from "../core/dom.js";
import { markdown } from "../ui/markdown.js";

export const PAGE_W = 816, PAGE_H = 1056, MARGIN = 48;
const CH = PAGE_H - 2 * MARGIN;   // the text block's height
const HEAD = /^H[1-6]$/;

function sheet() {
  const c = h("div", { class: "pg-c" });
  return { sheet: h("div", { class: "pg-sheet" }, c, h("div", { class: "pg-n", "aria-hidden": "true" })), c };
}
const over = c => { const l = c.lastElementChild; return !!l && l.offsetTop + l.offsetHeight > CH + 0.5; };

// A list or table that runs off the foot is split between items: as many as fit stay, the rest go on as a copy of the block.
// Every look at a height lays the page out again, so the cut is read off once with the items in and then only nudged, and what goes on
// carries no more items than a page can hold (the others wait in _more). Items put back one at a time, all of them on every page, held a
// 90 kB file up for ten seconds, and the browser for good with a long chat behind it.
const MORE = 80;
const itemsOf = b => (b.tagName === "UL" || b.tagName === "OL" ? b : b.classList && b.classList.contains("md-tw") ? b.querySelector("tbody") : null);
const feed = b => { const m = b._more; itemsOf(b).append(...m.slice(0, MORE)); b._more = m.length > MORE ? m.slice(MORE) : null; };
function split(b, c, alone) {
  const box = itemsOf(b), kids = box ? [...box.children] : [], later = b._more || [];
  if (kids.length < 2) return null;
  const foot = c.getBoundingClientRect().top + CH + 0.5;
  let n = kids.findIndex(k => k.getBoundingClientRect().bottom > foot);
  if (n < 0) n = kids.length - 1;   // only the block's own foot is over
  kids.slice(n).forEach(k => k.remove());
  const rest = b.cloneNode(b !== box);   // while the rows are out: a copy of the table's heads, or of the empty list
  if (b !== box) rest.querySelector("tbody").replaceChildren();
  while (n && over(c)) kids[--n].remove();
  for (; n < kids.length; n++) { box.append(kids[n]); if (over(c)) { kids[n].remove(); break; } }   // a table's rows can come out shorter once the long ones are gone
  if (n === kids.length && !later.length) return null;   // it fits after all
  if (!n && !alone) { kids.forEach(k => box.append(k)); return null; }
  if (!n) { box.append(kids[0]); n = 1; }
  b._more = null; rest._more = [...kids.slice(n), ...later];
  feed(rest);
  if (rest.tagName === "OL") rest.start = (b.start || 1) + n;
  rest.dataset.cont = "";
  return rest;
}

/** Lay the rendered Markdown's blocks out on sheets inside host (which must be in the document). Resolves to the sheets, or to null when
 *  wanted() says nobody is waiting any more. A long file is laid out a slice at a time, so the app still answers while it is; done(sheets)
 *  gets the finished ones after each slice, to show them while the rest is laid out. */
const SLICE = 40;   // ms
export async function paginate(md, host, wanted = async () => true, done = () => {}) {
  const queue = [...md.children], sheets = [];
  let t = performance.now();
  let pg = null;
  const fresh = () => { pg = sheet(); host.append(pg.sheet); sheets.push(pg.sheet); pg.sheet.dataset.p = String(sheets.length); };
  while (queue.length) {
    if (performance.now() - t > SLICE) { done(pg ? sheets.slice(0, -1) : sheets); await new Promise(go => setTimeout(go)); if (!await wanted()) return null; t = performance.now(); }
    const b = queue.shift();
    if (!pg) fresh();
    pg.c.append(b);
    let full = over(pg.c);
    while (!full && b._more) { feed(b); full = over(pg.c); }
    if (!full) continue;
    const alone = pg.c.children.length === 1;
    const rest = split(b, pg.c, alone);
    if (rest) { queue.unshift(rest); pg = null; continue; }
    if (alone) { pg.sheet.dataset.tall = ""; pg = null; continue; }   // taller than a page by itself: its sheet grows
    b.remove();
    if ([...pg.c.children].every(x => HEAD.test(x.tagName))) { pg.c.append(b); pg.sheet.dataset.tall = ""; pg = null; continue; }   // only its heading above it: they stay together on a sheet that grows
    const prev = pg.c.lastElementChild;   // a heading never ends a page: it goes over with what it heads
    if (prev && HEAD.test(prev.tagName) && pg.c.children.length > 1) { prev.remove(); queue.unshift(prev, b); }
    else queue.unshift(b);
    pg = null;
  }
  if (!sheets.length) fresh();
  sheets.forEach((s, i) => { s.querySelector(".pg-n").textContent = sheets.length > 1 ? tr(`${i + 1} of ${sheets.length}`) : ""; });
  return sheets;
}

// A diagram or formula drawn after the split (mermaid, math) can come out taller than it measured: its sheet grows rather than cut it.
function grow(sheets) {
  const ro = new ResizeObserver(() => sheets.forEach(s => {
    const c = s.querySelector(".pg-c"); if (!c || s.hasAttribute("data-tall") || !c.lastElementChild) return;
    const C = c.getBoundingClientRect(), L = c.lastElementChild.getBoundingClientRect();   // in screen terms on both sides, so the panel's zoom cancels out
    // Small slack: scaled down in a narrow panel, lines round to whole pixels and a full page can come out a few px long (into the margin).
    if (C.height && (L.bottom - C.top) / C.height > 1.03) s.dataset.tall = ""; }));
  sheets.forEach(s => { for (const b of s.querySelector(".pg-c").children) ro.observe(b); });
}

/** The pages scale down to the width they have (never up), like a PDF viewer's fit-to-width; the reader's zoom (u, 1 to 4) multiplies that. */
const ZMAX = 4;
function fit(root, wrap, u0) {
  let base = 1, u = u0 || 1;
  const apply = () => { wrap.style.zoom = String(base * u); root.dataset.u = String(u); root.toggleAttribute("data-zoomed", u > 1.01); };
  const ro = new ResizeObserver(() => {
    const w = root.clientWidth;
    if (!w) return;
    base = Math.min(1, (w - (w < 500 ? 8 : 16)) / PAGE_W);
    apply();
  });
  ro.observe(root);
  // The zoom keeps the point under the fingers (or the pointer) where it is: measure where it sits on the pages, zoom, then scroll it back.
  // The two ways can scroll in two boxes: in Memory the pages scroll sideways in their own box and down with the note.
  const scroller = way => { for (let e = root.parentElement; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e)[way])) return e; return document.scrollingElement; };
  const zoomTo = (nu, x, y) => {
    nu = Math.max(1, Math.min(ZMAX, nu)); if (Math.abs(nu - u) < 0.001) return;
    const R = wrap.getBoundingClientRect(), fx = (x - R.left) / (R.width || 1), fy = (y - R.top) / (R.height || 1);
    u = nu; apply();
    const N = wrap.getBoundingClientRect();
    scroller("overflowX").scrollLeft += N.left + fx * N.width - x; scroller("overflowY").scrollTop += N.top + fy * N.height - y;
  };
  const boxing = () => !!root.closest("[data-boxing]");
  root.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey) || boxing()) return;
    e.preventDefault(); zoomTo(u * Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.01), e.clientX, e.clientY);
  }, { passive: false });
  // Two fingers: the gap between them sets the zoom. touch-action (CSS) leaves one-finger panning to the browser and the pinch to here.
  let pinch = null, tap = null;
  const mid = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) });
  root.addEventListener("touchstart", e => {
    if (e.touches.length === 2 && !boxing()) { const m = mid(e.touches); pinch = { d: m.d || 1, u }; tap = null; }
  }, { passive: true });
  root.addEventListener("touchmove", e => {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const m = mid(e.touches); zoomTo(pinch.u * m.d / pinch.d, m.x, m.y);
  }, { passive: false });
  root.addEventListener("touchend", e => {
    if (pinch) { if (e.touches.length < 2) pinch = null; tap = null; return; }
    // A double-tap on the paper (not on a link, a box or a button) goes to 2× there, or back to the fit.
    const t = e.changedTouches[0]; if (!t || e.touches.length || boxing() || (e.target.closest && e.target.closest("a,button,input,textarea,select,[role=button]"))) { tap = null; return; }
    const now = Date.now();
    if (tap && now - tap.t < 300 && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) < 30) { tap = null; if (e.cancelable) e.preventDefault(); zoomTo(u > 1.01 ? 1 : 2, t.clientX, t.clientY); }
    else tap = { t: now, x: t.clientX, y: t.clientY };
  });
  root.addEventListener("touchcancel", () => { pinch = null; tap = null; });
  // Safari's own pinch events: kept from zooming the whole app; the touch handlers above do the zoom.
  root.addEventListener("gesturestart", e => e.preventDefault());
  root.addEventListener("gesturechange", e => e.preventDefault());
  root.zoomTo = zoomTo;   // the drive (test/drive_page_zoom.mjs) and a zoom button can call it
  return ro;
}

// md: the document already rendered (Knowledge passes its own, whose note links open within the page); else markdown(text).
export function paged(text, { cut, md: given, zoom, base, whole } = {}) {   // zoom: the reader's zoom to start at (edit.js keeps it across redraws); whole: show nothing until every page is ready
  const wrap = h("div", { class: "pg-sheets" });
  const root = h("div", { class: "pv-pg", "data-paging": "" }, wrap,
    h("p", { class: "pg-wait meta", role: "status" }, "Laying out the pages…"),
    cut ? h("p", { class: "pv-cut meta" }, "Cut here: the file is longer. Download it for the rest.") : null);
  const md = given || markdown(text, null, null, { dated: true, base });
  let ro = null, tries = 0;
  const there = async () => { for (let i = 0; !root.isConnected; i++) { if (i > 100) return false; await new Promise(go => setTimeout(go, 100)); } return true; };   // taken off the screen midway: held for as long, in case it comes back
  // A picture has no height until it is here, and the pages are cut by height: wait for them, for a few seconds at most. One that
  // won't load has turned into its file chip by then (markdown.js picture), before the pages are copied from this.
  const pics = () => Promise.race([Promise.all([...md.querySelectorAll("img")].map(i => new Promise(go => { const on = () => setTimeout(go, 0); if (i.complete) on(); else { i.addEventListener("load", on); i.addEventListener("error", on); } }))), new Promise(go => setTimeout(go, 4000))]);
  const lay = async () => {
    if (!root.isConnected) { if (++tries < 600) requestAnimationFrame(lay); return; }   // measured only once it is on screen (given up after ~10 s off it)
    // Measured off to the side at full size, so the panel's zoom and width don't change where pages break.
    const host = h("div", { class: "pg-sheets pg-measure", "aria-hidden": "true" });
    document.body.append(host);
    try {
      // Each page goes to the panel as it is finished: a long file laid out whole first left the panel grey for as long as that took.
      const show = done => { const add = done.filter(s => s.parentNode === host); if (!add.length) return; if (!ro) ro = fit(root, wrap, zoom); wrap.append(...add); };
      const ss = await paginate(md, host, there, whole ? undefined : show);
      if (!ss) return;
      show(ss); grow(ss);
    } finally { host.remove(); }
    delete root.dataset.paging;
    root.querySelector(".pg-wait").remove();
    root.dispatchEvent(new CustomEvent("pg-laid", { bubbles: true }));
  };
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(pics).then(() => requestAnimationFrame(lay));
  return root;
}
