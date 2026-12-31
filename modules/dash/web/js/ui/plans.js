// How your plans are used (POST /api/login-order): all at once, or one after another in the person's own order. One control for both looks of the
// usage page. A click shows at once and saves; a save that fails puts back what the server has and says so.
import { h } from "../core/dom.js";
import { can, post, pollUsage } from "../core/store.js";
import { button } from "./kit.js";
import { weekNow, weeklyStop } from "../core/runout.js";
import { signedOut } from "../core/model.js";

const P = { want: null, busy: false, err: null, said: "" };   // want: what was clicked last, shown until the server has it
const MODES = [
  ["even", "All at once", "Each new agent starts on the plan with the most room left this week, so your plans are used side by side."],
  ["order", "One after another", "Agents start on the first plan that has room, and move to the next when it is used up."]];

/** The saved choice, with the clicks still on their way to the server in front of it. */
export const planUse = U => P.want || U.login_order || { mode: "even", order: (U.logins || []).map(l => l.name) };

async function save(v, redraw) {
  P.want = v; P.err = null; redraw();
  if (P.busy) return;   // the loop below sends the last click, so two saves can't arrive out of order
  P.busy = true;
  try { for (let sent; sent !== P.want;) { sent = P.want; await post("/api/login-order", { mode: sent.mode, order: sent.order }); if (sent === P.want) await pollUsage(true); } }
  catch (e) { P.err = e.message; P.said = ""; }
  finally { P.busy = false; P.want = null; redraw(); }
}

/** Redraw, and give the keyboard back to the button it was on: a row that moves in the list drops it. */
const steady = update => () => {
  const at = document.activeElement, k = at && at.dataset ? at.dataset.po : null; update();
  if (k) requestAnimationFrame(() => { const b = document.querySelector(`[data-po="${CSS.escape(k)}"]`); if (b && b !== document.activeElement && (document.activeElement === document.body || !document.activeElement)) b.focus(); });
};

// Why a plan in the list gets no new agents now; "" when it does (design check 12-30, E3)
const notNow = (l, U) => l.paused ? "paused" : signedOut().has(l.name) ? "signed out" : (weekNow(l) ?? 0) >= weeklyStop(l, U) ? "used up" : "";

/** The control's inside; each look puts it under its own heading. null with fewer than two plans: there is nothing to choose. */
export function planChoice(U, update) {
  const by = new Map((U.logins || []).map(l => [l.name, l])); if (by.size < 2) return null;
  const { mode, order } = planUse(U), names = order.filter(n => by.has(n)), may = can("limits"), redraw = steady(update);
  const move = (i, d) => { const to = [...names], [n] = to.splice(i, 1); to.splice(i + d, 0, n); P.said = `${n} is now number ${i + d + 1} of ${to.length}`; save({ mode, order: to }, redraw); };
  // The first can't go up nor the last down. Such a button stays focusable, so a key pressed once too often does nothing instead of landing on the other button.
  const arrow = (n, i, d) => { const end = i + d < 0 || i + d >= names.length;
    const b = button(`Move ${n} ${d < 0 ? "up" : "down"}`, () => { if (!end) move(i, d); }, { kind: "icon", icon: d < 0 ? "chevron-up" : "chevron-down", cls: "hv-ic po-b" });
    b.dataset.po = (d < 0 ? "up:" : "down:") + n; if (end) b.setAttribute("aria-disabled", "true"); return b; };
  return h("div", { class: "po", "data-key": "po" },
    h("div", { class: "checks cards po-modes", role: "radiogroup", "aria-label": "How your plans are used" }, MODES.map(([k, label, hint]) => h("label", { class: "check", "data-key": "po-" + k },
      h("input", { type: "radio", name: "plan-use", checked: mode === k, disabled: !may, onchange: () => { P.said = ""; save({ mode: k, order: names }, redraw); } }),
      h("span", null, h("span", { class: "po-l" }, label), h("span", { class: "field-h" }, hint))))),
    mode === "order" ? h("ol", { class: "po-list", "data-key": "po-list", "aria-label": "Your plans, first used first" }, names.map((n, i) => h("li", { "data-key": "po:" + n, "data-dim": notNow(by.get(n), U) ? "" : null },
      h("span", { class: "po-n num" }, String(i + 1)), h("span", { class: "po-name", "data-content": "" }, n), by.get(n).plan ? h("span", { class: "meta" }, by.get(n).plan) : null,
      notNow(by.get(n), U) ? h("span", { class: "meta" }, notNow(by.get(n), U)) : null, h("span", { class: "po-grow" }), may ? [arrow(n, i, -1), arrow(n, i, 1)] : null))) : null,
    P.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert", "data-key": "po-err" }, h("span", null, "That wasn't saved, so your plans are used as before."), " ", h("span", null, P.err)) : null,
    h("p", { class: "vh", role: "status", "aria-live": "polite", "data-key": "po-said" }, P.said));
}
