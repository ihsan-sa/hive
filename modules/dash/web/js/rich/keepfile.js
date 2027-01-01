// An agent's page opened from its file, or in a tab of its own, keeps what a person ticks and types as it does inside its message (E518,
// rich/keep.js): one page in one chat has one set of entries, whichever way it is opened. A file on a post belongs to that post's chat,
// never to the chat an address names. A library file belongs to its path.
// Only a page that uses localStorage is put in the frame by hand, with the server's rules in front (SEAL); every other one loads from its
// address as before. So does one that carries a font, a sound or a film: the app's own rules would stop those, so it keeps nothing.
import { S } from "../core/store.js";
import { whoNow, whose } from "../core/offline.js";
import { SEAL, NAMES_FREE, ALLOW, keepNames, hasPages, pagesOn, tabPage } from "./artifact.js";
import { slot, adopt, keepScript, hold, keepFrom } from "./keep.js";
import { STILL, printable, printPress } from "./printpage.js";

export const usesStore = html => /\blocalStorage\b/.test(html);
const HEAVY = /data:(?:audio|video|font|application\/(?:x-)?font)/i;
const until = async (ok, ms) => { for (const end = Date.now() + ms; !ok() && Date.now() < end;) await new Promise(r => setTimeout(r, 100)); return ok(); };
/** Post `id` once the board has it, or null when it isn't there. */
export async function postOf(id) { await until(() => S.byId[id] || S.history, 15000); return S.byId[id] || null; }
/** The chat's pages have to be known before a page's name is: a tab of its own has drawn no chat. */
export async function chatKnown(th) { if (hasPages(th)) return; const d = S.threads.get(th), m = await import("../ui/message.js"); if (d) m.chatPages(th, d.posts); }
const FILLED = /<(?:input|textarea|select)\b|\bcontenteditable\b|\bprint\(|\bdownload\b|\bclipboard\b/i, OWN_WAY = /\blocation\b|\beval\(|\bWorker\(|\bWebAssembly\b/;   // OWN_WAY: it reads its address, or needs what SEAL stops
const byHand = html => "<!doctype html>" + SEAL + NAMES_FREE + STILL + html;
/** The Print button b of a file or page in frame `fr`. */
export const printFrame = (b, fr) => printPress(b, fr, fr._html ? () => byHand(fr._html) : null);
async function fileKey(it, html) {
  if (!whoNow() && !await whose()) return "";
  if (it.kb) return slot("~library", "f:" + it.kb);
  if (/\//.test(it.id)) return slot("~group", "f:" + it.id + "/" + it.name);
  const p = await postOf(it.id); if (!p || !p.th) return "";
  await chatKnown(p.th);
  return first(p.th, keepNames(p.th, it.id, html) || ["f:" + it.name.toLowerCase()]);
}
/** The place a page's entries are kept under: its first name, which takes over what the others kept. */
export function first(th, names) { const [k, ...rest] = names.map(n => slot(th, n)); adopt(k, rest); return k || ""; }

/** Puts page `html` in frame `fr`, with what `key` kept, and starts it again when another copy of it was changed. */
export function run(fr, key, doc) {
  const fill = () => { fr.srcdoc = doc(STILL + keepScript(key)); };
  fr.setAttribute("sandbox", "allow-scripts allow-forms"); fr.setAttribute("allow", ALLOW); fr.removeAttribute("src"); fill(); printable(fr);
  hold(fr, () => key, fill); listen(fr, key);
}
/** Loads file `it` from `src` into frame `fr`. Gives "kept", "lost" (the page saves entries, and they can't be kept here) or "" (it saves none). */
export async function fillFile(fr, it, src) {
  let html = "", key = "";
  try { const r = await fetch(src, { credentials: "same-origin", redirect: "error" }); if (r.ok) html = await r.text(); } catch { /* the frame shows what the address says */ }
  const saves = usesStore(html); fr._html = html;
  if (saves && !HEAVY.test(html)) key = await fileKey(it, html).catch(() => "");
  // a page with something to fill in, or a Print, Copy or Download of its own, is put in by hand too: only then can its paper copy have what you put in (rich/printpage.js) and its buttons work (rich/pagegive.js)
  if (!key && html && FILLED.test(html) && !HEAVY.test(html) && !OWN_WAY.test(html)) { fr.setAttribute("sandbox", "allow-scripts allow-forms"); fr.setAttribute("allow", ALLOW); fr.srcdoc = byHand(html); printable(fr); return saves ? "lost" : ""; }
  if (!key) { fr.src = src; return saves ? "lost" : ""; }
  // SEAL goes before anything of the page's, as in its message: a comment left "in front" can end early (<!-->) and let a script run without the rules
  run(fr, key, keep => "<!doctype html>" + SEAL + NAMES_FREE + keep + html);
  return "kept";
}
/** Loads the page that is number `n` on post `id` into `fr` and gives its title, or null when the post or the page isn't there. */
export async function fillPost(fr, id, n) {
  const p = await postOf(id); if (!p) return null;
  await chatKnown(p.th); if (!whoNow()) await whose();
  const pg = pagesOn(p.th, id)[n]; if (!pg) return null;
  run(fr, first(p.th, keepNames(p.th, id, pg.code) || []), keep => tabPage(pg.code, keep));
  return pg.title || /<title[^>]*>([^<]*)/i.exec(pg.code)?.[1].trim() || "";
}
// One listener for every frame; only that frame's own window is believed, and only for this one shape.
const MINE = new Map();
function onMessage(e) {
  const d = e.data; if (e.origin !== "null" || !d || typeof d !== "object" || d.hive !== 1 || d.type !== "keep") return;
  for (const [fr, key] of MINE) if (fr.contentWindow === e.source) return keepFrom(fr, key, d.d);
}
function listen(fr, key) {
  if (!MINE.size) addEventListener("message", onMessage);
  for (const f of MINE.keys()) if (!f.isConnected) MINE.delete(f);
  MINE.set(fr, key);
}
