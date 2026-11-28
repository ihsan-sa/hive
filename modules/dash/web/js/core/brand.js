// The hive's name and logo, set in Settings. The server's /api/app carries them; without one the app keeps its own name.
import { h, s } from "./dom.js";
import { S } from "./store.js";

export const DEFAULT_NAME = "Hive";
export const brandName = () => (S.app && S.app.brand && S.app.brand.name) || null;
export const brandLogo = () => (S.app && S.app.brand && S.app.brand.logo) || null;
/** What goes in a top bar: the logo, if there is one, and the name. */
/** The built-in mark: one hexagon in amber, corners rounded by a stroke of the same colour (the person picked it, 112815505831).
 * The same shape is the tab icon, the launcher icons (icons/make_icons.py) and img/hive-mark.svg. */
export const MARK = { path: "M16 2.8 27.43 9.4v13.2L16 29.2 4.57 22.6V9.4z", amber: "#e0a321" };
const hexMark = () => s("svg", { class: "brand-logo brand-hex", viewBox: "0 0 32 32", "aria-hidden": "true", "data-key": "logo" },
  s("path", { d: MARK.path, fill: MARK.amber, stroke: MARK.amber, "stroke-width": "2.4", "stroke-linejoin": "round" }));
export const brandMark = () => [brandLogo() ? h("img", { class: "brand-logo", src: brandLogo(), alt: "", "data-key": "logo" }) : hexMark(), h("span", { class: "brand-name", "data-key": "name" }, brandName() || DEFAULT_NAME)];
/** The browser tab's icon follows the logo. */
export function brandIcon() {
  const href = brandLogo();
  let l = document.head.querySelector('link[rel="icon"]');
  if (!href) {
    if (!l) { l = document.createElement("link"); l.rel = "icon"; document.head.append(l); }
    const u = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="${MARK.path}" fill="${MARK.amber}" stroke="${MARK.amber}" stroke-width="2.4" stroke-linejoin="round"/></svg>`);
    if (l.getAttribute("href") !== u) l.setAttribute("href", u);
    return;
  }
  if (!l) { l = document.createElement("link"); l.rel = "icon"; document.head.append(l); }
  if (l.getAttribute("href") !== href) l.setAttribute("href", href);
}
