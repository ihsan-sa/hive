// pt: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Provavelmente não é com você agora",
  "Not in the count. Each says why; Show again keeps it on your list.": "Fora da contagem. Cada um diz por quê; Mostrar de novo o mantém na sua lista.",
  "Show again": "Mostrar de novo",
  "Looks done or past": "Parece feito ou passado",
  "An agent can do this": "Um agente pode fazer isso",
  "Nothing waits on it": "Nada depende disso",
  "Same as another one here": "Igual a outro aqui",
  "Folded": "Recolhido",
  "It looked like it isn't yours to do now": "Parecia que isso não cabe a você agora",
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Tomado como o mesmo que você deixou de lado${d ? ` (${d})` : ""}: “${t}”` : `Tomado como o mesmo que ${w} deixou de lado${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
