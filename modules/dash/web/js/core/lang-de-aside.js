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
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Für dieselbe gehalten, die du weggelegt hast${d ? ` (${d})` : ""}: „${t}“` : `Für dieselbe gehalten, die ${w} weggelegt hat${d ? ` (${d})` : ""}: „${t}“`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
