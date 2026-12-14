// es: the Knowledge file page's Save as and leave-unsaved words (views/knowledge.js), and the "can't reach" band's reason
// (core/store.js failWords: "The <what> read got no answer." / "read failed: <why>."). Exact English keys.
const READ = { activity: "la actividad", agents: "los agentes", conversations: "las conversaciones" };
const what = w => READ[w] || w;
const SELF = {
  "Collapse": "Contraer",   // a drawing or page folded to its bar (rich/figure.js)
  "Fold this to its title bar, or open it again": "Pliégalo a su barra de título, o ábrelo otra vez",
  "Text file": "Archivo de texto",
  "Your edits aren't saved. Leave them?": "Tus cambios no están guardados. ¿Salir sin guardarlos?",
  // core/store.js READ_WORDS (design pass 12-13 #6): the names that start the failWords line, kept as keys so the coverage check sees them.
  "The agents at work": "Los agentes en marcha",
  "The activity": "La actividad",
  "The conversations": "Las conversaciones",
  "Part of the page": "Una parte de la página",
  __patterns: [
    [/^The (\w+) read got no answer(\.?)$/, (_, w, d) => `La lectura de ${what(w)} no obtuvo respuesta${d}`],
    [/^The (\w+) read failed: (.*)$/, (_, w, r) => `La lectura de ${what(w)} falló: ${r}`],
    // core/store.js failWords since 12-13 (design pass #6): "<what> didn't load: no answer." / "...: <why>."
    [/^(The agents at work|The activity|The conversations|Part of the page) didn't load: (.*?)(\.?)$/, (_, w, why, d) => { const [p, pl] = [["Los agentes en marcha", 1], ["La actividad", 0], ["Las conversaciones", 1], ["Una parte de la página", 0]][['The agents at work', 'The activity', 'The conversations', 'Part of the page'].indexOf(w)]; const r = why === "no answer" ? "sin respuesta" : why; return `${p} no ${pl ? "se cargaron" : "se cargó"}: ${r}${d}`; }],
  ],
};
export default SELF;
