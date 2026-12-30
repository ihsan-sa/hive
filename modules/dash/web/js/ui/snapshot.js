// A picture of the page as it stands, with no browser prompt. The page is copied into an SVG image (foreignObject) with its own style sheets, so it
// keeps the same selectors, tokens and container queries, and the image is drawn on a canvas. A library like html2canvas re-implements CSS and can't read light-dark().
// Not in the picture: what an iframe shows (a plain box with a line of words stands in its place), and WebGL canvases. A browser that can't do this (Safari taints or blanks it) throws, and the caller offers its other ways.
import { tr } from "../core/dom.js";
import { heldText } from "./held.js";

const LIMIT_MS = 4000;

function cssOf(sheet, fonts) {
  let out = "";
  for (const r of sheet.cssRules) out += (r instanceof CSSImportRule && r.styleSheet ? cssOf(r.styleSheet, fonts) : fonts.get(r) || r.cssText) + "\n";
  return out;
}
const fontFiles = new Map();   // address -> data: URL, so only the first picture fetches
const asData = blob => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(blob); });
/** An SVG image can't load anything itself, so without this its text is in a fallback font, a little wider, and lines break in other places than on the screen.
 *  Each @font-face the page has actually used, with its file in the rule. Rule -> its text. A file that can't be read just leaves that rule as it was. */
