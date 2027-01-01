// An order's cart (views/orders.js; GET /api/orders gives v.cart and o.cart, POST /api/orders/cart; class CartRun in dash.py, core/cartrun.py): the person sees what
// the broker counted in the board's files, signs in to the factory, presses Fill my cart, and opens the factory's own cart to pay. Nothing here pays.
// Only the person's own signed-in app is given a cart (the server checks). What the agent wrote stands apart from the buttons and is marked as the agent's.
import { h, tr, copyText, lit } from "../core/dom.js";
import { post } from "../core/store.js";
import { LOC } from "../core/format.js";
import { threadHref } from "../core/router.js";
import { button, cmd, defs, section } from "./kit.js";
import { BUY, over } from "./orderlink.js";
import { confirm } from "./dialog.js";
import { newHive, openView, signOutButton, signedOut } from "./shop_signin.js";

const P = { oid: "", err: "", said: null };   // the last press: which card it was on and what the server refused; said: what signing out did
const NEEDS_LOOK = { inner: "inner copper", stackup: "stackup", via: "via covering", minVia: "smallest via", remark: "note to the factory", program: "Function test" };
const WHY = {   // core/cartrun.py's codes
  off: "Filling the cart is switched off on this Hive.",
  module: "This Hive's JLCPCB module can't fill a cart yet.",
  moved: "The order's card changed while the cart was being filled, so it stopped.",
  changed: "The order's files or choices changed, so it stopped. Read the card again.",
  design: "The board changed after this order was prepared, so its files are too old to order. Ask the agent to prepare the order again.",
  busy: "This order's cart was already being filled.",
  options: "This order's choices can't be used. Ask the agent to pack it again.",
  list: "Part of this app is missing, so nothing was sent. Update the Hive.",
  already: "This order is already in your cart.",
  upload: "The factory's page didn't take the files.",
  board: "The factory read another size or number of layers from the files, so it stopped.",
  option: "One of the choices couldn't be made on the factory's page.",
  country: "The country on the factory's page isn't the one on this card. Set it there, then try again.",
  step: "The factory's page wasn't what the app expected. It may have changed.",
  dialog: "An unexpected question came up on the factory's page, so the app stopped.",
  parts: "The parts on the factory's page don't match the parts list.",
  cart: "The app couldn't find this order in the cart.",
  total: "The cart's total isn't the price the factory quoted.",
  refused: "The factory's page asked for something this app doesn't allow, so it stopped.",
  stopped: "It was stopped before it finished.",
  timeout: "The factory's page took too long.",
};
const FETCH = {   // core/shopchrome.py's codes
  busy: "Chrome is already being fetched.",
  off: "Filling the cart is switched off on this Hive.",
  chip: "There is no Chrome for this computer's processor.",
  room: "This computer doesn't have enough free space for Chrome.",
  net: "The download didn't start. Check the internet connection.",
  cut: "The download broke off.",
  hash: "The file that arrived wasn't the right one, so it was thrown away.",
  disk: "Chrome couldn't be saved on this computer.",
  libraries: "Chrome needs these system libraries first:",
  sandbox: "This computer doesn't let Chrome run safely yet.",
};
const mb = n => Math.max(1, Math.round((n || 0) / 1e6));
const money = (n, cur) => { try { const s = new Intl.NumberFormat(LOC, { style: "currency", currency: cur }).format(n); return cur === "USD" ? s.replace(/\$US|(US)?\$/, "US$$") : s; } catch (e) { return `${n} ${cur}`; } };
const line = (text, tone, key) => h("p", { class: "fmsg", "data-tone": tone || null, role: "status", "data-key": key || null }, text);
const plain = (text, key) => h("p", { class: "field-h", "data-key": key || null }, text);
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const pays = (url, kind = "primary") => h("a", { class: "btn", "data-kind": kind, "data-size": "s", href: url, target: "_blank", rel: "noreferrer noopener" }, "Open the cart");

/** What the page rereads by: while something runs, every 3 s; otherwise its usual 15. */
export const cartBusy = v => !!(v && v.cart && v.cart.busy);

async function press(oid, body, reload) {
  P.oid = oid; P.err = ""; P.said = null;
  try { await post("/api/orders/cart", body); } catch (e) { P.err = e.message; }
  await reload();
}

