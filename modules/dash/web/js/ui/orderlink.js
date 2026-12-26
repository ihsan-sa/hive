// The button from an order into its shop, one place for the Orders page (views/orders.js) and a "buy this" row (ui/ready.js). It only opens the shop's own
// page in a new window, where the person checks the order and pays; nothing here pays or sends anything.
import { h } from "../core/dom.js";

const OVER = new Set(["stocked", "returned", "cancelled"]);
export const over = o => o.over ?? (OVER.has(o.state) || !!o.test);   // the server says when a card is over: finished, a Link test, or left so long nobody will act on it
export const BUY = new Set(["drafted", "quoted", "waiting"]);   // before the order is placed the button hands over; after, it only opens the page
const blank = u => { try { return /^\/?$|quote/i.test(new URL(u).pathname); } catch { return true; } };   // a shop's front or quote page holds no order yet: the person builds it there (k3761)
const https = u => { try { return new URL(u).protocol === "https:"; } catch { return false; } };
// A private seller's listing (Marketplace, Kijiji, Craigslist, an eBay item): there is no order behind the link, only the ad.
export const AD = /^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/(?:share\/)?marketplace\/|kijiji\.ca\/|craigslist\.(?:org|ca)\/|ebay\.(?:com|ca|co\.uk|de|fr|it|es)\/itm\/)/i;

export const canOpen = o => !!o.url && https(o.url) && !over(o);
/** The link and the shop's host beside it, or null when the order has no page to open. */
export const orderLink = o => !canOpen(o) ? null : [
  h("a", { class: "btn", "data-kind": BUY.has(o.state) ? "primary" : null, "data-size": "s", href: o.url, target: "_blank", rel: "noreferrer noopener" }, o.source === "buy" && o.state === "waiting" && /(^|\.)link\.com$/.test(o.host) ? "Open in Link" : !blank(o.url) && AD.test(o.url) ? "Open the ad" : BUY.has(o.state) && !blank(o.url) ? "Open the order" : "Open the shop"),
  h("span", { class: "muted order-host" }, o.host)];
