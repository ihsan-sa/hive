// The ```ink fence (thread 112515205dbf; spec: ~/designs/ink-chat/INK-FENCE.md, the design's reference parser, kept close).
// An agent offers a writing space (no on=: the body is the printed problem) or draws on one (on=<id>: one mark per line).
// Forgiving: case, commas or spaces, (x, y) brackets, → or => for ->, r=40 or r40, 90x40 or 90×40, curly quotes, synonyms.
// A line it can't read is kept in `skipped`, never thrown: the post still shows and the card says what was left out.
// Every sheet is 800 units wide, y grows down, a ruled line is 32 units.

export const W = 800, LINE = 32;
const VERB = {
  circle: "circle", ring: "circle", ellipse: "circle", loop: "circle", oval: "circle",
  box: "box", rect: "box", rectangle: "box", square: "box",
  underline: "underline", under: "underline",
  strike: "strike", strikethrough: "strike", cross_out: "strike",
  missing: "missing", insert: "missing", caret: "missing", gap: "missing",
  arrow: "arrow", line: "line", vector: "arrow", phasor: "arrow",
  check: "check", tick: "check", ok: "check", "✓": "check", "✔": "check",
  cross: "cross", x: "cross", wrong: "cross", "✗": "cross", "✘": "cross",
  text: "text", note: "text", write: "text", label: "text",
  highlight: "hl", hl: "hl",
  path: "path", draw: "path", curve: "path",
  dot: "dot", point: "dot",
  graph: "graph", plot: "graph", function: "graph", fn: "graph",
  zplane: "zplane", splane: "splane", stems: "stems", stem: "stems", sequence: "stems", samples: "stems",
  axes: "axes", axis: "axes",
  image: "image", picture: "image", img: "image", photo: "image",
  embed: "embed", demo: "embed", widget: "embed", show: "embed",
  // circuits: each part between two points, at any angle
  resistor: "resistor", res: "resistor", capacitor: "capacitor", cap: "capacitor", inductor: "inductor", coil: "inductor",
  diode: "diode", vsource: "vsource", battery: "vsource", source: "vsource", isource: "isource", current: "isource",
  ground: "ground", gnd: "ground", wire: "wire", node: "node", junction: "node", opamp: "opamp",
  block: "block", table: "table", brace: "brace",
  clear: "clear",
};

// ---------- a small formula reader for graph marks: no eval, only arithmetic and the usual functions of one variable ----------
const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
  u: x => x >= 0 ? 1 : 0, step: x => x >= 0 ? 1 : 0, sinc: x => x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x), rect: x => Math.abs(x) <= .5 ? 1 : 0, tri: x => Math.max(0, 1 - Math.abs(x)) };
