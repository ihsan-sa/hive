// Three one-click first jobs for an empty conversation. Each needs nothing from the user's machine, stays small (Sonnet, two agents), and has
// one agent do the work while a second checks it, talking on the board. Clicking only fills the composer: the user reads and edits, then sends.
import { S } from "../core/store.js";
import { h } from "../core/dom.js";
import { button } from "./kit.js";
import { draft, focusComposer } from "./composer.js";

const TEAM = " Keep it light: use two agents on Sonnet, one to do it and one to check it, and have them talk it over on the board.";
export const FIRST_JOBS = [
  ["Explain this computer to me", "Look at this computer (what it is, how much memory and disk space it has, what's installed) and write me a short summary in plain English." + TEAM + " The checker should compare every claim against the machine."],
  ["Plan five easy dinners", "Plan five easy dinners for two people, with one shopping list for all of them." + TEAM + " The checker should make sure the list covers every meal and nothing is hard to cook."],
  ["Write a beginner's guide", "Write a one-page beginner's guide to baking sourdough bread." + TEAM + " The checker should fix anything wrong or unclear."],
];
// A demo Hive (/api/app "demo", with "demo_set" from the modules it was given) shows three first messages for what it was set up to do, so
// a guest who signs in knows what to type. They fit the demo's small allowance as the jobs above do.
export const DEMO_JOBS = {
  hardware: [
    ["Design a small circuit board", "Design a small circuit board that blinks an LED, powered from USB-C. Show me the schematic and the board layout." + TEAM + " The checker should run the design checks and say what still fails."],
    ["Pick parts for a gadget", "I want a gadget that beeps when a houseplant's soil gets dry. Pick the parts with prices and draw how they connect." + TEAM + " The checker should make sure every part is in stock and they work together."],
    ["Model a 3D part", "Design a simple wall hook that holds a 2 kg bag, as a 3D model I can look at here." + TEAM + " The checker should look at the model and check it is strong enough."],
  ],
  research: [
    ["Answer a question with sources", "How much sleep do teenagers need, and what happens when they get less? Write a one-page answer with every claim linked to its source." + TEAM + " The checker should open each source and confirm it says what we claim."],
    ["Compare three options", "Compare the three most popular note-taking apps for a student: price, what each does best, and which you'd pick." + TEAM + " The checker should check each price and claim against the app's own page."],
    ["Sum up what's known", "What has been learned in the last few years about microplastics in drinking water? A short plain-English summary with sources." + TEAM + " The checker should look for anything overstated or out of date."],
  ],
  plain: [
    FIRST_JOBS[1], FIRST_JOBS[2],
    ["Plan a day out", "Plan a relaxed day out in a city I could visit by train, with what to see, where to eat and a rough cost." + TEAM + " The checker should make sure the timings and costs add up."],
  ],
};
/** The three to offer: a demo Hive's for its module set, otherwise the usual ones. */
export const jobsHere = () => S.app && S.app.demo ? DEMO_JOBS[S.app.demo_set] || DEMO_JOBS.plain : FIRST_JOBS;
/** Puts a job in the message box. Words already typed stay, with the job under them (goal-to-board G10d: a press used to wipe them); a job picked before, still as it was, is swapped. */
export function pickJob(text) {
  const d = draft(null); let was = (d.text || "").trimEnd();
  for (const [, t] of jobsHere()) if (was === t || was.endsWith("\n\n" + t)) { was = was.slice(0, -t.length).trimEnd(); break; }
  d.text = was ? was + "\n\n" + text : text;
  focusComposer();
}
/** The row of buttons. Cheap to show: it is only buttons. */
export const firstJobs = () => h("div", { class: "frow", "data-key": "starters", role: "group", "aria-label": "First jobs to try" },
  jobsHere().map(([label, text]) => button(label, () => pickJob(text), { size: "s" })));
/** One quiet line once a first message has gone: the page can be closed. */
export const closeLine = () => h("p", { class: "meta", "data-key": "closeok" }, "You can close this page. Your Hive carries on, and the answer is here when you come back.");
