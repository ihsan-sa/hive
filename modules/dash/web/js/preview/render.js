// One renderer per kind of file, for the preview panel (js/ui/preview.js). render(item, {source, signal}) returns
// { node, source, text }: node is what to show; source says a Preview/Source switch makes sense; text (when known) is what Copy copies.
// Rules, as everywhere in the chat: a file's contents only ever become text nodes, or go to the browser through an element
// pointed at /files/ (served sandboxed by dash.py). HTML runs only in a sandboxed frame. Nothing is fetched from elsewhere.
import { h, tr, lit } from "../core/dom.js";
import { said, S, can, post, jget, signInLapsed, answered200 } from "../core/store.js";
import { kindOf, fileHref, viewHref, isPage, isDesign, openPreview } from "../ui/preview.js";
import { fileKind, kindIcon } from "../ui/filekind.js";
import { parse } from "../core/router.js";
import { markdown } from "../ui/markdown.js";
import { fenceBlock } from "../rich/blocks.js";
import { parseCsv, numOf } from "../rich/table.js";
import { codeBlock } from "../rich/code.js";
import { jsonTree } from "./json.js";
import { KB_API, mayEdit } from "../ui/kbapi.js";
import { icon } from "../ui/icons.js";
import { backBeside, fullOver } from "../ui/kit.js";
import { isSet } from "../ui/gerbersets.js";

const TEXT_MAX = 8 * 1048576, SHOW_MAX = 1500000;
const LANG = { py: "python", pyi: "python", sh: "bash", bash: "bash", zsh: "bash", c: "c", h: "c", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp",
  rs: "rust", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", json: "json", jsonl: "json", ndjson: "json",
  yaml: "yaml", yml: "yaml", toml: "toml", tcl: "tcl", sdc: "tcl", xdc: "tcl", v: "verilog", sv: "verilog", vh: "verilog", svh: "verilog", mk: "makefile", makefile: "makefile",
  sp: "spice", cir: "spice", spice: "spice", ckt: "spice", diff: "diff", patch: "diff", html: "html", htm: "html", svg: "xml", xml: "xml", md: "markdown", markdown: "markdown", tex: "latex", ltx: "latex" };
const extOf = name => (/\./.test(name) ? name.split(".").pop() : name).toLowerCase();
const langOf = name => LANG[extOf(name)] || "";

