// An old desktop app: one line under the bar saying a newer app is out, with the link to how to update (gtm 12100407efaa).
// The app's own notice shows once per version and its link was on a screen nobody sees after setup, so a Hive opened in an
// old app (an outside one stayed on 0.1.2 for weeks) never heard of the new one. The app window's user agent says its version
// (Electron puts "Hive/x.y.z" in it); the newest is what update.py last read from the site (/api/update "app"). A plain browser,
// a current app, a Hive that hasn't read the site yet and a sign-in that can't read /api/update see nothing.
// Dismissed with its ×, it stays gone until the next app version (the banner's record is keyed by its words, which name the version).
import { h } from "../core/dom.js";
import { button } from "./kit.js";
import { banner } from "./banner.js";
import { HELP } from "./tour.js";

export const UPDATE_PAGE = HELP.replace(/\/guide\/$/, "/download/#update");   // the site's address follows the guide's, which export.sh rewrites
const num = v => /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(String(v)) ? String(v).split(".").map(Number) : null;
/** The version of the desktop app this page runs in, from the user agent, or null in a plain browser. */
export function appVersion(ua = navigator.userAgent || "") {
  if (!/\bElectron\//.test(ua)) return null;
  const m = /\bHive\/(\d{1,6}\.\d{1,6}\.\d{1,6})(?:-[\w.]+)?(?=\s|$)/.exec(ua);   // a test build (1.2.0-beta.1) compares as 1.2.0, as the app's own check does
  return m ? m[1] : null;
}
/** newest when it is a higher x.y.z than mine, else null. */
export function newer(mine, newest) {
  const a = num(mine), b = num(newest); if (!a || !b) return null;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] > a[i] ? newest : null;
  return null;
}

let asked = false, latest = null;
/** The old-app row for the top bar, or null. */
export function oldAppNote(update) {
  const mine = appVersion(); if (!mine) return null;
  if (!asked) {
    asked = true;   // once a page load: the version on the site moves a few times a month
    // A plain fetch, not jget: a failed read here must not make app.js re-run the page (store.js ownFail).
    fetch("/api/update", { cache: "no-store" }).then(r => r.ok ? r.json() : null)
      .then(u => { latest = u && typeof u.app === "string" ? u.app : null; if (newer(mine, latest)) update(); }, () => {});
    return null;
  }
  const v = newer(mine, latest); if (!v) return null;
  const go = button("How to update", null, { size: "s", kind: "primary", href: UPDATE_PAGE, cls: "old-app-go" });
  go.target = "_blank"; go.rel = "noreferrer noopener";   // the app opens a link off the Hive in the system browser
  return banner({ tone: "info", cls: "old-app", key: "old-app", age: false,
    text: [h("b", null, `A newer Hive app is out (${v}).`), h("span", { class: "old-app-more" }, ` This one is ${mine}.`)], actions: [go] });
}
