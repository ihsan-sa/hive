// A stall recorder for the whiteboard (the person, 120117023f71: "it freezes still sometimes", on an iPad we can't watch).
// While the Write page is open it watches the frames; when one comes more than 250 ms late, or a pen event reaches the page
// more than 250 ms after it happened, it notes what ran just before: the ink work it timed (span), the parts of the page that
// changed (a MutationObserver, counted by where), and what the hands were doing. The notes are kept on this device (the last 40)
// and go with the next ink sent, inside ink-<sheet>.json as "stalls", so the agent fixing it reads them from the board.
// It never changes what the page does; everything is in try/catch.
import { post, subscribe } from "../core/store.js";
const KEY = "ink:stalls", MAX = 40, GAP = 250;
// the live log (the person, 12011723976c: "add something that logs so you can see where the freeze is occurring and how"): every
// event below also goes to the Hive within a few seconds (dash.py /api/inklog, ~/.hive/inklog.jsonl), not only with the next send
const Q = []; let flushT = 0, session = "";
const sendSoon = () => { if (!flushT) flushT = setTimeout(flush, 4000); };
function flush() { flushT = 0; if (!Q.length) return; const events = Q.splice(0, 60); post("/api/inklog", { events }).catch(() => {}); if (Q.length) sendSoon(); }
/** One line in the live log: what happened, and the board's state at that moment. */
export function log(kind, data = {}) {
  if (!on) return;
  try { Q.push({ t: new Date().toISOString(), s: session, kind, ...data, ...state() }); if (Q.length > 300) Q.splice(0, Q.length - 300); sendSoon(); } catch (e) {}
}
function state() {
  const s = sheetRef; if (!s) return {};
  return { st: { cur: s.cur ? (s.cur.erase ? "erase" : s.cur.lasso ? "lasso" : "stroke") : null, curType: s.curType || null, pts: s.cur && s.cur.p ? s.cur.p.length : null,
    pan: !!s.pan, touches: s.touches ? s.touches.size : 0, palms: s.palms ? s.palms.size : 0, pinch: !!s.pinch, zl: !!s.zl, drag: !!s.drag, sel: !!s.sel,
    tool: (window.__inkTool || {}).t || null, pencil: !!(window.__inkTool || {}).pencil, zoom: Math.round((s.zoom || 1) * 100), sending: !!s.sending, vis: document.visibilityState } };
}
const spans = [], marks = [], muts = new Map();
let on = false, raf = 0, last = 0, mo = null, sheetRef = null;
const now = () => performance.now();
const trim = (a, t) => { while (a.length && a[0].at < t - 3000) a.shift(); if (a.length > 300) a.splice(0, a.length - 300); };

