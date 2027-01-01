// Navigation: the frame can't send itself to an outside URL because the app page's own CSP has frame-src 'self' (no navigate-to exists);
// drive_rich checks it, and fails if the page is served without that CSP (use test/serve_csp.py).
// An html fence as a live page the person opens: a sandboxed frame with an opaque origin and no network. It can't see this page,
// its cookie or the board. All it can do is send the small messages below: those become numbers and short text, and what the page keeps
// for itself (keep.js), which only the same page gets back.
import { h, tr } from "../core/dom.js";
import { figure } from "./figure.js";
import { sigOf } from "./math.js";
import { post as apiPost, can } from "../core/store.js";
import { parse } from "../core/router.js";
import { slot, adopt, keepFrom, hold, keepScript, looseScript } from "./keep.js";
import { whoNow, whose } from "../core/offline.js";
import { STILL, printable, printPress } from "./printpage.js";
import { CAN_COPY } from "./pagegive.js";

const MAX = 1000000, MAX_H = 1200, MIN_H = 80, MSG_MAX = 4000, ST = new Map();
const stateOf = k => { let s = ST.get(k); if (!s) { ST.set(k, s = { open: false, px: 0, values: null, vb: null }); if (ST.size > 200) ST.delete(ST.keys().next().value); } return s; };
const clampH = px => Math.max(MIN_H, Math.min(MAX_H, Math.ceil(px)));
// A page sized to its window (height:100vh with the body's margin) asks for its window plus that margin each time the frame grows,
// so it climbed to the cap in steps and the chat jumped at each one (person, 112514060a2b). Each report carries the page's own window
// height (reports arrive a step late, so the frame's height now won't do): one that is its window plus the same amount at two window
// heights follows the window. It gets a window-like height (st.vb holds the amount) and keeps it until it asks for something else.
const windowH = () => Math.max(320, Math.min(800, Math.round(innerHeight * 0.7)));
function nextHeight(st, f, px, vh) {
  const cur = st.px || 240, want = Math.ceil(px);
  if (want === cur) return null;   // the same report again (load and the resize watcher both send)
  if (typeof vh === "number" && vh > 0 && isFinite(vh)) {
    const k = want - vh;
    if (st.vb != null) { if (Math.abs(k - st.vb) <= 2) return null; st.vb = null; }
    if (f.vh != null && Math.abs(vh - f.vh) > 2 && Math.abs(k - f.k) <= 2 && Math.abs(k) <= 200) { st.vb = k; f.vh = null; return clampH(Math.max(cur, windowH())); }
    f.vh = vh; f.k = k;
  }
  return clampH(want);
}

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";
/** What goes in front of any page this app frames by hand: no network, nothing from elsewhere. */
export const SEAL = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
// A page whose box has id="name" (or "status") says name.value, and gets the window's own name, a plain text, so its Add button threw:
// 3 of 6 plant lists (everyday E555). With the window's own two gone, the word finds the box. Nothing here reads them.
// CAN_COPY: a Copy button of its own works (pagegive.js, E562).
export const NAMES_FREE = `<script>delete window.name;delete window.status;<\/script>${CAN_COPY}`;
// The one thing a page may ask the browser for, beside its sandbox: keep the screen on while its timer runs. The clipboard stays off: with it a page could change what you copied without a press.
export const ALLOW = "screen-wake-lock *";   // the star: Safari and Firefox count a sealed frame as nobody's, and refuse it without
const HELPER = `<script>(()=>{const up=m=>parent.postMessage(Object.assign({hive:1},m),"*");`
  + `const fit=()=>{const d=document.documentElement,s=d.style;s.zoom="";const w=d.scrollWidth,v=d.clientWidth;`
  + `if(v>0&&w>v+1)s.zoom=Math.max(.4,v/w).toFixed(3)};`
  + `const size=()=>{fit();const d=document.documentElement,h=Math.ceil(d.getBoundingClientRect().height);d.style.overflowX="hidden";d.style.overflowY=h>1200?"auto":"hidden";up({type:"height",px:h,vh:innerHeight})};`
  + `addEventListener("load",size);addEventListener("resize",size);new ResizeObserver(size).observe(document.documentElement);`
  + `let ht=0;for(const t of ["wheel","touchstart","pointerdown","keydown"])addEventListener(t,()=>{const n=Date.now();if(n-ht>200){ht=n;up({type:"hand"})}},{passive:true,capture:true});`
  + `window.hive={params:values=>up({type:"params",values})};})();<\/script>`;
