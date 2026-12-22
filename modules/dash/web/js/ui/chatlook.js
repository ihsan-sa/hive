// When you last looked at each conversation, kept in this browser, so the panel beside a chat (js/preview/chatside.js) can put what is new since then
// first. A look goes on while the page is in front and you do something in it now and then; GAP without that ends it, and coming back starts the next
// one. So what was new stays marked new for the whole visit, a reload included, and a page left open overnight shows the morning what the night brought.
import { S, viewOnly } from "../core/store.js";

const KEY = "hive.chat.looked", GAP = 5 * 6e4, KEEP = 200, WRITE = 15e3;
let map = null, wrote = 0, acted = Date.now(), here = null, back = null;
const load = () => { if (!map) try { map = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { map = {}; } return map; };
function save(force) {
  const t = Date.now(); if (!force && t - wrote < WRITE) return; wrote = t;
  const keep = Object.entries(load()).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP); map = Object.fromEntries(keep);
  try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) { /* this page only */ }
}
/** The panel with the conversation's bullets: for the person's own sign-in on the app look. A shared link, a view or a limited sign-in keeps the files list alone. */
export const sideOn = () => !!(S.app && S.app.app && !S.app.guest && !viewOnly() && S.app.mode !== "limited");
/** Your last look at th before this one, in ms; 0 when this is the first. */
export function lookedAt(th) {
  const m = load(), t = Date.now(), was = m[th], fresh = here !== th;
  here = th; if (fresh) acted = t;
  if (document.visibilityState === "hidden") return was ? was.base : 0;
  if (!was) { m[th] = { base: 0, at: t }; save(true); return 0; }
  if (t - was.at > GAP) { if (t - acted > GAP) return was.base; was.base = was.at; was.at = t; save(true); return was.base; }
  if (t - acted <= GAP) { was.at = t; save(fresh); }
  return was.base;
}
/** f runs when you come back to the conversation shown after a gap, so the panel can be drawn for the new look. */
export const onBack = f => { back = f; };
const act = () => {
  const t = Date.now(), away = here && document.visibilityState !== "hidden" && load()[here] && t - load()[here].at > GAP; acted = t;
  if (away) { lookedAt(here); if (back) back(); } else if (here && t - wrote > WRITE) lookedAt(here);
};
for (const ev of ["pointerdown", "pointermove", "keydown", "wheel", "focus"]) addEventListener(ev, act, { passive: true, capture: true });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") act(); });