// The cart is filled with the factory's standard colour: an order has no choice for it, and cart_fill.mjs leaves the page's own pick alone. The card says so (a board designer asked, goal-to-board run 7).
const COLOUR = "Green";
// The board as the broker counted it in the files themselves, and the choices the cart is filled with.
function factRows(c) {
  const f = c.facts || {}, o = c.options || {}, size = Array.isArray(f.size) && f.size.length === 2 ? f.size.map(x => Math.round(x * 10) / 10).join(" × ") + " mm" : null;
  return [
    { k: "Boards", v: o.qty }, { k: "Assembled", v: o.pcbaQty }, { k: "Layers", v: f.layers, deep: 1 }, { k: "Size", v: size }, { k: "Board colour", v: o.qty ? COLOUR : null }, { k: "Parts on each board", v: f.parts },
    { k: "Assembly", v: o.type, deep: 1 }, { k: "Parts go on", v: o.side === "Both" ? "Both sides" : o.side, deep: 1 }, { k: "Surface finish", v: o.finish, deep: 1 }, { k: "Inner copper", v: o.inner, deep: 1 },
    { k: "Stackup", v: o.stackup, deep: 1 }, { k: "Via covering", v: o.via, deep: 1 }, { k: "Smallest via", v: o.minVia, deep: 1 }, { k: "Parts left off", v: (o.dnp || []).join(", ") },
    { k: "Program file", v: (o.program || {}).file }, { k: "Could arrive", v: Array.isArray(o.arrives) ? `${o.arrives[0]} to ${o.arrives[1]} days after you pay, the agent's guess` : null },
  ].filter(r => r.v != null && r.v !== "").map(r => ({ ...r, v: String(r.v) }));
}
// What the numbers above leave a first-time owner asking (cold reader, 27 December): why more boards than assembled ones, and if a part left off is a mistake.
function factNotes(c) {
  const o = c.options || {}, bare = o.qty > o.pcbaQty, off = o.dnp || [];
  return bare || off.length ? h("div", { class: "stack", "data-key": "cart-notes" },
    bare ? plain(o.qty === 5 ? "Only the assembled boards come with their parts on. The others are bare spares, because this order can't be for fewer than 5 boards." : "Only the assembled boards come with their parts on. The others are bare.") : null,
    off.length ? h("p", { class: "field-h" }, h("span", null, "The agent left these parts off on purpose. Their places on the board stay empty:"), " ", h("span", null, off.join(", ")), o.off ? [". ", h("span", null, o.off)] : null) : null) : null;
}
function wordRows(c) {
  const s = c.said || {}, desc = Array.isArray(s.desc) ? s.desc.join(", ") : s.desc;
  return [{ k: "Product description", v: desc }, { k: "Ships to", v: s.shipTo, open: 1 }, { k: "The agent's note to the factory, in plain words", v: (c.options || {}).asks, open: 1 }, { k: "Note to the factory", v: s.remark },
    { k: "About the program, for the factory's engineer", v: (((c.options || {}).program || {}).how || []).join(" ") }].filter(r => r.v);
}
// Where the owner orders by hand: each file and choice in the order the shop's pages ask for them, in the shop's own words (jlc-cart's cart_fill.mjs uploads and presses the same ones). The shop's page is in English, so its words stay as they are.
function handRows(c) {
  const o = c.options || {}, s = c.said || {}, both = o.side === "Both", desc = Array.isArray(s.desc) ? s.desc.join(" / ") : s.desc, row = (k, name, v, before, after) => {
    if (!v) return null;
    const said = h("span", { translate: "no" }, name ? [name, ": ", h("b", null, String(v))] : v);
    return { k, v: before || after ? h("span", null, before ? [before, h("br")] : null, said, after ? [h("br"), after] : null) : said };
  };
  return [
    { k: "The board's files", v: "Upload gerber.zip at the top of the page, and wait until the page shows the board's size." },
    row("Boards", "PCB Qty", o.qty), row("Surface finish", "Surface Finish", o.finish), row("Inner copper", "Inner Copper Weight", o.inner),
    row("Stackup", "Layer Stackup", o.stackup, h("span", { translate: "no" }, "Specify Stackup", ": ", h("b", null, "Yes")), "If a window opens, pick it there and press Confirm."),   // the shop shows its layups only after that Yes
    row("Via covering", "Via Covering", o.via), row("Smallest via", "Min via hole size/diameter", o.minVia), row("Note to the factory", "PCB Remark", s.remark, null, "If you don't see it, open Advanced Options."),
    { k: "Assembly", v: "Turn on PCB Assembly. More choices open below it." }, row("Kind of assembly", "PCBA Type", o.type), row("Parts go on", "Assembly Side", both ? "Both Sides" : `${o.side} Side`), row("Assembled", "PCBA Qty", o.pcbaQty),
    row("Program file", "Function test", (o.program || {}).file && "Yes", null, "Then upload program.zip in that same row. The program, a picture of the board and how to load it are all in there. If you don't see the row, open the Advanced Options under PCB Assembly."),
    { k: "The parts' files", v: "Press NEXT until the page asks for two files. Put bom.csv in the first box and cpl.csv in the second. Then press Process BOM & CPL." },
    row("Parts to leave unticked", "", (o.dnp || []).join(", "), null, "The page lists the parts next. Take the tick off these. If it asks about them, press Do not place."), row("Product description", "", desc, null, "The last page before the cart asks for this."),
  ].filter(Boolean);
}
/** The packed order's own files, one press each: /api/orders/file in dash.py hands over only the package this card shows. */
const packFiles = o => ["gerber.zip", "bom.csv", "cpl.csv", ...(((o.cart.options || {}).program || {}).file ? ["program.zip"] : [])].map(f => h("a", { class: "btn", "data-size": "s", href: "/api/orders/file?" + new URLSearchParams({ id: o.id, pack: o.cart.pack, file: f }), download: f }, h("span", null, "Save"), " ", h("span", { translate: "no" }, f)));
const byHand = o => section({ title: "How to order it at the shop", key: "cart-hand", level: "3" }, h("div", { class: "cart-said" },
  plain("You order this one by hand. Save these files first. The list below says where each one goes."), h("div", { class: "frow", "data-key": "cart-files" }, packFiles(o)),
  plain("Then open the shop and do this from top to bottom. Leave everything else there as it is. The agent picked this for your board. If you're not sure about something, ask the agent before you pay."), defs(handRows(o.cart))));