const isDark = () => {
  const c = getComputedStyle(document.documentElement).colorScheme;
  return c === "dark" || (c !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
};
// The house kit (the person, 11281335 and 11281327: "maximal choice but we help it look nice and fit into the ui"). A page gets the chat's
// tones as CSS variables (--ink, --ink-2, --ink-3, --line, --sunken, --tint, --accent, --on-accent, --bg, --surface, --good, --bad, and
// --s0..--s2 for series), plain buttons, fields, tables and headings in the chat's look, and the same tones as hex in hive.color for a
// canvas. It is all in @layer hive, so any CSS of the page's own wins over it. core/help/draw.md tells agents about it.
const KIT_TONES = ["ink", "ink-2", "ink-3", "line", "line-2", "sunken", "tint", "accent", "on-accent", "bg", "surface", "good", "bad"];
const KIT_SERIES = ["var(--tier1, var(--accent))", "oklch(52% .15 255)|oklch(72% .12 250)", "oklch(62% .1 180)|oklch(66% .1 180)"];
let PAL = null;
function palette() {   // both themes' tones as #rrggbb or rgba(), read once: a probe in each colour scheme, its colour drawn to a 1x1 canvas
  if (PAL) return PAL;
  const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d", { willReadFrequently: true });
  const probe = document.createElement("i"); probe.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
  document.body.append(probe);
  const read = (scheme, v) => {
    probe.style.colorScheme = scheme; probe.style.color = ""; probe.style.color = v;
    const css = getComputedStyle(probe).color; if (!g) return css;
    g.clearRect(0, 0, 1, 1); g.fillStyle = "#000"; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
    const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data, hx = n => n.toString(16).padStart(2, "0");
    return a === 255 ? "#" + hx(r) + hx(gr) + hx(b) : `rgba(${r},${gr},${b},${(a / 255).toFixed(3)})`;
  };
  PAL = {};
  for (const [scheme, k] of [["light", "l"], ["dark", "d"]]) {
    const o = PAL[k] = {};
    for (const t of KIT_TONES) o[t] = read(scheme, `var(--${t})`);
    KIT_SERIES.forEach((v, i) => { const [l, d] = v.split("|"); o["s" + i] = read(scheme, k === "d" && d ? d : l); });
  }
  probe.remove();
  return PAL;
}
// The kit's drawing helpers. This runs inside the page (it goes in as source text, so it may use nothing from this file):
//   hive.svg(tag, attrs, ...children)  an SVG element, children as elements or text
//   hive.chart(where, {x, y, type, unit, focus, zero, height})  a plain chart in the house look, appended to where (an element or a
//     selector) and returned. y is an array or {name: values}; type "line" (the default) or "bar"; focus names the one series in the
//     accent with the rest in grey. Lines are labelled at their ends, so no legend. It is a starting point: restyle or redraw it freely.
// Runs in the page, once it has loaded. A page that paints only half of itself (its own pale card, the theme's pale words on it) can't be read in one of the two
// themes (E536: 10 of 124 saved pages in Dark). When words are too faint to read and the other theme leaves less than half as many, the page takes the other one.
// Not for a page that picked its own color-scheme, or that already took colours from hive.color for a canvas.
function fitTheme(given, dark, used) {
  const E = document.documentElement, x = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true }), SEEN = new Map();
  const rgb = c => { let v = SEEN.get(c); if (!v) { x.clearRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1); SEEN.set(c, v = [...x.getImageData(0, 0, 1, 1).data]); } return v; };
  const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const over = (c, on) => on.map((v, i) => c[i] * c[3] / 255 + v * (1 - c[3] / 255));
  const ground = (e, base) => { if (!e) return base; const s = getComputedStyle(e), b = rgb(s.backgroundColor); if (s.backgroundImage !== "none") return null; if (b[3] === 255) return b.slice(0, 3); const g = ground(e.parentElement, base); return g && over(b, g); };
  const faint = d => {
    let n = 0, left = 600; const base = d ? [24, 25, 27] : [255, 255, 255];
    const look = (e, l) => { const g = e.checkVisibility() && ground(e, base); if (!g) return; const a = lum(over(rgb(getComputedStyle(e).color), g)), b = lum(g); if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 2) n += l; };
    for (const e of document.querySelectorAll(`input:not([type=range],[type=checkbox],[type=radio],[type=color]),textarea,select`)) if (left-- > 0) look(e, 5);
    const T = document.createTreeWalker(document.body, 4);
    for (let t; (t = T.nextNode()) && left > 0;) { const e = t.parentElement, l = t.data.trim().length; if (l && !e.closest(`svg,script,style,select,textarea,:disabled`)) { left--; look(e, l); } }
    return n;
  };
  addEventListener("DOMContentLoaded", () => {
    if (used() || getComputedStyle(E).colorScheme !== given) return;
    const d = dark(), n = faint(d); if (!n) return;
    E.style.colorScheme = d ? "light" : "dark"; if (faint(!d) * 2 >= n) { E.style.colorScheme = ""; return; }
    if (![E, document.body].some(e => { const c = getComputedStyle(e); return c.backgroundImage !== "none" || rgb(c.backgroundColor)[3]; })) E.style.backgroundColor = "canvas";   // the frame lets the chat through: give the page a ground to match
  });
}
function kitDraw() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, a, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const k in a || {}) if (a[k] != null) e.setAttribute(k, a[k]);
    for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const steps = (lo, hi) => {
    if (!(hi > lo)) hi = lo + 1;
    const raw = (hi - lo) / 4, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p, st = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p, out = [];
    for (let v = Math.floor(lo / st) * st; v <= Math.ceil(hi / st) * st + st / 1e6; v += st) out.push(+v.toPrecision(12));
    return out;
  };
  const num = v => { const a = Math.abs(v); return a >= 1e6 ? +(v / 1e6).toPrecision(3) + "M" : a >= 1e4 ? +(v / 1e3).toPrecision(3) + "k" : String(+v.toPrecision(4)); };
  hive.svg = svg;
  // drawn at the host's width in pixels (so its type stays the page's size), and again when that width changes
  hive.chart = (where, o = {}) => {
    const host = (typeof where === "string" ? document.querySelector(where) : where) || document.body;
    let g = draw(host, o), w = host.clientWidth;
    if (g && window.ResizeObserver) new ResizeObserver(() => { const n = host.clientWidth; if (Math.abs(n - w) < 4 || !g.isConnected) return; w = n; const ng = draw(host, o); if (ng) { g.replaceWith(ng); g = ng; } }).observe(host);
    if (g) host.append(g);
    return g;
  };
  function draw(host, o) {
    const ys = Array.isArray(o.y) ? { "": o.y } : o.y || {}, names = Object.keys(ys), bar = o.type === "bar", unit = o.unit || "";
    const n = Math.max(0, ...names.map(k => ys[k].length)), xs = o.x || Array.from({ length: n }, (_, i) => i);
    const vals = names.flatMap(k => ys[k]).filter(Number.isFinite);
    if (!vals.length) return null;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (bar || o.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const T = steps(lo, hi); lo = T[0]; hi = T[T.length - 1];
    const W = Math.max(240, host.clientWidth || 560), H = o.height || 220, ink = s => `fill:var(--${s})`;
    const lab = !bar && names.some(Boolean), L = 10 + 7 * Math.max(...T.map(t => (num(t) + unit).length));
    const R = lab ? 14 + 7 * Math.max(...names.map(k => k.length)) : 8, top = 8, B = 26, iw = W - L - R, ih = H - top - B;
    const tone = (k, i) => o.focus ? (k === o.focus ? "var(--accent)" : "var(--ink-3)") : names.length === 1 ? "var(--accent)" : i < 3 ? `var(--s${i})` : "var(--ink-3)";   // past three lines the rest are grey: more hues stop telling things apart
    const numX = !bar && xs.every(v => typeof v === "number"), x0 = numX ? Math.min(...xs) : 0, x1 = numX ? Math.max(...xs) : n - 1;
    const band = iw / Math.max(1, n), X = i => bar ? L + band * (i + .5) : L + (numX ? (xs[i] - x0) / ((x1 - x0) || 1) : i / Math.max(1, n - 1)) * iw;
    const Y = v => top + (hi - v) / ((hi - lo) || 1) * ih;
    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": o.title || null, style: "display:block;max-width:100%;height:auto;font:11px var(--font);overflow:visible" });
    for (const t of T) g.append(svg("line", { x1: L, x2: W - R, y1: Y(t), y2: Y(t), style: `stroke:var(--${t === 0 || t === lo ? "line-2" : "line"})` }),
      svg("text", { x: L - 6, y: Y(t) + 4, "text-anchor": "end", style: ink("ink-3") }, num(t) + unit));
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
    for (let i = 0; i < n; i += every) g.append(svg("text", { x: X(i), y: H - 8, "text-anchor": bar ? "middle" : i === 0 ? "start" : "middle", style: ink("ink-3") }, xs[i]));
    if (bar) {
      const gw = Math.min(band * .72, 40 * names.length), bw = gw / names.length, base = Y(Math.max(lo, Math.min(0, hi)));
      names.forEach((k, j) => ys[k].forEach((v, i) => { if (!Number.isFinite(v)) return;
        const x = X(i) - gw / 2 + j * bw, y = Math.min(Y(v), base);
        g.append(svg("rect", { x: x + .5, y, width: Math.max(1, bw - 1), height: Math.max(.5, Math.abs(base - Y(v))), rx: 2, style: `fill:${tone(k, j)}` }, svg("title", null, `${k ? k + " " : ""}${xs[i]}: ${v}${unit}`)));
      }));
    } else {
      const ends = [];
      names.forEach((k, j) => {
        let d = "", up = false;
        ys[k].forEach((v, i) => { if (!Number.isFinite(v)) { up = false; return; } d += (up ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); up = true; });
        g.append(svg("path", { d, style: `fill:none;stroke:${tone(k, j)};stroke-width:2;stroke-linejoin:round;stroke-linecap:round` }));
        const li = ys[k].map(Number.isFinite).lastIndexOf(true);
        if (k && li >= 0) ends.push({ k, y: Y(ys[k][li]), x: X(li), c: tone(k, j) });
      });
      ends.sort((a, b) => a.y - b.y).forEach((e, i, a) => { if (i && e.y - a[i - 1].y < 13) e.y = a[i - 1].y + 13; });
      for (const e of ends) g.append(svg("text", { x: e.x + 6, y: e.y + 4, style: `fill:${e.c}` }, e.k));
    }
    return g;
  }
}
// scheme: "light" or "dark" in the chat (it follows the dash's theme), "light dark" in a tab of its own (it follows the system)
function kit(scheme) {
  let P; try { P = palette(); } catch (e) { P = null; }
  const ok = v => typeof v === "string" && /^(#[0-9a-f]{6}|rgba\([0-9.,]+\))$/.test(v);
  const vars = P ? Object.keys(P.l).filter(k => ok(P.l[k]) && ok(P.d[k])).map(k => `--${k}:light-dark(${P.l[k]},${P.d[k]})`).join(";") : "";
  const js = P ? JSON.stringify({ l: P.l, d: P.d }) : "null";
  return `<style>@layer hive{:root{color-scheme:${scheme};${vars};--font:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--ink);accent-color:var(--accent)}`
    + `h1,h2,h3{margin:0 0 .5em;font-weight:600;line-height:1.3}h1{font-size:20px}h2{font-size:16px}h3{font-size:14px}`
    + `a{color:inherit;text-decoration-color:var(--ink-3)}code,pre,kbd{font-family:var(--mono);font-size:.92em}`
    + `button{font:inherit;color:inherit;background:color-mix(in srgb,currentColor 8%,transparent);border:0;border-radius:8px;padding:6px 12px;cursor:pointer}button:hover{background:color-mix(in srgb,currentColor 14%,transparent)}`   // the page's own ink, not the theme's: a page may paint its own dark or white ground (E516)
    + `button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--accent);outline-offset:1px}`
    + `input:not([type=range],[type=checkbox],[type=radio],[type=color]),select,textarea{font:inherit;color:inherit;background:var(--sunken);border:1px solid var(--line);border-radius:8px;padding:5px 8px}`
    + `table{border-collapse:collapse}th{text-align:left;font-weight:600;border-bottom:1px solid var(--line-2)}td,th{padding:6px 10px}`
    + `hr{border:0;border-top:1px solid var(--line)}}</style>`
    + `<script>(()=>{const P=${js};if(!P||!window.hive)return;const q=matchMedia("(prefers-color-scheme: dark)"),cs=${JSON.stringify(scheme)};`
    + `let used=0;const pick=()=>{used=1;return cs==="dark"||(cs!=="light"&&q.matches)?P.d:P.l};Object.defineProperty(hive,"color",{get:pick,enumerable:true});hive.dark=()=>pick()===P.d;`
    + `(${fitTheme})(cs,()=>cs==="dark"||(cs!=="light"&&q.matches),()=>used);})();<\/script>`
    + `<script>window.hive&&(${kitDraw})();<\/script>`;
}
const docOf = (code, dark, key) => `<!doctype html><meta charset="utf-8">${SEAL}${NAMES_FREE}`
  + `<style>html{color-scheme:${dark ? "dark" : "light"}}body{margin:12px;font:14px/1.5 system-ui,sans-serif}</style>${HELPER}${STILL}${keepScript(key) || looseScript(code)}${kit(dark ? "dark" : "light")}${code}`;

// A page in a tab of its own: a small wrapper page from this tab (a blob: address) holding the same sandboxed frame, so the page
// still runs with no origin and no network. It isn't told the dash's theme or asked for its height: it follows the system, like any page.
const TABS = new Map();
const esc = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export const tabPage = (code, keep = "") => `<!doctype html><meta charset="utf-8">${SEAL}${NAMES_FREE}<script>window.hive={params(){}};<\/script>${keep || looseScript(code)}${kit("light dark")}${code}`;
export function tabDoc(code, title) {
  const inner = tabPage(code);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title || inner.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "Interactive page")}</title>`
    + `<style>html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style></head>`
    + `<body><iframe sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" allow="${ALLOW}" srcdoc="${esc(inner)}"></iframe></body></html>`;
}
// E376: the page as it goes behind a share link of its own (ui/share.js sharePageDialog): as in a tab of its own, minus the seal, which
// the dash puts on (share.page) along with the link page's own CSP. It follows the reader's system theme.
export const shareDoc = code => `<!doctype html><meta charset="utf-8"><style>html{color-scheme:light dark}body{margin:12px;font:14px/1.5 system-ui,sans-serif}</style>`
  + `${NAMES_FREE}<script>window.hive={params(){}};<\/script>${looseScript(code)}${kit("light dark")}${code}`;