const VARS = new Set(["x", "t", "n", "w", "θ", "theta", "omega", "ω", "k", "r", "s", "f", "v", "i", "q", "z"]);
/** "y = 2sin(x) + x^2/4" -> a function of one number, or null when it can't be read. */
export function compileExpr(src) {
  let t = String(src || "").replace(/^\s*[a-zA-Z]\w*\s*(\(\s*\w+\s*\))?\s*=/, "").replace(/·|×/g, "*").replace(/−/g, "-").replace(/π/g, "pi").trim();
  const toks = []; const re = /\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-zθω_]\w*|\*\*|<=|>=|[-+*/^(),<>])/gy;
  let m, at = 0;
  while (at < t.length) { re.lastIndex = at; m = re.exec(t); if (!m) return null; toks.push(m[1]); at = re.lastIndex; while (t[at] === " ") at++; }
  // 2x, 2(x+1), )( and x(…): an unwritten times
  const out = [];
  for (const k of toks) {
    const a = out.at(-1), num = s => /^\d/.test(s), id = s => /^[A-Za-zθω_]/.test(s);
    if (a && (num(a) || a === ")" || (id(a) && !FN[a.toLowerCase()] && !/^(if|min|max)$/i.test(a))) && (id(k) || k === "(" || num(k)) && !(num(a) && num(k))) out.push("*");
    out.push(k === "**" ? "^" : k);
  }
  let i = 0;
  const peek = () => out[i], take = () => out[i++];
  const prim = () => {
    const k = take(); if (k == null) throw 0;
    if (/^\d/.test(k)) { const v = +k; return () => v; }
    if (k === "(") { const e = cmp(); if (take() !== ")") throw 0; return e; }
    if (k === "-") { const e = pow(); return x => -e(x); }
    if (k === "+") return pow();
    const name = k.toLowerCase();
    if (FN[name] && peek() === "(") { take(); const e = sum(); if (take() !== ")") throw 0; const f = FN[name]; return x => f(e(x)); }
    // piecewise: if(cond, a, b), and min / max of two
    if ((name === "if" || name === "min" || name === "max") && peek() === "(") {
      take(); const a = cmp(); if (take() !== ",") throw 0; const b = cmp(); let c = null; if (name === "if") { if (take() !== ",") throw 0; c = cmp(); } if (take() !== ")") throw 0;
      return name === "if" ? x => (a(x) ? b(x) : c(x)) : name === "min" ? x => Math.min(a(x), b(x)) : x => Math.max(a(x), b(x));
    }
    if (name === "pi") return () => Math.PI;
    if (name === "e") return () => Math.E;
    if (VARS.has(name)) return x => x;
    throw 0;
  };
  const pow = () => { const b = prim(); if (peek() === "^") { take(); const e = unary(); return x => Math.pow(b(x), e(x)); } return b; };
  const unary = () => { if (peek() === "-") { take(); const e = unary(); return x => -e(x); } return pow(); };
  const prod = () => { let a = unary(); while (peek() === "*" || peek() === "/") { const o = take(), b = unary(), l = a; a = o === "*" ? x => l(x) * b(x) : x => l(x) / b(x); } return a; };
  const sum = () => { let a = prod(); while (peek() === "+" || peek() === "-") { const o = take(), b = prod(), l = a; a = o === "+" ? x => l(x) + b(x) : x => l(x) - b(x); } return a; };
  // a comparison is 1 or 0, so r*(r<1) + (r>=1)/r^2 is a piecewise curve too
  const cmp = () => { const a = sum(); const o = peek(); if (o === "<" || o === ">" || o === "<=" || o === ">=") { take(); const b = sum(); return o === "<" ? x => +(a(x) < b(x)) : o === ">" ? x => +(a(x) > b(x)) : o === "<=" ? x => +(a(x) <= b(x)) : x => +(a(x) >= b(x)); } return a; };
  try { const f = cmp(); if (i !== out.length) return null; f(1); return f; } catch (e) { return null; }
}
const range = s => { const m = /^\s*(\S(?:.*?\S)??)\s*\.\.\s*(\S(?:.*?\S)??)\s*$/.exec(s || ""); if (!m) return null; const a = compileExpr(m[1]), b = compileExpr(m[2]); if (!a || !b) return null; const r = [a(0), b(0)]; return r.every(Number.isFinite) && r[0] < r[1] ? r : null; };
const PAPER = new Set(["ruled", "grid", "dot", "blank"]);
const NUM = String.raw`-?\d+(?:\.\d+)?`;
const PT = new RegExp(String.raw`^\(?\s*(${NUM})(?:\s*,\s*|\s+)(${NUM})\s*\)?`);
/** A sheet id as the page keeps it: letters, digits, - and _ only, at most 40. */
const PROTO = new Set(Object.getOwnPropertyNames(Object.prototype));
export const cleanId = s => { const v = String(s || "").replace(/[^\w-]/g, "").slice(0, 40); return PROTO.has(v) ? "s" + v : v; };
/** What an on= names: a post id (12 hex) is the ink over that message, "wb" or "board" the whiteboard, a file's page
 *  "f-HASH.PAGE" (onfile.js), a sheet without an id= of its own "POST.N" (store.js), else a sheet by its id. */
export function target(on) {
  const s = String(on || "").trim().replace(/^m[:-]/, "");
  if (/^[0-9a-f]{12}$/i.test(s)) return "m-" + s.toLowerCase();
  if (/^(wb|board|whiteboard)$/i.test(s)) return "board";
  if (/^(f-[0-9a-f]{8}|[0-9a-f]{12})\.\d{1,4}$/i.test(s)) return s.toLowerCase();
  return cleanId(s);
}

/** The info string: `ink on=p3` (mark up) or `ink id=p3 title="Problem 3" paper=ruled lines=8` (offer). */
export function inkInfo(s) {
  const a = {}, re = /(\w+)=(?:"([^"]*)"|“([^”]*)”|(\S+))/g;
  let m; while ((m = re.exec(s || ""))) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  const paper = (a.paper || "").toLowerCase();
  const out = { on: a.on ? target(a.on) : null, id: a.id ? cleanId(a.id) : null, title: a.title || null, paper: PAPER.has(paper) ? paper : "dot" };
  const n = parseInt(a.lines, 10); out.lines = n > 0 ? Math.min(n, 40) : null;
  const sz = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(a.size || a.height && ("800x" + a.height) || "");
  out.h = sz ? Math.max(LINE, Math.min(+sz[2], 4000)) : (out.lines || 6) * LINE;
  return out;
}

