// R69: the person's own browser reports how long the first load took, so the figure through the public name is measured, not guessed.
// One report per page load, only on a real page (not fixtures/preview), after the chat's prompt box is drawn. The server keeps the last 200 in its loadtimes file.
import { post } from "./store.js";

// R-1125-c: a load in a background tab (opened behind another, or the tab left before Chat was drawn) runs slow on purpose in the browser,
// so it is marked hidden and the reading can count it apart. index.html notes it before the modules load (h2LoadHidden); this module also watches.
const BOX = () => document.querySelector(".cp:not(.cp-shell) .cp-box, .cp-root .rb");
let hid = document.visibilityState === "hidden";
try { document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") hid = true; }); } catch (e) {}

export function reportLoad() {
  try {
    if (!/\/index\.html$|\/$/.test(location.pathname) || sessionStorage.getItem("loadtime.sent")) return;
    const nav = performance.getEntriesByType("navigation")[0]; if (!nav) return;
    const t0 = performance.now(), res = performance.getEntriesByType("resource");
    const send = () => {
      sessionStorage.setItem("loadtime.sent", "1");
      // R-1128-a: a load opened on a page with no prompt box (#agents, #settings) gave up after 100 ticks and sent that ~12 s as "chat",
      // which read as a slow visible load. It now sends no chat time, nobox: true, and the page's first hash segment (never a thread name).
      // R-1202-n: the box in a thread sits under .cm-convo; this read .cm-conv, a class nothing has, so every load opened on a thread went nobox
      // (all 16 outside loads 12-01 to 12-02). Any drawn prompt box counts now (not the root-word shell's placeholder); a page with none still sends nobox.
      // R-1205-a: through the public name (https) the composer is root's framed box (.cp-root .rb, k3014), which has no .cp-box, so every
      // outside load opened on Chat went nobox (8 of 8, 12-02 to 12-05; local loads on #comms all had a box). Root's box drawn counts as the
      // box now (the frame's element, not its contents loaded), marked rootbox so a reading can tell it apart.
      const rb = !document.querySelector(".cp:not(.cp-shell) .cp-box") && !!document.querySelector(".cp-root .rb");
      const chat = BOX() ? performance.now() : null;
      let zone; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}   // for the times agents write to the owner (dash.py note_zone)
      const body = { zone, ttfb: nav.responseStart, dom: nav.domContentLoadedEventEnd, load: nav.loadEventEnd || performance.now(), boot: t0, ...(chat === null ? { nobox: true } : { chat }), ...(rb ? { rootbox: true } : {}), page: (location.hash.match(/^#[a-z~_-]{1,20}/i) || ["#"])[0], files: res.length, bytes: res.reduce((a, r) => a + (r.transferSize || 0), 0), width: innerWidth, cold: res.length > 20 && res.every(r => r.transferSize > 0), hidden: hid || window.h2LoadHidden === true || document.visibilityState === "hidden" };
      post("/api/loadtime", body).catch(() => {});
    };
    let n = 0; const tick = () => { if (BOX() || ++n > 100) send(); else setTimeout(tick, 100); };
    tick();
  } catch (e) {}
}