/** Time fn as name (only kept when it took over 8 ms). */
export function span(name, fn) {
  if (!on) return fn();
  const t = now();
  try { return fn(); } finally { const ms = now() - t; if (ms > 8) { spans.push({ at: t, ms: Math.round(ms), n: name }); trim(spans, t); } }
}
/** Something happened (pen down, a post landed, send): kept 3 s for context. */
export function mark(name) { if (!on) return; const t = now(); marks.push({ at: t, n: name }); trim(marks, t); }
/** A pointer event's delay from the glass to the page. */
export function lag(e, kind) {
  if (!on || !e || !e.timeStamp) return;
  const d = now() - e.timeStamp;
  if (d > GAP && d < 60000) record({ kind: "input", type: kind, ptr: e.pointerType, lag: Math.round(d) });
}
function where(n) {
  for (let e = n && n.nodeType === 1 ? n : n && n.parentElement, k = 0; e && k < 12; e = e.parentElement, k++) {
    if (e.id) return "#" + e.id;
    const c = e.getAttribute && e.getAttribute("class"); if (c && /^(ink-|cm-|msg|cp|sc-|rc-|top|side)/.test(c)) return "." + c.split(/\s+/)[0];
  }
  return "?";
}
function record(x) {
  try {
    const t = now(), s = sheetRef;
    const ctx = {
      t: new Date().toISOString(), ...x,
      spans: spans.filter(q => q.at > t - (x.gap || x.lag || 500) - 200).map(q => `${q.n} ${q.ms}ms`).slice(-12),
      marks: marks.filter(q => q.at > t - 3000).map(q => `${q.n} -${Math.round(t - q.at)}ms`).slice(-12),
      dom: [...muts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`),
      nodes: s && s.svg ? s.svg.getElementsByTagName("*").length : null,
      zoom: s ? Math.round((s.zoom || 1) * 100) : null, writing: !!(s && s.cur), hidden: document.hidden,
      ua: /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "ipad" : navigator.platform,
    };
    const all = kept(); all.push(ctx); localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX)));
    log("stall", { gap: x.gap || null, lag: x.lag || null, type: x.type || null, spans: ctx.spans, marks: ctx.marks, dom: ctx.dom, nodes: ctx.nodes });
  } catch (e) {}
}
const kept = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
/** The stalls not sent yet, for ink-<sheet>.json (snap.js); they are then cleared. */
export function take() { const v = kept(); try { localStorage.removeItem(KEY); } catch (e) {} return v; }

/** Watch while the Write page shows sheet; stop() when it closes. */
export function watch(sheet, signal) {
  if (on) return;
  on = true; sheetRef = sheet; last = now(); session = Math.random().toString(36).slice(2, 8);
  log("open", { ua: navigator.userAgent.slice(0, 160), w: innerWidth, h: innerHeight, dpr: devicePixelRatio });
  // an exception in a pointer handler can leave the pen dead: every one is logged with where it came from
  addEventListener("error", e => log("error", { msg: String(e.message).slice(0, 300), at: `${String(e.filename).split("/").pop()}:${e.lineno}:${e.colno}`, stack: String(e.error && e.error.stack || "").slice(0, 600) }), { signal });
  addEventListener("unhandledrejection", e => log("error", { msg: String(e.reason && e.reason.message || e.reason).slice(0, 300), stack: String(e.reason && e.reason.stack || "").slice(0, 600) }), { signal });
  document.addEventListener("visibilitychange", () => log("visibility"), { signal });
  // what the rest of the app did just before a stall: a read from the Hive (an agent starting, a post) and a tap's click. The 2.7 s
  // stall of 5 Dec 19:40:42 came with none of the timed ink work and no page change, the second an agent started (freezewatch)
  const unsub = subscribe(w => mark("data" + (w && w.posts && w.posts.length ? " " + w.posts.length + "p" : "") + (w && w.log && w.log.length ? " " + w.log.length + "l" : "") + (w && w.app ? " app" : "")));
  signal.addEventListener("abort", unsub);
  document.addEventListener("click", e => mark("click " + where(e.target)), { capture: true, passive: true, signal });
  const frame = () => {
    const t = now(), gap = t - last; last = t;
    if (gap > GAP && gap < 30000 && !document.hidden) record({ kind: "frame", gap: Math.round(gap) });   // 30 s or more: the iPad slept
    muts.clear();   // what changed is counted frame by frame: a stall's count is what its long frame did
    if (hb) hb.frames++;   // the heartbeat's frame count, in this one loop (a second per-frame loop was more work every frame)
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  document.addEventListener("visibilitychange", () => { last = now(); }, { signal });
  // a heartbeat every 3 s (the person, 120117330a61: "froze again" with nothing in the log): frames drawn, timer drift (the page
  // itself blocked), every Pencil press and where it landed, whether it started a stroke and whether that stroke is on screen
  const z = () => ({ frames: 0, drift: 0, down: 0, up: 0, moves: 0, cancel: 0, started: 0, notStarted: 0, elsewhere: {}, maxPts: 0, unseen: 0, d: 0 });
  let hb = z(), tick = now();
  const onPen = (e, k) => {
    if (e.pointerType !== "pen") return;
    try {
      const s = sheetRef;
      if (k === "down") {
        hb.down++;
        if (!s || !s.c || !s.c.contains(e.target)) { const w = where(e.target) + (e.target && e.target.tagName ? ":" + e.target.tagName.toLowerCase() : ""); hb.elsewhere[w] = (hb.elsewhere[w] || 0) + 1; }
        setTimeout(() => { try { if (s && s.cur && s.curType === "pen") hb.started++; else hb.notStarted++; } catch (err) {} }, 0);
      } else if (k === "move") {
        hb.moves++;
        if (s && s.cur && s.curType === "pen" && s.cur.p) { const n = s.cur.p.length; if (n > hb.maxPts) hb.maxPts = n; const lp = s.livePath; if (n > 3 && (!lp || !lp.isConnected)) hb.unseen++; if (lp) hb.d = Math.max(hb.d, (lp.getAttribute("d") || "").length); }
      } else if (k === "up") hb.up++; else hb.cancel++;
    } catch (err) {}
  };
  for (const [t, k] of [["pointerdown", "down"], ["pointermove", "move"], ["pointerup", "up"], ["pointercancel", "cancel"]]) document.addEventListener(t, e => onPen(e, k), { capture: true, passive: true, signal });

  const beat = setInterval(() => {
    const t = now(), drift = Math.round(t - tick - 3000); tick = t;
    if (document.hidden) { hb = z(); return; }
    const x = { ...hb, drift, elsewhere: Object.keys(hb.elsewhere).length ? hb.elsewhere : null };
    log("beat", x); hb = z();
  }, 3000);
  signal.addEventListener("abort", () => clearInterval(beat));
  try {
    mo = new MutationObserver(rs => { for (const r of rs) { const k = where(r.target); muts.set(k, (muts.get(k) || 0) + 1); } });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true });
  } catch (e) {}
  signal.addEventListener("abort", () => { log("close"); flush(); on = false; cancelAnimationFrame(raf); if (mo) mo.disconnect(); mo = null; sheetRef = null; spans.length = marks.length = 0; muts.clear(); });
}