/** One pole or zero, "-2", "j5", "0.6±0.8j", "(-1 ± j*sqrt(3))/2", "0.9*exp(j*pi/4)", as a list of [re, im]; null when it can't be read. */
const CWORD = /\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|sqrt|exp|cos|sin|pi|[jie]|\*\*|[-+*/^()])/gy;
function complex(src) {
  const s = src.replace(/−/g, "-").replace(/\+\/?-/g, "±").replace(/[·×]/g, "*").replace(/π/g, "pi").replace(/√/g, "sqrt").replace(/\{/g, "(").replace(/\}/g, ")").trim();
  const two = s.split("±"); if (!s || s.length > 80 || two.length > 2) return null;
  if (two.length > 1) { const o = ["+", "-"].map(c => complex(two.join(c))); return o.includes(null) ? null : o.flat(); }
  const ts = []; CWORD.lastIndex = 0;
  for (let end = 0; end < s.length; end = CWORD.lastIndex) { const m = CWORD.exec(s); if (!m) return null; ts.push(m[1]); }
  let i = 0; const no = () => { throw 0; }, isNum = t => /^[\d.]/.test(t || "");
  const mul = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c], over = ([a, b], [c, d]) => { const q = c * c + d * d; return [(a * c + b * d) / q, (b * c - a * d) / q]; };
  const exp = ([a, b]) => [Math.exp(a) * Math.cos(b), Math.exp(a) * Math.sin(b)];
  const pow = (a, b) => (a[0] || a[1] ? exp(mul(b, [Math.log(Math.hypot(...a)), Math.atan2(a[1] || 0, a[0])])) : b[0] > 0 ? [0, 0] : no());
  const FNS = { exp, sqrt: v => pow(v, [0.5, 0]), cos: v => (v[1] ? no() : [Math.cos(v[0]), 0]), sin: v => (v[1] ? no() : [Math.sin(v[0]), 0]) };
  const bracket = () => { if (ts[i++] !== "(") no(); const v = sum(); if (ts[i++] !== ")") no(); return v; };
  const one = () => {
    const t = ts[i++];
    if (isNum(t)) return [+t, 0];
    if (t === "(") { i--; return bracket(); }
    if (t === "sqrt" && isNum(ts[i])) return FNS.sqrt([+ts[i++], 0]);
    if (t in FNS) return FNS[t](bracket());
    return t === "pi" ? [Math.PI, 0] : t === "e" ? [Math.E, 0] : t === "j" || t === "i" ? [0, 1] : no();
  };
  const signed = () => {
    if (ts[i] === "-" || ts[i] === "+") { const v = ts[i++] === "-" ? -1 : 1; return signed().map(q => q * v); }
    const v = one(); if (ts[i] !== "^" && ts[i] !== "**") return v;
    i++; const neg = ts[i] === "-" ? (i++, -1) : 1; if (!isNum(ts[i]) && ts[i] !== "(") no();   // e^j2 could be read two ways
    return pow(v, one().map(q => q * neg));
  };
  const product = () => {   // 2j, 3/2j: an unwritten times goes from left to right, as in a graph's formula
    let v = signed();
    for (; i < ts.length && !/^[-+)]$/.test(ts[i]);) {
      if (ts[i] === "*") { i++; v = mul(v, signed()); } else if (ts[i] === "/") { i++; v = over(v, signed()); }
      else { if (isNum(ts[i]) && isNum(ts[i - 1])) no(); v = mul(v, signed()); }
    }
    return v;
  };
  const sum = () => { let v = product(); while (ts[i] === "+" || ts[i] === "-") { const q = ts[i] === "-" ? -1 : 1; i++; const u = product(); v = [v[0] + q * u[0], v[1] + q * u[1]]; } return v; };
  let v; try { v = sum(); } catch { return null; }
  if (i < ts.length || !v.every(Number.isFinite)) return null;
  const dust = 1e-12 * Math.max(1e-3, Math.hypot(...v)); return [v.map(q => (Math.abs(q) < dust ? 0 : q))];
}
/** The values in a [list]: parted by commas, or by spaces when it has none ("1 -1" is two, "0.6 + 0.8j" one). Null when it can't be read. */
function values(l) {
  let parts = l.split(/[,;]/); const bare = parts.length < 2;
  if (bare) {
    let depth = 0, from = 0; parts = [];
    for (const m of l.matchAll(/[()]|\s+(?=[-−+±]?[\w.(√π])/g)) {
      if (m[0] === "(") depth++; else if (m[0] === ")") depth--;
      else if (!depth && /[\w.)π]/.test(l[m.index - 1] || "")) { parts.push(l.slice(from, m.index)); from = m.index; }
    }
    parts.push(l.slice(from));
  }
  const vs = parts.filter(v => v.trim()).map(complex); if (vs.includes(null) || vs.length > 24) return null;
  const im = v => v[0][1] && !v[0][0];   // "0.6 -0.8j": one value or two?
  return bare && vs.some((v, k) => k && im(v) && !im(vs[k - 1])) ? null : vs.flat();
}
// Each note's own quotes as plain ", and a quote inside a note (\"x\", or “x” in "…") as ”, so the note isn't cut there.
// Quotes that don't pair up are all read as plain ones.
const evenQuotes = s => {
  let out = "", open = "", depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!open) { if (/["“”]/.test(c)) { open = c; depth = 1; out += '"'; } else out += c; continue; }
    if (c === "\\" && s[i + 1] === '"') { out += "”"; i++; continue; }
    if (c === "\\" && s[i + 1] === "\\") { out += "\\\\"; i++; continue; }
    if (open === "“") depth += c === "“" ? 1 : c === "”" ? -1 : 0; else if (c === open) depth = 0;
    if (!depth) { open = ""; out += '"'; } else out += c === '"' ? "”" : c;
  }
  return open ? s.replace(/[“”]/g, '"') : out;
};
/** One body line: a mark, {print}, {bad}, or null (blank or a comment). */
export function markLine(raw) {
  let s = raw.trim();
  if (!s || s.startsWith("#") || s.startsWith("//")) return null;
  // arrows in the mark's syntax read as ->, but only outside its quoted words: an arrow in a note stays an arrow (it was turned
  // into "->" inside notes too, the person's ZX1, 5 Dec)
  s = evenQuotes(s).split('"').map((part, i) => i % 2 ? part : part.replace(/→|⟶|=>/g, "->")).join('"');
  // a graph's axis names (xname=ω, yname="gain in dB") come out first: they aren't its caption
  const names = {};
  if (/^[^"]*\b(graph|plot|stems|stem|axes)\b/i.test(s)) s = s.replace(/(?<=\s)([xy]name)\s*=\s*(?:"([^"]*)"|([^\s"]+))/gi, (_, a, q, v) => { names[a.toLowerCase()] = q ?? v; return " "; });
  // the first quoted words are the note, or after @ what to find; an anchored mark's second quoted words are its note
  const qs = [...s.matchAll(/"([^"]*)"/g)], label = qs.length ? qs[0][1] : null;
  const rest = qs.length ? s.replace(/"[^"]*"/g, " ").trim() : s;
  // a style or colour written before the mark's name ("dashed line ...", "red circle ...") is read as if written after it
  let rest2 = rest; const lead = [];
  for (let k = 0; k < 3; k++) { const mm = /^(dashed|dotted|filled|fill|thick|thin|straight|red|blue|green|black|orange|purple|violet|teal)\s+(.*)$/i.exec(rest2); if (!mm) break; lead.push(mm[1]); rest2 = mm[2]; }
  const w0 = /^([^\s(]+)\s*(.*)$/.exec(rest2); if (!w0) return { print: raw };
  const w = [w0[0], w0[1], (w0[2] + " " + lead.join(" ")).trim()];
  let word = w[1].toLowerCase(), color = null;
  const verb = VERB[word];
  if (!verb) return { print: raw };
  if (verb === "clear") return { k: "clear" };
  const pts = [], opt = { ...names };
  let args = w[2], left = "";
  // a stem plot's values, [3, 1, 2]; a graph's ranges, x=-2pi..2pi y=-1.5..1.5; and the line styles
  // points to mark on a graph's curve, marks=[2, 20]; a pole-zero plot's zeros=[1, -1] poles=[0.6±0.6j]
  for (const q of ["marks", "zeros", "poles"]) {
    const l = new RegExp(String.raw`\b${q}\s*=\s*\[([^\]]*)\]`, "i").exec(args); if (!l) continue;
    const vs = values(l[1]); if (!vs || (q === "marks" && vs.some(v => v[1]))) return { bad: raw };
    opt[q] = q === "marks" ? vs.map(v => v[0]) : vs; args = args.replace(l[0], " ");
  }
  const lg = /(^|[\s,])logx?(?=[\s,]|$)/i; if (verb === "graph" && lg.test(args)) { opt.log = true; args = args.replace(lg, " "); }
  const vl = /\[([^\]]*)\]/.exec(args); if (vl) { opt.vals = vl[1].split(/[\s,;]+/).filter(Boolean).map(Number).filter(Number.isFinite).slice(0, 64); args = args.replace(vl[0], " "); }
  for (const ax of ["x", "y", "n"]) { const rm = new RegExp(String.raw`\b${ax}\s*=\s*(\S+?\.\.\S+)`, "i").exec(args); if (rm) { const r = range(rm[1]); if (r) opt[ax === "n" ? "x" : ax + "r"] = ax === "n" ? r : r; if (ax === "n") { opt.xr = r; delete opt.x; } args = args.replace(rm[0], " "); } }
  const fr = /\bfrom\s*=?\s*(-?\d+)/i.exec(args); if (fr) { opt.from = +fr[1]; args = args.replace(fr[0], " "); }
  if (/\b(dashed|dotted)\b/i.test(args)) { opt.dash = true; args = args.replace(/\b(dashed|dotted)\b/ig, " "); }
  if (/\b(filled|fill|solid)\b/i.test(args)) { opt.fill = true; args = args.replace(/\b(filled|fill|solid)\b/ig, " "); }
  const rw = /\brows?\s*=\s*(\d+(?:\s*,\s*\d+)*)/i.exec(args); if (rw) { opt.rowsHl = rw[1].split(/\s*,\s*/).map(Number); args = args.replace(rw[0], " "); }
  if (/\bstraight\b/i.test(args)) { opt.straight = true; args = args.replace(/\bstraight\b/ig, " "); }
  if (/\b(thick|bold)\b/i.test(args)) { opt.weight = 1.6; args = args.replace(/\b(thick|bold)\b/ig, " "); }
  if (/\bthin\b/i.test(args)) { opt.weight = .6; args = args.replace(/\bthin\b/ig, " "); }
  if (/\b(both|double)\b/i.test(args)) { opt.both = true; args = args.replace(/\b(both|double)\b/ig, " "); }
  if (/\b(values|labels)\b/i.test(args)) { opt.values = true; args = args.replace(/\b(values|labels)\b/ig, " "); }
  const cm = /\b(red|blue|green|black|orange|purple|violet|teal)\b/i.exec(args); if (cm) { color = cm[1].toLowerCase(); args = args.replace(cm[0], " "); }
  if (/\bexact\b/i.test(args)) { opt.exact = true; args = args.replace(/\bexact\b/ig, " "); }
  // a note's size (size=30, or big / small / title) and where x is (left, center, right of the words)
  const sz = /\bsize\s*=?\s*(\d+(?:\.\d+)?)/i.exec(args); if (sz) { opt.size = +sz[1]; args = args.replace(sz[0], " "); }
  const named = /\b(title|heading|big|large|small|tiny)\b/i.exec(args); if (named) { opt.size ||= { title: 34, heading: 34, big: 30, large: 30, small: 17, tiny: 14 }[named[1].toLowerCase()]; args = args.replace(named[0], " "); }
  const al = /\b(center|centre|centered|middle|right)\b/i.exec(args); if (al) { opt.align = /^r/i.test(al[1]) ? "right" : "center"; args = args.replace(al[0], " "); }
  const at = /^\s*@/.test(args) || /@\s*$/.test(args);
  for (const part of args.replace(/@/g, " ").split("->")) {
    let t = part.trim(), m;
    while (t && (m = PT.exec(t))) {
      pts.push([+m[1], +m[2]]); t = t.slice(m[0].length).trim();
      // r=60x24 (or rx=60 ry=24) is half the width by half the height, as r is half of both. Read as r=60 alone, a ring meant for one
      // line came out twice as tall and took in the line above
      const rr = /^r(?:x\s*(?:=\s*)?(\d+(?:\.\d+)?)[\s,]*ry\s*(?:=\s*)?|\s*(?:=\s*)?(\d+(?:\.\d+)?)\s*[x×]\s*)(\d+(?:\.\d+)?)/i.exec(t);
      if (rr) { opt.w = 2 * (rr[1] || rr[2]); opt.h = 2 * rr[3]; t = t.slice(rr[0].length).trim(); }
      const r = /^r\s*=?\s*(\d+(?:\.\d+)?)/i.exec(t); if (r) { opt.r = +r[1]; t = t.slice(r[0].length).trim(); }
      const wh = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i.exec(t); if (wh) { opt.w = +wh[1]; opt.h = +wh[2]; t = t.slice(wh[0].length).trim(); }
      const ww = /^w\s*=?\s*(\d+(?:\.\d+)?)/i.exec(t); if (ww) { opt.w = +ww[1]; t = t.slice(ww[0].length).trim(); }
    }
    left += " " + t;
  }
  const mk = { k: verb, pts, label: at ? (qs[1] ? qs[1][1] : null) : label, anchor: at ? label : null, color, ...opt };
  // a colour says something (help/ink.md "Colours"): unasked, a tick is green and a cross red, as a tutor's pen would mark them
  if (!color) { const said = { check: "green", cross: "red" }[verb]; if (said) mk.color = said; }
  if (/[a-z]{2,}/i.test(left)) mk.loose = true;   // words after the numbers: on an offer sheet that's prose ("Box 3, 4 apples into crates")
  const need = { circle: 1, box: 1, underline: 1, strike: 1, missing: 1, arrow: 2, line: 2, check: 1, cross: 1, text: 1, hl: 1, path: 2, dot: 1, graph: 1, stems: 1, axes: 1, zplane: 1, splane: 1, image: 1, embed: 1,
    resistor: 2, capacitor: 2, inductor: 2, diode: 2, vsource: 2, isource: 2, ground: 1, wire: 2, node: 1, opamp: 1, block: 1, table: 1, brace: 2 }[verb];
  if (verb === "table") { mk.rows = qs.map(q => q[1].split("|").map(c => c.trim())).slice(0, 20); mk.label = null; if (!mk.rows.length) return { bad: raw }; }
  if (verb === "image" && !mk.label) return { bad: raw };
  if (verb === "graph") {   // the formula is the first quoted words; a caption written first is forgiven when the second ones are the formula
    mk.expr = mk.label; mk.label = qs[1] ? qs[1][1] : null;
    if (!compileExpr(mk.expr) && mk.label && compileExpr(mk.label)) [mk.expr, mk.label] = [mk.label, mk.expr];
    if (!compileExpr(mk.expr)) return { bad: raw };
    // two dots and two names: the dots' names, in order; one name more, and the first is the caption. One dot and one name: a caption,
    // and the dot shows its numbers
    if (opt.marks?.length > 1 && mk.label && qs.length - 1 === opt.marks.length) { mk.names = [mk.label, ...qs.slice(2).map(q => q[1])]; mk.label = null; }
    else if (opt.marks) mk.names = qs.slice(2).map(q => q[1]);
  }
  if ((verb === "zplane" || verb === "splane") && !(opt.zeros || []).concat(opt.poles || []).length) return { bad: raw };
  if (word === "vector" || word === "phasor" || /\bstraight\b/i.test(w[2])) mk.straight = true;
  if (verb === "stems" && !(opt.vals && opt.vals.length)) return { bad: raw };
  if (!mk.anchor && pts.length < need) return { bad: raw };
  if (verb === "text" && !mk.label) return { bad: raw };
  return mk;
}

export const G = 96;   // the paper grows in steps of 96 units, a whole number of rules (32) and dots (24), so they stay lined up
/** The part of sheet units a sheet shows, [x0, y0, x1, y1]: its 800 × H, and out to any ink of the person's past the left,
 *  right or top (the Write page has no sides; a bottom edge is already in H). */
export function inkBox(own, H) {
  let a = 0, b = 0, c = W;
  for (const st of own) for (const p of st.p) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; }
  // a stroke that strays a few units over an edge doesn't zoom the sheet out
  if (a > -16) a = 0; if (b > -16) b = 0; if (c < W + 16) c = W;
  return [a < 0 ? Math.floor((a - 16) / G) * G : 0, b < 0 ? Math.floor((b - 16) / G) * G : 0, c > W ? Math.ceil((c + 16) / G) * G : W, H];
}
/** The part of the board, or of a file's page H tall, that goes with Send as a picture: [x0, y0, x1, y1] round the ink's box b (snap.js). */
export const boardCut = b => [Math.min(0, Math.floor(b.x - 40)), Math.max(0, Math.floor(b.y - 40)), Math.max(W, Math.ceil(b.x + b.w + 40)), Math.ceil(b.y + b.h + 40)];
export const pageCut = (b, H) => [0, Math.max(0, Math.floor(b.y - 80)), W, Math.min(H, Math.ceil(b.y + b.h + 80))];
const BOX = new WeakMap(), box = st => { let v = BOX.get(st); if (v) return v; let a = 1 / 0, b = 1 / 0, c = -1 / 0, d = -1 / 0; for (const [x, y] of st.p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } BOX.set(st, v = [a, b, c, d]); return v; };
const round = (sts, h) => { if (!sts.length) return { x: 0, y: 0, w: W, h }; const [a, b, c, d] = sts.map(box).reduce((p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]); return { x: a, y: b, w: c - a, h: d - b }; };
// the picture of a sheet that goes with Send (snap.js render): the frame round the paper, in sheet units, and pixels a unit
export const RL = 36, TT = 28, RT = 20, FT = 40, RP = 12, TOP = TT + RT;
export const picScale = (cw, ch) => Math.min(1.5, 2400 / (TOP + ch + FT), 2400 / (RL + cw + RP));
/** A tutor's marks, back on the rulers when it read their places off the picture's pixels. On a page of 23 lines one answer in
 *  seven did: tick 1 was 117 too low, the last nine were under the writing (study bench, long-ode, 27 Dec). Six ticks or more say so
 *  when, as they are, under seven in ten are level with a written line, and once the pixels are turned into units four in five
 *  stand by the end of one. A box or a line down the side isn't writing, and a list the tutor wrote itself has its own ticks.
 *  A short answer did it once in 164 (24 Dec: a tick and a caret on bare paper): two marks or more say so when, as they are, not one
 *  is by a line, on ink or on anything the tutor drew before, and turned into units every one is on the writing or just past the end
 *  of a line, most of them on what was sent last, and each tick and caret (there must be one) close behind a line of its own. That
 *  little can fool: only with `seen`, and never when the answer draws more than such marks and words.
 *  sent: the person's layers from before the answer, {strokes, erase, h}: the last h is the height the picture had. of: "board"
 *  or "page" (a file's), whose picture shows only the part with ink; else a whole sheet. seen: boxes of what the tutor drew before.
 *  top: where the print ends, when it holds a figure. A mark up there may be about that, so by a figure every mark must be a tick
 *  that lands below it, close behind a line sent last. */
const POINTS = new Set(["check", "cross", "missing", "circle", "box", "underline", "strike"]);   // marks that always stand on or by something
export function ruled(marks, sent, { of, seen, top } = {}) {
  const free = marks.filter(m => !m.anchor && m.pts?.length), tick = m => (m.k === "check" || m.k === "cross") && m.pts.length === 1;
  const ticks = free.filter(tick), points = free.filter(m => POINTS.has(m.k)), h = sent.length ? sent.at(-1).h : 0;
  if ((ticks.length < 6 && !(seen && points.length > 1)) || !(h > 0)) return marks;
  const gone = new Set(sent.flatMap(l => l.erase || [])), own = sent.flatMap(l => l.strokes || []).filter(st => st?.p?.length && !gone.has(st.id));
  const [x0, y0, x1, y1] = of === "board" ? boardCut(round(own, 400)) : of === "page" ? pageCut(round((sent.at(-1).strokes || []).filter(st => st?.p?.length), Math.min(h, 400)), h) : inkBox(own, h), S = picScale(x1 - x0, y1 - y0), given = p => p, unit = ([x, y]) => [x / S - RL + x0, y / S - TOP + y0];
  const rows = sts => sts.filter(st => st.k !== "pic").map(box).filter(b => b[3] - b[1] < 2.5 * LINE), lines = rows(own), last = new Set(sent.at(-1).strokes);
  const said = marks.filter(m => m.k === "text" && !m.anchor && m.pts?.length).map(({ pts: [[x, y]], label }) => [x, y - LINE, x + 8 * (label || "").length, y + LINE]);
  const level = (m, f, boxes, far) => {   // past the end of a line, by less than far
    const [x, y] = f(m.pts[0]); let end = -1 / 0;
    for (const [a, b, c, d] of boxes) if (a <= x + 20 && b - 4 <= y && d + 4 >= y && c > end) end = c;
    return x - end > -16 && x - end < far;
  };
  const on = (m, f, boxes, r) => m.pts.some(p => { const [x, y] = f(p); return boxes.some(([a, b, c, d]) => x > a - r && x < c + r && y > b - r && y < d + r); });
  const share = (...by) => ticks.filter(m => level(m, ...by)).length / ticks.length;
  const many = () => ticks.length >= 6 && share(given, [...lines, ...said], 1 / 0) < .7 && share(unit, lines, 60) >= .8;   // a column of ticks far out in the margin is level with its lines
  // in units, close behind the line of these strokes that it is level with
  const snug = (m, sts, [near, far, up, down]) => { const [x, y] = unit(m.pts[0]), l = sts.filter(b => b[1] < y + 4 && b[3] > y - 4); if (!l.length) return false;
    const [end, a, b] = [2, 1, 3].map(i => (i === 1 ? Math.min : Math.max)(...l.map(q => q[i]))), dx = x - end, dy = y - (a + b) / 2; return dx > near && dx < far && dy > -up && dy < down; };
  const few = () => {
    if (!seen || points.length < 2 || !free.every(m => POINTS.has(m.k) || m.k === "text")) return false;
    const xs = ticks.map(m => m.pts[0][0]), column = ticks.length > 1 && Math.max(...xs) - Math.min(...xs) < 16, fresh = rows(own.filter(st => last.has(st)));
    if (top != null && !points.every(m => unit(m.pts[0])[1] > top && tick(m) && snug(m, fresh, [4, 38, 8, 8]))) return false;
    const by = (m, f, boxes, r, far) => ((tick(m) || m.k === "missing") && level(m, f, boxes, far)) || (!tick(m) && on(m, f, boxes, r));
    const ends = points.filter(m => tick(m) || m.k === "missing");
    if (!ends.length) return false;   // no tick or caret placed by a point, so rings only: made-up right ones landed on the work by chance, about 180 in 1,000 at worst, and no kept answer of the bench has two
    if (ends.length > 1 && ends.every(m => level(m, given, lines, 1 / 0))) return false;   // each level with a line, however far out
    // right ones far under the work land by a line too, by chance: so each must stand where tutors put them (113 of 121 kept ticks by
    // a line are 8 to 32 past its end, 11 of 11 carets 7 to 9 past it and by its foot), and behind a line of its own
    const ys = ends.map(m => unit(m.pts[0])[1]).sort((a, b) => a - b);
    if (!ends.every(m => snug(m, lines, tick(m) ? [7, 31, 8, 8] : [-2, 16, 2, 16])) || ys.some((y, i) => i && y - ys[i - 1] < 20)) return false;
    return !points.some(m => by(m, given, [...own.map(box), ...said], 12, column ? 1 / 0 : 60) || on(m, given, own.map(box), 28) || on(m, given, [...seen, ...own.filter(st => st.k === "pic").map(box)], 24))
      && points.every(m => by(m, unit, lines, 8, 60)) && points.filter(m => by(m, unit, fresh, 8, 60)).length * 2 > points.length;
  };
  if (!many() && !few()) return marks;
  return marks.map(m => m.anchor ? m : { ...m, pts: (m.pts || []).map(unit), ...Object.fromEntries(["w", "h", "r"].filter(k => m[k] > 0).map(k => [k, m[k] / S])) });
}
/** The whole fence: {info, marks, printed, skipped}. On an offer sheet a line that isn't a mark is the problem's text. */
export function parseInk(infoStr, code) {
  const info = inkInfo(infoStr), marks = [], printed = [], skipped = [];
  String(code || "").split("\n").forEach((raw, i) => {
    const r = markLine(raw);
    if (!r) { if (!info.on) printed.push(raw); return; }
    if (r.print != null || r.bad || (r.loose && !info.on)) { if (info.on) skipped.push({ n: i + 1, raw }); else printed.push(raw); }
    else marks.push(r);
  });
  return { info, marks, printed: printed.join("\n").trim(), skipped };
}

// The ```ink fences in a post's text, in order: {info, code}. The same fence rule as markdown.js: ``` or ~~~, closed by the same or longer.
const OPEN = /^ {0,3}(`{3,}|~{3,})\s*ink(?=\s|$)(.*)$/i;
export function fences(text) {
  const out = [], ls = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < ls.length; i++) {
    const m = OPEN.exec(ls[i]); if (!m) continue;
    const f = m[1], body = [];
    for (i++; i < ls.length; i++) { const c = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(ls[i]); if (c && c[1][0] === f[0] && c[1].length >= f.length) break; body.push(ls[i]); }
    out.push({ info: m[2], code: body.join("\n") });
  }
  return out;
}