/** Open: what the owner can judge. Closed: the factory's own words, which filled the card with terms a first owner didn't know (owner test, run 5). */
function words(o, hand) {
  const c = o.cart, all = wordRows(c), asks = all.filter(r => r.open), rows = all.filter(r => !asks.includes(r)), deep = factRows(c).filter(r => r.deep);
  return [asks.length ? h("div", { class: "cart-said", "data-key": "cart-asks" }, defs(asks)) : null,
    hand ? byHand(o) : rows.length || deep.length ? section({ fold: true, key: "cart-said-" + o.id, title: "What the factory gets, in its own terms" }, h("div", { class: "cart-said" },
      rows.length ? plain("The agent wrote the notes and picked the choices. They go to the factory with your order. If you know one is wrong, don't pay, and tell the agent. If you can't tell, ask the agent.") : null, defs([...rows, ...deep]))) : null];
}

// The module that fills the cart, before Chrome and the sign-in: without it neither is any use. An old one comes up to date with the Hive's own update.
function moduleStep(o, v, reload) {
  const all = v.cart.module, m = all || o.cart.module, old = m.is === "old", busy = v.cart.busy === "module" || m.busy;   // the order's own: the module fills a cart but can't send this board's program
  if (busy) return line(old ? "Updating. This can take a few minutes, and this page may reconnect." : "Adding the JLCPCB module…", null, "cart-module");
  return h("div", { class: "stack cart-step", "data-key": "cart-module" },
    m.err ? line(old ? "The Hive looked for updates, but its JLCPCB module is still the old one. Ask an agent what holds it back." : "The JLCPCB module couldn't be added.", "bad") : null,
    m.err && !old ? h("p", { class: "field-h", translate: "no" }, m.err) : null,
    m.err ? null : plain(old ? all ? "This Hive's JLCPCB module is too old to fill a cart. Update the Hive to get the new one." : "This Hive's JLCPCB module can't send the board's program to the factory. Update the Hive to get the new one." : "To fill the cart, the Hive needs the JLCPCB module."),
    h("div", { class: "frow" }, button(m.err ? "Try again" : old ? "Update the Hive" : "Add the module", () => press(o.id, { do: "module" }, reload), { size: "s", kind: "primary", disabled: !!v.cart.busy })));
}

