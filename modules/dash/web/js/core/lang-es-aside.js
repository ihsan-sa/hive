// es: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Probablemente ya no es cosa tuya",
  "Not in the count. Each says why; Show again keeps it on your list.": "Fuera de la cuenta. Cada una dice por qué; Mostrar de nuevo la deja en tu lista.",
  "Show again": "Mostrar de nuevo",
  "Looks done or past": "Parece hecho o pasado",
  "An agent can do this": "Un agente puede hacerlo",
  "Nothing waits on it": "Nada depende de esto",
  "Same as another one here": "Igual que otra de aquí",
  "Folded": "Plegado",
  "It looked like it isn't yours to do now": "Parecía que ahora no te toca a ti",
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Tomada por la misma que apartaste${d ? ` (${d})` : ""}: “${t}”` : `Tomada por la misma que apartó ${w}${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
