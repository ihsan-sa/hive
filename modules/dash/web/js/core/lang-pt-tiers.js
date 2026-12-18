// pt: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Pause gently": "Pausar com calma",
  "Stop now": "Parar agora",
  "pause gently": "pausar com calma",
  "stop now": "parar agora",
  "pausing gently": "pausando com calma",
  "How": "Como",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "Nada novo começa. Uma mensagem que você escreve ainda inicia um. Retomar continua o trabalho de onde parou.",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "Um agente trabalhando encerra o turno no próximo passo, depois de uma linha sobre onde estava.",
  "All work is pausing gently until you resume it.": "Todo o trabalho está pausando com calma até você retomar.",
  "All work is stopped until you resume it.": "Todo o trabalho está parado até você retomar.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "Para pausar só um foco ou conversa, use o menu dele. Configurações, Níveis de trabalho também pode pausar ou parar um nível sozinho ao chegar a uma parte do uso da semana.",
  "No usage level to pause gently": "Sem limite de uso para pausar com calma",
  "No usage level to stop now": "Sem limite de uso para parar agora",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "Passada esta parte do uso da semana, o nível pausa com calma: os agentes seguem até um bom ponto de parada",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "Passada esta parte do uso da semana, o nível para agora: os agentes encerram o turno no próximo passo",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "Pausar com calma em $1% da semana"],
    [/^Stop now at (\d+)% of the week$/, "Parar agora em $1% da semana"],
  ],
};
