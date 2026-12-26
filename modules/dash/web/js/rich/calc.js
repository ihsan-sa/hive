// A calc fence: one calculation as a card, the result first, then what went in and where from, the formula, and who checked it.
// It says "Checked by" only when the line names a post written by that agent (or the person) and not by the card's own author;
// a name alone is "Not checked" (aabe2, post 12252026f5e7). The grammar and the rule: calc_parse.js.
import { h, tr, lit } from "../core/dom.js";
import { S, subscribe } from "../core/store.js";
import { threadHref } from "../core/router.js";
import { jump } from "../ui/message.js";
import { codeBlock } from "./code.js";
import { sigOf } from "./math.js";
import { parseCalc, checkOf } from "./calc_parse.js";

const postOf = el => { const m = el && el.closest && el.closest("article.msg"); return m ? S.byId[m.dataset.key] : null; };
const WHY = { name: "No post is named for this check.", self: "The same agent wrote the card and the check.", other: "The post named here is by someone else.", away: "The post with the check isn't loaded here." };
const row = (k, ...v) => h("div", { class: "rc-buy-row" }, h("span", { class: "rc-buy-k" }, tr(k)), h("div", { class: "rc-buy-v" }, ...v));

function postLink(id) {
  const p = S.byId[id]; if (!p) return h("span", { class: "rc-buy-note" }, lit(id));
  return h("a", { class: "ref", "data-kind": "post", "data-post": id, href: threadHref(p.th || p.thread), title: tr("Open the check"),
    onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); jump(id); } }, tr("Open the check"));
}

export function calcCard(code) {
  let d;
  try { d = parseCalc(code); } catch (e) { return codeBlock("calc", null, code); }
  const root = h("div", { class: "rc-buy rc-ca", role: "group", "data-block": "calc", "data-own": "", "data-sig": sigOf(code), "aria-label": `${tr("Calculation")}${d.title ? ": " + d.title : ""}` });
  let shown, drawn;   // as in plan.js: a poll that changes nothing leaves the card alone, a redraw that swapped the inside is painted over
  function paint() {
    const p = postOf(root), c = checkOf(d.checked, id => S.byId[id], p && p.from), key = c.ok + c.why;
    if (key === shown && root.firstChild === drawn) return;
    shown = key;
    root.classList.toggle("rc-buy-good", c.ok); root.classList.toggle("rc-buy-off", !c.ok);
    const by = d.checked && (d.checked.by.toLowerCase() === "person" ? tr("you") : d.checked.by);
    root.replaceChildren(
      h("div", { class: "rc-buy-top" }, h("span", { class: "rc-buy-chip" }, c.ok ? tr("Checked") : tr("Not checked")), h("span", { dir: "auto" }, lit(d.title || tr("Calculation")))),
      h("div", { class: "rc-ca-res" }, d.results.map(r => h("div", {}, h("span", { class: "rc-ca-n" }, lit(r.name)), h("b", { class: "num" }, lit(r.value))))),
      d.inputs.length ? row("Inputs", h("ul", { class: "rc-ca-in" }, d.inputs.map(r => h("li", {}, h("span", {}, lit(r.name), " = ", h("b", { class: "num" }, lit(r.value))), r.from ? h("span", { class: "rc-buy-note" }, lit(r.from)) : null)))) : "",
      row("Formula", h("pre", { class: "rc-ca-f", tabindex: "0" }, lit(d.formula.join("\n")))),
      d.checked ? row(c.ok ? "Checked by" : "The check", by ? h("span", {}, lit(by), " ") : "", d.checked.id ? postLink(d.checked.id) : "", c.why ? h("div", { class: "rc-buy-note" }, tr(WHY[c.why])) : "") : "");
    drawn = root.firstChild;
  }
  paint();
  requestAnimationFrame(paint);   // once in its message it knows who posted it
  let seen = 0; const off = subscribe(w => { if (!w || !w.live) return; if (root.isConnected) { seen = -1; paint(); } else if (seen < 0 || ++seen > 3) off(); });
  return root;
}
