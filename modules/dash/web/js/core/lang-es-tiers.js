// es: the two ways to pause (pause gently, stop now) and a tier's usage levels (ui/worktiers.js), thread 1217194190b6 and product-test, 2026-12-17.
// Same rules as lang-es.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
// "Pausar", "Reanudar" and "nivel" are the words of lang-es-2.js's Settings › Work tiers.
export default {
  "Other work stops with it": "Otros trabajos se paran con él",
  "These jobs are filed in it too. Tick any that should keep going.": "Estos trabajos también están guardados en él. Marca los que deban seguir.",
  "These jobs are filed in it too.": "Estos trabajos también están guardados en él.",
  "Take it back and choose again": "Retirar la respuesta y elegir de nuevo",
  "finishing up": "terminando lo que hace",
  "Pause gently": "Pausar con calma",
  "Stop now": "Parar ya",
  "pause gently": "pausar con calma",
  "stop now": "parar ya",
  "pausing gently": "pausándose con calma",
  "How": "Cómo",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "No empieza nada nuevo. Un mensaje que escribas sigue arrancando uno. Reanudar retoma el trabajo donde se quedó.",
  "An agent at work is told to pause, works on to a good stopping point, then saves and stops (if it is still going after the gentle limit, 30 minutes by default, its turn is ended for it).": "A un agente que está trabajando se le pide que pause: sigue hasta un buen punto para parar, guarda y se para (si sigue después del límite de calma, 30 minutos por defecto, se le termina el turno).",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "Un agente que está trabajando termina su turno en su siguiente paso, tras una línea sobre dónde se quedó.",
  "All work is pausing gently until you resume it.": "Todo el trabajo se está pausando con calma hasta que lo reanudes.",
  "All work is stopped until you resume it.": "Todo el trabajo queda parado hasta que lo reanudes.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "Para pausar solo un foco o una conversación, usa su propio menú. Ajustes, Niveles de trabajo también puede pausar o parar un nivel por sí solo al llegar a una parte del uso de la semana.",
  "No usage level to pause gently": "Sin nivel de uso para pausar con calma",
  "No usage level to stop now": "Sin nivel de uso para parar ya",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "Pasada esta parte del uso de la semana, el nivel se pausa con calma: los agentes siguen hasta un buen punto para parar",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "Pasada esta parte del uso de la semana, el nivel para ya: los agentes terminan su turno en su siguiente paso",
  // an automatic usage pause (core/tiers.py usage_levels) and its Resume: design pass 1218 #1
  "Paused by usage": "En pausa por uso",
  "Resume anyway": "Reanudar igualmente",
  "It runs past its usage level until usage next drops back under it": "Sigue pasado su nivel de uso hasta que el uso vuelva a bajar de él",
  "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under": "el uso pasó el nivel de este grupo, así que no empieza nada nuevo; vuelve a funcionar solo cuando el uso baja de nuevo",
  // design pass 1218 #2, #3: the labels over a tier's stop point and levels, and the Stop now ask
  "Pause gently past": "Pausar con calma a partir de",
  "Stop now past": "Parar ya a partir de",
  // a tier's and a project's own "Stops at" menu, and the lines round it (2026-12-24)
  "No stop": "Sin parada",
  "A stop of its own": "Una parada propia",
  "Its tier's stop": "La parada de su nivel",
  "Automatic pause, name and more": "Pausa automática, nombre y más",
  "Each plan has its own week. With a stop at 60%, new agents in the tier only use plans that are under 60%. Agents already at work carry on, and a sleeping agent still wakes when it gets a message. Give a project its own stop and it gets a tier of its own.": "Cada plan tiene su propia semana. Con una parada en el 60%, los agentes nuevos del nivel solo usan planes que están por debajo del 60%. Los agentes que ya están trabajando siguen, y un agente dormido se despierta igual cuando recibe un mensaje. Dale a un proyecto su propia parada y tendrá un nivel propio.",
  "It follows its tier's stop. Pick one of its own and it moves to a tier of its own, named after it.": "Sigue la parada de su nivel. Elige una propia y pasará a un nivel propio, con su nombre.",
  "it was paused a moment ago. Resume it first.": "se puso en pausa hace un momento. Reanúdalo primero.",
  __patterns: [
    // a usage level's choices and its picker (LEVELS, the levels row)
    [/^Pause gently at (\d+)% of the week$/, "Pausar con calma en el $1% de la semana"],
    [/^Stop now at (\d+)% of the week$/, "Parar ya en el $1% de la semana"],
    [/^Usage level to pause gently for (.+)$/, "Nivel de uso para pausar con calma $1"],
    [/^Usage level to stop now for (.+)$/, "Nivel de uso para parar ya $1"],
    [/^(.+): usage levels saved\.$/, "$1: niveles de uso guardados."],
    // what a pause says once it is set: "Normal is pausing gently until Thu 9:00.", "garden is stopped until you resume it."
    [/^(.+) is (pausing gently|stopped) until you resume it\.$/, (_, n, m) => `${n} ${m === "stopped" ? "queda parado" : "se está pausando con calma"} hasta que lo reanudes.`],
    [/^(.+) is (pausing gently|stopped) until (.+)\.$/, (_, n, m, u) => `${n} ${m === "stopped" ? "queda parado" : "se está pausando con calma"} hasta ${u}.`],
    [/^It pauses gently at (\d+)% of the week's usage, and runs again once usage is back under\.$/, "Se pausa con calma en el $1% del uso de la semana, y vuelve a funcionar cuando el uso baja de ahí."],
    [/^It stops now at (\d+)% of the week's usage, and runs again once usage is back under\.$/, "Para ya en el $1% del uso de la semana, y vuelve a funcionar cuando el uso baja de ahí."],
    [/^It pauses gently at (\d+)% and stops now at (\d+)% of the week's usage, and runs again once usage is back under\.$/, "Se pausa con calma en el $1% y para ya en el $2% del uso de la semana, y vuelve a funcionar cuando el uso baja de ahí."],
    [/^(.+): stop point saved\.$/, "$1: punto de parada guardado."],
    [/^Kept going: (.+)\.$/, "Siguen en marcha: $1."],
  ],
};