function chrome(o, v, reload) {
  const c = v.cart.chrome || {}, f = c.fetch, go = label => button(label, () => press(o.id, { do: "chrome" }, reload), { kind: "primary", size: "s", busy: v.cart.busy === "chrome" });
  if (v.cart.busy === "chrome") return line(f && f.t === "checking" ? "Checking the download…" : f && f.t === "trying" ? "Trying Chrome out…" : f && f.of ? `Getting Chrome: ${mb(f.done)} of ${mb(f.of)} MB` : "Getting Chrome…", null, "cart-chrome");
  const err = f && f.t === "error" ? FETCH[f.code] || "Chrome didn't start." : "";
  return h("div", { class: "stack cart-step", "data-key": "cart-chrome" },
    err ? line(err, "bad") : plain(c.bytes ? `To fill the cart, the Hive needs its own Chrome. It's a ${mb(c.bytes)} MB download.` : "To fill the cart, the Hive needs its own Chrome."),
    f && f.names && f.names.length ? plain(f.names.join(", ")) : null,
    f && f.switched_off ? plain("Someone switched this off on this computer. Ask whoever looks after it.") : null,
    f && f.fix ? [f.placed ? plain("This was already run here, and Chrome still can't start. You can run it once more, or ask Hive support:")
        : plain("Run this in a terminal on this computer. It asks for the admin password:"), cmd(f.fix)] : null,
    h("div", { class: "frow" }, go(err ? "Try again" : "Get Chrome")));
}

// The cart's total is the factory's, in US dollars, and leaves things out: the agent's `rest` and `apart` (core/cartpack.py) are in the card's money, and `usd` is what a
// dollar costs in it. So the card adds one total in the owner's money (owner test, run 4; the fourth cold reader still had to add two currencies and the case).
const restOf = c => { const l = (c.options || {}).rest; return Array.isArray(l) ? l.filter(x => x && x.what && typeof x.cost === "number") : []; };
const apartOf = c => { const l = (c.options || {}).apart; return Array.isArray(l) ? l.filter(x => x && x.what && typeof x.cost === "number") : []; };   // what else the finished thing needs, such as the case
const SIGN = { US$: "USD", CA$: "CAD", A$: "AUD", "€": "EUR", "£": "GBP" }, BAKE = 8;   // US$, on a board we tried
const BILLED = "We don't know yet if the factory's price at checkout has baking in it. If checkout offers Review Before Payment, choose it, and look for baking in the final price. If baking isn't in that price, the factory may still bill you for it later. Look for that bill at your order on the factory's page and in your email.";   // nobody has paid for a baked order yet, and the factory's help pages don't name baking (28 December). What they do say: projects/goal-to-board/g10fa/program-box.md, "The later bill"
function sums(o) {
  const c = o.cart, r = c.run || {}, t = String(o.total || ""), at = t.search(/[0-9]/), cur = t.slice(0, at), usd = (c.options || {}).usd, rate = SIGN[cur] === r.currency ? 1 : r.currency === "USD" ? usd : 0;
  const all = at < 0 ? NaN : parseFloat(t.slice(at).replaceAll(",", "")), inCart = all - restOf(c).reduce((n, x) => n + x.cost, 0), about = n => cur + new Intl.NumberFormat(LOC, { maximumFractionDigits: 0 }).format(n);
  if (!restOf(c).length || !(inCart > 0)) return null;
  if (!(rate > 0 && r.total > 0)) return { old: true, about, all: about(all), list: [["What's in the cart", inCart, "the agent's guess before the factory gave the price above"], ...restOf(c).map(x => [x.what, x.cost, x.why])] };   // packed before there was a rate
  const list = [["This cart", r.total * rate, rate === 1 ? null : `${money(r.total, r.currency)}, with a US dollar at ${cur}${usd}`], ...(r.baking && usd > 0 ? [["Baking", BAKE * usd, "a guess, because the cart's total leaves it out"]] : []),
    ...restOf(c).map(x => [x.what, x.cost, x.why]), ...apartOf(c).map(x => [x.what, x.cost, "you order it separately, and this price has its shipping and tax in it"])].map(x => [x[0], Math.round(x[1]), x[2]]);
  return { list, about, all: about(list.reduce((n, x) => n + x[1], 0)) };
}
/** What stands beside the shop's name: once the cart is full, the one total under it, not the older estimate. */
export const priceOf = o => { const s = (o.cart.run || {}).state === "filled" ? sums(o) : null; return s && !s.old ? `about ${s.all} in all` : `${o.total}, the agent's estimate`; };
/** The agent's own words on the card. Once the cart is full, the clause that is nothing but the older price as its estimate goes: the page's one total stands above it (owner test,
 *  run 8: "about CA$344 in all" over "CA$179.43 is my estimate for everything"). Only a whole clause of that one shape: any other may hold a limit to stop at, so it stays. */