async function fetchOk(it, signal) {
  const r = await fetch(fileHref(it), { cache: "no-store", signal });
  if (!r.ok) throw new Error(r.status === 404 ? "it isn't on this machine any more (404)" : said(r.status));
  const n = +r.headers.get("Content-Length");
  if (n > TEXT_MAX) { r.body && r.body.cancel(); throw new Error(`it's ${Math.round(n / 1048576)} MB, too big to show here; download it instead`); }
  return r;
}
// A PDF as its pages, drawn by the server (dash.py ?pdf=info, ?pdf=N), so a box drawn on one (markup.js) knows its page, stays on
// it while the panel scrolls and can be cropped into a picture (the person, 12011833fefc). The browser's own viewer is a link away;
// if the pages can't be drawn the panel falls back to it.
function pdfPages(it, signal) {
  const src = viewHref(it), q = src.includes("?") ? "&" : "?";
  const native = () => h("iframe", { class: "pv-frame", "data-pdf": "", src, title: it.name });
  const wrap = h("div", { class: "pg-sheets pdf-sheets" });
  const root = h("div", { class: "pv-pg pv-pdf", "data-paging": "" },
    h("p", { class: "pv-cut meta pdf-native" }, h("a", { href: src, target: "_blank", rel: "noopener" }, "Open in the browser's PDF viewer")), wrap);
  // Tried three times before the fallback: a PDF being written again (an agent updating it) can't be read for a moment (12011955).
  const info = (n = 0) => fetch(src + q + "pdf=info", { cache: "no-store", signal }).then(r => r.ok ? answered200(r) : Promise.reject(new Error(said(r.status))))
    .catch(e => e && e.name === "AbortError" || n >= 2 ? Promise.reject(e) : new Promise(ok => setTimeout(ok, 1500 * (n + 1))).then(() => info(n + 1)));
  info().then(d => {
    const ps = (d && d.pages || []).filter(p => p[0] > 0 && p[1] > 0), v = d && typeof d.v === "string" ? "&v=" + encodeURIComponent(d.v) : "";
    if (!ps.length) throw new Error("no pages");
    // v, the file's version, in each page's URL: the browser keeps a page 10 minutes, and must not show page 2 of an older copy (12011956c6d9)
    wrap.replaceChildren(...ps.map(([w, hh], i) => h("div", { class: "pg-sheet pdf-pg", "data-p": String(i + 1), style: `aspect-ratio:${w}/${hh}` },
      h("img", { src: src + q + "pdf=" + (i + 1) + v, alt: "Page " + (i + 1), loading: i < 2 ? "eager" : "lazy", decoding: "async", draggable: "false" }))));
    delete root.dataset.paging;
    root.dispatchEvent(new CustomEvent("pg-laid", { bubbles: true }));
  }).catch(e => { if (e && e.name === "AbortError") return; const p = root.parentElement; if (p) { root.replaceWith(native()); p.dispatchEvent(new CustomEvent("pg-laid", { bubbles: true })); } else root.replaceChildren(native()); });
  return root;
}
async function textOf(it, signal) {
  if (it.kb) {   // a project's file: the Knowledge API's redacted text, cut at 512 kB by the server. A merged one that is in no copy here comes from its branch, by the same rules
    const r = await fetch(it.ref && /\.(md|cir)$/i.test(it.name) ? fileHref(it) + "&text=1" : KB_API + "open?path=" + encodeURIComponent(it.kb), { cache: "no-store", signal });
    if (!r.ok) throw Object.assign(new Error(r.status === 404 ? "it isn't there any more, or isn't shown" : r.status === 403 ? "this sign-in can't read project files" : said(r.status)), { status: r.status });
    const d = await answered200(r);
    if (d.type !== "md" && d.type !== "text") return { bin: true, t: "", all: "" };
    return { t: d.text || "", cut: !!d.truncated, all: d.truncated ? null : d.text || "", ver: d.version, editable: !!d.editable && !d.truncated && mayEdit(S.app) };
  }
  const t = await (await fetchOk(it, signal)).text();
  return t.length > SHOW_MAX ? { t: t.slice(0, SHOW_MAX), cut: true, all: t } : { t, cut: false, all: t };
}
const cutNote = () => h("p", { class: "pv-cut meta" }, "Cut here: the file is longer. Download it for the rest.");
/** What a simulation left beside its input, over the input itself: the part about this one, and the file it is in. */
async function deckResult(it, signal) {
  const say = t => h("p", { class: "pv-cut meta" }, t); let r;
  try { r = await jget("/api/cad/designs?deck=" + encodeURIComponent(it.kb), { signal }); } catch (e) { if (e.name === "AbortError") throw e; return say("Its result can't be read now."); }
  if (!r.text) return say("No result is kept beside this input. A report in this project may tell it.");
  const b = h("button", { type: "button", class: "btn sm" }, kindIcon(r.file), r.file); b.addEventListener("click", () => openPreview([{ kb: r.path, name: r.file }], 0));
  return h("section", { class: "pv-res" }, h("div", null, h("h3", null, "Result"), b), r.older ? say("The input was changed after this result was saved.") : null, h("pre", { class: "rc-fig-src" }, r.text));
}
const wrap = (...kids) => h("div", { class: "pv-doc" }, ...kids);
const asCode = (lang, name, tx) => wrap(codeBlock(lang, name, tx.t), tx.cut ? cutNote() : null);

