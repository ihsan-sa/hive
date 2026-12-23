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
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "Trabalho que não pode seguir até você agir, primeiro o que mais trava. Cada um abre na sua conversa, naquela mensagem.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "Os agentes gostariam da sua opinião, e o trabalho segue enquanto isso. Primeiro o que mais trava; cada um abre na sua mensagem.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "Fora da contagem: o que vem depois, na mesma ordem. Responda a um acima e o próximo sobe.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "Adiado e fora da contagem. O que você colocou aqui fica até você trazer de volta; o que um agente colocou volta quando chega a vez.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "O que espera por você, primeiro o que mais trava: cada item abre na sua conversa, nessa mensagem.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "O que espera por você, primeiro o que mais trava; abaixo está cada troca que você teve",
  "What waits on you, what holds up the most first, each in its conversation": "O que espera por você, primeiro o que mais trava, cada um na sua conversa",
  "What waits on it": "O que depende disso",
  "Order: by what waits on it, or by focus": "Ordem: pelo que depende disso, ou por foco",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} ${n === "1" ? "bloqueado por você" : "bloqueados por você"}`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} querem a sua opinião`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${a} na frente, ${b} depois, em ${c} ${c === "1" ? "conversa" : "conversas"}`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`Mais ${n}, na mesma ordem`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} ${n === "1" ? "coisa espera" : "coisas esperam"} por você, primeiro o que mais trava.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Tomado como o mesmo que você deixou de lado${d ? ` (${d})` : ""}: “${t}”` : `Tomado como o mesmo que ${w} deixou de lado${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