const PRICE = /^(?:\0 is my (?:estimate|guess)(?: for everything)?|my (?:estimate|guess)(?: for everything)? is \0)(?:, (?:tax|shipping|tax and shipping|shipping and tax) included)?[.;!]?\s*$/i;   // \0 stands for the card's price
export function noteOf(o) {
  const why = String(o.why || ""), s = o.cart && (o.cart.run || {}).state === "filled" ? sums(o) : null, bare = t => t.replace(/(\d),(?=\d{3})/g, "$1").replace(/(\d)\.00(?!\d)/g, "$1"), was = bare(String(o.total || ""));
  if (!s || s.old || !was) return why;
  let out = "", cut = false;
  for (const c of why.match(/[^]*?[.;!?](?:\s+|$)|[^]+$/g) || []) {
    if (PRICE.test(bare(c).replaceAll(was, "\0"))) { out = out.replace(/;(\s*)$/, ".$1"); cut = true; continue; }
    out += cut ? c[0].toUpperCase() + c.slice(1) : c; cut = false;
  }
  return out.trim();
}
function whole(o) {
  const s = sums(o), row = (what, v, why) => h("li", null, h("span", null, what), ": ", h("b", null, v), why ? [", ", h("span", null, why)] : null);
  if (!s) return plain("This isn't everything you'll pay. Shipping, tax and work this app can't order come on top.", "cart-rest");
  return h("div", { "data-key": "cart-rest" }, plain(s.old ? "This isn't everything you'll pay. The agent's estimate of the whole cost:" : "What you'll pay in all. The cart's price is the factory's, and the others are the agent's estimates:"),
    h("ul", { class: "order-items" }, s.list.map(x => row(x[0], s.about(x[1]), x[2])), row("All together", s.all)));
}

// The lines the owner sends the agent, ready to paste into the conversation.
function askAgent(o, list) {
  const text = [(o.items || []).join(", "), tr("Do these parts fit on my board? The parts list doesn't name them exactly, so the factory picked. If one doesn't fit, or you can't tell, name the exact part and pack the order again."), ...list.map(u => `${u.names.join(", ")}: ${u.match || tr("not known, and maybe missing")}`)].filter(Boolean).join("\n");
  return h("div", { class: "frow" }, copier("Copy the question", text), talk(o));
}
// The button hands the program over with the order: the factory's "Function test" takes a zip (projects/goal-to-board/g10fa/program-box.md). Its total leaves the loading out
// ("determined and paid after review"), so the card says who tells the price and what to do about a no.
function program(o) {
  const p = (o.cart.options || {}).program || {}, li = (...x) => h("li", null, ...x);
  return p.file ? h("div", { class: "stack", "data-key": "cart-program" }, plain("The program. The board does nothing until a program is on it, so it goes to the factory with your order. You don't send anything."),
    h("ol", { class: "order-steps" }, li("If checkout offers Review Before Payment, choose it. The factory looks at the program first, and you pay one final price with loading in it. When that price is ready, your order on the factory's page says Awaiting Payment. Pay within 7 days, because the factory holds your parts only that long."),
      li("If checkout doesn't offer it, the factory tells you after you order what loading costs, and you pay that separately. We haven't seen that bill yet, so look for it both at your order on the factory's page and in your email. The list above has the agent's guess."),
      li(h("span", null, "If the factory says it can't load it, tell the agent. It can help you put the program on from your own computer."), " ", talk(o)),
      li(h("span", null, "The factory may email you a video of the first board running the program. The order waits until you answer. The video should show this:"), " ", h("b", null, p.shows || ""), h("p", null, "If it shows that, answer that the board works. If it doesn't, or you can't tell, don't say yes. Give the video to the agent in the conversation. The agent writes your answer.")))) : null;
}
// What else the finished thing needs, such as the case: when to order it, and what to pick there, or the card on this page that says so.
/** The agent's words for a shop's page, one sentence a step: a beginner read a string of settings as one sentence and lost their place (goal-to-board run 8). */
export const steps = how => (t => !t ? [] : /^1[.)]\s/.test(t) ? [t] : t.split(/(?<=[.!?])(?<!\b(?:[Aa]pprox|vs|[Ii]ncl|e\.g|i\.e)\.)\s+(?=\p{Lu})/u))(String(how || "").trim());
const howTo = x => [(n => n.length > 1 ? [h("p", null, h("span", null, "What to order there, in the agent's words:")), h("ol", { class: "order-steps" }, n.map(s => h("li", null, lit(s))))] : h("p", null, h("span", null, "What to order there, in the agent's words:"), " ", h("span", null, lit(x.how))))(steps(x.how)), h("p", null, h("span", null, "When:"), " ", h("span", null, lit(x.when)))];
function besides(o, v) {
  const said = apartOf(o.cart), near = (v.orders || []).filter(x => x.id !== o.id && o.thread && x.thread === o.thread && !over(x) && BUY.has(x.state)), of = x => near.find(y => y.id === x.order), rest = near.filter(x => !said.some(y => y.order === x.id));
  const go = x => h("a", { href: "#orders", onclick: e => { e.preventDefault(); const c = document.querySelector(`[data-key="order-${x.id}"]`); if (c) c.scrollIntoView({ block: "center" }); } }, [(x.items || []).join(", "), x.shop, x.total].filter(Boolean).join(" · "));
  return said.length || rest.length ? h("div", { "data-key": "cart-apart" }, said.length ? [plain("What you order separately, outside this cart:"), h("ul", { class: "order-items" }, said.map(x => h("li", null, h("b", null, x.what), howTo(x), of(x) ? h("p", null, h("span", null, "Its card is on this page:"), " ", go(of(x))) : null)))] : null,
    rest.length ? [plain("The other orders for this are cards on this page:"), h("ul", { class: "order-items" }, rest.map(x => h("li", null, go(x))))] : null) : null;
}
/** The files the card's words name, one press each: a shop that prints a case wants them before anything else (order_files in dash.py). */
export const takeFiles = o => over(o) || !(o.files || []).length ? null : h("div", { class: "stack", "data-key": "order-files" }, plain(o.files.length > 1 ? "Save these files first. The shop's page asks you to upload them. Give it all of them at once." : "Save this file first. The shop's page asks you to upload it."),
  h("div", { class: "frow" }, o.files.map(f => h("a", { class: "btn", "data-size": "s", href: f.url, download: f.name }, h("span", null, "Save"), " ", h("span", null, f.name)))));
