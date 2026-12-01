// On a demo Hive (its Claude calls go through its owner's login holder, /api/app "demo"), a note under the bar tells whoever opens it that
// the owner can read everything here, and that Claude use comes from the allowance they were given. It stays until put away with its ×
// (banner.js keeps that per browser), so a guest reads it on their first visit.
import { S } from "../core/store.js";
import { h } from "../core/dom.js";
import { banner } from "./banner.js";

export const DEMO_WORDS = "The person who set it up for you can read everything in it: the chats, the files and what the agents do. Claude use comes from the allowance they gave you; Usage shows how much is left.";
/** The demo Hive note for the top bar, or null on any other Hive or once put away. */
export function demoNote() {
  if (!S.app || !S.app.demo) return null;
  return banner({ tone: "info", cls: "demo-note", key: "demo-note", age: false, text: [h("b", null, "This is a demo Hive."), " ", DEMO_WORDS] });
}
