// A formula in a one-line preview, said in ordinary characters: "$E = \frac{1}{2}CV^2$" reads "E = 1/2CV²", or "a formula" when it is more than
// that can say. Which dollars are maths is mathscan.js's rule, so money, shell names, code and links stay as they were typed. Pure text, no DOM
// (test/test_oneline_maths.mjs). The new page has the same in modules/front/oneline.py: a sign added to one belongs in both.
import { tr } from "../core/dom.js";   // "a formula" in the reader's language
import { mathScan, displayMath, opensDisplay } from "./mathscan.js";

const zip = (a, b) => { const v = [...b]; return a.split(" ").map((k, i) => [k, v[i]]); };
const SIGNS = new Map([
  ...zip("alpha beta gamma delta epsilon varepsilon zeta eta theta kappa lambda mu nu xi pi rho sigma tau phi varphi chi psi omega", "αβγδεεζηθκλμνξπρστφφχψω"),
  ...zip("Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega", "ΓΔΘΛΞΠΣΦΨΩ"),
  ...zip("times cdot div pm approx sim le leq ge geq ne neq ll gg infty to rightarrow propto partial nabla sum prod int degree circ angle parallel ldots dots cdots", "×·÷±≈~≤≤≥≥≠≠≪≫∞→→∝∂∇ΣΠ∫°°∠∥………"),
  ["quad", " "], ["qquad", " "], ["left", ""], ["right", ""], ..."%$&#_".split("").map(c => [c, c]),
  ..."log ln sin cos tan exp min max lim".split(" ").map(w => [w, w])]);
const UP = new Map(zip("0 1 2 3 4 5 6 7 8 9 + - n", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ"));
const BOX = /\\(?:text|mathrm|mathbf|mathit|mathsf|operatorname|textbf|textit|boxed|hat|bar|vec|overline)\s*\{([^{}]*)\}/g;
const ONE = /^(?:[\d.]+|(?:\\[A-Za-z]+|\p{L})(?:_[\p{L}\p{N}_]+)?)$/u, WORD = /^[\p{L}\p{N}_]+$/u;
/** One side of a fraction, or what a root covers: in brackets unless it is one number or one name. */
const part = (s, top) => { s = s.trim(); return ONE.test(s) || (top && WORD.test(s)) ? s : `(${s})`; };

/** A formula in plain characters, or "a formula". */
export function said(tex) {
  let s = tex.replace(/\\[,;: ]|\\!|~/g, " ")
    .replace(/_\s*\{\s*\\(?:text|mathrm)\s*\{([\p{L}\p{N}_, .+-]*)\}\s*\}|_\s*\{([\p{L}\p{N}_, .+-]*)\}/gu, (m, a, b) => "_" + (a || b || "").trim())
    .replace(/(\\[dt]?frac)\s*(\d)\s*(\d)/g, "$1{$2}{$3}");
  for (let i = 0; i < 6; i++) {
    const t = s.replace(BOX, "$1").replace(/\\sqrt\s*\{([^{}]*)\}/g, (m, a) => "√" + part(a)).replace(/\^\s*(?:\{\s*)?\\circ(?:\s*\})?/g, "°")
      .replace(/\^\s*(?:\{([\d+-]+|n)\}|([\dn]))/g, (m, a, b) => [...(a || b)].map(c => UP.get(c) || c).join(""))
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (m, a, b) => part(a, true) + "/" + part(b));
    if (t === s) break;
    s = t;
  }
  s = s.replace(/\\([A-Za-z]+|[%$&#_])/g, (m, k) => (SIGNS.has(k) ? SIGNS.get(k) : m)).replace(/\^\{([^{}]*)\}/g, "^$1").replace(/\s+/g, " ").trim();
  return /[\\{}&]/.test(s) || s.length > 80 ? tr("a formula") : s;
}

const inline = s => { let out = "", at = 0; for (const m of mathScan(s)) { out += s.slice(at, m.from) + said(m.tex); at = m.to; } return out + s.slice(at); };
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** The text with each formula said in plain characters. A fenced block is left as it is. */
export function sayMaths(s) {
  if (!/\$[^$]*\$|\$\$|\\\(|\\\[/.test(s)) return s;
  const ls = s.split("\n"), out = []; let para = [], shut = "";
  const flush = () => { if (para.length) { out.push(inline(para.join("\n"))); para = []; } };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i], f = FENCE.exec(l);
    if (shut) { out.push(l); if (f && f[1].startsWith(shut) && !l.trim().slice(f[1].length)) shut = ""; continue; }
    if (f) { flush(); shut = f[1]; out.push(l); continue; }
    if (opensDisplay(l)) { const d = displayMath(ls, i); if (d) { flush(); out.push(said(d.tex)); i = d.end - 1; continue; } }
    if (l.trim()) para.push(l); else { flush(); out.push(l); }
  }
  flush(); return out.join("\n");
}
