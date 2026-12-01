// A picture of the page as it stands, with no browser prompt. The page is copied into an SVG image (foreignObject) with its own style sheets, so it
// keeps the same selectors, tokens and container queries, and the image is drawn on a canvas. A library like html2canvas re-implements CSS and can't read light-dark().
// Not in the picture: iframes, and WebGL canvases. A browser that can't do this (Safari taints or blanks it) throws, and the caller offers its other ways.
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
function urlOf(src, w, hh) {   // a same-origin picture as a data: URL at the size it's shown: an SVG image can't load anything itself
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh));
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}
/** Show the element's scroll position in a copy that can't scroll. `translate` leaves any transform of its own alone and doesn't change layout. */
function keepScroll(from, to) {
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
  kids.forEach((c, i) => {
    const t = twins[i]; if (!t) return;
    if (!seen(c)) { t.style.setProperty("display", "none", "important"); return; }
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
function copyPage(scale) {
  const body = document.body, W = document.documentElement.clientWidth;
  const copy = body.cloneNode(true), all = [...body.querySelectorAll("*")], twins = [...copy.querySelectorAll("*")];
  const drop = [], stuck = [], modals = [], b = body.getBoundingClientRect(), ox = -b.left - body.clientLeft, oy = -b.top - body.clientTop, moved = scrollX || scrollY;
  all.forEach((el, i) => {
    const t = twins[i];
    if (el.matches("script,noscript,dialog.fb,.fb-sent,.new-ver,.star-note")) { drop.push(t); return; }
    if (el.scrollLeft || el.scrollTop) keepScroll(el, t);
    if (el.matches("dialog:modal")) modals.push([el, t]);
    const cs = getComputedStyle(el);
    if (cs.position === "sticky") stuck.push([el, t]);
    else if (cs.position === "fixed" && moved) keepFixed(cs, t, ox, oy);
    if (el instanceof HTMLInputElement) {
      if (el.type === "password") t.removeAttribute("value");   // shown as dots on the page; not worth carrying into a picture at all
      else if (el.type === "checkbox" || el.type === "radio") { if (el.checked) t.setAttribute("checked", ""); else t.removeAttribute("checked"); }
      else t.setAttribute("value", el.value);
    } else if (el instanceof HTMLTextAreaElement) t.textContent = el.value;
    else if (el instanceof HTMLSelectElement) { const o = t.options[el.selectedIndex]; if (o) o.setAttribute("selected", ""); }
    else if (el instanceof HTMLImageElement) {
      t.removeAttribute("srcset"); t.removeAttribute("loading");
      const r = el.getBoundingClientRect(), seen = r.width && r.height && r.bottom > 0 && r.top < document.documentElement.clientHeight && r.right > 0 && r.left < W;
      try { if (seen && el.complete && el.naturalWidth) t.setAttribute("src", urlOf(el, r.width * scale, r.height * scale)); else t.removeAttribute("src"); }
      catch { t.removeAttribute("src"); }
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
  if (scrollX || scrollY) copy.style.translate = `${-scrollX}px ${-scrollY}px`;
  return copy;
}
const esc = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** A canvas of the window as it looks now, in device pixels (at most 2x). Throws if this browser can't. */
export async function snapshot() {
  const root = document.documentElement, W = root.clientWidth, H = root.clientHeight, scale = Math.min(devicePixelRatio || 1, 2);
  const sheets = [...document.styleSheets], fonts = await fontsIn(sheets), css = sheets.map(s => cssOf(s, fonts)).join("\n");
  const body = new XMLSerializer().serializeToString(copyPage(scale));
  // Root rules (:root, its data-theme and so on) land on the svg, which is the root in there, so it gets the page root's attributes and the resolved colour scheme.
  // The html inside gets them too: rules written html[data-look=a] ... (the new look, css/look-a.css) or html[data-theme] ... match on it, or the picture is drawn in the old look.
  const attrs = [...root.attributes].filter(a => !/^(xmlns|style|lang)/.test(a.name)).map(a => ` ${a.name}="${esc(a.value)}"`).join("");
  // The page sets some sizes on the root itself as it runs (the bar's height, the side rail's and panel's widths): without them the copy is laid out a little differently.
  const vars = [...root.style].filter(n => n.startsWith("--")).map(n => `${n}:${esc(root.style.getPropertyValue(n))};`).join("");
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const own = getComputedStyle(root).colorScheme, scheme = /^(light|dark)$/.test(own) ? own : dark ? "dark" : "light";
  const bg = getComputedStyle(document.body).backgroundColor;
  const still = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";   // an image shows an animation's first frame: often invisible
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"${attrs} style="color-scheme:${scheme}"><foreignObject x="0" y="0" width="${W}" height="${H}">`
    + `<html xmlns="http://www.w3.org/1999/xhtml"${attrs} style="${vars}display:block;width:${W}px;height:${H}px;overflow:hidden;background:${bg}"><style>${esc(css + still)}</style>${body}</html></foreignObject></svg>`;
  const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await Promise.race([img.decode(), new Promise((_, no) => setTimeout(() => no(Error("it took too long")), LIMIT_MS))]);
  const c = document.createElement("canvas"); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const x = c.getContext("2d"); x.drawImage(img, 0, 0, c.width, c.height);
  // Reading a pixel throws on a tainted canvas; a blank one (WebKit's first draw) has nothing there.
  if (!x.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]) throw Error("the picture came back blank");
  return c;
}