/** The open cards with a board that isn't ordered yet above the cards for its other parts: those its package names, and those from the same conversation. The board moves, and only up.
 *  When its package says another of those cards goes first (`first`, core/cartpack.py), that card then moves up to stand just above the board: run 9's chat said "Order this first: the smart plug". */
export function boardFirst(list) {
  const out = [...list], boards = list.filter(o => o.cart && BUY.has(o.state));
  for (const b of boards) {
    const named = apartOf(b.cart).map(x => x.order), at = out.indexOf(b);
    const i = out.findIndex(o => !o.cart && (named.includes(o.id) || (!!b.thread && o.thread === b.thread)));
    if (i >= 0 && i < at) out.splice(i, 0, ...out.splice(at, 1));
  }
  for (const b of boards) {      // after every board stands: a second board's own move up would otherwise lift it over the first board and its plug
    const f = out.findIndex(o => o.id === (b.cart.options || {}).first && !o.cart && BUY.has(o.state) && apartOf(b.cart).some(x => x.order === o.id)), to = out.indexOf(b);
    if (f > to) out.splice(to, 0, ...out.splice(f, 1));
  }
  return out;
}
/** On the case's own card: what to order at that shop, from the board's package that names this card. */
export function orderedWith(o, v) {
  for (const b of over(o) ? [] : v.orders || []) for (const x of b.cart && !over(b) ? apartOf(b.cart) : []) if (x.order === o.id)
    return h("div", { class: "stack", "data-key": "order-how" }, BUY.has(o.state) && (v.orders || []).some(c => c.cart && BUY.has(c.state) && (c.cart.options || {}).first === o.id && apartOf(c.cart).some(y => y.order === o.id)) ? h("p", { class: "field-h", "data-key": "order-first" }, h("b", null, "Order this one before the board.")) : null, howTo(x), plain("Its shipping and tax are in the price above, the agent's estimate.", "order-taxed"), h("p", { class: "field-h" }, h("span", null, (s => s && !s.old)(((b.cart.run || {}).state === "filled" && sums(b)) || null) ? "It goes with this order, whose total already counts it:" : "It goes with this order. That order's price doesn't count this one, so you pay both:"), " ", h("span", null, (b.items || []).join(", "))), talk(o));
  return null;
}
const copier = (label, text) => button(label, (e, b) => copyText(text).then(() => { b.textContent = tr("Copied"); }, x => { b.textContent = x.message; }), { size: "s" });
const talk = o => o.thread ? h("a", { href: threadHref(o.thread) }, "Open the conversation") : null;

