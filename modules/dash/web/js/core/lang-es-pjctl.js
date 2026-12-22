// es: the project page's own controls, Pause…, Weekly limit and All limits (ui/worktiers.js projectControls, the person 1201033176c8).
// Tier names stay as the person wrote them (see lang-es-2.js); "nivel" is the tier, as on Settings › Work tiers.
export default {
  "Weekly limit": "Límite semanal",
  "Weekly limit for this project": "Límite semanal de este proyecto",
  "All limits": "Todos los límites",
  "Every tier, pause and limit": "Cada nivel, pausa y límite",
  "Run, pause and limit": "Marcha, pausa y límite",
  "No limit of its own": "Sin límite propio",
  "Stops at": "Para en",
  "Past this share of the week's usage, nothing new in this project starts.": "Pasada esta parte del uso de la semana, nada nuevo empieza en este proyecto.",
  __patterns: [
    [/^Stops at (\d+)% of the week$/, "Para en el $1% de la semana"],
    [/^(.+) tier: no limit$/, "Nivel $1: sin límite"],
    [/^(.+) tier: (\d+)% of the week$/, "Nivel $1: $2% de la semana"],
    [/^It shares the (.+) work tier( with everything that has no tier of its own)?; a limit set here gives this project a tier of its own\.$/,
      (_, n, all) => `Comparte el nivel de trabajo ${n}${all ? " con todo lo que no tiene nivel propio" : ""}; un límite puesto aquí le da a este proyecto un nivel propio.`],
    [/^Saved: no weekly limit of its own\.$/, "Guardado: sin límite semanal propio."],
    [/^Saved: stops at (\d+)% of the week\.$/, "Guardado: para en el $1% de la semana."],
    [/^Nothing changed: (.+)$/, (_, x) => "No cambió nada: " + x],
  ],
};
