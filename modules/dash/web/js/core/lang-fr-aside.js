// fr: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Sans doute plus pour toi",
  "Not in the count. Each says why; Show again keeps it on your list.": "Hors du compte. Chacune dit pourquoi ; Réafficher la garde dans ta liste.",
  "Show again": "Réafficher",
  "Looks done or past": "Semble fait ou passé",
  "An agent can do this": "Un agent peut le faire",
  "Nothing waits on it": "Rien n'en dépend",
  "Same as another one here": "Identique à une autre ici",
  "Folded": "Replié",
  "It looked like it isn't yours to do now": "Cela ne semblait pas être à toi de le faire maintenant",
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "Travail qui ne peut pas avancer tant que tu n'agis pas, ce qui bloque le plus d'abord. Chacun s'ouvre dans sa conversation, à ce message.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "Des agents aimeraient ton avis, et le travail continue en attendant. Ce qui bloque le plus d'abord ; chacun s'ouvre à son message.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "Hors du compte : la suite, dans le même ordre. Réponds à un élément ci-dessus et le suivant remonte.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "Remis à plus tard et hors du compte. Ce que tu as mis ici y reste jusqu'à ce que tu le ramènes ; ce qu'un agent y a mis revient quand c'est son tour.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "Ce qui t'attend, ce qui bloque le plus d'abord : chaque élément s'ouvre dans sa conversation, à ce message.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "Ce qui t'attend, ce qui bloque le plus d'abord ; chaque échange que tu as eu est dessous",
  "What waits on you, what holds up the most first, each in its conversation": "Ce qui t'attend, ce qui bloque le plus d'abord, chaque chose dans sa conversation",
  "What waits on it": "Ce qui en dépend",
  "Order: by what waits on it, or by focus": "Ordre : selon ce qui en dépend, ou par focus",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} ${n === "1" ? "bloqué par vous" : "bloqués par vous"}`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} veulent votre avis`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${a} devant, ${b} ensuite, dans ${c} ${c === "1" ? "conversation" : "conversations"}`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n} de plus, dans le même ordre`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} ${n === "1" ? "chose t'attend" : "choses t'attendent"}, ce qui bloque le plus d'abord.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Prise pour celle que tu as mise de côté${d ? ` (${d})` : ""} : « ${t} »` : `Prise pour celle que ${w} a mise de côté${d ? ` (${d})` : ""} : « ${t} »`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]} : ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded} : ${x}`],
  ],
};
export default SELF;
