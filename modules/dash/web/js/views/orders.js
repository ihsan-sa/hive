// Orders (GET /api/orders, `hive order` in modules/buy; `hive buy` records come as cards too): one card per order, whoever pays for it. Read only. The button opens the shop's
// own page in a new window, where the person checks it and pays; nothing here pays or sends anything.
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { ago, LOC, now, DAY } from "../core/format.js";
import { block, button, empty, pageHeader, section, statusLabel } from "../ui/kit.js";
import { lookA } from "../ui/looka.js";
import { inChatPlace, chatLeave, chatEscape } from "./comms.js";

const O = { v: null, err: "", t: 0, loading: false };
const TONE = { drafted: "off", quoted: "off", waiting: "asks", approved: "working", ordered: "working", shipped: "working", arrived: "asks", stocked: "ended", returned: "ended", cancelled: "ended" };
const OVER = new Set(["stocked", "returned", "cancelled"]);
const over = o => o.over ?? (OVER.has(o.state) || !!o.test);   // the server says when a card is over: finished, a Link test, or left so long nobody will act on it
const BUY = new Set(["drafted", "quoted", "waiting"]);   // before the order is placed the button hands over; after, it only opens the page
const blank = u => { try { return /^\/?$|quote/i.test(new URL(u).pathname); } catch { return true; } };   // a shop's front or quote page holds no order yet: the person builds it there (k3761)
const https = u => { try { return new URL(u).protocol === "https:"; } catch { return false; } };

async function load(ctx) {
  if (O.loading) return;
  O.loading = true;
  try { O.v = await jget("/api/orders"); O.err = ""; } catch (e) { O.err = e.message; }
  O.loading = false; O.t = Date.now(); ctx.update();
}

// Integrations rung 52: a card needed within 2 days (or already past) says so in amber, "yours to act on", so a late order shows before the day goes by.
function needBy(need) {
  if (!need || isNaN(need)) return null;
  const day = d => { const x = new Date(d); x.setHours(12, 0, 0, 0); return x; };
  const n = Math.round((day(need) - day(now())) / DAY);
  const txt = "needed by " + need.toLocaleDateString(LOC, { weekday: "short", month: "short", day: "numeric" });
  if (n > 2) return txt;
  return h("span", { class: "order-soon" }, txt + ", " + (n < 0 ? "already past" : n === 0 ? "today" : n === 1 ? "tomorrow" : "in 2 days"));
}

// A private seller's listing (Marketplace, Kijiji, Craigslist, an eBay item): there is no order behind the link, only the ad.
export const AD = /^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/(?:share\/)?marketplace\/|kijiji\.ca\/|craigslist\.(?:org|ca)\/|ebay\.(?:com|ca|co\.uk|de|fr|it|es)\/itm\/)/i;

function card(o) {
  const when = o.updated ? ago(Date.parse(o.updated)) : null;
  const done = over(o), need = o.need_by && !done && !["arrived"].includes(o.state) ? new Date(o.need_by + "T12:00:00") : null;   // integrations rung 48: the day it has to be in hand
  const meta = [needBy(need), o.tracking ? "tracking " + o.tracking : null, o.receipt ? "receipt " + o.receipt : null, lookA() ? null : o.agent, when]
    .filter(Boolean).flatMap((x, i) => i ? [" · ", x] : [x]);   // look A: the conversation link says where it came from; the agent's code says nothing more
  const go = o.url && https(o.url) && !done;
  return block({ title: o.shop || "Order", sub: o.total || null, state: statusLabel(done ? "ended" : TONE[o.state] || "off", o.state_words), key: "order-" + o.id },
    h("ul", { class: "order-items" }, (o.items || []).map(i => h("li", null, i))),
    o.why ? h("p", { class: "field-h order-note" }, o.why) : null,
    o.note ? h("p", { class: "field-h order-note" }, o.note) : null,
    go ? h("div", { class: "frow" }, h("a", { class: "btn", "data-kind": BUY.has(o.state) ? "primary" : null, "data-size": "s", href: o.url, target: "_blank", rel: "noreferrer noopener" }, o.source === "buy" && o.state === "waiting" && /(^|\.)link\.com$/.test(o.host) ? "Open in Link" : !blank(o.url) && AD.test(o.url) ? "Open the ad" : BUY.has(o.state) && !blank(o.url) ? "Open the order" : "Open the shop"),
      h("span", { class: "muted order-host" }, o.host)) : null,
    h("p", { class: "muted order-meta" }, meta, o.thread ? [meta.length ? " · " : "", h("a", { href: "#comms/t:" + encodeURIComponent(o.thread) }, "conversation")] : null));
}

// Its name, label and tab rule are in views/index.js, which loads this file when the page opens.
// Look A: the page sits in Chat's frame (no top bar, the sidebar beside it), as Mail does; the classic look keeps its own page.
const inA = () => lookA() && S.live && S.app.app;
export default {
  enter(ctx) { load(ctx); },
  leave() { if (inA()) chatLeave(); },
  escape() { if (inA()) chatEscape(); },
  render(ctx) { const p = page(ctx); return inA() ? inChatPlace(ctx, "orders", p) : p; },
};

function page(ctx) {
  const a = lookA();
  if (!can("logins")) return h("div", { class: "page", "data-width": "narrow" }, empty("Orders need full mode. Sign in again if your hour is up.", { kind: "page", title: "Orders" }));
  const v = O.v;
  if (!O.loading && Date.now() - O.t > 15000) setTimeout(() => load(ctx), 0);   // re-read while the page is open
  const all = (v && v.orders) || [], open = all.filter(o => !over(o)), done = all.filter(over);
  return h("div", { class: "page", "data-width": "narrow", "data-key": "orders" },
    pageHeader({ title: "Orders", lead: "You pay at the shop, or approve in Link. Nothing on this page pays or sends anything." }),
    O.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, "Couldn't read the orders: " + O.err) : null,
    !v ? (O.err ? null : empty("Reading…", { kind: "loading" }))
      : !v.installed ? empty("Orders come with the buy module (hive module add buy).")
      : v.error ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, "The buy module didn't answer: " + v.error)
      : !all.length ? empty("No orders yet. Orders your agents get ready show up here.")
      : h("div", { class: "stack" },
        open.length ? h("div", { class: "stack", "data-key": "orders-open" }, open.map(card)) : empty("Nothing open."),
        done.length ? section({ title: "Finished", summary: a ? null : String(done.length), fold: true, key: "orders-done" }, h("div", { class: "stack" }, done.map(card))) : null,
        v.more ? h("p", { class: "muted" }, `${v.more} older orders aren't shown (hive order list --all).`) : null));
}
