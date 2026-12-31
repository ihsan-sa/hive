// Ink on a file in the side panel (rung 11b; plan ~/projects/dash-rethink/INK-FILES.md). A Pencil draws on a page of the file the
// panel shows, always; a mouse or trackpad only with the pen on; a finger scrolls. Each page is its own sheet,
// f-<8 hex of the file's key>.<page>, in the units every ink sheet uses (800 across the page, from its top-left), so a stroke stays
// on its spot of the page when the panel narrows, scrolls or reloads. It waits in the conversation's ink (ink:<thread>, store.js) and
// goes with the next send as ink-<sheet>.json and .png, as ink on a message does (snap.js fileShot).
import { h, s, tr } from "../core/dom.js";
import { W } from "./grammar.js";
import { subscribe } from "../core/store.js";
import * as K from "./store.js";
import { inkLayerSvg, agHit, keepGone } from "./sheet.js";
import { outline, nearStroke } from "./draw.js";

/** 8 hex digits of a file's key (FNV-1a): the sheet id stays short and has no slashes. */
export function fileHash(key) {
  let x = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { x ^= key.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
  return x.toString(16).padStart(8, "0");
}
export const fileSid = (key, p) => `f-${fileHash(key)}.${p}`;
const wants = e => K.TOOL.t !== "text" && (e.pointerType === "pen" || (e.pointerType === "mouse" && K.TOOL.pen && e.button === 0));

/** Put ink on the pages under body for file it (its key), in thread th. Returns stop(). */
export function inkOnFile(it, th, { body, key }) {
  const ac = new AbortController(), sig = { signal: ac.signal };
  const base = `f-${fileHash(key)}.`, rev = (it.kb ? it.t : it.id) || null;   // a kb file's time, or the post a file came with
  const sheets = () => [...body.querySelectorAll(".pg-sheet")].filter(x => !x.closest(".pv-ed,.pg-measure"));
  const pageOf = sh => Number(sh.dataset.p) || sheets().indexOf(sh) + 1;
  let cur = null, LIVE = null;

  function paintOne(sh) {
    const r = sh.getBoundingClientRect(); if (!r.width) return;
    const p = pageOf(sh), sid = base + p, H = Math.round(r.height * W / r.width);
    let g = sh.querySelector(":scope > .ink-pg");
    const own = K.ownStrokes(th, sid), sent = K.fold(th).sheets.get(sid); HAD.set(sh, had(sent, sid));
    if (!own.length && !sent) { if (g) g.remove(); sh.removeAttribute("data-ink-sid"); return; }
    if (!g) { g = h("div", { class: "ink-pg", "aria-hidden": "true" }); sh.append(g); }
    sh.dataset.inkSid = sid;
    const svg = inkLayerSvg(th, sid, H);
    svg.setAttribute("preserveAspectRatio", "none");
    if (cur && cur.sh === sh) keepGone(svg, cur);
    g.replaceChildren(svg);
    // older version: some of this page's ink, sent or not, was drawn on a version of the file that has since changed
    const meta = K.pend(th).sheets[sid], old = !!rev && [meta && meta.rev, sent && sent.rev].some(r => r && r !== rev);
    g.toggleAttribute("data-old", old);
    g.title = old ? tr("Drawn on an older version of this file") : "";
  }
  // one repaint a frame, and only of pages whose ink moved: every stroke anywhere in the chat sends ink:change
  const VER = new WeakMap(); let raf = 0, F = null;
  const paintAll = force => {
    raf = 0; const f = K.fold(th); if (f !== F) { F = f; force = true; }   // a new post (sent ink, an agent's marks): every page
    for (const sh of sheets()) { const v = K.pendVer(th, base + pageOf(sh)) + "/" + sh.clientWidth + "x" + sh.clientHeight; if (!force && VER.get(sh) === v) continue; VER.set(sh, v); paintOne(sh); }
  };
  // a post that lands: only the pages whose ink it changed, and none under a hand that writes or rubs (end() asks again)
  const HAD = new WeakMap(), had = (x, sid) => x ? [[...K.hidden(th, sid)].join(), ...x.layers.map(l => [l.post, l.wait ? 1 : 0, l.cleared ? 1 : 0, (l.strokes || []).length, (l.erase || []).length, JSON.stringify(l.marks || [])].join())].join("|") : ""; let due = false;
  const news = () => {
    if (ac.signal.aborted) return; if (cur) { due = true; return; }
    const f = K.fold(th); due = false; if (f === F) return; F = f;
    for (const sh of sheets()) { const sid = base + pageOf(sh); if (HAD.get(sh) === had(f.sheets.get(sid), sid)) continue; VER.delete(sh); paintOne(sh); }
  };
  const paint = () => { if (!raf) raf = requestAnimationFrame(() => paintAll(false)); };

  const unit = (sh, e) => { const r = cur && cur.sh === sh ? cur.r : sh.getBoundingClientRect(), k = W / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, e.pointerType === "pen" ? e.pressure : .5]; };
  function liveDraw() {
    if (!LIVE || !LIVE.isConnected) {
      const H = Math.round(cur.r.height * W / cur.r.width);
      LIVE = s("svg", { class: "ink-svg ink-pg-live", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" }, s("path", { class: "ink-s", "data-tool": cur.t === "hl" ? "hl" : null, style: cur.lasso ? "color:var(--accent);opacity:.7" : K.inkStyle(cur) }));
      cur.sh.append(LIVE);
    }
    LIVE.firstChild.setAttribute("d", outline(cur));
  }
  body.addEventListener("pointerdown", e => {
    // a lift that never came (the browser took the touch) ends that stroke here, so the pen can't go deaf on the page
    if (cur && wants(e)) up({ pointerId: cur.pid, clientX: -1e4, clientY: -1e4 });
    if (cur || !wants(e) || !e.target.closest || body.hasAttribute("data-boxing")) return;   // drawing a box (preview/markup.js) wins
    const sh = e.target.closest(".pg-sheet"); if (!sh || !sheets().includes(sh)) return;
    if (e.target.closest("a,button,input,textarea,select,[contenteditable]")) return;
    e.preventDefault(); e.stopPropagation(); K.handMoved();
    const t = K.TOOL.t;
    cur = { sh, sid: base + pageOf(sh), pid: e.pointerId, stylus: e.pointerType === "pen", t0: performance.now(), r: sh.getBoundingClientRect(), x0: e.clientX, y0: e.clientY, moved: false,
      id: K.sid(), t: t === "hl" ? "hl" : "pen", c: K.toolColour(t), w: K.toolWidth(t), p: [], erase: t === "eraser", lasso: t === "lasso" };
    if (cur.erase) erase(unit(sh, e)); else cur.p.push(unit(sh, e));
    try { sh.setPointerCapture(e.pointerId); } catch (er) {}
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", cancel, true);
  }, { capture: true, signal: ac.signal });
  function move(e) {
    if (!cur || e.pointerId !== cur.pid) return;
    e.preventDefault();
    if (!cur.moved && Math.hypot(e.clientX - cur.x0, e.clientY - cur.y0) < 4) return;
    cur.moved = true;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) { const p = unit(cur.sh, ev); if (cur.erase) { erase(p); continue; } const q = cur.p.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= .8) cur.p.push(p); }
    if (!cur.erase) liveDraw();
  }
  // the eraser: what it touches (the person's strokes, an agent's marks) goes from view at once and from the ink as one step on the lift
  const pathOf = (sh, id) => sh.querySelector(`:scope > .ink-pg [data-id="${CSS.escape(id)}"]`);
  function erase(p) {
    const gone = cur.gone ||= new Set(), sh = cur.sh;
    for (const st of K.ownStrokes(th, cur.sid)) if (!gone.has(st.id) && nearStroke(st, p[0], p[1], 8)) { gone.add(st.id); const el = pathOf(sh, st.id); if (el) el.style.display = "none"; }
    cur.ag ||= [...sh.querySelectorAll(":scope > .ink-pg .ink-layer:not([data-hidden]) > g.ink-ag[data-id]:not([data-erased])")];
    for (const g of cur.ag) { const id = g.dataset.id; if (gone.has(id) || !agHit(g, p[0], p[1], 9)) continue; gone.add(id); g.setAttribute("data-erased", ""); }
  }
  // the meta every stroke on a page carries; the version the page was first drawn on stays
  const metaFor = (sid, p) => { const had = K.pend(th).sheets[sid], m = { title: "Ink on a file", file: key, name: it.name, p }; if (!(had && had.rev)) m.rev = rev; return m; };
  function end() {
    removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", cancel, true);
    if (LIVE) LIVE.remove(); LIVE = null;
    const c = cur; cur = null; if (due) requestAnimationFrame(news); return c;
  }
  function cancel(e) {
    if (!cur || e.pointerId !== cur.pid) return;
    const c = end();
    for (const id of c.gone || []) { const el = pathOf(c.sh, id); if (el) { el.style.display = ""; el.removeAttribute("data-erased"); } }
  }
  function up(e) {
    if (!cur || e.pointerId !== cur.pid) return;
    const c = end();
    if (c.erase) { if (c.gone && c.gone.size) K.eraseStrokes(th, c.sid, [...c.gone]); if (c.moved) eatClick(); return; }   // a tap that rubs one out counts too
    if (!c.moved) {   // a tap: a mouse's click follows by itself; a Pencil's touch was claimed, so its click is made here
      if (c.stylus && e.clientX > -1e4) { const el = document.elementFromPoint(e.clientX, e.clientY); if (el && el.click) el.click(); }
      return;
    }
    eatClick();
    const p = pageOf(c.sh), sid = c.sid;
    // the lasso: what it circles is asked about (Ask about this, Side chat, Clear: over.js bubble); kept as ink only if asked
    if (c.lasso) { const sh = c.sh; import("./over.js").then(o => o.bubble({ th, sid, stroke: { id: c.id, t: "pen", c: "ink", w: 2, p: c.p }, lasso: true, el: sh, meta: metaFor(sid, p) })); return; }
    const st = { id: c.id, t: c.t, c: c.c, w: c.w, p: c.p.map(q => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, Math.round(q[2] * 100) / 100]) };
    K.addStroke(th, sid, st, metaFor(sid, p));
  }

  // a page drawn on cannot scroll under the pen; a finger still scrolls while the pen is off
  const touch = () => body.toggleAttribute("data-ink-pen", K.TOOL.t !== "text" && !!K.TOOL.pen);
  addEventListener("ink:tool", touch, sig); touch();
  // iPad Safari: a Pencil on a page would scroll the panel (and cancel the stroke); claiming its touch keeps the stroke, as over.js does
  // for the chat. A finger alone still scrolls.
  const claim = e => {
    if (!e.target.closest || !e.target.closest(".pg-sheet") || e.target.closest(".pv-ed,.pg-measure") || K.TOOL.t === "text") return;
    if ([...e.touches].some(t => t.touchType === "stylus")) {
      if (body.hasAttribute("data-boxing") || e.target.closest("a,button,input,textarea,select,[contenteditable]")) return;
      e.preventDefault();
    } else if (cur && cur.moved) e.preventDefault();
  };
  body.addEventListener("touchstart", claim, { passive: false, capture: true, signal: ac.signal });
  body.addEventListener("touchmove", claim, { passive: false, capture: true, signal: ac.signal });
  addEventListener("ink:change", e => { if (!e.detail || !e.detail.th || e.detail.th === th) paint(); }, sig);
  const unsub = subscribe(w => { if (w && w.posts) news(); });   // an answer that lands is drawn at once, not at the next stroke
  body.addEventListener("pg-laid", paint, sig);
  addEventListener("resize", paint, sig);
  paintAll(true); paint();
  return () => { ac.abort(); unsub(); cancelAnimationFrame(raf); end(); body.removeAttribute("data-ink-pen"); for (const g of body.querySelectorAll(".ink-pg")) g.remove(); };
}
function eatClick() {
  const eat = e => { e.stopPropagation(); e.preventDefault(); };
  addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => removeEventListener("click", eat, true), 60);
}
