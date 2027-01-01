// The picture the agent gets of the person's ink (thread 112515205dbf; design ~/designs/ink-chat/HANDOFF.md §5).
// For each sheet the send touches: ink-<sid>.json (the strokes, for the page to redraw), ink-<sid>.png (what the agent looks at:
// the paper or the message under the ink, rulers in sheet units, and a footer that teaches the ```ink reply), and one line of
// plain text for the post. The page paints the picture itself (no library): boxes and words from the DOM, SVG as Path2D.
import { S } from "../core/store.js";
import { agentLabel, capFirst } from "../core/model.js";
import { wordsIn } from "../ui/sidechat.js";
import { W, LINE, inkBox, boardCut, pageCut, picScale, RL, TT, FT, RP, TOP } from "./grammar.js";
import * as K from "./store.js";
import { Sheet, inkLayerSvg, liveSheet, sheetTitle, wordsRect, toUnits, focusSheet, dockPad } from "./sheet.js";

// The picture for the agent is built in short pieces with the page free in between, and only while the Pencil rests: built in one
// go it held the page 0.5 to 0.7 s on a desktop, 2 s and more on the person's iPad, right after Send while they wrote on (live log
// 22:46:29). breathe(): give the pen its turn, and wait while it is writing (at most 4 s in all).
// Only what the pen does after Send counts: the last stroke before it made every Send that came straight after writing wait 0.6 s with nothing to do.
let RESTED = 0, FRAMED = 0, PRESSED = 0;
async function breathe(first = false) {
  // a timeout alone let the browser run the next piece straight after, with no frame drawn between (two pieces of 190 and 140 ms
  // made one 0.5 s freeze at 4x CPU): after 30 ms of work, wait for a frame (or 50 ms, when the tab is hidden and frames stop)
  if (performance.now() - FRAMED > 30) { await new Promise(r => { let t = 0; const go = () => { clearTimeout(t); r(); }; t = setTimeout(go, 50); requestAnimationFrame(() => setTimeout(go, 0)); }); FRAMED = performance.now(); }
  else await new Promise(r => setTimeout(r, 0));
  const fs = focusSheet(); if (!fs) return;
  if (first) RESTED = performance.now() + 4000;
  while (performance.now() < RESTED && (fs.cur || (fs.penBusy() && Math.max(fs.penAt || 0, fs.penNear || 0) > PRESSED))) await new Promise(r => setTimeout(r, 120));
}
import { bbox, isLoop } from "./draw.js";
import { take as stallsTaken, mark, span } from "./stall.js";
import { picFile } from "./pics.js";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Everything pending in chat th (or only sids): {files: [File], lines: [string], packed: {sid: {strokes: [id], erase: [id]}}}.
 *  Each sheet is copied before its snapshot is awaited, so ink drawn meanwhile stays pending for the next message. */
export async function inkPack(th, sids) {
  const v = K.pend(th), files = [], lines = [], packed = {};
  PRESSED = Date.now(); mark("send"); let stalls = stallsTaken();
  for (const sid of sids || Object.keys(v.sheets)) {
    const q = Object.hasOwn(v.sheets, sid) && v.sheets[sid]; if (!q || (!q.strokes.length && !q.erase.length)) continue;
    const p = { ...q, strokes: q.strokes.slice(), erase: q.erase.slice() };
    packed[sid] = { strokes: p.strokes.map(x => x.id), erase: p.erase.slice() };
    const at = onScreen(th, sid); let shot = null;
    try { shot = /^m-/.test(sid) ? await msgShot(th, sid, p) : /^f-/.test(sid) ? await fileShot(th, sid, p) : sid === "board" ? await boardShot(th, sid, p) : await sheetShot(th, sid, p); }
    catch (e) { console.warn("ink snapshot", sid, e); }
    if (shot && shot.line && at) shot.line += at;
    // pictures the person put in: one not sent before goes as its own file (ink-pic-<key>.jpg), named in the strokes (f); one sent
    // before (moved, resized, duplicated) keeps its file and the post it went with (fp); url is this page's only
    const picFiles = [];
    const strokes = await Promise.all(p.strokes.map(async ({ at, url, ...x }) => {
      if (x.k !== "pic" || x.f) return x;
      const f = await picFile(x).catch(() => null); if (!f) return x;
      if (!picFiles.some(g => g.name === f.name)) picFiles.push(f);
      return { ...x, f: f.name };
    }));
    const json = { v: 1, sheet: sid, title: shot ? shot.title : p.title || null, h: shot ? shot.h : p.h || null, ...(shot?.top != null ? { top: shot.top } : {}), strokes, erase: p.erase };   // at: over.js, this page only
    for (const k of ["file", "name", "p", "rev"]) if (p[k] != null) json[k] = p[k];   // ink on a file's page (onfile.js): which file, page and version
    if (stalls.length) { json.stalls = stalls; stalls = []; }   // the board's stall notes (stall.js), for whoever is fixing it
    files.push(new File([JSON.stringify(json)], `ink-${sid}.json`, { type: "application/json" }));
    if (shot && shot.png) files.push(new File([shot.png], `ink-${sid}.png`, { type: "image/png" }));
    files.push(...picFiles);
    const np = p.strokes.filter(x => x.k === "pic").length;
    lines.push((shot ? shot.line : `✎ Drew on ${sid} (${plural(p.strokes.length, "stroke")}).`) + (np ? ` With ${plural(np, "picture")} put in.` : ""));
  }
  return { files, lines, packed };
}

