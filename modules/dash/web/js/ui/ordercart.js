// An order's cart (views/orders.js; GET /api/orders gives v.cart and o.cart, POST /api/orders/cart; class CartRun in dash.py, core/cartrun.py): the person sees what
// the broker counted in the board's files, signs in to the factory, presses Fill my cart, and opens the factory's own cart to pay. Nothing here pays.
// Only the person's own signed-in app is given a cart (the server checks). What the agent wrote stands apart from the buttons and is marked as the agent's.
import { h } from "../core/dom.js";
import { post } from "../core/store.js";
import { LOC } from "../core/format.js";
import { button, cmd, defs } from "./kit.js";
import { confirm } from "./dialog.js";
import { openView, signOutButton, signedOut } from "./shop_signin.js";

const P = { oid: "", err: "", said: null };   // the last press: which card it was on and what the server refused; said: what signing out did
const NEEDS_LOOK = { inner: "inner copper", stackup: "stackup", via: "via covering", minVia: "smallest via", remark: "note to the factory" };
const WHY = {   // core/cartrun.py's codes
  off: "Filling the cart is switched off on this Hive.",
  module: "This Hive's JLCPCB module can't fill a cart yet.",
  moved: "The order's card changed while the cart was being filled, so it stopped.",
  changed: "The order's files or choices changed, so it stopped. Read the card again.",
  busy: "This order's cart was already being filled.",
  options: "This order's choices can't be used. Ask the agent to pack it again.",
  list: "Part of this app is missing, so nothing was sent. Update the Hive.",
  already: "This order is already in your cart.",
  upload: "The factory's page didn't take the files.",
  board: "The factory read another size or number of layers from the files, so it stopped.",
  option: "One of the choices couldn't be made on the factory's page.",
  country: "The country on the factory's page isn't the one on this card. Set it there, then try again.",
  step: "The factory's page wasn't what the app expected. It may have changed.",
  dialog: "The factory's page asked something the app doesn't know, so it stopped.",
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

// The board as the broker counted it in the files themselves, and the choices the cart is filled with.
function factRows(c) {
  const f = c.facts || {}, o = c.options || {}, size = Array.isArray(f.size) && f.size.length === 2 ? f.size.map(x => Math.round(x * 10) / 10).join(" × ") + " mm" : null;
  return [
    { k: "Boards", v: o.qty }, { k: "Assembled", v: o.pcbaQty }, { k: "Layers", v: f.layers }, { k: "Size", v: size }, { k: "Parts on each board", v: f.parts },
    { k: "Assembly", v: o.type }, { k: "Parts go on", v: o.side === "Both" ? "Both sides" : o.side }, { k: "Surface finish", v: o.finish }, { k: "Inner copper", v: o.inner },
    { k: "Stackup", v: o.stackup }, { k: "Via covering", v: o.via }, { k: "Smallest via", v: o.minVia }, { k: "Parts left off", v: (o.dnp || []).join(", ") },
  ].filter(r => r.v != null && r.v !== "").map(r => ({ ...r, v: String(r.v) }));
}
function wordRows(c) {
  const s = c.said || {}, desc = Array.isArray(s.desc) ? s.desc.join(", ") : s.desc;
  return [{ k: "Product description", v: desc }, { k: "Ships to", v: s.shipTo }, { k: "Note to the factory", v: s.remark }].filter(r => r.v);
}
function words(c) {
  const rows = wordRows(c);
  return rows.length ? h("div", { class: "cart-said", "data-key": "cart-said" }, plain("The agent wrote these. They go to the factory with your order, so read them first."), defs(rows)) : null;
}

// The module that fills the cart, before Chrome and the sign-in: without it neither is any use. An old one comes up to date with the Hive's own update.
function moduleStep(o, v, reload) {
  const m = v.cart.module, old = m.is === "old", busy = v.cart.busy === "module";
  if (busy) return line(old ? "Updating. This can take a few minutes, and this page may reconnect." : "Adding the JLCPCB module…", null, "cart-module");
  return h("div", { class: "stack cart-step", "data-key": "cart-module" },
    m.err ? line(old ? "The Hive looked for updates, but its JLCPCB module is still the old one. Ask an agent what holds it back." : "The JLCPCB module couldn't be added.", "bad") : null,
    m.err && !old ? h("p", { class: "field-h", translate: "no" }, m.err) : null,
    m.err ? null : plain(old ? "This Hive's JLCPCB module is too old to fill a cart. Update the Hive to get the new one." : "To fill the cart, the Hive needs the JLCPCB module."),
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

function filled(o, v, r, again) {
  const list = (r.unchecked || []).filter(u => u && Array.isArray(u.names)), unseen = (r.unseen || []).map(k => NEEDS_LOOK[k]).filter(Boolean);
  return h("div", { class: "stack cart-step", "data-key": "cart-filled" },
    h("p", { class: "cart-total" }, h("span", null, "In your cart"), " ", h("b", null, money(r.total, r.currency))),
    r.baking ? plain("The factory also charges for baking the parts. That isn't in this total.") : null,
    list.length ? h("div", { "data-key": "cart-unchecked" }, plain("Check these parts before you pay. The parts list has no factory number for them, so the factory picked:"),
      h("ul", { class: "order-items" }, list.map(u => h("li", null, u.names.join(", "), ": ", h("span", null, u.match || "nothing clear"))))) : null,
    unseen.length ? h("div", { "data-key": "cart-unseen" }, plain("The cart doesn't show these. Look at them on the factory's page before you pay:"), h("ul", { class: "order-items" }, unseen.map(x => h("li", null, x)))) : null,
    h("div", { class: "frow" }, pays(v.cart.url), again("Fill it again", "quiet")));
}

// The agent can pack its order again while the card is open. The hash covers what is sent, so the press waits until the person has seen what changed.
const SEEN = {};   // order: the cart as it was first shown on this page
const rows = c => [...factRows(c), ...wordRows(c)];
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
  const bake = maybe && r.baking ? plain("The factory also charges for baking the parts. The cart's total may leave that out.", "cart-bake") : null;   // the filled cart says its own, under its total
  const failed = r.state === "failed" ? line(WHY[r.code] || "The cart wasn't filled. Something went wrong on this computer.", "bad", "cart-failed") : null;
  let step;
  if (V.setup) step = [plain("The Hive can put this order in your JLCPCB cart. You set that up once, in Settings.", "cart-setup"),
    h("div", { class: "frow" }, h("a", { class: "btn", "data-size": "s", href: "#settings/buying" }, "Set it up"), shop)];
  else if (V.why) step = [plain(cap(V.why) + ".", "cart-why"), shop ? h("div", { class: "frow" }, shop) : null];
  else if (r.state === "running") step = line("Filling your cart. It takes a few minutes, and you can leave this page.", null, "cart-running");
  else if (was.pack !== c.pack) step = [inCart, bake, changed(o, was, reload), maybe ? h("div", { class: "frow" }, pays(V.url, null)) : null];
  else if (r.state === "filled") step = filled(o, v, r, again);
  else if (V.module) step = [inCart, bake, moduleStep(o, v, reload), maybe ? h("div", { class: "frow" }, pays(V.url, null)) : null];
  else if (!(V.chrome || {}).have) step = [failed, inCart, bake, chrome(o, v, reload)];
  else if (!V.signed || r.state === "signed-out") step = [inCart, bake, signin(r.state === "signed-out" ? line("JLCPCB signed the Hive out. Sign in again, then fill the cart.", "bad") : plain("Sign in to JLCPCB once. Then this app can put the order in your cart."))];
  else step = [failed, inCart, bake, failed || inCart ? null : plain("This puts the order in your JLCPCB cart. You check it there and pay."),
    h("div", { class: "frow" }, again(failed ? "Try again" : "Fill my cart"), maybe ? pays(V.url, null) : null)];
  return h("div", { class: "order-cart", "data-key": "cart-" + o.id },
    defs(factRows(c)), words(c),
    h("div", { class: "cart-do", "data-key": "cart-do" }, step,
      mine && P.err ? line(cap(P.err) + ".", "bad", "cart-err") : null,
      V.busy === "fill" && r.state !== "running" && !V.why ? plain("Another cart is being filled now.", "cart-other") : null,
      V.kept && V.busy !== "signout" ? h("div", { class: "frow cart-out" }, signOutButton(V.busy === "fill", x => { P.oid = o.id; P.err = ""; P.said = x; reload(); })) : null,
      mine && P.said ? signedOut(P.said) : null));
}
