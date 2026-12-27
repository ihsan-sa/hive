// es: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-es.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
// "Margen", "reiniciarse" and "línea de parada" are the usage page's words in lang-es.js and lang-es-2.js.
const at = w => { const h = c => (/^1:/.test(c) ? "a la " : "a las ") + c; return /^\d/.test(w) ? h(w) : "el " + w.replace(/ (\d+:\d+)$/, (_, c) => " " + h(c)); };   // "20:00" or "vie 20:00"
const WHO = { "Used one after another, your plans": "Usados uno tras otro, tus planes", "Used side by side, your plans": "Usados a la par, tus planes", "The one plan in use": "El único plan en uso", "Your plan": "Tu plan", "Your plans": "Tus planes" };
export default {
  "How your plans are used": "Cómo se usan tus planes",
  "All at once": "Todos a la vez",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "Cada agente nuevo empieza en el plan con más margen esta semana, así que tus planes se usan a la par.",
  "One after another": "Uno tras otro",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "Los agentes empiezan en el primer plan que tenga margen y pasan al siguiente cuando ese se agota.",
  "Your plans, first used first": "Tus planes, en el orden en que se usan",
  "That wasn't saved, so your plans are used as before.": "No se guardó, así que tus planes se siguen usando como antes.",
  "No run-out time yet: its pace isn't known": "Aún no se sabe cuándo se agota: no se conoce su ritmo",
  "Isn't being used": "No se está usando",
  "Used up until it resets": "Agotado hasta que se reinicie",
  "None of your plans is being used.": "No se está usando ninguno de tus planes.",
  "Your plan isn't being used.": "Tu plan no se está usando.",
  "No run-out time yet: the pace isn't known.": "Aún no se sabe cuándo se acaba: no se conoce el ritmo.",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "El único plan en uso",
  "Your plans have": "Tus planes",
  "one after another": "uno tras otro",
  "side by side": "a la par",
  "run out": "se agotan",
  "the first": "el primero",
  "it resets": "se reinicie",
  "they reset, the last one": "se reinicien, el último",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "Aún no hay historial: se llena a medida que se leen las cuentas.",
  "Plans": "Planes",
  "View as a table": "Mostrar como tabla",
  "View as a graph": "Mostrar como gráfico",
  "Work done": "Trabajo hecho",
  "How full each plan's week is": "Cuánto se ha usado de la semana de cada plan",
  "Together": "En total",
  "No work": "Sin trabajo",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n} es el primero en volver, ${at(w)}.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `Vuelve completo ${at(w)}.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `Agotado hasta que se reinicie ${at(w)}`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `Se agota ${at(w)} a este ritmo${p ? `, en su línea de parada del ${p}%` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `No se agota: quedará alrededor del ${p}% cuando se reinicie ${at(w)}`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} ${n === "have" ? "se han" : "se ha"} agotado${w ? `; ${n === "have" ? "el primero " : ""}se reinicia ${at(w)}` : ""}.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => `${WHO[who]} ${n === "run" ? "se agotan" : "se agota"} ${at(w)} a este ritmo.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => `${WHO[who]} ${n === "it resets" ? "no se agota" : "no se agotan"} a este ritmo: quedará alrededor del ${p}% cuando ${n === "it resets" ? "se reinicie" : "se reinicien, el último"} ${at(w)}.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `Ninguna cuenta tiene margen, así que no empieza nada nuevo.${l ? ` La primera en reiniciarse es ${l}, en ${d}.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, v, p) => `${one ? `Solo ${one} puede` : `${n} de ${m} cuentas pueden`} aceptar ejecuciones nuevas.${hot ? ` ${hot} ${v === "are" ? "están" : "está"} al ${p}% del límite de 5 horas.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "Subir $1"],
    [/^Move (.+) down$/, "Bajar $1"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 es ahora el número $2 de $3"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "El arrancador puede volver a usar $1. Las ejecuciones nuevas van a la primera cuenta de tu orden que tenga margen."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `Los agentes pararon en el ${b}% y vuelven a empezar ${at(w)}.` : `Los agentes paran en el ${a}%.`) + ` Lo que pides tú sigue hasta el ${s}%.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "Los agentes paran en el $1%. Esta línea es para lo que pides tú."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "$1 a precios de lista"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "$1 a precios de lista, últimos 7 días"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "Trabajo hecho: $1 hoy, $2 desde el lunes, a precios de lista de la API. Tus planes cuestan lo mismo, diga lo que diga esto."],
    [/^Together (\$[\d.,\s]+)$/, "En total $1"],
    [/^Other (\$[\d.,\s]+)$/, "Otras $1"],
  ],
};