/** The person's own pictures on sheet sh (sheet.js paintPics), painted under their ink as on screen; a selected one (drawn on the
 *  selection layer, which the picture leaves out) is shown too. */
async function paintPics(ctx, base, sh) {
  const pw = sh && sh.picWrap;
  if (!pw || !pw.isConnected || pw.hasAttribute("data-hidden") || !pw.children.length) return;
  await Promise.all([...pw.querySelectorAll("img")].map(i => i.decode ? i.decode().catch(() => {}) : null));
  const lr = sh.c.getBoundingClientRect(), k = W / lr.width, sel = [...pw.querySelectorAll("[data-sel]")];
  span("snap-pics", () => {
    for (const i of sel) i.removeAttribute("data-sel");
    try { paintHtml(ctx, pw, base.multiply(new DOMMatrix([k, 0, 0, k, -lr.left * k, -lr.top * k])), base); } finally { for (const i of sel) i.setAttribute("data-sel", ""); }
  });
  await breathe();
}

// ---------- the three kinds ----------
async function sheetShot(th, sid, p) {
  // under the whiteboard the chat's copy of the sheet isn't drawn: reading its width laid out the whole hidden chat (151 ms on a
  // desktop, inside the 2 s pause after Send the person's iPad logged); the picture is then 800 wide, as on a wide screen
  const live = liveSheet(th, sid), lw = live && !K.writePage() && live.c.clientWidth;
  const host = document.createElement("div");
  host.setAttribute("data-theme", "light");
  host.style.cssText = `color-scheme:light;position:fixed;left:-10000px;top:0;width:${lw && lw <= 520 ? lw : W}px;pointer-events:none`;
  document.body.append(host);
  // On the whiteboard the sheet is already built and laid out: the picture is taken of a copy of it (a clone, no layers worked out
  // again). Building a second sheet from scratch was the longest piece of the pause after Send (470 ms at an iPad's pace).
  const fs = focusSheet(), same = fs && fs.th === th && fs.sid === sid && !fs.zl;
  const sh = same ? cloneSheet(fs) : new Sheet(th, sid, { mode: "snap", offer: live ? live.offer : null });
  try {
    await breathe(true);
    span("snap-sheet", () => { if (same) { host.append(sh.el); sh.c.getBoundingClientRect(); } else { host.append(sh.el); sh.measure(); sh.paint(); } });
    for (const e of sh.el.querySelectorAll("[data-pending]")) e.removeAttribute("data-pending");
    await breathe();
    await fontsIn();
    await breathe();
    const M = sh.model(), H = sh.H, r = sh.c.getBoundingClientRect(), k = W / r.width;
    // ink from the Write page's endless paper widens the picture past the sheet's sides and top
    const [x0, y0, x1] = inkBox(K.ownStrokes(th, sid, true), H);
    const png = await render({ x0, x1, y0, y1: H, what: "sheet", title: `${M.title} · sheet ${sid}`, on: sid, paint: async (ctx, base) => {
      span("snap-paper", () => paper(ctx, base, M.info.paper || "dot", H, host, y0, x0, x1));
      await breathe();
      const T = base.multiply(new DOMMatrix([k, 0, 0, k, -r.left * k, -r.top * k]));
      span("snap-html", () => paintHtml(ctx, sh.p, T, base));
      await breathe();
      // the person's pictures, under their ink as on screen (the copy leaves them out; a selected one is shown for the picture)
      await paintPics(ctx, base, same ? fs : sh);
      await paintSvg(ctx, sh.svg, T, breathe);
      // the pictures and live plots on the sheet, painted from the board itself (the copy leaves them out): the agent sees the
      // curve it placed, not a dashed box
      if (same && fs.embWrap && fs.embWrap.isConnected) {
        await breathe();
        const lr = fs.c.getBoundingClientRect(), k2 = W / lr.width;
        span("snap-embeds", () => paintHtml(ctx, fs.embWrap, base.multiply(new DOMMatrix([k2, 0, 0, k2, -lr.left * k2, -lr.top * k2])), base));
      }
    } });
    const n = p.strokes.filter(x => x.k !== "pic").length, er = p.erase.length;
    const ag = p.erase.filter(e => String(e).startsWith("a:")).length, mine = er - ag;
    const what = [n ? plural(n, "stroke") : null, mine ? plural(mine, "erased stroke") : null, ag ? (ag === 1 ? "erased 1 agent mark" : `erased ${ag} agent marks`) : null].filter(Boolean).join(", ");
    // where the printed problem ends (store.js meant); not known while a picture in it hasn't loaded
    const top = [...sh.p.querySelectorAll("img")].every(i => i.complete && i.naturalWidth) ? Math.max(0, Math.round((sh.p.getBoundingClientRect().bottom - sh.c.getBoundingClientRect().top) * k)) : null;
    return { png, h: H, top, title: M.title, line: `✎ Wrote on sheet ${sid} "${M.title}" (${what}).` };
  } finally { if (sh.ac) sh.ac.abort(); host.remove(); }
}
/** A still copy of the Write page's sheet, laid out at the picture's width: its printed text, paper and ink (with this send's
 *  pending strokes), without the live parts (the selection, the stroke under the pen, pictures and live blocks). */
