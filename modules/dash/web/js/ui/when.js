// A quiet time for a line: "12m ago", with the exact date and time on hover (title) and for machines (datetime).
import { h } from "../core/dom.js";
import { ago, LOC } from "../core/format.js";

// One formatter, made once: toLocaleString built a new Intl formatter for every <time> on every draw, a top cost on a phone's CPU (k3946).
const EXACT = new Intl.DateTimeFormat(LOC, { dateStyle: "medium", timeStyle: "short" });
export const exact = t => { const d = new Date(t); return isNaN(d) ? "Invalid Date" : EXACT.format(d); };
/** <time> for ms t, or null when there is no time. cls adds a class (e.g. "t"); word goes before it ("updated 12m ago") and on the hover. */
export function when(t, cls, word) {
  if (!t || !isFinite(t)) return null;
  return h("time", { class: ["meta", "when", cls], datetime: new Date(t).toISOString(), title: (word ? word[0].toUpperCase() + word.slice(1) + " " : "") + exact(t) }, word ? word + " " + ago(t) : ago(t));
}