// ---- media ----
function image(it, src) {
  const img = h("img", { src, alt: it.name, draggable: "false" });
  const st = h("div", { class: "pv-img", "data-fit": "" }, img);
  let z = 1;
  const pct = h("span", { class: "meta pv-zp" }, "");
  const set = v => {
    if (v === "fit") { st.setAttribute("data-fit", ""); img.style.width = ""; requestAnimationFrame(() => (pct.textContent = Math.round(cur() * 100) + "%")); return; }
    z = Math.max(0.1, Math.min(8, v)); st.removeAttribute("data-fit");
    img.style.width = Math.round(img.naturalWidth * z) + "px"; pct.textContent = Math.round(z * 100) + "%";
  };
  const cur = () => (st.hasAttribute("data-fit") ? img.getBoundingClientRect().width / (img.naturalWidth || 1) : z);
  img.addEventListener("click", () => set(st.hasAttribute("data-fit") ? 1 : "fit"));
  st.addEventListener("wheel", e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); set(cur() * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
  const zb = (label, f) => h("button", { type: "button", class: "pv-zb", "aria-label": label, title: label, onclick: f }, label === "Zoom in" ? "+" : label === "Zoom out" ? "−" : label);
  const tools = h("div", { class: "pv-zoom" }, zb("Zoom out", () => set(cur() / 1.25)), pct, zb("Zoom in", () => set(cur() * 1.25)), zb("Fit", () => set("fit")), zb("1:1", () => set(1)));
  img.addEventListener("load", () => { pct.title = `${img.naturalWidth} × ${img.naturalHeight} px`; if (st.hasAttribute("data-fit")) set("fit"); }, { once: true });
  return h("div", { class: "pv-media" }, tools, st);
}

// ---- html: the page runs in a sandboxed frame with an opaque origin (no cookie, no API), from the server's ?view=1 ----
// A door (config.json "doors", listed in /api/app): one project page may reach its own local service, e.g. the Python course and
// its sandbox. The page still can't touch this dashboard. It sends { hive: 1, type: "door", id, path, body } and this page makes
// the one call POST /api/door, which the server allows only for that door's fixed routes. Only that frame's own window is believed.
const DOOR_MAX = 250000;
function doorOf(it) { const d = it.kb && S.app.doors; return (d && Object.prototype.hasOwnProperty.call(d, it.kb) && d[it.kb]) || null; }
// The frame's address carries a random key (#door=...) that only the page loaded there can read; a call without it is ignored,
// so a document the frame later navigates to gets no door. The listener ends with the preview (signal).
// onSize (a Python box inline in a chat, ui/pybox.js): the page may also say { hive: 1, type: "size", key, h }; only a finite number is read,
// clamped, and it sets the frame's height and nothing else (warden 111413221f61).
export function relay(fr, door, key, signal, onSize) {
  let t = 0, n = 0;
  const on = async e => {
    const d = e.data;
    if (e.source !== fr.contentWindow || e.origin !== "null" || !d || typeof d !== "object" || d.hive !== 1) return;
    if (d.type === "size") { if (onSize && d.key === key && typeof d.h === "number" && Number.isFinite(d.h)) onSize(Math.round(Math.min(640, Math.max(32, d.h)))); return; }
    if (d.type !== "door") return;
    if (typeof d.id !== "number" || typeof d.path !== "string" || d.path.length > 60 || d.key !== key) return;
    const now = performance.now(); if (now - t > 1000) { t = now; n = 0; } if (++n > 8) return;
    const back = m => { try { e.source.postMessage(Object.assign({ hive: 1, type: "door", id: d.id }, m), "*"); } catch { /* the frame went away */ } };
    const body = d.body && typeof d.body === "object" && !Array.isArray(d.body) ? d.body : null;
    try {
      if (body && JSON.stringify(body).length > DOOR_MAX) throw Error("too much to send");
      back({ ok: true, res: await post("/api/door", { door, path: d.path, body }) });
    } catch (err) { back({ ok: false, error: String((err && err.message) || "failed").slice(0, 200) }); }
  };
  addEventListener("message", on, signal ? { signal } : undefined);
}
// A Python box pinned from the chat (ui/pybox.js) is the course page with its box id and the dash's theme in the fragment, as inline.
const DARK = matchMedia("(prefers-color-scheme: dark)");
const theme = () => { const t = document.documentElement.dataset.theme; return t === "light" || t === "dark" ? t : DARK.matches ? "dark" : "light"; };
function page(it, signal) {
  const door = doorOf(it), key = door ? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("") : "";
  const box = door && /^[0-9a-f]{16}$/.test(it.box || "") ? it.box : "";
  const src = () => viewHref(it) + (door ? "#door=" + key : "") + (box ? "&box=" + box + "&theme=" + theme() : "");
  // a pinned box gets the frame name pybox-pin (not in the address) so it fills the panel instead of sizing to its content
  const make = lazy => h("iframe", { class: "pv-frame", name: box ? "pybox-pin" : null, src: door ? src() : null, title: it.label || it.name, sandbox: "allow-scripts allow-forms allow-modals allow-pointer-lock", referrerpolicy: "no-referrer", loading: lazy ? "lazy" : null });
  let fr = make(true);
  // a page that saves what you tick and type gets it back here as in its message (rich/keepfile.js), and the note says so
  const kept = h("span", { hidden: true }), load = async f => {
    if (door) return;
    const how = await (await import("../rich/keepfile.js")).fillFile(f, it, src()); if (f !== fr) return;
    kept.hidden = !how; kept.textContent = how ? " " + tr(how === "kept" ? "What you tick and type is kept on this device." : "What you tick and type is gone when you close it.") : "";
  };
  load(fr);
  if (door) relay({ get contentWindow() { return fr.contentWindow; } }, door, key, signal);   // whichever frame is shown now
  if (box && signal) { const paint = () => { fr.src = src(); }; addEventListener("themechange", paint, { signal }); DARK.addEventListener("change", paint, { signal }); }   // only the fragment changes: the box keeps its state
  // Reload puts in a new frame: pointing the old one at about:blank and back left it blank when pressed while the page was still
  // loading (the person, 112514142c42: "reload button doesnt always work"); a new frame has nothing in flight to race.
  // The panel's header shows it as an icon by "changed … ago" (ui/preview.js; the person, 11251423d6d2).
  const reload = () => { const n = make(false); fr.replaceWith(n); fr = n; load(n); };
  return Object.assign(h("div", { class: "pv-page" },
    h("div", { class: "pv-note meta" }, h("span", null, door ? "Interactive page, sandboxed: it can't reach this dashboard, only its own practice service." : "Interactive page, sandboxed: it can't reach this dashboard or the network.", kept)),
    fr), { _reload: reload, _print: door ? null : async b => (await import("../rich/keepfile.js")).printFrame(b, fr) });
}

// ---- notebooks ----
const joinSrc = s => (Array.isArray(s) ? s.join("") : s || "");
async function notebook(tx, name) {
  const nb = JSON.parse(tx.t);
  const lang = ((nb.metadata && (nb.metadata.kernelspec?.language || nb.metadata.language_info?.name)) || "python").toLowerCase();
  const purify = await import("./clean.js");
  const out = [];
  for (const c of (nb.cells || nb.worksheets?.[0]?.cells || []).slice(0, 2000)) {
    const src = joinSrc(c.source ?? c.input);
    if (c.cell_type === "markdown") { out.push(h("div", { class: "pv-nbc", "data-t": "md" }, markdown(src))); continue; }
    if (c.cell_type !== "code") { out.push(h("div", { class: "pv-nbc", "data-t": "raw" }, codeBlock("", null, src))); continue; }
    const n = c.execution_count ?? c.prompt_number;
    out.push(h("div", { class: "pv-nbc", "data-t": "code" }, h("span", { class: "pv-nbn meta" }, `In [${n ?? " "}]`), codeBlock(lang, null, src)));
    for (const o of c.outputs || []) {
      const d = o.data || {}, box = h("div", { class: "pv-nbo" });
      if (o.output_type === "stream") box.append(h("pre", { class: "pv-pre", "data-stream": o.name || null }, joinSrc(o.text)));
      else if (o.output_type === "error") box.append(codeBlock("ansi", null, (o.traceback || [o.ename + ": " + o.evalue]).join("\n")));
      else {
        const png = d["image/png"], jpg = d["image/jpeg"], svg = d["image/svg+xml"], html = d["text/html"], tex = d["text/latex"], txt = d["text/plain"];
        if (png || jpg) box.append(h("img", { src: `data:image/${png ? "png" : "jpeg"};base64,${joinSrc(png || jpg).replace(/\s+/g, "")}`, alt: "output" }));
        else if (svg) box.append(h("img", { src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(joinSrc(svg)), alt: "output" }));
        else if (html) box.append(await purify.cleanHtml(joinSrc(html)));
        else if (tex) box.append(markdown(joinSrc(tex)));
        else if (txt) box.append(h("pre", { class: "pv-pre" }, joinSrc(txt)));
        else if (d["application/json"]) box.append(jsonTree(d["application/json"]));
        else continue;
      }
      out.push(box);
    }
  }
  if (!out.length) out.push(h("p", { class: "meta" }, "This notebook has no cells."));
  return wrap(h("div", { class: "pv-nb" }, out));
}

// ---- the dispatcher ----
// Can't preview (R7): an empty state that says what the file is, with Download and Ask the agent (which puts a request in this
// conversation's box; nothing is sent until the person sends it).
const askFor = it => {
  const r = parse();
  if (r.id !== "comms" || !r.arg) return null;
  return h("button", { type: "button", class: "btn", "data-size": "s", "data-kind": "quiet", onclick: () => import("../ui/composer.js").then(m => {
    const d = m.draft(r.arg);
    if (!d.text.trim()) d.text = `Could you send ${it.name} in a form I can open here, like a PDF, a picture or text?`;
    import("../ui/preview.js").then(p => p.closePreview()); m.focusComposer();
  }) }, "Ask the agent");
};
const noPreview = (it, why) => ({ node: h("div", { class: "pv-err empty", "data-kind": "empty" },
  h("div", { class: "empty-t" }, fileKind(it.name).word, " · ", lit(it.name)), h("p", null, why),
  h("p", { class: "pv-err-a" },
    it.kb ? h("a", { class: "btn", "data-size": "s", href: "#knowledge/" + encodeURIComponent(it.kb) }, "Open in Memory")
      : h("a", { class: "btn", "data-size": "s", "data-kind": "primary", href: fileHref(it), download: it.name }, "Download"),
    it.kb ? null : askFor(it))) });
// A CSV or TSV as the design's grid rows (.tbl > .tr, header row .tr.th, number columns right-aligned .r). Cells go in as text.
// The first ROWS rows show; the count under it says how many there are.
const ROWS = 500;
function grid(t, ext, name) {
  const rows = parseCsv(t, ext === "tsv" ? "\t" : ",");
  if (!rows.length) return h("p", { class: "meta" }, "This table has no rows.");
  const head = rows[0], body = rows.slice(1, ROWS + 1);
  const num = head.map((_, c) => body.some(r => r[c]) && body.every(r => !r[c] || !isNaN(numOf(r[c]))));
  // A column gets room by its longest cell, and a short one keeps to its words.
  const long = c => Math.min(48, Math.max(6, ...[head, ...body].map(r => (r[c] || "").length)));
  const cols = head.map((_, c) => num[c] ? `${long(c) + 1}ch` : `minmax(${Math.min(18, long(c)) + 1}ch,${long(c)}fr)`).join(" ");
  const cell = (v, c, role) => h("span", { role, class: num[c] ? "r num" : null }, v ?? "");
  const w = h("div", { class: "tblw tblw-f", style: "margin:0" },
    h("div", { class: "tbl", role: "table", "aria-label": name, style: `--cols:${cols}` },
      h("div", { class: "tr th", role: "row" }, head.map((v, c) => cell(v, c, "columnheader"))),
      body.map(r => h("div", { class: "tr", role: "row" }, head.map((_, c) => cell(r[c], c, "cell"))))),
    rows.length - 1 > ROWS ? h("p", { class: "meta pv-dim" }, `The first ${ROWS} rows; open it as text or download it for the rest.`) : null);
  // More columns to the right: the edge fades until the last one is in view.
  const more = () => w.toggleAttribute("data-more", w.scrollWidth - w.clientWidth - w.scrollLeft > 4);
  w.addEventListener("scroll", more, { passive: true }); new ResizeObserver(more).observe(w);
  return w;
}
// "N rows · M columns" under a CSV or TSV: counted from the text (a quoted field with the separator in it counts once).
function tableSize(t, ext, cut) {
  const lines = t.split(/\r?\n/).filter(l => l.trim()), sep = ext === "tsv" ? "\t" : ",";
  if (!lines.length) return null;
  const cols = (lines[0].match(new RegExp(`${sep}(?=(?:[^"]*"[^"]*")*[^"]*$)`, "g")) || []).length + 1;
  const rows = lines.length - 1;
  return h("p", { class: "meta pv-dim" }, `${cut ? "At least " : ""}${rows} row${rows === 1 ? "" : "s"} · ${cols} column${cols === 1 ? "" : "s"}`);
}

// A table of numbers can be drawn as traces: its first column and one more hold numbers (not the row of names above them, nor a comment's).
function plots(t, ext) {
  const rows = parseCsv(t.slice(0, 20000), ext === "tsv" ? "\t" : ",").filter(r => !/^\s*[#;%]/.test(r[0])).slice(1, 24), num = c => c != null && c.trim() !== "" && isFinite(c), most = i => rows.filter(r => num(r[i])).length > rows.length * .7;
  return rows.length > 2 && most(0) && rows[0].some((_, i) => i && most(i));
}
function plotIt(it) {
  const b = h("button", { type: "button", class: "btn pv-plot", "data-size": "s", title: "Draw the columns as traces, with cursors and comments" }, icon("wave"), "Plot");
  b.addEventListener("click", () => import("../ui/preview.js").then(m => { it.design = "sim"; m.asText(it, false); }));
  return b;
}

export async function render(it, { source, mode, signal } = {}) {
  if (isPage(it)) return { node: (await import("./project.js")).projectView(it, { signal }) };   // a project's designs, or the projects
  let k = kindOf(it.name);
  if (isDesign(it) && !source) {   // the design viewer (design.js) with what suits the file: KiCad's own drawing, a model, a chip's layers, traces
    if (k === "kicad") return { node: (await import("./cad.js")).cadView(it, { signal }), source: true };
    if (k === "model3d") return { node: (await import("./model3d.js")).modelView(it, { signal }) };
    if (k === "chip") return { node: (await import("./chip.js")).chipView(it, { signal }) };
    if (k === "gerber" || isSet(it)) return { node: (await import("./gerberset.js")).gerberSetView(it, { signal }), source: k === "gerber" };
    return { node: (await import("./traces.js")).tracesView(it, { signal }), source: true };
  }
  const ofGuide = it.kb || it.id + "/" + it.name;
  if (k === "guide" && !source && (can("files") || S.offline && await (await import("./guidecopy.js")).guideKeptHere(ofGuide))) {   // a build step by step in 3D; its parts are a project's GLB, read the way the 3D tab reads one
    const { mesh, glbUrl } = await import("./model3d.js");
    const bytes = async src => { const r = await fetch(src, { signal }); if (!r.ok) throw Object.assign(new Error(said(r.status)), { status: r.status }); return r.arrayBuffer(); };
    // each file is kept as it is read, so the guide opens again with no connection
    const copy = (await import("./guidecopy.js")).guideCopy(ofGuide, { may: () => !S.app.guest && can("files"), lapsed: signInLapsed, signal }), words = (name, f) => copy.file(name, async () => new TextEncoder().encode((await textOf(f, signal)).t).buffer).then(b => new TextDecoder().decode(b));
    const model = path => copy.file(path, async () => bytes(glbUrl(await mesh({ path }, signal)))), picture = path => copy.file(path, () => bytes("/api/kb/raw?path=" + encodeURIComponent(path)));
    const sync = S.app?.guest ? null : { get: key => jget("/api/guide?key=" + encodeURIComponent(key), { signal }), put: (key, kept, o) => post("/api/guide", { key, kept }, o) };   // the ticks go with the person's sign-in
    return { node: (await import("./guide.js")).guideView(it, { signal, sync, read: () => words("words", it), open: kb => words(kb, { kb }), model, picture, kept: () => copy.at }), source: true };
  }
  if ((k === "model3d" || k === "chip") && !source) return noPreview(it, S.offline ? "Drawings need a connection to your Hive." : fullOver() ? ["Full mode has ended. Sign in again to see the drawing.", " ", backBeside()] : can("files") ? "This drawing doesn't show here." : "Your sign-in can't show drawings.");
  if (k === "kicad" || k === "model3d" || k === "plot" || k === "gerber") k = "code"; else if (k === "guide") k = "json";
  if (it.kb) {   // the Knowledge API gives images and PDFs as bytes and everything else as text, so the rest shows as text
    if (["video", "audio", "xlsx", "docx", "pptx"].includes(k)) return noPreview(it, "This kind of project file doesn't show here yet. Attach it to a message to preview it.");
    // A project page (html) runs in the panel, and a drawing (svg) shows as a picture, both through the server, redacted (R111).
  }
  if (k === "image") return { node: image(it, fileHref(it)) };
  if (k === "video") return { node: h("div", { class: "pv-av" }, h("video", { src: viewHref(it), controls: true, playsinline: true, preload: "metadata", title: it.name })) };
  if (k === "audio") return { node: h("div", { class: "pv-av", "data-a": "" }, h("audio", { src: viewHref(it), controls: true, preload: "metadata", title: it.name })) };
  if (k === "pdf") return { node: pdfPages(it, signal) };
  if (k === "xlsx" || k === "docx" || k === "pptx") {
    const office = await import("./office.js");
    const buf = await (await fetchOk(it, signal)).arrayBuffer();
    return { node: wrap(await office[k](buf, it.name)) };
  }
  if (k === "svg" && !source) return { node: image(it, viewHref(it)), source: true };
  if (k === "html" && !source) return { node: page(it, signal), source: !it.box };

  const tx = await textOf(it, signal);
  if (tx.bin || (k === "other" && /[\0-\x08\x0e-\x1a]/.test(tx.t.slice(0, 4096)))) return noPreview(it, "There's no preview for this kind of file.");
  const text = tx.all != null && tx.all.length <= 4 * 1048576 ? tx.all : null;
  const rich = (node) => ({ node, source: true, text });
  if (source && k === "md") return { node: asCode(langOf(it.name), it.name, tx), source: true, text, md: true, editable: tx.editable, version: tx.ver };   // keeps the note's Page/Text/Edit tabs
  if (source || k === "svg" || k === "html") return { node: asCode(langOf(it.name), it.name, tx), source: k !== "code" && k !== "text" && k !== "other" && k !== "diff", text };
  switch (k) {
    case "md": {   // three ways to see a note (ui/preview.js header): as pages (the default), as flowing text, and to edit when it may be
      const r = { source: true, text, md: true, editable: tx.editable, version: tx.ver };
      if (mode === "edit" && tx.editable) return { ...r, node: (await import("./edit.js")).editor(it, tx.t, tx.ver) };
      const base = it.kb && !it.ref ? it.kb.replace(/\/?[^/]*$/, "") : null;   // a note in a project: its links to files there are attachments (ui/markdown.js attach). Not a merged one's: the folder here may not have them
      if (mode === "text") return { ...r, node: wrap(h("div", { class: "pv-md" }, markdown(tx.t, null, null, { dated: true, base })), tx.cut ? cutNote() : null) };
      return { ...r, node: (await import("./paged.js")).paged(tx.t, { cut: tx.cut, base }) };
    }
    case "table": return rich(wrap((it.kb || it.id) && !it.box && plots(tx.t, extOf(it.name)) ? h("div", { class: "pv-tbar" }, plotIt(it)) : null, grid(tx.t, extOf(it.name), it.name), tableSize(tx.t, extOf(it.name), tx.cut), tx.cut ? cutNote() : null));
    case "mermaid": return rich(wrap(fenceBlock("mermaid", tx.t)));
    case "latex": {   // \includegraphics finds pictures sent in the same message
      const sibling = n => (!it.kb && it.id && /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(n) ? fileHref({ id: it.id, name: n }) : null);
      return rich(wrap((await import("./latex.js")).latex(tx.t, { sibling }), tx.cut ? cutNote() : null));
    }
    case "spice": return rich(wrap((it.kb || "").startsWith("projects/") && it.kb.toLowerCase().endsWith(".cir") && !it.ref ? await deckResult(it, signal) : null, fenceBlock("spice title=" + it.name.replace(/\s/g, "_"), tx.t)));
    case "json": {
      if (tx.cut) return { node: asCode("json", it.name, tx), text };
      let v; try { v = JSON.parse(tx.t); } catch (e) { return { node: wrap(h("p", { class: "pv-cut meta" }, "Not valid JSON (" + e.message + "), so here it is as text."), codeBlock("json", it.name, tx.t)), text }; }
      return rich(wrap(jsonTree(v)));
    }
    case "notebook": {
      if (tx.cut) return { node: asCode("json", it.name, tx), text };
      return rich(await notebook(tx, it.name));
    }
    case "diff": return { node: asCode("diff", it.name, tx), text };
    default: return { node: asCode(langOf(it.name), it.name, tx), text };
  }
}