function sharePage(code, title, th) {
  const t = title || code.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";   // a titled block is the same page across its versions (same title=); an untitled one has no src
  import("../ui/share.js").then(m => m.sharePageDialog({ html: shareDoc(code), title: t, thread: th || "", src: t.trim() ? "block:" + t.trim() : "" }));
}
// A page that saves entries opens in the app's own full page (views/page.js) instead, which keeps them and still has them after a reload.
function openTab(code, title, at) {
  const own = at && /\blocalStorage\b/.test(code) && placeOf(at.th, at.id, code);
  let url = own ? location.pathname + "#page/" + encodeURIComponent(own + "#thread=" + encodeURIComponent(at.th)) : TABS.get(code);
  if (!url) {
    url = URL.createObjectURL(new Blob([tabDoc(code, title)], { type: "text/html" }));
    TABS.set(code, url);
    if (TABS.size > 20) { const [k, u] = TABS.entries().next().value; TABS.delete(k); URL.revokeObjectURL(u); }
  }
  const a = h("a", { href: url, target: "_blank", rel: "noopener noreferrer", hidden: true });
  document.body.append(a); a.click(); a.remove();
}

/** Numbers and short strings under short names; anything else is dropped. */
export function cleanValues(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out = {};
  for (const k of Object.keys(v).slice(0, 20)) {
    const x = v[k];
    if (k.length > 40) continue;
    if ((typeof x === "number" && isFinite(x)) || (typeof x === "string" && x.length <= 100) || typeof x === "boolean") out[k] = x;
  }
  return Object.keys(out).length ? out : null;
}
const valuesText = v => Object.entries(v).map(([k, x]) => `${k} = ${x}`).join(", ");