function filled(o, v, r, again) {
  const list = (r.unchecked || []).filter(u => u && Array.isArray(u.names)), unseen = (r.unseen || []).filter(k => NEEDS_LOOK[k]), opts = o.cart.options || {}, after = Array.isArray(opts.after) ? opts.after : [];   // what is left to the owner (core/cartpack.py)
  return h("div", { class: "stack cart-step", "data-key": "cart-filled" },
    h("p", { class: "cart-total" }, h("span", null, "In your cart"), " ", h("b", null, money(r.total, r.currency))),
    r.baking ? plain("Some parts soak up damp from the air, and that can break them when they're soldered. So the factory dries them in an oven first, called baking, and charges for it. That isn't in this total. It was about US$8 on a board we tried.") : null,
    r.baking ? plain(BILLED, "cart-billed") : null,
    whole(o),
    besides(o, v),
    list.length ? h("div", { "data-key": "cart-unchecked" }, plain("The parts list doesn't say exactly which part goes here, so the factory picked. You don't have to judge that yourself. Before you pay, send these lines to the agent and ask if each part fits:"),
      h("ul", { class: "order-items" }, list.map(u => h("li", null, u.names.join(", "), ": ", h("span", null, u.match || "the app can't tell what the factory picked. If it picked nothing, this part will be missing from your board")))), askAgent(o, list), plain("If one doesn't fit, or the agent can't say, don't pay. Take the order out of the cart, and ask the agent to name the exact part and pack it again."), plain("The agent packs it again on this same card. Read what changed, press Use the new version if you see it, then press Fill it again.")) : null,
    unseen.length ? h("div", { "data-key": "cart-unseen" }, plain("The app made these choices on the factory's form, but the cart doesn't show them. If you see one on the factory's pages, it should say:"),
      h("ul", { class: "order-items" }, unseen.map(k => h("li", null, h("span", null, NEEDS_LOOK[k]), ": ", h("b", null, k === "program" ? "Yes" : String(opts[k] || (o.cart.said || {})[k] || "–"))))), plain("If one says something else, don't pay, and ask the agent. If you don't see them, you can go on.")) : null,
    program(o),
    h("div", { class: "frow" }, pays(v.cart.url), again("Fill it again", "quiet")), plain("Press Fill it again only if the agent packed the order again or your cart is empty. It adds the order a second time, so take the old one out first, or you pay twice.", "cart-refill"),
    after.length ? h("div", { "data-key": "cart-after" }, plain("What you do after you pay, in the agent's words:"), h("ul", { class: "order-items" }, after.map(x => h("li", null, String(x)))), talk(o)) : null);
}

// The agent can pack its order again while the card is open. The hash covers what is sent, so the press waits until the person has seen what changed.
const SEEN = {};   // order: the cart as it was first shown on this page
const rows = c => [...factRows(c), ...wordRows(c), { k: "Not in the cart's total", v: restOf(c).map(x => `${x.what} ${x.cost}, ${x.why}`).join("; ") }, { k: "What you order separately", v: apartOf(c).map(x => `${x.what} ${x.cost}. ${x.how} ${x.when}`).join(" ") }, { k: "A US dollar costs", v: (c.options || {}).usd }, { k: "After you pay", v: ((c.options || {}).after || []).join(" ") }, { k: "What the factory's video should show", v: ((c.options || {}).program || {}).shows }, { k: "Why parts are left off", v: (c.options || {}).off }];
function changes(was, now) {
  const a = rows(was), b = rows(now), of = (l, k) => (l.find(x => x.k === k) || {}).v;
  return [...new Set([...a, ...b].map(x => x.k))].filter(k => of(a, k) !== of(b, k)).map(k => ({ k, v: `${of(a, k) || "–"} → ${of(b, k) || "–"}` }));
}
function changed(o, was, ctx) {
  const l = changes(was, o.cart);
  return h("div", { class: "stack cart-step", "data-key": "cart-changed" }, line("The agent changed this order after you opened it.", "warn"),
    l.length ? defs(l) : plain("The board's files are different now."),
    h("div", { class: "frow" }, button("Use the new version", () => { SEEN[o.id] = o.cart; ctx(); }, { size: "s", kind: "primary" })));
}

