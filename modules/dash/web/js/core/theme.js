// Theme: Auto follows the system; Light and Dark are kept per browser.
const KEY = "theme";
export const THEMES = [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]];
// The browser's bar and a phone's status bar in the page's own colour (--bg, tokens.css): the pages have one tag for each system theme, and a theme picked here goes in both (k3599: it was the first version's brown in every theme).
const BAR = { light: "#fafafc", dark: "#0d0e10" };
const bar = t => document.querySelectorAll("meta[name=theme-color]").forEach(m => { m.content = BAR[t] || BAR[/dark/.test(m.media) ? "dark" : "light"]; });
export function getTheme() { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : "auto"; }
export function setTheme(t) {
  const r = document.documentElement;
  if (t === "auto") { delete r.dataset.theme; localStorage.removeItem(KEY); } else { r.dataset.theme = t; try { localStorage.setItem(KEY, t); } catch (e) {} }   // no room to keep it: it lasts until the page is loaded again
  bar(t); dispatchEvent(new Event("themechange"));
}
export function cycleTheme() { const i = THEMES.findIndex(x => x[0] === getTheme()); setTheme(THEMES[(i + 1) % 3][0]); }
/** Resolve a CSS colour token to a value canvas can use (light-dark() is resolved by the browser). */
const probe = () => probe.el || (probe.el = Object.assign(document.createElement("i"), { hidden: true }), document.body.append(probe.el), probe.el);
export function color(token) { const p = probe(); p.style.color = `var(${token})`; return getComputedStyle(p).color; }
