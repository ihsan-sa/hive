// What a page an agent made can hand you on a press: a copied text and a saved file (everyday E562). Its frame is sealed: Chrome refuses it
// the clipboard, and no browser lets it save. So Copy did nothing in Chrome, and a page's "Export backup" did nothing anywhere.

// Copy: the browser's own way first. Where that is refused, the old way, which every browser allows on a press and only then.
function copyIn() {
  const clip = navigator.clipboard, own = clip && clip.writeText && clip.writeText.bind(clip);
  const byHand = text => {
    const at = document.activeElement, sel = getSelection(), was = sel.rangeCount ? sel.getRangeAt(0) : null, t = document.createElement("textarea");
    const from = at && "selectionStart" in at ? [at.selectionStart, at.selectionEnd] : null;
    t.value = text; t.readOnly = true; t.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px";
    ((at && at.closest("dialog")) || document.body).append(t); t.focus({ preventScroll: true }); t.select();
    let did = false; try { did = document.execCommand("copy"); } catch { /* it says no below */ }
    t.remove(); if (at && at !== document.body) at.focus({ preventScroll: true });
    if (from && from[0] !== null) try { at.setSelectionRange(from[0], from[1]); } catch { /* a field without a selection */ } else if (was) { sel.removeAllRanges(); sel.addRange(was); }
    return did;
  };
  const write = async text => {
    text = String(text);
    try { if (own) return await own(text); } catch { /* refused: by hand */ }
    if (!byHand(text)) throw new DOMException('Copying needs a press', "NotAllowedError");
  };
  try { if (clip) Object.defineProperty(clip, "writeText", { value: write, configurable: true, writable: true }); else Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true }); } catch { /* the browser's own stays */ }
}
/** In front of every page an agent made, wherever it runs. */
export const CAN_COPY = `<script>(${copyIn})();<\/script>`;

// A frame put in by hand has no address of its own, so a "#part" link would leave the page for the app's address: it scrolls there instead.
// Save: a link with `download` to something the page made (blob: or data:) is handed to the app, which saves it. Any other link stays as it was.
function filesIn() {
  const made = new Map(), mk = URL.createObjectURL, drop = URL.revokeObjectURL, A = HTMLAnchorElement.prototype, click = A.click;
  URL.createObjectURL = b => { const u = mk.call(URL, b); if (b instanceof Blob) made.set(u, b); return u; };
  URL.revokeObjectURL = u => { made.delete(u); drop.call(URL, u); };
  const inLink = u => {
    const i = u.indexOf(","), head = u.slice(5, i), type = head.replace(/;base64$/i, ""); if (i < 0) return null;
    if (type === head) { let text = u.slice(i + 1); try { text = decodeURIComponent(text); } catch { /* a bare % in it: as written */ } return new Blob([text], { type }); }
    return new Blob([Uint8Array.from(atob(decodeURIComponent(u.slice(i + 1))), c => c.charCodeAt(0))], { type });
  };
  const give = a => {
    if (navigator.userActivation && !navigator.userActivation.isActive) return false;   // as it opens: the app still counts the press that opened it, this frame doesn't
    let blob = null; try { blob = made.get(a.href) || (/^data:/i.test(a.href) ? inLink(a.href) : null); } catch { /* not a file */ }
    if (blob) parent.postMessage({ hive: 1, type: "file", name: a.download, blob }, { targetOrigin: "*", includeUserActivation: true }); return !!blob;
  };
  // a link that is in no page sends its click nowhere else
  const loose = a => !a.isConnected && a.hasAttribute("download") && give(a), send = A.dispatchEvent;
  A.click = function () { if (!loose(this)) click.call(this); };
  A.dispatchEvent = function (e) { return e && e.type === "click" && loose(this) || send.call(this, e); };
  addEventListener("click", e => {
    const a = !e.defaultPrevented && e.target.closest && e.target.closest("a[href]"); if (!a) return;
    const to = a.getAttribute("href"); if (a.hasAttribute("download") && give(a)) return e.preventDefault();
    if (to[0] !== "#") return;
    let id = to.slice(1); try { id = decodeURIComponent(id); } catch { /* as written */ }
    const at = id && document.getElementById(id); if (at) at.scrollIntoView(); else if (!id || id === "top") scrollTo(0, 0); e.preventDefault();
  });
}
/** In front of a page in one of the app's own frames, which savable() then hears. */
export const FILES = `<script>(${filesIn})();<\/script>`;

const MAX = 50e6, FEW = 3, KNOWN = new WeakSet();
// The endings a file is saved under, each with its type: what the page says the type is doesn't count, as a browser would go by it (Firefox saves a .png that
// says it is an svg as .svg). A file that could run something, or open as a page with the network on (html, svg, xml), gets .txt.
const TYPES = { txt: "text/plain", md: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values", json: "application/json", ics: "text/calendar", vcf: "text/vcard", pdf: "application/pdf",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", mp4: "video/mp4", webm: "video/webm", zip: "application/zip" };
for (const e of 'yaml yml geojson bib stl 3mf obj step stp dxf xlsx docx pptx'.split(" ")) TYPES[e] = "application/octet-stream";
/** The name and type a page's file is saved under: no folders, no odd signs, and an ending from the list above. A name with no ending gets the one of its type. */
export function fileName(s, type = "") {
  const n = String(s || "").replace(/[^\p{L}\p{M}\p{N} ._()+-]/gu, "_").replace(/^[ .]+|[ .]+$/g, "").slice(-100) || "page", end = n.includes(".") ? n.split(".").pop().toLowerCase() : "";
  if (Object.hasOwn(TYPES, end)) return [n, TYPES[end]];
  const own = !end && Object.keys(TYPES).find(k => TYPES[k] === type.split(";")[0]) || "txt"; return [n + "." + own, TYPES[own]];
}
let share = null, gave = [];
/** Frame `fr` holds a page with FILES. A file it hands over is saved only on a press in that page, and at most FEW in five seconds. */
export function savable(fr) {
  KNOWN.add(fr); if (share) return; share = import("../ui/share.js");   // fetched now, so the press isn't old by the time it is used
  addEventListener("message", async e => {
    const d = e.data, at = document.activeElement; if (e.origin !== "null" || d?.hive !== 1 || d.type !== "file") return;
    if (!KNOWN.has(at) || at.contentWindow !== e.source || !navigator.userActivation?.isActive || !(d.blob instanceof Blob) || d.blob.size > MAX) return;
    if ("userActivation" in MessageEvent.prototype && !e.userActivation?.isActive) return;   // Chrome says whether the press was in the page itself; the others can't
    const now = Date.now(); gave = gave.filter(t => now - t < 5000); if (gave.length >= FEW) return; gave.push(now);
    const { shareFile, download } = await share, [name, type] = fileName(d.name, d.blob.type), file = new File([d.blob], name, { type }), did = await shareFile(file, name);
    if (did !== "shared" && did !== "cancelled") download(file, name);
  });
}
