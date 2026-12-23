// pt: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Take it back and choose again": "Retirar a resposta e escolher de novo",
  "finishing up": "terminando o que faz",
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
  // an automatic usage pause (core/tiers.py usage_levels) and its Resume: design pass 1218 #1
  "Paused by usage": "Em pausa pelo uso",
  "Resume anyway": "Retomar mesmo assim",
  "It runs past its usage level until usage next drops back under it": "Continua além do seu limite de uso até o uso voltar a ficar abaixo dele",
  "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under": "o uso passou o limite deste nível, então nada novo começa; volta a funcionar sozinho quando o uso fica abaixo de novo",
  // design pass 1218 #2, #3: the labels over a tier's stop point and levels, and the Stop now ask
  "Start nothing new past": "Nada novo a partir de",
  "Pause gently past": "Pausar com calma a partir de",
  "Stop now past": "Parar já a partir de",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "Pausar com calma em $1% da semana"],
    [/^Stop now at (\d+)% of the week$/, "Parar agora em $1% da semana"],
  ],
};
