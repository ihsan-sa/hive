// One way to draw a choice, wherever one is offered: the question panel over the message box, the Needs you card, a waiting row on the home and
// focus pages, and the numbered choices under a message. A full-width row with its letter or number, its words, and what it comes to under them.
import { h, tr, lit } from "../core/dom.js";
import { icon } from "./icons.js";
import { button } from "./kit.js";

/** badge: "A" or an icon node. label and then are the agent's own words (lit) unless ours. on: the one picked. attrs: data-*, title, aria-*. */
export function optRow({ badge, label, then = null, rec = false, on = null, cls = null, onclick, disabled = false, attrs = {}, tail = null }) {
  return h("button", { type: "button", class: ["qp-o", on ? "on" : null, cls], "aria-pressed": on == null ? null : String(!!on), disabled: disabled ? true : null, ...attrs, onclick },
    h("span", { class: "qp-k", "aria-hidden": "true" }, badge),
    h("span", { class: "qp-l" }, h("span", { class: "qp-lab", dir: "auto" }, lit(label), rec ? h("span", { class: "qp-rec" }, tr("Recommended")) : null),
      then ? h("span", { class: "qp-then", dir: "auto" }, lit(then)) : null),
    tail || (on ? icon("check") : null));
}
/** What stands where Approve and Deny were once the approval is given: on its way ("sending") or on the board ("sent"). */
export const approvedSay = state => h("span", { class: "dec-st", role: "status", "data-yes": "", "data-state": state }, icon("check"), h("span", null, `Approved \u00b7 ${state === "sent" ? "Sent" : "Sending\u2026"}`));
/** The last row of every set: an answer in the person's own words. */
export const otherRow = ({ label = null, ...rest }) => optRow({ badge: icon("edit"), label: label || tr("Other"), ...rest });
/** The keyboard in a panel: the up and down arrows go along its rows, and a row's own letter or number presses it. Only with the focus in the panel, so
 *  a letter typed anywhere else never answers. */
export function rowKeys(e, node) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.target.closest("input, textarea")) return;
  const rows = [...node.querySelectorAll(".qp-o:not([disabled])")], at = rows.indexOf(e.target.closest(".qp-o")), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!rows.length) return;
  if (step) { e.preventDefault(); return rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length].focus(); }
  const hit = /^[a-z0-9]$/i.test(e.key) && rows.find(r => r.querySelector(".qp-k").textContent.trim().toUpperCase() === e.key.toUpperCase());
  if (hit) { e.preventDefault(); hit.click(); }
}
/** The – on a panel, and the one line it folds to on the message box; a press on that opens it again. */
export const foldButton = onclick => button("Fold", onclick, { kind: "icon", size: "s", icon: "minus", cls: "qp-min", title: tr("Fold this to one line") });
export const foldLine = (what, onclick, key) => h("button", { type: "button", class: "qp-fold", "data-key": key, "aria-expanded": "false", title: tr("Open it again"), onclick },
  h("span", { class: "qp-fold-t", dir: "auto" }, what), icon("chevron-up"));
