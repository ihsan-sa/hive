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
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "Lavoro che non può proseguire finché non agisci, prima ciò che blocca di più. Ognuno si apre nella sua conversazione, a quel messaggio.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "Gli agenti vorrebbero il tuo parere e intanto il lavoro va avanti. Prima ciò che blocca di più; ognuno si apre al suo messaggio.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "Fuori dal conteggio: ciò che viene dopo, nello stesso ordine. Rispondi a uno qui sopra e il successivo sale.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "Rimandato e fuori dal conteggio. Quello che hai messo qui resta finché non lo riporti indietro; quello che ha messo un agente torna quando è il suo turno.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "Ciò che ti aspetta, prima ciò che blocca di più: ognuno si apre nella sua conversazione, a quel messaggio.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "Ciò che ti aspetta, prima ciò che blocca di più; sotto ci sono tutti gli scambi che hai avuto",
  "What waits on you, what holds up the most first, each in its conversation": "Ciò che ti aspetta, prima ciò che blocca di più, ognuno nella sua conversazione",
  "What waits on it": "Che cosa ne dipende",
  "Order: by what waits on it, or by focus": "Ordine: per ciò che ne dipende, o per focus",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} ${n === "1" ? "bloccato da te" : "bloccati da te"}`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} vogliono il tuo parere`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${a} davanti, ${b} dopo, in ${c} ${c === "1" ? "conversazione" : "conversazioni"}`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n === "1" ? "Un'altra" : `Altre ${n}`}, nello stesso ordine`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} ${n === "1" ? "cosa ti aspetta" : "cose ti aspettano"}, prima ciò che blocca di più.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Considerata la stessa che hai messo da parte${d ? ` (${d})` : ""}: “${t}”` : `Considerata la stessa che ${w} ha messo da parte${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
