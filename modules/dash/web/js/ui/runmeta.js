// How long an agent's run has gone and how many steps (tool calls) it has taken: " · 29m · 98 steps" (post 120201188aec, the ideas
// list item 3). One helper for every place that names a running agent: its line in the conversation's strip and ⋯ panel, the folded
// head, and the line above the box. a: a live agent (dash.py live(): since, steps). kids: how many helpers it runs, said when they
// have no lines of their own.
import { h, tr } from "../core/dom.js";
import { dur, plural, clock, now } from "../core/format.js";

export function runBits(a, kids = 0) {
  const bits = [];
  if (a && a.since) bits.push(dur(now() - a.since * 1e3));
  if (a && Number.isFinite(a.steps) && a.steps > 0) bits.push(tr(plural(a.steps, "step")));
  if (kids) bits.push(tr(plural(kids, "helper")));
  return bits;
}
export function runMeta(a, kids = 0) {
  const bits = runBits(a, kids);
  return bits.length ? h("span", { class: "meta num cm-line-run", "data-key": "runmeta", title: a.since ? `Running since ${clock(a.since * 1e3)}` : null }, " · " + bits.join(" · ")) : null;
}