function cloneSheet(fs) {
  const el = fs.el.cloneNode(true);
  el.removeAttribute("style"); el.setAttribute("data-mode", "snap");
  for (const x of el.querySelectorAll(".ink-embs, .ink-selm, .ink-sel, .ink-live, .ink-draft, .ink-hover")) x.remove();
  for (const x of el.querySelectorAll("[data-new], [data-pending]")) { x.removeAttribute("data-new"); x.removeAttribute("data-pending"); }
  const c = el.querySelector(".ink-sheet-c"), svg = el.querySelector("svg.ink-svg"), p = el.querySelector(".ink-sheet-p");
  // the copy shows the sheet itself (0..800 wide, H high), not the Write page's wider endless paper: ink past it is still in the
  // picture, which takes its own bounds from the strokes (inkBox)
  c.style.transform = ""; c.style.marginBottom = "";
  delete c.dataset.tone;   // the agent reads the sheet on light paper, whatever tone the person writes on (its pens are named colours)
  for (const x of [svg, el.querySelector(".ink-paper")]) if (x) Object.assign(x.style, { left: "", top: "", width: "", height: "" });
  svg.setAttribute("viewBox", `0 0 ${W} ${Math.max(1, fs.H)}`);
  svg.style.overflow = "visible";
  return { el, c, svg, p, H: fs.H, model: () => fs.model(), ac: null };
}

