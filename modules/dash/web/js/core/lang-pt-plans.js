// pt: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-pt.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const at = w => w.replace(/(\d+:\d+)$/, (_, c) => (/^0?1:/.test(c) ? "à " : "às ") + c);   // "20:00" or "sex. 20:00"
const WHO = { "Used one after another, your plans": "Usados um após o outro, seus planos", "Used side by side, your plans": "Usados lado a lado, seus planos", "The one plan in use": "O único plano em uso", "Your plan": "Seu plano", "Your plans": "Seus planos" };
export default {
  "How your plans are used": "Como seus planos são usados",
  "All at once": "Todos ao mesmo tempo",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "Cada novo agente começa no plano com mais folga nesta semana, então seus planos são usados lado a lado.",
  "One after another": "Um após o outro",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "Os agentes começam no primeiro plano que tem folga e passam para o próximo quando ele se esgota.",
  "Your plans, first used first": "Seus planos, na ordem em que são usados",
  "That wasn't saved, so your plans are used as before.": "Isso não foi salvo, então seus planos continuam sendo usados como antes.",
  "No run-out time yet: its pace isn't known": "Ainda não dá para saber quando acaba: o ritmo dele não é conhecido",
  "Isn't being used": "Não está sendo usado",
  "Used up until it resets": "Esgotado até reiniciar",
  "None of your plans is being used.": "Nenhum dos seus planos está sendo usado.",
  "Your plan isn't being used.": "Seu plano não está sendo usado.",
  "No run-out time yet: the pace isn't known.": "Ainda não dá para saber quando acaba: o ritmo não é conhecido.",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "O único plano em uso",
  "Your plans have": "Seus planos",
  "one after another": "um após o outro",
  "side by side": "lado a lado",
  "run out": "se esgotaram",
  "the first": "o primeiro",
  "it resets": "reiniciar",
  "they reset, the last one": "reiniciarem, o último",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "Ainda sem histórico: ele se preenche conforme as contas são lidas.",
  "Plans": "Planos",
  "View as a table": "Mostrar como tabela",
  "View as a graph": "Mostrar como gráfico",
  "Work done": "Trabalho feito",
  "How full each plan's week is": "Quanto da semana de cada plano já foi usado",
  "Together": "No total",
  "No work": "Nenhum trabalho",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n} volta primeiro, ${at(w)}.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `Volta por completo ${at(w)}.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `Esgotado até reiniciar, ${at(w)}`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `Acaba ${at(w)} neste ritmo${p ? `, na sua linha de parada de ${p}%` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `Não acaba: sobra cerca de ${p}% quando reiniciar, ${at(w)}`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} ${n === "have" ? "se esgotaram" : "se esgotou"}${w ? `; ${n === "have" ? "o primeiro" : "ele"} reinicia ${at(w)}` : ""}.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => `${WHO[who]} ${n === "run" ? "acabam" : "acaba"} ${at(w)} neste ritmo.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => `${WHO[who]} ${n === "it resets" ? "não acaba" : "não acabam"} neste ritmo: sobra cerca de ${p}% quando ${n === "it resets" ? "reiniciar," : "reiniciarem, o último"} ${at(w)}.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `Nenhuma conta tem folga, então nada novo começa.${l ? ` A primeira a reiniciar é ${l}, em ${d}.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, v, p) => `${one ? `Só ${one} pode` : `${n} de ${m} contas podem`} aceitar novas execuções.${hot ? ` ${hot} ${v === "are" ? "estão" : "está"} em ${p}% do limite de 5 horas.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "Mover $1 para cima"],
    [/^Move (.+) down$/, "Mover $1 para baixo"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 agora é o número $2 de $3"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "O iniciador pode voltar a usar $1. As novas execuções vão para a primeira conta da sua ordem que tem folga."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `Os agentes pararam em ${b}% e voltam a começar ${at(w)}.` : `Os agentes param em ${a}%.`) + ` O que você pede continua até ${s}%.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "Os agentes param em $1%. Esta linha vale para o que você pede."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "$1 a preços de tabela"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "$1 a preços de tabela, últimos 7 dias"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "Trabalho feito: $1 hoje, $2 desde segunda-feira, a preços de tabela da API. Seus planos custam o mesmo, seja qual for este valor."],
    [/^Together (\$[\d.,\s]+)$/, "No total $1"],
    [/^Other (\$[\d.,\s]+)$/, "Outras $1"],
  ],
};