async function fontsIn(sheets) {
  const used = new Set([...document.fonts].filter(f => f.status === "loaded").map(f => f.family.replace(/["']/g, ""))), fonts = new Map();
  const walk = async sheet => {
    for (const r of sheet.cssRules) {
      if (r instanceof CSSImportRule && r.styleSheet) await walk(r.styleSheet);
      if (!(r instanceof CSSFontFaceRule) || !used.has(r.style.getPropertyValue("font-family").replace(/["']/g, ""))) continue;
      const m = /url\(["']?([^"')]+)/.exec(r.cssText); if (!m) continue;
      try {
        const url = new URL(m[1], sheet.href || location.href).href;
        if (!fontFiles.has(url)) { const got = await fetch(url); if (!got.ok) continue; fontFiles.set(url, await asData(await got.blob())); }
        fonts.set(r, r.cssText.replace(/src:[^;}]*/, () => `src: url("${fontFiles.get(url)}")`));
      } catch {}
    }
  };
  for (const s of sheets) await walk(s);
  return fonts;
}
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";   // one clear pixel
function urlOf(im, w, hh) {   // a same-origin picture as a data: URL big enough for the size it's shown, in its own proportions (object-fit still crops it)
  const c = document.createElement("canvas"), k = Math.max(w / im.naturalWidth, hh / im.naturalHeight), fit = n => Math.min(4096, Math.max(1, Math.round(n * k)));
  c.width = fit(im.naturalWidth); c.height = fit(im.naturalHeight);
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}
const inWindow = r => r.width && r.height && r.bottom > 0 && r.right > 0 && r.top < document.documentElement.clientHeight && r.left < document.documentElement.clientWidth;
/** Pictures a script put on an element as its background or mask (the KiCad viewer's drawing layers, js/preview/cad.js) are files too, so they came out blank
 *  (the person, 12211739e6d8). Loaded here first, because the copy is made in one go. Element -> [style property, its image]. */
async function stylePics() {
  const pics = new Map(), wait = [];
  for (const el of document.body.querySelectorAll("[style*='url(']")) {
    const mask = el.style.maskImage || el.style.webkitMaskImage, m = /^url\(["']?((?!data:)[^"')]+)["']?\)$/.exec(mask || el.style.backgroundImage);
    if (!m || !inWindow(el.getBoundingClientRect())) continue;
    const im = new Image(); im.src = m[1];
    wait.push(im.decode().then(() => pics.set(el, [mask ? "mask" : "background", im]), () => {}));
  }
  await Promise.race([Promise.all(wait), new Promise(ok => setTimeout(ok, LIMIT_MS / 2))]);
  return pics;
}
/** Draws the part of that picture that's in the window, so a sheet zoomed to many times the screen stays one screen of pixels. */
function keepStylePic(el, t, cs, [kind, im], scale) {
  const px = v => v.split(" ").map(parseFloat), size = cs[kind + "Size"], pos = cs[kind + "Position"];
  if (!/^[\d.]+px [\d.]+px$/.test(size) || !/^-?[\d.]+px -?[\d.]+px$/.test(pos)) return;   // only the placed-by-pixels kind
  const [w, h] = px(size), [x, y] = px(pos), r = el.getBoundingClientRect(), k = r.width / el.offsetWidth || 1;
  const x0 = Math.max(0, -r.left / k), y0 = Math.max(0, -r.top / k), x1 = Math.min(el.offsetWidth, (innerWidth - r.left) / k), y1 = Math.min(el.offsetHeight, (innerHeight - r.top) / k);
  if (x1 <= x0 || y1 <= y0) return;
  const c = document.createElement("canvas"), q = k * scale; c.width = Math.ceil((x1 - x0) * q); c.height = Math.ceil((y1 - y0) * q);
  c.getContext("2d").drawImage(im, (x - x0) * q, (y - y0) * q, w * q, h * q);
  const set = (p, v) => { t.style.setProperty(kind + p, v); if (kind === "mask") t.style.setProperty("-webkit-mask" + p, v); };
  set("-image", `url("${c.toDataURL("image/png")}")`); set("-size", `${c.width / q}px ${c.height / q}px`); set("-position", `${x0}px ${y0}px`);
}
/** Show the element's scroll position in a copy that can't scroll. `translate` leaves any transform of its own alone and doesn't change layout. */
function keepScroll(from, to, placed) {
  const x = from.scrollLeft, y = from.scrollTop; if (!x && !y) return;
  // The copy sits at its top, so its scrollbar would show the thumb at the top while the page's is wherever the person scrolled to: the frozen screen
  // looked as if it had jumped. Keep the scrollbar's room, leave the thumb out.
  if (from.offsetWidth - from.clientWidth > from.clientLeft * 2 || from.offsetHeight - from.clientHeight > from.clientTop * 2) { to.style.setProperty("overflow", "hidden", "important"); to.style.setProperty("scrollbar-gutter", "stable", "important"); }
  if ([...to.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) {   // bare text can't be moved, so it gets a box
    const box = document.createElement("div"); box.append(...to.childNodes); to.append(box);
    box.style.translate = `${-x}px ${-y}px`; return;
  }
  // Children out of view are left out, so the picture holds one screen of a long thread, not all of it shifted far off: a far-moved layer is what some
  // browsers (Chrome on Windows) left blank, even with the rest only hidden (the person, 2026-11-07: the chat came out empty). With the ones above
  // gone, those in view sit near the top already and move by at most a screen, by a plain offset where they can, which paints without a layer of its own.
  const box = from.getBoundingClientRect();
  const flows = c => c.getClientRects().length && /^(static|relative)$/.test(getComputedStyle(c).position), seen = c => { const r = c.getBoundingClientRect(); return !(r.bottom < box.top || r.top > box.bottom || r.right < box.left || r.left > box.right); };
  const kids = [...from.children], twins = [...to.children];
  const first = kids.find(flows), firstSeen = kids.find(c => flows(c) && seen(c));
  // With the rows above it dropped, firstSeen takes first's place, less the difference in their top margins. A child with no box (display:none, like the focus
  // pane's hidden Back link) has no place to take: measured, it reads as 0,0 and shifted the whole pane by its distance from the window's top (the person, 11081917052a).
    const mt = c => parseFloat(getComputedStyle(c).marginTop) || 0;
    const gone = first && firstSeen ? firstSeen.getBoundingClientRect().top - first.getBoundingClientRect().top - mt(firstSeen) + mt(first) : 0, yy = y - gone;
  // A long list one or two boxes down (the side chat's log sits in a wrapper beside its head and foot) would still move as one far-off layer: leave out its
  // rows above and below the view too, and move what follows by that much less (the person, 11301621583c: the side chat came out blank below one message).
  const rowsIn = c => { let q = [[c, null]]; for (let d = 0; d < 3 && q.length; d++) { const nq = []; for (const [e, path] of q) { if (e !== c && e.children.length >= 8 && e.getBoundingClientRect().height > box.height * 2) return path; [...e.children].forEach((k, j) => nq.push([k, path ? [...path, j] : [j]])); } q = nq; } return null; };
  let inner = 0, cutAt = -1;
  kids.forEach((c, i) => {
    const t = twins[i]; if (cutAt >= 0 || !t || !seen(c) || !flows(c) || c.scrollTop) return;
    const path = rowsIn(c); if (!path) return;
    // The cut moves the whole kid by less, so it only works when nothing sits beside the list or a box on the way down to it: the focus
    // page's side column, beside its main column, came out shifted by the cut, or pulled into view when it was
    // above it (drive_feedback_snapshot_focus).
    const beside = e => [...e.parentElement.children].some(s => { if (s === e || !s.getClientRects().length) return false; const a = s.getBoundingClientRect(), b = e.getBoundingClientRect(); return a.top < b.bottom - 1 && b.top < a.bottom - 1; });
    let L = c, T = t; for (const j of path) { L = L.children[j]; T = T && T.children[j]; if (beside(L)) return; }
    if (!T || T.children.length !== L.children.length) return;
    const rows = [...L.children], r0 = rows.find(flows), rs = rows.find(r => flows(r) && seen(r));
    if (!r0 || !rs) return;
    rows.forEach((r, j) => { if (!seen(r)) T.children[j].style.setProperty("display", "none", "important"); });
    inner = rs.getBoundingClientRect().top - r0.getBoundingClientRect().top - mt(rs) + mt(r0);
    cutAt = i;   // the kid whose rows were cut: it and the ones after it move by the cut less
  });
  const lastSeen = kids.findLastIndex(c => flows(c) && seen(c));
  kids.forEach((c, i) => {
    const t = twins[i]; if (!t) return;
    if (!seen(c)) { t.style.setProperty("display", "none", "important"); return; }
    if (i > lastSeen && getComputedStyle(c).position === "sticky") {   // stuck to the bottom (the chat's Latest button): its own place is under rows left out here
      const r = c.getBoundingClientRect(); placed.add(c); if (getComputedStyle(from).position === "static") to.style.position = "relative";
      Object.assign(t.style, { position: "absolute", inset: "auto", margin: "0", boxSizing: "border-box", width: r.width + "px", height: r.height + "px", left: r.left - box.left - from.clientLeft + "px", top: r.top - box.top - from.clientTop + "px" }); return;
    }
    if (flows(c)) {
      const cs = getComputedStyle(c), rel = cs.position === "relative", top = parseFloat(cs.top) || 0, left = parseFloat(cs.left) || 0;
      t.style.position = "relative"; t.style.top = (rel ? top : 0) - (cutAt >= 0 && i >= cutAt ? yy - inner : yy) + "px"; t.style.left = (rel ? left : 0) - x + "px"; t.style.bottom = t.style.right = "auto";
    } else t.style.translate = `${-x}px ${-y}px`;
  });
}
/** A sticky element in a copy that can't scroll would sit where it started: put it where it's stuck now. It keeps its place in the flow and its stacking.
 *  All measured in one layout (a table can have hundreds of sticky cells), parents first, so a sticky inside a sticky moves only by its own part. */
function keepStuck(pairs) {
  const now = pairs.map(([el]) => el.getBoundingClientRect()), had = pairs.map(([el]) => el.getAttribute("style"));
  for (const [el] of pairs) { el.style.setProperty("position", "relative", "important"); el.style.setProperty("inset", "auto", "important"); }
  const from = pairs.map(([el]) => el.getBoundingClientRect());   // read and put back within this task, so it never paints
  pairs.forEach(([el], i) => { if (had[i] === null) el.removeAttribute("style"); else el.setAttribute("style", had[i]); });
  const total = new Map();
  pairs.forEach(([el, t], i) => {
    const x = now[i].left - from[i].left, y = now[i].top - from[i].top; total.set(el, [x, y]);
    let up = el.parentElement; while (up && !total.has(up)) up = up.parentElement;
    const [px, py] = up ? total.get(up) : [0, 0];
    t.style.position = "relative"; t.style.inset = "auto"; t.style.left = (x - px) + "px"; t.style.top = (y - py) + "px";
  });
}
/** The page's scroll moves the whole copy, which makes the copy's body what a fixed element is placed against: put it back where it is in the window. */
function keepFixed(cs, t, ox, oy) {
  t.style.inset = "auto"; t.style.width = cs.width; t.style.height = cs.height;
  t.style.left = (parseFloat(cs.left) + ox) + "px"; t.style.top = (parseFloat(cs.top) + oy) + "px";
}
/** A window opened with showModal sits in the browser's top layer, centred, over a backdrop. A copy has neither, so it would land behind or below the page:
 *  put it back where it is on the screen, on top of everything, with its backdrop as a plain element. Later windows go over earlier ones, as they were opened. */
function keepModal(modals, copy, ox, oy) {
  const W = document.documentElement.clientWidth, H = document.documentElement.clientHeight;
  modals.forEach(([el, t], i) => {
    const r = el.getBoundingClientRect(), z = 2147480000 + i * 2, shade = document.createElement("div");
    shade.style.cssText = `position:fixed;left:${ox}px;top:${oy}px;width:${W}px;height:${H}px;z-index:${z};background:${getComputedStyle(el, "::backdrop").backgroundColor}`;
    Object.assign(t.style, { position: "fixed", inset: "auto", left: r.left + ox + "px", top: r.top + oy + "px", width: r.width + "px", height: r.height + "px", margin: "0", maxWidth: "none", maxHeight: "none", boxSizing: "border-box", overflow: "hidden", zIndex: z + 1 });
    copy.append(shade, t);   // out of whatever it was opened in, which might clip it
  });
}
/** Words the person had marked when the overlay opened: a copy has no marking, so they get it as a background, as tall as their line, as the browser's is. */
function keepMarked(marked, colour) {
  for (const [from, a, b, t] of marked) {
    if (!t.isConnected && !t.parentNode) continue;
    const box = document.createElement("held-words"), mid = t.splitText(a); mid.splitText(b - a);
    const r = document.createRange(); r.setStart(from, a); r.setEnd(from, b);
    const tall = r.getClientRects()[0], line = parseFloat(getComputedStyle(from.parentElement).lineHeight), pad = tall && line > tall.height ? (line - tall.height) / 2 : 0;
    box.style.cssText = `background:${colour};padding:${pad}px 0;-webkit-box-decoration-break:clone;box-decoration-break:clone`;
    mid.replaceWith(box); box.append(mid);
  }
}
function copyPage(scale, pics) {
  const body = document.body;
  const copy = body.cloneNode(true), all = [...body.querySelectorAll("*")], twins = [...copy.querySelectorAll("*")];
  const texts = n => { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), l = []; while (w.nextNode()) l.push(w.currentNode); return l; };
  const held = heldText(), mine = held.length ? texts(body) : [], theirs = held.length ? texts(copy) : [], marked = held.map(([n, a, b]) => [n, a, b, theirs[mine.indexOf(n)]]).filter(m => m[3]);
  const drop = [], stuck = [], modals = [], placed = new Set(), b = body.getBoundingClientRect(), ox = -b.left - body.clientLeft, oy = -b.top - body.clientTop, moved = scrollX || scrollY;
  all.forEach((el, i) => {
    const t = twins[i];
    if (el.matches("script,noscript,dialog.fb,.fb-sent,.new-ver,.star-note")) { drop.push(t); return; }
    if (el.scrollLeft || el.scrollTop) keepScroll(el, t, placed);
    if (el.matches("dialog:modal")) modals.push([el, t]);
    const cs = getComputedStyle(el);
    if (pics.has(el)) try { keepStylePic(el, t, cs, pics.get(el), scale); } catch {}
    if (cs.position === "sticky") placed.has(el) || stuck.push([el, t]);
    else if (cs.position === "fixed" && moved) keepFixed(cs, t, ox, oy);
    if (el instanceof HTMLInputElement) {
      if (el.type === "password") t.removeAttribute("value");   // shown as dots on the page; not worth carrying into a picture at all
      else if (el.type === "checkbox" || el.type === "radio") { if (el.checked) t.setAttribute("checked", ""); else t.removeAttribute("checked"); }
      else t.setAttribute("value", el.value);
    } else if (el instanceof HTMLTextAreaElement) t.textContent = el.value;
    else if (el instanceof HTMLSelectElement) { const o = t.options[el.selectedIndex]; if (o) o.setAttribute("selected", ""); }
    else if (el instanceof HTMLImageElement) {
      // It keeps the size it has on the page: one out of view, in a message that's partly in it, folded to nothing and the chat moved up (the person, 122117385cb5).
      t.removeAttribute("srcset"); t.removeAttribute("loading");
      if (/px$/.test(cs.width) && /px$/.test(cs.height)) Object.assign(t.style, { width: cs.width, height: cs.height, maxWidth: "none", maxHeight: "none" });
      const r = el.getBoundingClientRect(); let src = NOTHING;
      try { if (inWindow(r) && el.complete && el.naturalWidth) src = urlOf(el, r.width * scale, r.height * scale); } catch {}
      t.setAttribute("src", src);
    } else if (el instanceof HTMLIFrameElement) {
      const d = document.createElement("div"); for (const a of t.attributes) if (/^(class|style)$/.test(a.name)) d.setAttribute(a.name, a.value);
      Object.assign(d.style, { boxSizing: "border-box", width: cs.width, height: cs.height, padding: "12px 16px", overflow: "hidden", border: "1px solid var(--line-2)", borderRadius: "12px", background: "var(--surface)", color: "var(--ink-2)", font: "13px sans-serif" });
      if (el.matches(".rb-f")) promptBox(d, cs.position); else d.textContent = tr("This part of the page can't be copied into the picture.");
      t.replaceWith(d);
    } else if (el instanceof HTMLCanvasElement) {
      const im = document.createElement("img"); for (const a of t.attributes) im.setAttribute(a.name, a.value);
      const r = el.getBoundingClientRect(); im.style.width = r.width + "px"; im.style.height = r.height + "px";
      try { if (el.width && el.height) im.src = el.toDataURL("image/png"); } catch {}
      t.replaceWith(im);
    }
  });
  if (stuck.length) keepStuck(stuck);
  if (modals.length) keepModal(modals, copy, moved ? ox : 0, moved ? oy : 0);
  for (const t of drop) t.remove();
  keepMarked(marked, "var(--sel)");
  if (scrollX || scrollY) copy.style.translate = `${-scrollX}px ${-scrollY}px`;
  return copy;
}
// The prompt box is another site's frame, so its words can't be read. The picture shows an empty prompt box, as the page does, with no notice in it
// (the person, 122519263a30: "it shouldnt look like this or say this").
function promptBox(d, pos) {
  const mk = (parent, text, css) => { const e = document.createElement("span"); e.textContent = text; Object.assign(e.style, css); parent.append(e); return e; };
  Object.assign(d.style, { position: pos === "static" ? "relative" : pos, borderRadius: "20px", padding: "14px 16px", font: "15px sans-serif", color: "var(--ink-3)" }); d.dataset.promptBox = "";
  mk(d, tr("Message"), {});
  mk(d, "+", { position: "absolute", left: "16px", bottom: "10px", font: "22px/28px sans-serif" });
  mk(d, "↑", { position: "absolute", right: "12px", bottom: "10px", width: "30px", height: "30px", borderRadius: "10px", background: "var(--ink-3)", color: "var(--surface)", font: "18px/30px sans-serif", textAlign: "center" });
}
const esc = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** A canvas of the window as it looks now, in device pixels (at most 2x). Throws if this browser can't. */
export async function snapshot() {
  const root = document.documentElement, W = root.clientWidth, H = root.clientHeight, scale = Math.min(devicePixelRatio || 1, 2);
  // A page that keeps room for a scrollbar it doesn't show lays itself out that much narrower than clientWidth says.
  const probe = document.createElement("div"); probe.style.cssText = "position:fixed;inset:0;visibility:hidden;pointer-events:none"; root.append(probe); const L = Math.min(W, probe.offsetWidth || W); probe.remove();
  const sheets = [...document.styleSheets], fonts = await fontsIn(sheets), css = sheets.map(s => cssOf(s, fonts)).join("\n");
  const pics = await stylePics(), body = new XMLSerializer().serializeToString(copyPage(scale, pics));
  // Root rules (:root, its data-theme and so on) land on the svg, which is the root in there, so it gets the page root's attributes and the resolved colour scheme.
  // The html inside gets them too: rules written html[data-look=a] ... (the new look, css/look-a.css) or html[data-theme] ... match on it, or the picture is drawn in the old look.
  const attrs = [...root.attributes].filter(a => !/^(xmlns|style|lang)/.test(a.name)).map(a => ` ${a.name}="${esc(a.value)}"`).join("");
  // The page sets some sizes on the root itself as it runs (the bar's height, the side rail's and panel's widths): without them the copy is laid out a little differently.
  const vars = [...root.style].filter(n => n.startsWith("--")).map(n => `${n}:${esc(root.style.getPropertyValue(n))};`).join("");
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const own = getComputedStyle(root).colorScheme, scheme = /^(light|dark)$/.test(own) ? own : dark ? "dark" : "light";
  const bg = getComputedStyle(document.body).backgroundColor;
  const still = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";   // an image shows an animation's first frame: often invisible
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"${attrs} style="color-scheme:${scheme};background:${bg}"><foreignObject x="0" y="0" width="${L}" height="${H}">`
    + `<html xmlns="http://www.w3.org/1999/xhtml"${attrs} style="${vars}display:block;width:${L}px;height:${H}px;overflow:hidden;scrollbar-gutter:auto;background:${bg}"><style>${esc(css + still)}</style>${body}</html></foreignObject></svg>`;
  const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await Promise.race([img.decode(), new Promise((_, no) => setTimeout(() => no(Error("it took too long")), LIMIT_MS))]);
  const c = document.createElement("canvas"); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const x = c.getContext("2d"); x.drawImage(img, 0, 0, c.width, c.height);
  // Reading a pixel throws on a tainted canvas; a blank one (WebKit's first draw) has nothing there.
  if (!x.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]) throw Error("the picture came back blank");
  return c;
}