/** What stands in the button's place on a card that can fill a cart. shop: the plain link to the factory, for a Hive that can't. */
export function cartBlock(o, v, shop, reload) {
  const c = o.cart, V = v.cart, r = c.run || {}, mine = P.oid === o.id, maybe = r.maybe || r.state === "filled" || r.code === "already";
  const was = SEEN[o.id] = SEEN[o.id] || c;
  const fill = () => press(o.id, { id: o.id, pack: c.pack }, reload);
  const again = (label, kind = "primary") => button(label, () => maybe ? confirm({ title: "Fill the cart again?", ok: "Fill it again",
    body: ["This order may already be in your cart. Look there first, and take the old one out, so you don't pay twice."], onOk: () => { fill(); } }) : fill(), { size: "s", kind, busy: V.busy === "fill", disabled: !!V.busy });
  const signin = text => h("div", { class: "stack cart-step", "data-key": "cart-signin" }, text, h("div", { class: "frow" },
    button("Sign in to JLCPCB", () => openView("jlc", "JLCPCB", reload), { size: "s", kind: "primary", disabled: !!V.busy }), maybe ? pays(V.url, null) : null));
  const inCart = maybe && r.state !== "filled" ? line("This order may already be in your cart. Look there before you try again.", "warn", "cart-maybe") : null;
  const bake = maybe && r.baking ? plain("Some parts soak up damp from the air, and that can break them when they're soldered. So the factory dries them in an oven first, called baking, and charges for it. The cart's total may leave that out.", "cart-bake") : null, billed = bake ? plain(BILLED, "cart-billed") : null;   // the filled cart says its own, under its total
  const failed = r.state === "failed" ? line(WHY[r.code] || "The cart wasn't filled. Something went wrong on this computer.", "bad", "cart-failed") : null;
  const files = takeFiles(o);   // the 3D files its words name: only where the owner orders by hand
  const hand = !!(V.why && shop && !(c.old && r.state !== "running"));
  let step;
  if (c.old && r.state !== "running") step = [line(c.old === "gone" ? "The app can't find the board this order was made from, so it can't tell if the files are still right. Ask the agent to prepare the order again." : WHY.design, "warn", "cart-old"), maybe ? line("The older board may already be in your cart. Take it out there before you pay.", "warn", "cart-old-in") : null,
    h("div", { class: "frow" }, talk(o), maybe ? pays(V.url, null) : null)];
  else if (V.setup) step = [plain("The Hive can put this order in your JLCPCB cart. You set that up once, in Settings.", "cart-setup"),
    h("div", { class: "frow" }, h("a", { class: "btn", "data-size": "s", href: "#settings/buying" }, "Set it up"), files ? null : shop), files, files && shop ? h("div", { class: "frow" }, shop) : null];
  else if (V.why) step = [plain(cap(V.why) + ".", "cart-why"), newHive(V.why), files, shop ? h("div", { class: "frow" }, shop) : null];
  else if (r.state === "running") step = line("Filling your cart. It takes a few minutes, and you can leave this page.", null, "cart-running");
  else if (was.pack !== c.pack) step = [inCart, bake, billed, changed(o, was, reload), maybe ? h("div", { class: "frow" }, pays(V.url, null)) : null];
  else if (r.state === "filled") step = filled(o, v, r, again);
  else if (V.module || c.module) step = [inCart, bake, billed, moduleStep(o, v, reload), maybe ? h("div", { class: "frow" }, pays(V.url, null)) : null];
  else if (!(V.chrome || {}).have) step = [failed, inCart, bake, billed, chrome(o, v, reload)];
  else if (!V.signed || r.state === "signed-out") step = [inCart, bake, billed, signin(r.state === "signed-out" ? line("JLCPCB signed the Hive out. Sign in again, then fill the cart.", "bad") : plain("Sign in to JLCPCB once. Then this app can put the order in your cart."))];
  else step = [failed, inCart, bake, billed, failed || inCart ? null : plain("This puts the order in your JLCPCB cart. You check it there and pay."),
    failed || inCart || !((c.options || {}).program || {}).file ? null : plain("The program file tells the board what to do. It goes to the factory with the order. The cart's total doesn't include putting it on the boards. The factory tells you that price later.", "cart-then"),
    h("div", { class: "frow" }, again(failed ? "Try again" : "Fill my cart"), maybe ? pays(V.url, null) : null)];
  return h("div", { class: "order-cart", "data-key": "cart-" + o.id },
    defs(factRows(c).filter(r => !r.deep || hand && r.k === "Layers")), factNotes(c), words(o, hand),
    h("div", { class: "cart-do", "data-key": "cart-do" }, step, maybe && r.state !== "filled" && !c.old ? program(o) : null,
      mine && P.err && !c.old ? line(cap(P.err) + ".", "bad", "cart-err") : null,
      V.busy === "fill" && r.state !== "running" && !V.why ? plain("Another cart is being filled now.", "cart-other") : null,
      V.kept && V.busy !== "signout" ? h("div", { class: "frow cart-out" }, signOutButton(V.busy === "fill", x => { P.oid = o.id; P.err = ""; P.said = x; reload(); })) : null,
      mine && P.said ? signedOut(P.said) : null));
}
