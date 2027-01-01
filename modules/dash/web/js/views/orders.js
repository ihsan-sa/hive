// Orders (GET /api/orders, `hive order` in modules/buy; `hive buy` records come as cards too): one card per order, whoever pays for it. The button opens the shop's
// own page in a new window, where the person checks it and pays; nothing here pays. A packed board order can also fill the factory's cart (ui/ordercart.js).
import { h } from "../core/dom.js";
import { S, can, jget, post } from "../core/store.js";
import { ago, LOC, now, DAY } from "../core/format.js";
import { threadHref } from "../core/router.js";
import { block, button, empty, needFull, pageHeader, section, statusLabel } from "../ui/kit.js";
import { lookA } from "../ui/looka.js";
import { scrub } from "../core/foci.js";
import { labelCodes } from "../core/model.js";
import { over, orderLink, itemLine, eachOwn } from "../ui/orderlink.js";
import { boardFirst, cartBlock, cartBusy, noteOf, orderedWith, priceOf, takeFiles } from "../ui/ordercart.js";
import { confirm } from "../ui/dialog.js";
export { AD } from "../ui/orderlink.js";
import { inChatPlace, chatLeave, chatEscape } from "./comms.js";

const O = { v: null, err: "", t: 0, loading: false, next: 0 };
const TONE = { drafted: "off", quoted: "off", waiting: "asks", approved: "working", ordered: "working", shipped: "working", arrived: "asks", stocked: "ended", returned: "ended", cancelled: "ended" };

async function load(ctx) {
  if (O.loading) return;
  O.loading = true;
  try { O.v = await jget("/api/orders"); O.err = ""; } catch (e) { O.err = e.message; }
  O.loading = false; O.t = Date.now(); ctx.update();
  clearTimeout(O.next); if (cartBusy(O.v)) O.next = setTimeout(() => { if (document.querySelector('#main [data-key="orders"]')) load(ctx); }, 3000);   // a cart being filled: the card follows it
}
// After a press: a read that began before it would show the old card, so that one is waited out first.
async function reread(ctx) {
  for (let i = 0; O.loading && i < 100; i++) await new Promise(ok => setTimeout(ok, 100));
  return load(ctx);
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

// The owner takes a card off themselves (POST /api/orders/off, CartRun.off in dash.py; goal-to-board G10ha): the server marks o.off on a card that isn't ordered
// yet, for a reader who may. The card moves to Finished as cancelled, so its cart button and its line in "The other orders for this" go with it.
function takeOff(o, ctx) {
  return button("Take this order off", () => confirm({ title: "Take this order off?", ok: "Take it off",
    body: ["The card moves to Finished, marked cancelled, and its cart button goes away. This doesn't cancel anything at the shop. If you already paid there, press Cancel and tell the agent instead."],
    onOk: async () => { await post("/api/orders/off", { id: o.id }); await reread(ctx); } }), { kind: "quiet", size: "s" });
}

/** An agent's words on a card, without the board's ids ("You chose to wait on Dec 25 (1225193611b4)") and with agents named as a chat names them ("an agent's
 *  pick", not "a7d9b's pick"). A list of ids goes whole: "(posts X, Y)" left "(posts,)" and "threads jlc-cart and X" ended on "and" (k5798). */
const plainIds = t => labelCodes(scrub(String(t).replace(/\s*\(posts [0-9a-f]{12}(?:(?:, | and )[0-9a-f]{12})+\)/g, "").replace(/(?<= (?:and|or) )[0-9a-f]{12}\b/g, "another")
  .replace(/\b(?:thread|conversation|chat) [0-9a-f]{12}\b/g, "the conversation")));
/** The cards that wait for the owner's press first. The rest, one they put off among them, come after, each group as the server sent it. */
const yoursFirst = l => [...l.filter(o => o.state === "waiting"), ...l.filter(o => o.state !== "waiting")];

function card(o, ctx) {
  const when = o.updated ? ago(Date.parse(o.updated)) : null;
  const done = over(o), need = o.need_by && !done && !["arrived"].includes(o.state) ? new Date(o.need_by + "T12:00:00") : null;   // integrations rung 48: the day it has to be in hand
  const meta = [needBy(need), o.tracking ? "tracking " + o.tracking : null, o.receipt ? "receipt " + o.receipt : null, lookA() ? null : o.agent, when]
    .filter(Boolean).flatMap((x, i) => i ? [" · ", x] : [x]);   // look A: the conversation link says where it came from; the agent's code says nothing more
  const go = eachOwn(o) ? null : orderLink(o), cart = o.cart && O.v.cart && !done, why = cart ? noteOf(o) : o.why;
  return block({ title: o.shop || "Order", sub: o.total ? (cart ? priceOf(o) : o.total) : null, state: statusLabel(done ? "ended" : TONE[o.state] || "off", lookA() && !done && o.state === "waiting" ? "your turn" : o.state_words === "drafted" ? "not ordered yet" : o.state_words), key: "order-" + o.id },
    h("ul", { class: "order-items" }, (o.items || []).map(i => h("li", null, itemLine(i, o)))),
    why ? h("p", { class: "field-h order-note" }, plainIds(why)) : null,
    o.note ? h("p", { class: "field-h order-note" }, plainIds(o.note)) : null,
    cart ? null : takeFiles(o),
    cart ? null : orderedWith(o, O.v),
    cart ? cartBlock(o, O.v, go, () => reread(ctx)) : go ? h("div", { class: "frow order-go" }, go) : null,
    o.off && !done ? h("div", { class: "frow", "data-key": "order-off-" + o.id }, takeOff(o, ctx)) : null,
    h("p", { class: "muted order-meta" }, meta, o.thread ? [meta.length ? " · " : "", h("a", { href: threadHref(o.thread) }, "conversation")] : null));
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
  if (!can("logins")) return needFull("Orders");
  const v = O.v;
  if (!O.loading && Date.now() - O.t > (cartBusy(v) ? 2500 : 15000)) setTimeout(() => load(ctx), 0);   // re-read while the page is open
  const all = (v && v.orders) || [], open = boardFirst(yoursFirst(all.filter(o => !over(o)))), done = all.filter(over);
  return h("div", { class: "page", "data-width": "narrow", "data-key": "orders" },
    pageHeader({ title: "Orders", lead: all.some(o => o.source === "buy") ? "You pay at the shop, or approve in Link, Stripe's app for paying online. Nothing on this page pays."
      : "You pay at the shop. Nothing on this page pays." }),
    O.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, "Couldn't read the orders: " + O.err) : null,
    !v ? (O.err ? null : empty("Reading…", { kind: "loading" }))
      : !v.installed ? empty("Orders come with the buy module (hive module add buy).")
      : v.error ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, "The buy module didn't answer: " + v.error)
      : !all.length ? empty("No orders yet. Orders your agents get ready show up here.")
      : h("div", { class: "stack" },
        open.length ? h("div", { class: "stack", "data-key": "orders-open" }, open.map(o => card(o, ctx))) : empty("Nothing open."),
        done.length ? section({ title: "Finished", summary: a ? null : String(done.length), fold: true, key: "orders-done" }, h("div", { class: "stack" }, done.map(o => card(o, ctx)))) : null,
        v.more ? h("p", { class: "muted" }, `${v.more} older orders aren't shown (hive order list --all).`) : null));
}