// One listener for every frame. Only that frame's own window is believed, and only for these shapes.
const FRAMES = new WeakMap(); let listening = false;
function onMessage(e) {
  const f = e.source && FRAMES.get(e.source), d = e.data;
  if (!f || e.origin !== "null" || !d || typeof d !== "object" || d.hive !== 1) return;
  if (d.type === "keep") { f.keep(d.d); return; }   // not counted with the rest: keep.js queues them, so a busy page loses no entry
  try { if (JSON.stringify(d).length > MSG_MAX) return; } catch { return; }
  const now = performance.now(); if (now - f.t > 1000) { f.t = now; f.n = 0; } if (++f.n > 30) return;
  if (d.type === "height" && typeof d.px === "number" && isFinite(d.px)) f.height(d.px, d.vh);
  else if (d.type === "params") { const v = cleanValues(d.values); if (v) f.params(v); }
  else if (d.type === "hand") f.hand();
}

// ---- versions: an agent changing a page it posted posts the whole page again, with the same title in the same chat.
// The newest copy is the page, with ‹ n / m › back to the older ones; an older copy says a newer one is further down.
// The chat view builds the series from the pages it shows (artifactSeries), so a reply hidden behind Edit or Retry arrows is not a version.
const SERIES = new Map(), COPY = new Map(), LIVE = new Set(), NAMES = new Map(), PAGED = new Map();   // NAMES: chat -> page -> the names its entries are kept under (keepNames)
let CUR = null, VIEW = null, COLLECT = null;
export const chatCtx = () => CUR;
// A page's name: its fence title=, else its own <title> or first heading. A page with none is not part of a series.
const plain = s => s.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();
// A page's names: the fence's title= and the page's own <title> or first heading, in one namespace, so a page first posted bare and then with title= of the same words chains.
const inner = code => { const m = code.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || code.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i); return (m && plain(m[1])) || null; };
const namesOf = (title, code) => ({ t: (title && plain(title)) || null, n: inner(code) });
const copyKey = (id, code) => id + "\0" + code;
/** The html pages in posts' markdown, as [{ id, title, code }], found by the same parser that draws them. md: the markdown function; each item: [id, text]. */
export function collectPages(md, items) {
  const out = [];
  for (const [id, text] of items) {
    if (!/```|~~~/.test(text) || !/html/i.test(text)) continue;
    COLLECT = []; try { md(text); } finally { for (const c of COLLECT) out.push({ id, ...c }); COLLECT = null; }
  }
  return out;
}
/** Set chat th's pages (in the order shown), as versions by name. Drawn copies repaint their version bar. */
export function artifactSeries(th, pages) {
  // A series keeps the explicit titles and inner names it has seen. Two different explicit titles never chain; otherwise any shared name does.
  const all = [], by = new Map();
  const find = ({ t, n }) => {
    for (let i = all.length - 1; i >= 0; i--) {
      const s = all[i];
      if (t && s.titles.has(t)) return s;
      if (t && s.titles.size) continue;
      if ((t && s.inners.has(t)) || (n && (s.inners.has(n) || s.titles.has(n)))) return s;
    }
    return null;
  };
  for (const pg of pages) {
    const nm = namesOf(pg.title, pg.code); if (!nm.t && !nm.n) continue;
    let s = find(nm);
    if (!s) { s = { name: nm.t || nm.n, titles: new Set(), inners: new Set(), bare: new Set(), codes: [] }; all.push(s); }
    if (nm.t) s.titles.add(nm.t); if (nm.n) s.inners.add(nm.n); if (!nm.t) s.bare.add(nm.n);
    const l = s.codes; if (!l.length || l[l.length - 1] !== pg.code) l.push(pg.code);
    pg.key = th + "\0" + all.indexOf(s) + "\0" + s.name; pg.at = l.length - 1;
  }
  const names = new Map(); NAMES.delete(th); NAMES.set(th, names); PAGED.set(th, pages); if (NAMES.size > 8) { const k = NAMES.keys().next().value; NAMES.delete(k); PAGED.delete(k); }
  // Every version of a page keeps its entries under one name: its title=, of which a series has one at most, else the name inside it. A page that got its
  // title= later takes over what was kept under the name inside; when two pages held that name, the first of them does.
  const first = new Map(); for (const s of all) for (const n of s.bare) if (!first.has(n)) first.set(n, s);
  for (const s of all) { const [t] = s.titles; s.keep = t ? ["t:" + t, ...[...s.bare].filter(n => first.get(n) === s).map(n => "n:" + n)] : ["n:" + s.name]; }
  for (const pg of pages) if (pg.key) names.set(copyKey(pg.id, pg.code), all[+pg.key.split("\0")[1]].keep);
  for (const [i, s] of all.entries()) by.set(i + "\0" + s.name, s.codes);
  for (const [k, c] of [...COPY]) if (c.th === th) COPY.delete(k);
  for (const k of [...SERIES.keys()]) if (k.startsWith(th + "\0")) SERIES.delete(k);
  for (const [n, l] of by) if (l.length > 1) SERIES.set(th + "\0" + n, l);
  for (const pg of pages) if (pg.key && SERIES.has(pg.key)) COPY.set(copyKey(pg.id, pg.code), { th, key: pg.key, at: pg.at });
  for (const f of [...LIVE]) { if (f.gone()) f.drop(); else if (f.th === th) f.paint(); }
}
/** Chat th's pages have been read (artifactSeries), so their names are known. */
export const hasPages = th => NAMES.has(th);
/** The names the entries of page `code` on post `id` are kept under in chat th, for a file as for a message: those of the page it is a copy of, else its own; null with no name. */
export function keepNames(th, id, code) {
  const own = NAMES.get(th)?.get(copyKey(id, code)); if (own) return own;
  const n = inner(code), l = n ? (PAGED.get(th) || []).filter(p => inner(p.code) === n || plain(p.title || "") === n) : [];
  const p = l.find(p => p.code.trim() === code.trim()) || l.find(p => p.id === id) || l[l.length - 1];
  return p && NAMES.get(th)?.get(copyKey(p.id, p.code)) || (n ? ["n:" + n] : null);
}
/** Page `code` as an address in views/page.js: the post it is on and its number among that post's pages. */
function placeOf(th, id, code) {
  const l = PAGED.get(th) || [], p = l.find(p => p.id === id && p.code === code) || l.find(p => p.code === code);
  return p ? `post/${p.id}/${pagesOn(th, p.id).indexOf(p)}` : "";
}
/** The pages on post `id` of chat th, in order. */
export const pagesOn = (th, id) => (PAGED.get(th) || []).filter(p => p.id === id);
/** Draw the chat view of th: posts drawn inside fn may carry version bars (elsewhere, such as search or an agent's page, they don't). */
export function chatView(th, fn) { const o = VIEW; VIEW = th; try { return fn(); } finally { VIEW = o; } }
/** Draw post id's markdown (fn) as part of chat th, so its pages know their versions. */
// A post the chat view drew and later redraws by itself (Show the middle, Back to the post) keeps its bar while that chat is open.
const DRAWN = new Set(), chatOpen = th => /^#comms\//.test(location.hash) && decodeURIComponent(location.hash).includes(th);
export function inChat(th, id, fn) {
  if (VIEW === th) { DRAWN.add(id); if (DRAWN.size > 2000) DRAWN.delete(DRAWN.values().next().value); }
  else if (VIEW || !DRAWN.has(id) || !chatOpen(th)) return fn();
  const o = CUR; CUR = { th, id }; try { return fn(); } finally { CUR = o; } }

function drawArtifact(code, title, st, box, ver) {
  const wrap = h("div", { class: "rc-art" }), vals = h("div", { class: "rc-paramsn", hidden: !st.values }, st.values ? valuesText(st.values) : "");
  let frame = null, seen = null;
  const fsB = () => box.querySelector("[data-fs]");
  const size = kb => (kb < 1 ? "under 1" : Math.round(kb)) + " kB";
  const card = h("div", { class: "rc-artc" },
    h("button", { type: "button", class: "rc-artgo", onclick: () => open() }, "Open"),
    h("button", { type: "button", class: "rc-artgo", "data-kind": "quiet", "data-arttab": "", onclick: () => openTab(code, title, ver) }, "Open in new tab"),
    h("span", null, `Interactive page, ${size(code.length / 1024)}. It runs sealed off from this dashboard and your login, with its network blocked.`));
  const close = h("button", { type: "button", class: "rc-t", "data-artclose": "", onclick: () => shut() }, "Close page");

  function build() {
    if (frame) return;
    frame = document.createElement("iframe");
    // Set before srcdoc and before it joins the page, so it never runs unsandboxed.
    frame.setAttribute("sandbox", "allow-scripts allow-forms");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("allow", ALLOW);
    frame.title = title || tr("Interactive page");
    const dark = isDark();
    frame.style.colorScheme = dark ? "dark" : "light";
    frame.style.height = (st.px || 240) + "px";
    // the thread is read here, not when drawn: a reply's first draw has no chat context yet
    // Every message (~all) and one agent's messages (@name) mix chats, so nothing says which chat a page there is from, and it keeps nothing
    const view = wrap.closest(".cm-msgs") && parse().arg || "", th = ver?.th || shTh || (/^[~@]/.test(view) ? "" : view);
    const nm = namesOf(title, code), names = ver && NAMES.get(th)?.get(copyKey(ver.id, code)) || (nm.t ? ["t:" + nm.t] : nm.n ? ["n:" + nm.n] : []);
    let key = "";
    const fill = to => { const l = names.map(n => slot(th, n)); key = l[0] || ""; adopt(key, l.slice(1)); to.srcdoc = docOf(code, dark, key); };
    // right after the app starts it isn't known yet who is signed in: a page that could keep something waits for that, 5 s at most
    if (!th || !names.length || whoNow()) fill(frame); else { const to = frame; whose().then(() => { if (frame === to) fill(to); }); }
    wrap.prepend(frame); printable(frame);
    if (!listening) { listening = true; addEventListener("message", onMessage); }
    wrap.style.minHeight = "";
    const me = frame, f = {
      t: 0, n: 0, kt: 0, kn: 0, vh: null, k: 0,
      keep: d => { keepFrom(me, key, d); },
      height: (px, vh) => { if (frame !== me || box.hasAttribute("data-folded")) return; const v = nextHeight(st, f, px, vh); if (v == null) return; st.px = v; me.style.height = v + "px"; },
      // the reader's wheel or touch in the page: the chat can't hear it, and needs to, or it pulls a reader who scrolled up back to the end
      hand: () => { if (me.isConnected) me.dispatchEvent(new Event("rc-hand", { bubbles: true })); },
      params: v => { st.values = v; vals.textContent = valuesText(v); vals.hidden = false; },
    };
    FRAMES.set(frame.contentWindow, f);
    hold(me, () => key, () => { if (frame === me) { destroy(); build(); } });
  }
  // A page taken down keeps its room while it's open, so the chat above or below it doesn't move.
  const destroy = () => { if (!frame) return; if (st.open && frame.offsetHeight) wrap.style.minHeight = frame.offsetHeight + "px"; frame.remove(); frame = null; };
  // A frame well off screen is taken down and comes back when it's near again, so a long thread doesn't keep pages running.
  function watch() {
    seen ||= new IntersectionObserver(es => {
      if (!st.open || box.hasAttribute("data-folded")) return;   // a folded page keeps running behind its bar, so it opens as it was left
      if (es[es.length - 1].isIntersecting) build(); else destroy();
    }, { rootMargin: "1500px", scrollMargin: "1500px" });   // scrollMargin: inside the chat's scroll box rootMargin alone does nothing, so a page went down and reloaded the moment it left the view
    seen.observe(wrap);
  }
  function open() {
    st.open = true; card.hidden = true; close.hidden = false; tab.hidden = pr.hidden = false;
    const f = fsB(); if (f) f.hidden = false;
    build(); watch();
  }
  function shut() {
    st.open = false; st.px = 0; st.vb = null; destroy(); wrap.style.minHeight = ""; seen?.disconnect();
    card.hidden = false; close.hidden = true; tab.hidden = pr.hidden = true;
    const f = fsB(); if (f) { if (box.hasAttribute("data-full")) f.click(); f.hidden = true; }
  }
  const tab = h("button", { type: "button", class: "rc-t", "data-arttab": "", title: "Open this page in a new tab", onclick: () => openTab(code, title, ver) }, "New tab");
  const pr = h("button", { type: "button", class: "rc-t", "data-artprint": "", title: "Print this page", onclick: () => frame && printPress(pr, frame) }, "Print");
  close.hidden = true; tab.hidden = true; pr.hidden = true;
  box.querySelector(".rc-tools")?.prepend(tab, pr, close);
  // Share this page (E376): a link to just this page, for the person (who can make links); the version shown is the one shared
  const shTh = ver?.th || VIEW || CUR?.th || "";   // the chat it is in, as drawn (VIEW and CUR hold it only while drawing)
  if (can("post")) box.querySelector(".rc-tools")?.append(h("button", { type: "button", class: "rc-t", "data-artshare": "", title: "Share this page: a link that opens just this page, running", onclick: () => sharePage(code, title, shTh) }, "Share"));
  wrap.append(card, vals);
  if (ver) {
    const bar = h("div", { class: "rc-artv", hidden: true });
    const older = h("button", { type: "button", class: "msg-ver-b", "aria-label": "Older version of this page", onclick: () => go(-1) }, "‹");
    const newer = h("button", { type: "button", class: "msg-ver-b", "aria-label": "Newer version of this page", onclick: () => go(1) }, "›");
    const count = h("span", { class: "meta", "aria-live": "polite" }), say = h("span"), nav = h("span", { class: "msg-ver-n", role: "group" }, older, count, newer);
    bar.append(nav, say);
    let pick = null, cur = 0, n = 0;   // pick: which version this newest copy shows; null is the newest
    const live = { th: ver.th, gone: () => ver.drawn && !wrap.isConnected, paint, drop: () => { seen?.disconnect(); LIVE.delete(live); } };
    function go(d) { const j = cur + d; if (j < 0 || j >= n) return; pick = j === n - 1 ? null : j; paint(); }
    function paint() {
      const c = COPY.get(copyKey(ver.id, ver.code)), l = c ? SERIES.get(c.key) || [] : [];
      n = l.length;
      if (!c || n < 2) { bar.hidden = true; if (code !== ver.code) swap(ver.code); return; }
      bar.hidden = false;
      if (c.at < n - 1) {   // an older copy: the page changed later in this chat
        if (code !== ver.code) swap(ver.code);
        nav.hidden = true; say.textContent = tr(`Version ${c.at + 1} of ${n}. This page was changed later in this chat; the newest version is further down.`);
        return;
      }
      cur = pick == null || pick >= n ? n - 1 : pick;
      if (l[cur] !== code) swap(l[cur]);
      nav.hidden = false; nav.setAttribute("aria-label", tr(`Version ${cur + 1} of ${n} of this page`));
      older.disabled = cur === 0; newer.disabled = cur === n - 1; count.textContent = `${cur + 1} / ${n}`;
      say.textContent = tr(cur === n - 1 ? "Newest version of this page." : `An older version (${cur + 1} of ${n}), as it was then.`);
    }
    function swap(c) {   // show another version in this same frame; Ask and View source follow it
      code = ver.shown = c; card.lastChild.textContent = tr(`Interactive page, ${size(code.length / 1024)}. It runs sealed off from this dashboard and your login, with its network blocked.`);
      st.values = null; vals.hidden = true; vals.textContent = "";
      for (const s of box.querySelectorAll(".rc-fig-src")) s.textContent = c;
      if (frame) { destroy(); if (st.open) build(); }
    }
    // Edit by hand (everyday E43): the shown version's code in a box; Save posts it as the person's newest version of this page (dash.py
    // page_edit_post), which wakes nobody and opens running, with this one behind the arrows.
    const edit = h("button", { type: "button", class: "rc-t", "data-artedit": "", title: "Change this page's code yourself", onclick: () => editor() }, "Edit");
    if (can("post")) box.querySelector(".rc-tools")?.prepend(edit);
    let ed = null;
    function editor() {
      if (ed) { ed.querySelector("textarea").focus(); return; }
      const ta = h("textarea", { class: "msg-edit-t rc-arted-t", rows: 14, spellcheck: "false", "aria-label": "This page's code" });
      ta.value = code;
      const err = h("p", { class: "msg-edit-err", role: "alert", hidden: true });
      const done = () => { ed?.remove(); ed = null; edit.focus(); };
      const save = async b => {
        const c = ta.value.replace(/\s+$/, "");
        if (!c.trim()) { err.textContent = tr("Not saved: the page is empty."); err.hidden = false; return; }
        if (c === code.replace(/\s+$/, "")) return done();
        b.disabled = true; err.hidden = true;
        for (const k of [c, c + "\n"]) stateOf(sigOf("html\0" + k)).open = true;   // the new copy opens running
        try { await apiPost("/api/post", { thread: ver.th, page: { code: c, title: title || null } }); done(); }
        catch (x) { b.disabled = false; err.textContent = tr("Not saved: ") + tr(String(x.message || x)); err.hidden = false; }
      };
      ed = h("div", { class: "msg-editor rc-arted" }, ta, err,
        h("div", { class: "msg-edit-acts" },
          h("button", { type: "button", class: "btn rc-arted-save", "data-kind": "primary", "data-size": "s", onclick: (e, b) => save(b) }, "Save as new version"),
          h("button", { type: "button", class: "btn rc-arted-cancel", "data-kind": "quiet", "data-size": "s", onclick: () => done() }, "Cancel"),
          h("span", { class: "meta" }, "Saved as your own version at the end of this chat; no agent is asked. This one stays behind the arrows.")));
      ta.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); done(); } });
      wrap.append(ed); ta.focus();
    }
    wrap.prepend(bar); ver.drawn = true; LIVE.add(live);
    if (LIVE.size > 300) for (const f of LIVE) { if (LIVE.size <= 300) break; if (f.gone()) f.drop(); }
    paint();
  }
  if (st.open) requestAnimationFrame(open);
  return wrap;
}

// The live page blocks by source, kept across the chat's full redraw (views/comms.js paint, which runs when a run ends): the redraw gets a
// bare copy carrying _real, and replaceKeep or morph (core/dom.js) moves the live block into its place, so an open page keeps running
// instead of starting again (E284: the frame was detached and rebuilt a few seconds after it opened). As ui/pybox.js does for its box.
// Keyed by source alone: a reply's first draw (a new post arriving) has no chat context yet. Only a chat redraw (CUR set) gets a copy,
// and only of a block that is in the chat's list, so search or another page never pulls a running page out of the chat.
const KEPT = new Map();
// Per draw of a post (inChat makes a new CUR each time), the live blocks already handed out by source: two identical blocks in one post each
// keep their own, while a post drawn twice in one redraw (the run-end redraw draws the reply twice) gets its block both times (E285 box runs)
const PASS = new WeakMap();
function keptCopy(sig) {
  if (!CUR) return null;
  let pass = PASS.get(CUR); if (!pass) PASS.set(CUR, pass = new Map());
  const list = KEPT.get(sig); if (!list) return null;
  for (const had of list) if (!had.el.isConnected && had.ghost && had.ghost.isConnected) had.ghost.replaceWith(had.el);   // a copy left standing
  const used = pass.get(sig) || new Set();
  const ok = list.filter(x => !used.has(x) && x.el.isConnected && x.el.closest(".cm-msgs") && x.el.querySelector("iframe"));
  const had = ok.find(x => (x.el.closest("article.msg")?.dataset.key ?? CUR.id) === CUR.id);   // only the one this post holds: never another post's page
  if (!had) return null;
  used.add(had); pass.set(sig, used);
  const c = had.el.cloneNode(false); c._real = had.el; had.ghost = c; return c;
}
function keep(sig, el) {
  // a block is built before it is put in the page, so one not in the page yet is kept a while: dropping it at once let each identical
  // block of a draw push out the one before, and only the last stayed live (E285 first tries)
  const t = Date.now(), list = (KEPT.get(sig) || []).filter(x => x.el.isConnected || (x.ghost && x.ghost.isConnected) || t - x.at < 10000);
  list.push({ el, at: t }); KEPT.set(sig, list);
  if (KEPT.size > 60) for (const [k, l] of KEPT) if (KEPT.size > 60 && !l.some(x => x.el.isConnected)) KEPT.delete(k);
  return el;
}

export function artifactFigure(code, { lang, title }) {
  if (COLLECT) { COLLECT.push({ title: title || "", code }); return h("div"); }
  const sig = sigOf(lang + "\0" + code), copy = keptCopy(sig); if (copy) return copy;
  const st = stateOf(sig), ver = CUR ? { th: CUR.th, id: CUR.id, code, shown: code } : null;
  const fig = figure({
    kind: lang, label: lang, title, src: code, reserve: 60,
    ask: () => { const c = ver ? ver.shown : code; return "```" + lang + "\n" + c + "\n```" + (st.values ? "\n\nWith " + valuesText(st.values) : ""); },
    draw: ({ box }) => {
      if (code.length > MAX) throw new Error("It's over 1 MB.");
      return { own: drawArtifact(code, title, st, box, ver) };
    },
  });
  return keep(sig, fig);
}
