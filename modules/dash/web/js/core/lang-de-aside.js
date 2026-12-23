// de: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Wohl gerade nicht deine Sache",
  "Not in the count. Each says why; Show again keeps it on your list.": "Nicht mitgezählt. Bei jeder steht, warum; „Wieder anzeigen“ behält sie auf deiner Liste.",
  "Show again": "Wieder anzeigen",
  "Looks done or past": "Scheint erledigt oder vorbei",
  "An agent can do this": "Das kann ein Agent erledigen",
  "Nothing waits on it": "Nichts hängt davon ab",
  "Same as another one here": "Gleich wie eine andere hier",
  "Folded": "Eingeklappt",
  "It looked like it isn't yours to do now": "Es sah so aus, als wäre das gerade nicht deine Sache",
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "Arbeit, die erst weitergeht, wenn du handelst; zuerst, was am meisten aufhält. Jede öffnet sich in ihrer Unterhaltung, bei dieser Nachricht.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "Agenten hätten gern deine Meinung, die Arbeit läuft inzwischen weiter. Zuerst, was am meisten aufhält; jede öffnet sich bei ihrer Nachricht.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "Nicht mitgezählt: was als Nächstes kommt, in derselben Reihenfolge. Beantworte oben eine, und die nächste rückt nach.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "Auf später verschoben und nicht mitgezählt. Was du hierher gelegt hast, bleibt, bis du es zurückholst; was ein Agent hierher gelegt hat, kommt zurück, wenn es an der Reihe ist.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "Was auf dich wartet; zuerst, was am meisten aufhält: Jedes öffnet sich in seiner Unterhaltung, bei dieser Nachricht.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "Was auf dich wartet; zuerst, was am meisten aufhält. Darunter steht jeder Austausch, den du hattest",
  "What waits on you, what holds up the most first, each in its conversation": "Was auf dich wartet; zuerst, was am meisten aufhält, jedes in seiner Unterhaltung",
  "What waits on it": "Was davon abhängt",
  "Order: by what waits on it, or by focus": "Reihenfolge: danach, was davon abhängt, oder nach Fokus",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} ${n === "1" ? "hängt an dir" : "hängen an dir"}`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} möchten deine Meinung`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${a} vorn, ${b} danach, in ${c} ${c === "1" ? "Unterhaltung" : "Unterhaltungen"}`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n} weitere, in derselben Reihenfolge`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} ${n === "1" ? "Sache wartet" : "Sachen warten"} auf dich; zuerst, was am meisten aufhält.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Für dieselbe gehalten, die du weggelegt hast${d ? ` (${d})` : ""}: „${t}“` : `Für dieselbe gehalten, die ${w} weggelegt hat${d ? ` (${d})` : ""}: „${t}“`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