async function msgShot(th, sid, p) {
  const id = sid.slice(2), art = document.querySelector(`#main article.msg[data-key="${CSS.escape(id)}"]`), post = S.byId[id], fr = art && frameOf(art);
  const who = post && !K.isPerson(post.from) ? capFirst(agentLabel(post.from) || post.from) + "'s" : "your";
  const verb = kind(p.strokes);
  if (!art) return { png: null, h: null, title: "Ink on a message", line: `✎ ${verb} ${who} message ${id} (${plural(p.strokes.length, "stroke")}).` };
  const ar = fr.getBoundingClientRect(), k = W / ar.width, H = Math.round(ar.height * k);
  const b = p.strokes.length ? bbox(p.strokes.flatMap(st => st.p)) : { x: 0, y: 0, w: W, h: Math.min(H, 400) };
  const y0 = Math.max(0, Math.floor(b.y - 80)), y1 = Math.min(Math.max(H, b.y + b.h + 10), Math.ceil(b.y + b.h + 80));
  // ink past the body's sides (a note in the margin, a long arrow) widens the picture rather than being cut off
  const x0 = Math.min(0, Math.floor(b.x - 20)), x1 = Math.max(W, Math.ceil(b.x + b.w + 20));
  const out = bgOf(art.parentElement || art);
  // the quote: the words the ink encloses (an underline: the line of words just above it)
  const up = verb === "Underlined" ? 34 : 4;
  const R = { left: ar.left + (b.x - 4) / k, right: ar.left + (b.x + b.w + 4) / k, top: ar.top + (b.y - up) / k, bottom: ar.top + (b.y + b.h + 4) / k };
  const quote = (wordsIn(art, R).text || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const fill = bgOf(fr);
  await fontsIn();
  const wrap = document.createElement("div");
  wrap.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;opacity:0;pointer-events:none`;
  const svg = inkLayerSvg(th, sid, H, { find: w => findIn(art, w, k), z: zoomOf(fr) });
  wrap.append(svg); document.body.append(wrap);
  try {
    const png = await render({ x0, x1, y0, y1, title: `${who === "your" ? "Your" : who} message ${id} · ink ${sid}`, on: id, paint: (ctx, base) => {
      ctx.save(); ctx.setTransform(base);
      if (x0 < 0 || x1 > W) { ctx.fillStyle = out; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
      ctx.fillStyle = fill; ctx.fillRect(0, y0, W, y1 - y0); ctx.restore();
      paintHtml(ctx, art, base.multiply(new DOMMatrix([k, 0, 0, k, -ar.left * k, -ar.top * k])), base, { skip: ".ink-over,.ink-mark,.sc-in,.ink-bubble,.katex-mathml,script,style" });
      const wr = svg.getBoundingClientRect();
      paintSvg(ctx, svg, base.multiply(new DOMMatrix([W / wr.width, 0, 0, W / wr.width, -wr.left * W / wr.width, -wr.top * W / wr.width])));
    } });
    return { png, h: H, title: "Ink on a message", line: `✎ ${verb} ${who} message ${id} (ink ${sid})` + (quote ? `: "${quote}"` : ` (${plural(p.strokes.length, "stroke")}).`) };
  } finally { wrap.remove(); }
}

// Ink on a page of a file in the side panel (onfile.js): the page as it shows, with the ink on it, cut to the ink and a margin.
async function fileShot(th, sid, p) {
  const name = p.name || "a file", pg = p.p || Number(sid.split(".").pop()) || 1, verb = kind(p.strokes);
  const line0 = `✎ ${verb} ${name}, page ${pg}`;
  const sh = document.querySelector(`aside.pv .pg-sheet[data-ink-sid="${CSS.escape(sid)}"]`);
  // the file was closed before Send: no picture, but the agent is told so, and the points (800 across the page) are in the .json
  if (!sh) return { png: null, h: null, title: "Ink on a file", line: `${line0} (${plural(p.strokes.length, "stroke")}, ink ${sid}; no picture, the file was closed before sending; the points are in ink-${sid}.json, 800 across the page).` };
  const ar = sh.getBoundingClientRect(), k = W / ar.width, H = Math.round(ar.height * k);
  const b = p.strokes.length ? bbox(p.strokes.flatMap(st => st.p)) : { x: 0, y: 0, w: W, h: Math.min(H, 400) };
  const [, y0, , y1] = pageCut(b, H);
  const R = { left: ar.left + (b.x - 4) / k, right: ar.left + (b.x + b.w + 4) / k, top: ar.top + (b.y - (verb === "Underlined" ? 34 : 4)) / k, bottom: ar.top + (b.y + b.h + 4) / k };
  const quote = (wordsIn(sh, R).text || "").replace(/\s+/g, " ").trim().slice(0, 300);
  await fontsIn();
  const svg = sh.querySelector(":scope > .ink-pg svg");
  const png = await render({ x0: 0, x1: W, y0, y1, title: `${name} · page ${pg} · ink ${sid}`, on: sid, paint: (ctx, base) => {
    ctx.save(); ctx.setTransform(base); ctx.fillStyle = "#fff"; ctx.fillRect(0, y0, W, y1 - y0); ctx.restore();
    paintHtml(ctx, sh, base.multiply(new DOMMatrix([k, 0, 0, k, -ar.left * k, -ar.top * k])), base, { skip: ".ink-pg,.pg-box,.pg-pin,script,style" });
    if (svg) { const wr = svg.getBoundingClientRect(); paintSvg(ctx, svg, base.multiply(new DOMMatrix([W / wr.width, 0, 0, W / wr.width, -wr.left * W / wr.width, -wr.top * W / wr.width]))); }
  } });
  return { png, h: H, title: "Ink on a file", line: `${line0} (ink ${sid})` + (quote ? `: "${quote}"` : ` (${plural(p.strokes.length, "stroke")}).`) };
}

/** The part of the open whiteboard on the person's screen, for the agent: its first mark goes there. 31 Dec: in ten sends the first
 *  mark was drawn after 17 s in the middle case and on the screen after 22, for it was often out of view. */
function onScreen(th, sid) {
  const fs = focusSheet(); if (!fs || fs.th !== th || fs.sid !== sid || !fs.sc) return "";
  const c = fs.c.getBoundingClientRect(), v = fs.sc.getBoundingClientRect(), k = c.width / W; if (!(k > 0)) return "";
  const n = q => Math.round(q / k);   // the foot: what the pen's tools cover
  return ` On their screen now: x ${n(v.left - c.left)} to ${n(v.right - c.left)}, y ${n(v.top - c.top)} to ${n(v.bottom - dockPad(v) - c.top)}.`;
}

async function boardShot(th, sid, p) {
  // in pieces with the page free in between, as sheetShot: built in one go it held the person's iPad 0.4 to 1 s after each Send,
  // more as the board filled (live log 3 Dec 21:06 to 21:24; 1.0 s at 4x CPU in tboard.mjs)
  await breathe(true);
  const own = K.ownStrokes(th, sid, true), all = own.flatMap(st => st.p);
  const b = all.length ? bbox(all) : { x: 0, y: 0, w: W, h: 400 };
  // the board runs past 0..800 (agents write at x -600): the picture widens to the person's ink rather than cutting it off
  const [x0, y0, x1, y1] = boardCut(b), H = y1 + 10;
  const wrap = document.createElement("div");
  wrap.setAttribute("data-theme", "light");
  wrap.style.cssText = `color-scheme:light;position:fixed;left:0;top:0;width:${W}px;height:${H}px;opacity:0;pointer-events:none`;
  const svg = span("snap-board-svg", () => inkLayerSvg(th, sid, H)); wrap.append(svg); document.body.append(wrap);
  try {
    await breathe();
    const png = await render({ x0, x1, y0, y1, title: `Whiteboard · ink board`, on: "wb", what: "board", paint: async (ctx, base) => {
      span("snap-paper", () => paper(ctx, base, "dot", y1, wrap, y0, x0, x1));
      // the pictures on the board (a workbook's pages), under the ink as on screen, painted from the open whiteboard: left out, the
      // agent never saw the printed question and wrote its answer over it (thread 12031137a5d1, 3 Dec 21:20)
      const fs = focusSheet();
      if (fs && fs.th === th && fs.sid === sid && !fs.zl && fs.embWrap && fs.embWrap.isConnected) {
        await breathe();
        const lr = fs.c.getBoundingClientRect(), k2 = W / lr.width, T2 = base.multiply(new DOMMatrix([k2, 0, 0, k2, -lr.left * k2, -lr.top * k2]));
        // one picture a piece: all of a full board's (67 workbook pages and plots) in one go held the page 0.5 s at 4x CPU
        for (const el of [...fs.embWrap.children]) { span("snap-embeds", () => paintHtml(ctx, el, T2, base)); await breathe(); }
      }
      if (fs && fs.th === th && fs.sid === sid && !fs.zl) await paintPics(ctx, base, fs);
      await breathe();
      const wr = svg.getBoundingClientRect(), k = W / wr.width;
      await paintSvg(ctx, svg, base.multiply(new DOMMatrix([k, 0, 0, k, -wr.left * k, -wr.top * k])), breathe);
    } });
    return { png, h: H, title: "Whiteboard", line: `✎ Drew on the whiteboard (${plural(p.strokes.length, "stroke")}).` };
  } finally { wrap.remove(); }
}

/** What the strokes are: all loops "Circled", all flat lines "Underlined", else "Drew in". */
function kind(strokes) {
  if (!strokes.length) return "Erased ink in";
  if (strokes.every(st => isLoop(st.p, 10))) return "Circled in";
  if (strokes.every(st => { const b = bbox(st.p); return b.w > 24 && b.h < Math.max(14, b.w * .15); })) return "Underlined in";
  return "Drew in";
}
/** The box message ink is measured in: the message's body (a person's bubble, an agent's text under its name), 800 units wide.
 *  Not the whole article: a bubble sits right-aligned at a width of its own, so the article's frame would drift between a phone
 *  and a desktop. Ink beyond the body still draws (the layer doesn't clip it); the picture sent to agents crops to the body. */
export const frameOf = art => art.querySelector(":scope > .msg-c > .msg-b") || art;
/** How much bigger to draw pen widths and notes on a frame that narrow (a bubble 290 px wide makes a unit 0.36 px): about the
 *  size they have on a sheet. inkLayerSvg places notes at that size and sets --z for CSS .ink-z; the person's own strokes take it into their width. */
export const zoomOf = el => { const w = el.getBoundingClientRect().width; return w ? Math.round(Math.max(1, Math.min(3, .85 * W / w)) * 100) / 100 : 1; };
/** @"words" over a message: their box in that message's units. */
function findIn(art, words, k) {
  const R = wordsRect(art, words, ".ink-over,.sc-in,svg,.katex-mathml,button"); if (!R) return null;
  return toUnits(R, frameOf(art).getBoundingClientRect(), k);
}
export { findIn };
const fontsIn = () => (document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 400))]) : Promise.resolve());
function bgOf(el) {
  for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c)) return c; }
  return "#fff";
}

// ---------- the frame: title, rulers, footer ----------
/** Draw content x0..x1, y0..y1 (units) into a framed PNG. paint(ctx, base): base maps content units to canvas px.
 *  x0..x1 is 0..800 unless ink runs past the sides of what it was drawn on. */
async function render({ x0 = 0, x1 = W, y0, y1, title, on, paint, what = "message" }) {
  const cw = x1 - x0, CW = RL + cw + RP, ch = Math.max(LINE, y1 - y0), total = TOP + ch + FT, S = picScale(cw, ch);
  const cv = document.createElement("canvas"); cv.width = Math.ceil(CW * S); cv.height = Math.ceil(total * S);
  const draw = async safe => {
    const ctx = cv.getContext("2d"); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    const base = new DOMMatrix([S, 0, 0, S, S * RL - S * x0, S * TOP - S * y0]);
    ctx.save(); ctx.beginPath(); ctx.rect(S * RL, S * TOP, S * cw, S * ch); ctx.clip();
    try { await paint(ctx, base, safe); } catch (e) { console.warn("ink paint", e); }
    ctx.restore();
    frame(ctx, S, x0, x1, y0, ch, title, on, what);
    return ctx;
  };
  await draw(false);
  await breathe();
  try { return await span("snap-png", () => blob(cv)); }
  catch (e) { SAFE = true; try { await draw(true); return await blob(cv); } finally { SAFE = false; } }
}
let SAFE = false;   // a picture from elsewhere tainted the canvas: draw images as labelled boxes instead
const blob = cv => new Promise((res, rej) => { try { cv.toBlob(b => b ? res(b) : rej(new Error("toBlob")), "image/png"); } catch (e) { rej(e); } });

function frame(ctx, S, x0, x1, y0, ch, title, on, what) {
  ctx.save(); ctx.setTransform(S, 0, 0, S, 0, 0);
  const grey = "#8a8f98", faint = "#c9cdd3", cw = x1 - x0, CW = RL + cw + RP, wide = x0 < 0 || x1 > W;
  if (wide) {   // where the message (or sheet) itself is: dashed lines at 0 and 800
    ctx.save(); ctx.strokeStyle = "#9aa3b0"; ctx.lineWidth = 1 / S; ctx.setLineDash([4, 4]); ctx.beginPath();
    for (const x of [0, W]) { ctx.moveTo(RL + x - x0, TOP); ctx.lineTo(RL + x - x0, TOP + ch); }
    ctx.stroke(); ctx.restore();
  }
  ctx.fillStyle = "#f6f7f9"; ctx.fillRect(0, 0, CW, TOP); ctx.fillRect(0, TOP, RL, ch); ctx.fillRect(0, TOP + ch, CW, FT);
  ctx.fillStyle = "#1d2025"; ctx.font = "600 14px system-ui, sans-serif"; ctx.textBaseline = "middle";
  ctx.fillText(title.length > 90 ? title.slice(0, 89) + "…" : title, RL, TT / 2 + 1);
  ctx.strokeStyle = faint; ctx.lineWidth = 1 / S;
  ctx.beginPath(); ctx.moveTo(RL, TOP); ctx.lineTo(RL + cw, TOP); ctx.moveTo(RL, TOP); ctx.lineTo(RL, TOP + ch); ctx.stroke();
  ctx.fillStyle = grey; ctx.strokeStyle = grey; ctx.font = "10px ui-monospace, monospace";
  // top: x every 50, a number every 100
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.beginPath();
  for (let x = Math.ceil(x0 / 50) * 50; x <= x1; x += 50) { const big = x % 100 === 0, xx = RL + x - x0; ctx.moveTo(xx, TOP); ctx.lineTo(xx, TOP - (big ? 7 : 4)); if (big && x < x1 - 20) ctx.fillText(String(x), xx + (xx - RL < 12 ? 6 : 0), TOP - 8); }
  // left: y every 50 at its real offset, a number every 100
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (let y = Math.ceil(y0 / 50) * 50; y <= y0 + ch; y += 50) { const yy = TOP + y - y0, big = y % 100 === 0; ctx.moveTo(RL, yy); ctx.lineTo(RL - (big ? 7 : 4), yy); if (big) ctx.fillText(String(y), RL - 9, yy + (yy - TOP < 6 ? 5 : 0)); }
  ctx.stroke();
  // footer: the reply, taught in two lines
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#4a4f57"; ctx.font = "11px ui-monospace, monospace";
  ctx.fillText(`${wide ? `${what} is 0–800 (dashed), ink beyond it shown` : "800 units wide"} · to mark this up, reply with \`\`\`ink on=${on} then lines like`, RL, TOP + ch + 16);
  ctx.fillText(`circle x,y r40 "note" · arrow x,y -> x,y · text x,y "words" · check x,y`, RL, TOP + ch + 31);
  ctx.restore();
}

