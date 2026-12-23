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
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "Trabajo que no puede seguir hasta que actúes, primero lo que más detiene. Cada uno se abre en su conversación, en ese mensaje.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "Los agentes quieren tu opinión y el trabajo sigue mientras tanto. Primero lo que más detiene; cada uno se abre en su mensaje.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "Fuera de la cuenta: lo que viene después, en el mismo orden. Responde a una de arriba y sube la siguiente.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "Aplazado y fuera de la cuenta. Lo que pusiste aquí se queda hasta que lo recuperes; lo que puso un agente vuelve cuando le toca.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "Lo que te espera, primero lo que más detiene: cada cosa se abre en su conversación, en ese mensaje.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "Lo que te espera, primero lo que más detiene; debajo está cada intercambio que tuviste",
  "What waits on you, what holds up the most first, each in its conversation": "Lo que te espera, primero lo que más detiene, cada cosa en su conversación",
  "What waits on it": "Lo que depende de ello",
  "Order: by what waits on it, or by focus": "Orden: según lo que depende de ello, o por enfoque",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} ${n === "1" ? "bloqueado por ti" : "bloqueados por ti"}`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} quieren tu opinión`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${a} al frente, ${b} después, en ${c} ${c === "1" ? "conversación" : "conversaciones"}`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n} más, en el mismo orden`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} ${n === "1" ? "cosa te espera" : "cosas te esperan"}, primero lo que más detiene.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Tomada por la misma que apartaste${d ? ` (${d})` : ""}: “${t}”` : `Tomada por la misma que apartó ${w}${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
