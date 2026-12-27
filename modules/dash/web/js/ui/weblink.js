// A web address somebody else wrote (an email, an order's item) as a link that can't hide where it goes: its words are the address itself, or the name with
// the address on hover. Opens in a new window with no referrer or opener. Text nodes only, nothing is loaded.
import { h } from "../core/dom.js";

/** The parsed address, or null when what is written isn't plainly where it goes: a name before an @, letters from another script in the host, another scheme. */
export const plainUrl = s => {
  let u; try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const at = s.toLowerCase().indexOf(u.origin) === 0 ? s[u.origin.length] : null;
  return at === undefined || at === "/" || at === "?" || at === "#" ? u : null;
};
export const webLink = (url, words) => h("a", { href: url, target: "_blank", rel: "noreferrer noopener", title: words === url ? null : url }, words);
/** Over 60 characters only the site is shown: a tracking address is a paragraph of letters. */
export const shortUrl = u => u.length > 60 ? u.slice(0, u.indexOf("/", 8) + 1 || 60) + "\u2026" : u;

// Characters that turn text around or can't be seen end an address, so what is shown is what opens.
const BARE = /https?:\/\/[^\s<>"\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/gi;
/** Text with its bare addresses as links: an array for h(). A full stop, comma or bracket after an address stays text. full: every address whole (mail that waits to be approved). */
export const linked = (text, { full = false } = {}) => {
  const out = []; let at = 0;
  for (const m of text.matchAll(BARE)) {
    let u = m[0].replace(/[.,;:!?'*\]}\u2019\u201d]+$/, "");
    while (u.endsWith(")") && u.split(")").length > u.split("(").length) u = u.slice(0, -1).replace(/[.,;:!?]+$/, "");
    if (!plainUrl(u)) continue;
    out.push(text.slice(at, m.index), webLink(u, full ? u : shortUrl(u))); at = m.index + u.length;
  }
  out.push(text.slice(at)); return out.filter(x => x !== "");
};
