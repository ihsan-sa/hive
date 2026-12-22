// it: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Probabilmente non tocca a te ora",
  "Not in the count. Each says why; Show again keeps it on your list.": "Fuori dal conteggio. Ognuna dice perché; Mostra di nuovo la tiene nella tua lista.",
  "Show again": "Mostra di nuovo",
  "Looks done or past": "Sembra fatto o passato",
  "An agent can do this": "Può farlo un agente",
  "Nothing waits on it": "Niente dipende da questo",
  "Same as another one here": "Uguale a un'altra qui",
  "Folded": "Ripiegato",
  "It looked like it isn't yours to do now": "Sembrava che ora non toccasse a te",
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Considerata la stessa che hai messo da parte${d ? ` (${d})` : ""}: “${t}”` : `Considerata la stessa che ${w} ha messo da parte${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