/** The sheet's paper, drawn from its kind (the CSS draws it with gradients the canvas can't read). */
function paper(ctx, base, kind, H, el, from = 0, x0 = 0, x1 = W) {
  // the tokens are light-dark() pairs: a probe's computed colour resolves them for the host's scheme
  const probe = document.createElement("i"); el.append(probe);
  const v = n => { probe.style.color = `var(${n})`; const c = getComputedStyle(probe).color; return c && !CLEAR(c) ? c : ""; };
  const cols = { rule: v("--paper-rule"), margin: v("--paper-margin"), grid: v("--paper-grid"), dot: v("--paper-dot") }; probe.remove();
  ctx.save(); ctx.setTransform(base);
  const w = x1 - x0, first = (step, at = 0, lo = from) => Math.ceil((lo - at) / step) * step + at;   // the lines stay where they are on the sheet
  ctx.fillStyle = "#fff"; ctx.fillRect(x0, from, w, H - from);
  if (kind === "ruled") {
    ctx.fillStyle = cols.rule || "#dfe5ee";
    for (let y = first(LINE, 0, from + 1); y <= H; y += LINE) ctx.fillRect(x0, y - 1, w, 1);
    ctx.fillStyle = cols.margin || "rgba(200,80,60,.35)"; ctx.fillRect(44, from, 1, H - from);
  } else if (kind === "grid") {
    ctx.fillStyle = cols.grid || "#e8ecf2";
    for (let y = first(LINE); y <= H; y += LINE) ctx.fillRect(x0, y, w, 1);
    for (let x = first(LINE, 0, x0); x <= x1; x += LINE) ctx.fillRect(x, from, 1, H - from);
  } else if (kind === "dot") {
    ctx.fillStyle = cols.dot || "#c4c8cf";
    // one tile with one dot, repeated: a dot each drawn took 136 ms at 4x CPU on a filled whiteboard (14,000 dots). Under 6 px
    // apart (a tall board scaled to 2400 px) the tiled dots alias into blotches and tell the agent nothing: plain paper then
    if (24 * Math.hypot(base.a, base.b) < 6) { ctx.restore(); return; }
    const q = 4, tile = document.createElement("canvas"); tile.width = tile.height = 24 * q;
    const tc = tile.getContext("2d"); tc.fillStyle = ctx.fillStyle; tc.beginPath(); tc.arc(12 * q, 12 * q, 1.1 * q, 0, 7); tc.fill();
    const pat = ctx.createPattern(tile, "repeat"); pat.setTransform(new DOMMatrix([1 / q, 0, 0, 1 / q, 0, 0]));
    ctx.fillStyle = pat; ctx.fillRect(x0, from, w, H - from);
  }
  ctx.restore();
}

