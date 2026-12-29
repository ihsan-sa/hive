// Which chart, plot or mermaid block in a post won't draw, said by the chat page's own readers (core/drawcheck.py runs this; everyday E535).
//   node drawcheck.mjs WEB_DIR CACHE_DIR < TEXT   ->  [{"n": 1, "kind": "plot", "why": "...", "src": "first line"}]
// There is no page here. The drawing helpers are stand-ins, so only a reader's own `throw new Error("...")` counts: a TypeError from a
// stand-in says nothing about the block, and nothing is reported for it. A mermaid block is parsed, not laid out.
import { registerHooks } from "node:module";
import { readFileSync, writeFileSync, renameSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";

const [web, cacheDir] = process.argv.slice(2), text = readFileSync(0, "utf8"), KINDS = new Set(["chart", "plot", "mermaid"]);

// The same fences as js/ui/markdown.js blocks(): any indent, a longer fence holds shorter ones, an unclosed one runs to the end.
const FENCE = /^[ >]*?(`{3,}(?=[^`]*$)|~{3,})(.*)$/, ITEM = /^( *(?:[-*+]|\d{1,9}[.)]) +)(?=`{3}|~{3})/, indent = l => l.length - l.trimStart().length;
function fences(t) {
  const ls = t.replace(/\r\n?/g, "\n").split("\n"), out = [];
  for (let i = 0; i < ls.length; i++) {
    let l = ls[i].replace(ITEM, w => " ".repeat(w.length)), m = FENCE.exec(l); if (!m) continue;
    const q = /^[ >]*>/.test(l), un = s => q ? s.replace(/^ {0,3}(?:> ?)+/, "") : s;
    const pad = indent(un(l)), end = new RegExp("^ *" + m[1][0] + "{" + m[1].length + ",}[ \\t]*$"), code = [];
    for (i++; i < ls.length && !end.test(un(ls[i])); i++) { if (q && !/^ {0,3}>/.test(ls[i])) { i--; break; } const c = un(ls[i]); code.push(c.slice(Math.min(pad, indent(c)))); }
    const kind = (m[2].trim().match(/^[^\s=]+(?=\s|$)/) || [""])[0].toLowerCase();
    if (KINDS.has(kind)) out.push({ kind, code: code.join("\n") });
  }
  return out;
}

const DOM = `const n = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : n(), apply: () => n(), set: () => true });
export const h = n, s = n, lit = x => x, tr = x => x, copyText = n, selecting = () => false;`;
const STAND = { "core/dom.js": DOM, "rich/figure.js": "export const figure = spec => spec; export const svgFigure = figure;", "rich/math.js": "export const sigOf = x => x;", "rich/ask.js": "export const askQuote = () => {}, askButton = () => {};" };
async function plots() {
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  registerHooks({ load(url, ctx, next) { const k = Object.keys(STAND).find(k => url.endsWith("/js/" + k)); return k ? { format: "module", source: STAND[k], shortCircuit: true } : next(url, { ...ctx, format: "module" }); } });
  return import(pathToFileURL(join(web, "js/rich/plot.js")).href);
}

// Mermaid is 5.5 MB: compiled once, then read back from node's own code cache (0.15 s the first time, 0.03 s after).
const WARM = ['flowchart TD\n A["a"] -->|b| B{c}\n subgraph x\n C(d) -.-> D\n end', "sequenceDiagram\n participant A\n A->>B: hi\n Note over A: x", "stateDiagram-v2\n [*] --> A: b", "gantt\n title x\n dateFormat YYYY-MM-DD\n section a\n b :c, 2026-01-01, 3d",
  'pie title x\n "a": 3', "classDiagram\n A <|-- B", "erDiagram\n A ||--o{ B : has", "mindmap\n root\n  a", "timeline\n title x\n 2020 : a"];
function mermaidLib() {
  const file = join(web, "vendor/mermaid/mermaid.min.js"), st = statSync(file);
  const at = join(cacheDir, `mermaid-${process.version}-${st.size}-${Math.trunc(st.mtimeMs)}.bin`);
  let had; try { had = readFileSync(at); } catch { /* first time */ }
  const el = () => ({ getElementsByTagName: () => [], setAttribute() {}, style: {} });
  Object.assign(globalThis, { addEventListener() {}, window: globalThis, self: globalThis, Element: class {}, document: { nodeType: 9, implementation: {}, currentScript: null, createElement: el, createElementNS: el } });
  const s = new vm.Script(readFileSync(file, "latin1"), { filename: "mermaid.min.js", cachedData: had });
  s.runInThisContext();
  // saved after one small drawing of each kind, so the cache holds those readers compiled too
  const save = async () => { if (had && !s.cachedDataRejected) return; for (const d of WARM) try { await globalThis.mermaid.parse(d); } catch { /* only for the cache */ } try { mkdirSync(cacheDir, { recursive: true }); const t = at + "." + process.pid; writeFileSync(t, s.createCachedData()); renameSync(t, at); } catch { /* no cache: only slower */ } };
  return { M: globalThis.mermaid, save };
}

// A reader that trips over the text itself (a chart with a title and no rows) fails on the page too, in words that help nobody.
const said = e => !e ? null : e.constructor === Error || e.name === "UnknownDiagramError" || e.hash ? String(e.message || e) : /\bat (parseChart|parsePlot|spacedRows)\b/.test(e.stack) ? "It couldn't be read: is the data there?" : null, out = [], all = fences(text);
if (all.some(b => b.kind !== "mermaid")) {
  const P = await plots();
  all.forEach((b, i) => { if (b.kind === "mermaid") return; try { (b.kind === "plot" ? P.plotFigure : P.chartFigure)(b.code, {}).draw(); } catch (e) { b.why = said(e); } b.n = i + 1; });
}
let lib = null;
if (all.some(b => b.kind === "mermaid")) {
  lib = mermaidLib();
  for (const [i, b] of all.entries()) if (b.kind === "mermaid") { b.n = i + 1; try { await lib.M.parse(b.code); } catch (e) { b.why = said(e); } if (process.env.DRAWCHECK_ALL && b.why == null) b.ok = 1; }
}
for (const b of all) if (b.why) out.push({ n: b.n, kind: b.kind, why: b.why.slice(0, 400), src: (b.code.split("\n").find(l => l.trim()) || "").trim().slice(0, 80) });
process.stdout.write(JSON.stringify(out), async () => { await lib?.save(); process.exit(0); });
