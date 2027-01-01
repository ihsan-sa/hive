// Print a page an agent made, by itself (everyday E526). The frame it runs in is sealed and may not open the print window, and stays so.
// Instead the page hands over a still copy of itself as it looks now, ticks and typed words included, and that copy is printed.
// The copy is only text to us: it goes in a frame where nothing can run (no allow-scripts, and CSP allows no script and no network).
// That frame has the app's origin, which is what lets the app call print() on it; with nothing running in it, nobody else can use that.
import { tr } from "../core/dom.js";
import { FILES, savable } from "./pagegive.js";
const PAPER = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">`;
const MAX = 8000000, WAIT = 5000;

// Runs in the page's frame. It answers "still" from the app, and passes on a press of the page's own print button.
function stillIn() {
  const up = m => parent.postMessage(Object.assign({ hive: 1 }, m), "*");
  const flat = (el, w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(el, 0, 0); return c.toDataURL(); };
  function still() {
    dispatchEvent(new Event("beforeprint"));
    const root = document.documentElement, copy = root.cloneNode(true), was = [root, ...root.querySelectorAll("*")], now = [copy, ...copy.querySelectorAll("*")], gone = [];
    was.forEach((a, i) => {
      const b = now[i], t = a.localName;
      if (t === "script" || t === "noscript" || t === "base" || t === "link" || (t === "meta" && a.httpEquiv)) gone.push(b);
      else if (t === "input" && (a.type === "checkbox" || a.type === "radio")) b.toggleAttribute("checked", a.checked);
      else if (t === "input" && a.type !== "file" && a.type !== "password") b.setAttribute("value", a.value);
      else if (t === "textarea") b.textContent = a.value;
      else if (t === "option") b.toggleAttribute("selected", a.selected);
      else if (t === "style" && !a.textContent.trim() && a.sheet) b.textContent = [...a.sheet.cssRules].map(r => r.cssText).join("\n");
      else if (t === "canvas" || (t === "img" && /^blob:/.test(a.src))) try {
        const g = t === "img" ? b : document.createElement("img"), box = a.getBoundingClientRect();
        g.src = t === "img" ? flat(a, a.naturalWidth, a.naturalHeight) : a.toDataURL();
        if (g !== b) { for (const n of ["id", "class", "style"]) if (a.hasAttribute(n)) g.setAttribute(n, a.getAttribute(n)); g.style.width = box.width + "px"; g.style.height = box.height + "px"; b.replaceWith(g); }
      } catch { /* a drawing that can't be read stays empty on paper */ }
    });
    for (const b of gone) b.remove();
    for (const p of ["zoom", "overflow-x", "overflow-y"]) copy.style.removeProperty(p);   // the size the message gave the page (artifact.js HELPER)
    dispatchEvent(new Event("afterprint"));
    return copy.outerHTML;
  }
  addEventListener("message", e => {
    if (e.source !== parent || !e.data || e.data.hive !== 1 || e.data.type !== "still") return;
    let html = ""; try { html = still(); } catch { /* the app says it couldn't */ }
    up({ type: "still", n: e.data.n, html });
  });
  window.print = () => { if (!navigator.userActivation || navigator.userActivation.isActive) up({ type: "print" }); };   // not as it opens: the app still counts the press that opened it
}
/** Goes in front of a page this app frames by hand: it can print, and save a file it made. */
export const STILL = `<script>(${stillIn})();<\/script>${FILES}`;

const KNOWN = new WeakSet();   // frames whose page has STILL in it
let last = 0, busy = false, hears = false;
/** Frame `fr` holds a page with STILL. Its own print button works too: only on a press in that page, and one at a time. */
export function printable(fr) {
  savable(fr); KNOWN.add(fr); if (hears) return; hears = true;
  addEventListener("message", e => {
    const at = document.activeElement; if (e.origin !== "null" || e.data?.hive !== 1 || e.data.type !== "print") return;
    if (KNOWN.has(at) && at.contentWindow === e.source && navigator.userActivation?.isActive) printPage(at);
  });
}
const ask = fr => new Promise(done => {
  const n = ++last, end = v => { clearTimeout(t); removeEventListener("message", on); done(v); };
  const on = e => {
    const d = e.data; if (e.source !== fr.contentWindow || e.origin !== "null" || !d || d.hive !== 1 || d.type !== "still" || d.n !== n) return;
    end(typeof d.html === "string" && d.html.length < MAX ? d.html : "");
  };
  const t = setTimeout(end, WAIT, "");
  addEventListener("message", on); fr.contentWindow.postMessage({ hive: 1, type: "still", n }, "*");
});
const framed = (sandbox, doc) => new Promise(done => {
  const f = document.createElement("iframe"); f.className = "print-f"; f.setAttribute("sandbox", sandbox); f.setAttribute("referrerpolicy", "no-referrer"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
  const t = setTimeout(done, WAIT, f); f.onload = () => { clearTimeout(t); done(f); };
  f.srcdoc = doc; document.body.append(f);
});
// A page that came straight from its address can't be asked: its text is run once more, out of sight and as sealed as before, and that is asked.
async function anew(doc) {
  const f = await framed("allow-scripts", doc); await new Promise(r => setTimeout(r, 300));
  const html = await ask(f); f.remove(); return html;
}
let paper = null;
const clear = () => { paper?.remove(); paper = null; document.documentElement.classList.remove("print-on"); };
for (const t of ["pointerdown", "keydown"]) addEventListener(t, clear, true);   // the copy stays till the next press: some phones start printing after print() has returned
/** Prints the page in frame `fr`, alone. doc(): the page's text with STILL and its seal, for a frame that can't be asked. Gives false when it couldn't. */
export async function printPage(fr, doc) {
  if (busy) return true; busy = true;
  try {
    const html = KNOWN.has(fr) ? await ask(fr) : doc ? await anew(await doc()) : ""; if (!html) return false;
    clear(); paper = await framed("allow-same-origin allow-modals", "<!doctype html>" + PAPER + html + "<style>html{color-scheme:light!important}</style>");
    const d = paper.contentDocument;   // the frame is low (css/tail.css), so this is the height of what is in it, and no blank sheet follows
    paper.title = d.title || tr("Page"); paper.style.setProperty("--print-h", Math.ceil(d.documentElement.scrollHeight) + "px");
    document.documentElement.classList.add("print-on"); const at = document.activeElement;
    paper.contentWindow.focus(); paper.contentWindow.print(); paper.blur(); at?.focus({ preventScroll: true }); return true;   // back to where you were: keys pressed in the copy reach nobody
  } catch { return false; } finally { busy = false; }
}
/** A Print button for the page in frame(), with doc() as in printPage. It says so on itself when it didn't work. */
export function printPress(b, fr, doc) {
  const say = b.querySelector(":scope>span") || b, was = say.textContent;
  return printPage(fr, doc).then(ok => { if (ok) return; say.textContent = tr("Couldn't print"); b.disabled = true; setTimeout(() => { say.textContent = was; b.disabled = false; }, 8000); });
}