// ---------- HTML: boxes, words, pictures ----------
const CLEAR = c => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c);
/** Paint root's visible boxes and words. T maps screen px to canvas px. */
export function paintHtml(ctx, root, T, _base, { skip = ".ink-over,.ink-mark,.sc-in,.katex-mathml,script,style" } = {}) {
  ctx.save(); ctx.setTransform(T);
  const inv = T.inverse(), clip = { l: inv.e, t: inv.f, r: inv.e + ctx.canvas.width * inv.a, b: inv.f + ctx.canvas.height * inv.d };
  const near = r => r.right >= clip.l && r.left <= clip.r && r.bottom >= clip.t && r.top <= clip.b;
  const rg = document.createRange();
  const walk = (el, alpha) => {
    if (el.matches(skip)) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    const a = alpha * (parseFloat(cs.opacity) || 0); if (a <= .01) return;
    const r = el.getBoundingClientRect();
    if (cs.display !== "contents" && !near(r) && cs.overflow !== "visible") return;
    const vis = cs.visibility !== "hidden";
    ctx.globalAlpha = a;
    if (vis && r.width && r.height) {
      if (!CLEAR(cs.backgroundColor)) { ctx.fillStyle = cs.backgroundColor; box(ctx, r, cs); ctx.fill(); }
      for (const [side, x, y, w, hh] of [["Top", r.left, r.top, r.width, 0], ["Bottom", r.left, r.bottom, r.width, 0], ["Left", r.left, r.top, 0, r.height], ["Right", r.right, r.top, 0, r.height]]) {
        const bw = parseFloat(cs[`border${side}Width`]) || 0, bc = cs[`border${side}Color`];
        if (!bw || CLEAR(bc) || cs[`border${side}Style`] === "none") continue;
        ctx.fillStyle = bc;
        ctx.fillRect(side === "Right" ? x - bw : x, side === "Bottom" ? y - bw : y, w || bw, hh || bw);
      }
    }
    const tag = el.tagName;
    if (tag === "svg" || el instanceof SVGSVGElement) { if (vis) { ctx.save(); paintSvg(ctx, el, T); ctx.restore(); ctx.setTransform(T); } return; }
    if (vis && (tag === "IMG" || tag === "CANVAS" || tag === "VIDEO" || tag === "IFRAME")) { picture(ctx, el, r, cs); return; }
    for (const n of el.childNodes) {
      if (n.nodeType === 1) walk(n, a);
      else if (n.nodeType === 3 && vis && n.nodeValue.trim()) { ctx.globalAlpha = a; words(ctx, n, cs, rg, near); }
    }
  };
  let a0 = 1; for (let e = root.parentElement; e; e = e.parentElement) a0 *= parseFloat(getComputedStyle(e).opacity) || 1;
  walk(root, a0);
  ctx.restore();
}
function box(ctx, r, cs) {
  const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
  ctx.beginPath(); if (rad && ctx.roundRect) ctx.roundRect(r.left, r.top, r.width, r.height, rad); else ctx.rect(r.left, r.top, r.width, r.height);
}
function words(ctx, n, cs, rg, near) {
  rg.selectNodeContents(n); if (!near(rg.getBoundingClientRect())) return;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  ctx.fillStyle = cs.webkitTextFillColor && !CLEAR(cs.webkitTextFillColor) ? cs.webkitTextFillColor : cs.color;
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  try { ctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing; } catch (e) {}
  const tt = cs.textTransform, text = n.nodeValue;
  for (const m of text.matchAll(/\S+/g)) {
    rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
    const rs = rg.getClientRects(); if (!rs.length) continue;
    let w = tt === "uppercase" ? m[0].toUpperCase() : tt === "lowercase" ? m[0].toLowerCase() : tt === "capitalize" ? m[0][0].toUpperCase() + m[0].slice(1) : m[0];
    if (rs.length > 1) {   // a word broken over lines: each piece where it sits, by its characters
      let i = 0;
      for (const r of rs) { let j = i; const ww = r.width; let acc = ""; while (j < w.length && ctx.measureText(acc + w[j]).width <= ww + 1) acc += w[j++]; line(ctx, acc || w.slice(i), r); w = w.slice(acc.length || w.length); i = 0; if (!w) break; }
      continue;
    }
    line(ctx, w, rs[0]);
  }
}
function line(ctx, w, r) {
  const m = ctx.measureText(w), asc = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent, desc = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
  const y = r.top + (r.height - (asc + desc)) / 2 + asc;
  ctx.fillText(w, r.left, y, r.width + 2);
}
function picture(ctx, el, r, cs) {
  const tag = el.tagName;
  try {
    if (!SAFE && tag === "CANVAS") { ctx.drawImage(el, r.left, r.top, r.width, r.height); return; }
    if (!SAFE && tag === "IMG" && el.complete && el.naturalWidth) {
      const u = new URL(el.currentSrc || el.src, location.href);
      if (u.origin === location.origin || u.protocol === "data:" || u.protocol === "blob:") { ctx.drawImage(el, r.left, r.top, r.width, r.height); return; }
    }
  } catch (e) {}
  ctx.fillStyle = "#eef0f3"; ctx.fillRect(r.left, r.top, r.width, r.height);
  ctx.strokeStyle = "#c9cdd3"; ctx.lineWidth = 1; ctx.strokeRect(r.left + .5, r.top + .5, r.width - 1, r.height - 1);
  ctx.fillStyle = "#6b7079"; ctx.font = "12px system-ui, sans-serif"; ctx.textBaseline = "middle";
  const label = tag === "IMG" ? "image" + (el.alt ? ": " + el.alt : "") : tag === "VIDEO" ? "video" : tag === "IFRAME" ? "page" : "picture";
  ctx.fillText(label.slice(0, 60), r.left + 8, r.top + Math.min(r.height / 2, 14), Math.max(10, r.width - 16));
}

// ---------- SVG: shapes as Path2D, text by its glyph positions ----------
const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text"]);
/** Paint an <svg>'s visible shapes. T maps screen px to canvas px. */
/** Paint svg's shapes onto ctx. With pause (an async function), it stops every 8 ms to let the page breathe and returns a promise. */
export function paintSvg(ctx, svg, T, pause = null) {
  // each element's style read once: walking up the parents for every shape read the same styles hundreds of times
  const CS = new Map(), cs1 = e => { let c = CS.get(e); if (!c) CS.set(e, c = getComputedStyle(e)); return c; };
  const VIS = new Map(), vis = el => { if (!el || el === svg.parentElement) return true; let v = VIS.get(el); if (v === undefined) { const c = cs1(el); v = c.display !== "none" && c.visibility !== "hidden" && vis(el.parentElement); VIS.set(el, v); } return v; };
  let outer = null;
  const AL = new Map(), alpha = el => {
    if (outer === null) { outer = 1; let o = svg.parentElement; while (o) { outer *= parseFloat(cs1(o).opacity) || 1; o = o.parentElement; if (o && o.style && o.style.opacity === "0") break; } }
    if (!el || el === svg.parentElement) return outer;
    let a = AL.get(el); if (a === undefined) { a = parseFloat(cs1(el).opacity) * (el === svg ? outer : alpha(el.parentElement)); AL.set(el, a); } return a;
  };
  const els = [...svg.querySelectorAll("*")];
  const one = el => {
    const tag = el.tagName.toLowerCase(); if (!SHAPES.has(tag) || el.closest("defs,clipPath,mask,marker,pattern,symbol")) return;
    if (tag !== "text" && el.closest("text")) return;
    if (!vis(el)) return;
    const M = el.getScreenCTM(); if (!M) return;
    const cs = cs1(el), a = alpha(el);
    ctx.save();
    ctx.setTransform(T.multiply(DOMMatrix.fromMatrix(M)));
    ctx.globalAlpha = Math.max(0, Math.min(1, a));
    const blend = cs.mixBlendMode; if (blend && blend !== "normal") ctx.globalCompositeOperation = blend;
    if (tag === "text") { svgText(ctx, el, cs); ctx.restore(); return; }
    const p = shape(el, tag); if (!p) { ctx.restore(); return; }
    if (!CLEAR(cs.fill) && cs.fill !== "none" && !/^url/.test(cs.fill) && tag !== "line") {
      ctx.fillStyle = cs.fill; const fa = parseFloat(cs.fillOpacity); ctx.globalAlpha *= isNaN(fa) ? 1 : fa;
      ctx.fill(p, cs.fillRule === "evenodd" ? "evenodd" : "nonzero"); ctx.globalAlpha = Math.max(0, Math.min(1, a));
    }
    if (cs.stroke && cs.stroke !== "none" && !CLEAR(cs.stroke) && !/^url/.test(cs.stroke)) {
      ctx.strokeStyle = cs.stroke; ctx.lineWidth = parseFloat(cs.strokeWidth) || 1;
      ctx.lineCap = cs.strokeLinecap || "butt"; ctx.lineJoin = cs.strokeLinejoin || "miter";
      const da = cs.strokeDasharray; if (da && da !== "none") { ctx.setLineDash(da.split(/[\s,]+/).map(parseFloat).filter(x => !isNaN(x))); ctx.lineDashOffset = parseFloat(cs.strokeDashoffset) || 0; }
      const sa = parseFloat(cs.strokeOpacity); ctx.globalAlpha *= isNaN(sa) ? 1 : sa;
      ctx.stroke(p);
    }
    ctx.restore();
  };
  if (!pause) { for (const el of els) one(el); return; }
  return (async () => { let t = performance.now(); for (const el of els) { one(el); if (performance.now() - t > 8) { await pause(); t = performance.now(); } } })();
}
const num = (el, k) => { const v = el[k]; return v && v.baseVal ? v.baseVal.value : parseFloat(el.getAttribute(k)) || 0; };
function shape(el, tag) {
  try {
    if (tag === "path") { const d = el.getAttribute("d"); return d ? new Path2D(d) : null; }
    const p = new Path2D();
    if (tag === "rect") { const x = num(el, "x"), y = num(el, "y"), w = num(el, "width"), hh = num(el, "height"), rx = num(el, "rx"); if (rx && p.roundRect) p.roundRect(x, y, w, hh, rx); else p.rect(x, y, w, hh); }
    else if (tag === "circle") p.arc(num(el, "cx"), num(el, "cy"), num(el, "r"), 0, Math.PI * 2);
    else if (tag === "ellipse") p.ellipse(num(el, "cx"), num(el, "cy"), num(el, "rx"), num(el, "ry"), 0, 0, Math.PI * 2);
    else if (tag === "line") { p.moveTo(num(el, "x1"), num(el, "y1")); p.lineTo(num(el, "x2"), num(el, "y2")); }
    else { const pts = el.points; for (let i = 0; i < pts.numberOfItems; i++) { const q = pts.getItem(i); i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y); } if (tag === "polygon") p.closePath(); }
    return p;
  } catch (e) { return null; }
}
function svgText(ctx, el, cs) {
  const n = el.getNumberOfChars ? el.getNumberOfChars() : 0; if (!n) return;
  const txt = el.textContent;
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  let cur = null;
  for (let i = 0; i < n && i < txt.length; i++) {
    const ch = txt[i]; if (!ch.trim()) continue;
    let pos; try { pos = el.getStartPositionOfChar(i); } catch (e) { continue; }
    // the char's own element (a tspan) for its font and colour
    const own = charEl(el, i) || el, c = own === cur ? null : getComputedStyle(own);
    if (c) { cur = own; ctx.font = `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; ctx.fillStyle = c.fill && c.fill !== "none" && !/^url/.test(c.fill) ? c.fill : c.color; }
    // a letter tipped by the hand's unevenness (draw.js handJitter) is painted tipped, about its own start, as the board shows it
    let rot = 0; try { rot = el.getRotationOfChar ? el.getRotationOfChar(i) : 0; } catch (e) { rot = 0; }
    if (rot) { ctx.save(); ctx.translate(pos.x, pos.y); ctx.rotate(rot * Math.PI / 180); ctx.fillText(ch, 0, 0); ctx.restore(); }
    else ctx.fillText(ch, pos.x, pos.y);
  }
}
function charEl(el, i) {
  let at = 0;
  const walk = e => { for (const n of e.childNodes) { if (n.nodeType === 3) { if (i < at + n.nodeValue.length) return n.parentElement; at += n.nodeValue.length; } else if (n.nodeType === 1) { const r = walk(n); if (r) return r; } } return null; };
  return walk(el);
}
