// es: what waits on you, split into Blocked on you and Your thoughts wanted (views/yours.js, ui/looka.js, k3403), and a chat moved
// from Other into a focus (views/comms.js noteMoves, k3404). Exact English keys.
const SELF = {
  "Blocked on you": "Depende de ti",
  "blocked on you": "depende de ti",
  "your turn": "te toca",
  "Search what is blocked on you": "Buscar en lo que depende de ti",
  "Search this list": "Buscar en esta lista",
  "Your thoughts wanted": "Quieren tu opinión",
  "Thoughts": "Opiniones",
  "Moved here": "Movido aquí",
  "Nothing is blocked on you.": "Nada depende de ti ahora.",
  "No agent is asking for your thoughts.": "Ningún agente pide tu opinión.",
  "Pin, move, archive": "Fijar, mover, archivar",
  "Work that can't go on until you act": "Trabajo que no puede seguir hasta que actúes",
  "Work that can't go on until you act, newest first. Each one opens in its conversation, at that message.": "Trabajo que no puede seguir hasta que actúes, lo más reciente primero. Cada uno se abre en su conversación, en ese mensaje.",
  "Agents would like your view; the work goes on meanwhile": "Los agentes quieren tu opinión; el trabajo sigue mientras tanto",
  "Agents would like your view, and the work goes on meanwhile. Newest first; each one opens at its message.": "Los agentes quieren tu opinión, y el trabajo sigue mientras tanto. Lo más reciente primero; cada uno se abre en su mensaje.",
  "Lineage: loading": "Linaje: cargando",
  "the graph": "el gráfico",
  "who started whom: threads and the agents working in them": "quién inició a quién: las conversaciones y los agentes que trabajan en ellas",
  // ui/kit.js loadingOr's error line for the lineage graph, a side chat's delete window (ui/sidechat.js), the pause-all window
  // (ui/worktiers.js) and the hidden-steps note when full mode ends (ui/feed.js): nightly, from the 11-29 by-day part 2 run.
  "Couldn't read the graph. It keeps trying.": "No se pudo leer el gráfico. Sigue intentándolo.",
  "Couldn't refresh usage, so this shows what it read last. It keeps trying.": "No se pudo actualizar el uso, así que esto muestra lo último que leyó. Sigue intentándolo.",
  "Delete this side chat?": "¿Eliminar esta conversación lateral?",
  "It leaves the list of side chats, and its mark leaves the chat. The messages stay on the board.": "Sale de la lista de conversaciones laterales y su marca sale de la conversación. Los mensajes siguen en el tablero.",
  "Full mode has ended, so commands and what this agent said are hidden. Sign in again to see them.": "El modo completo terminó, así que los comandos y lo que dijo este agente están ocultos. Vuelve a iniciar sesión para verlos.",
  "Messages since": "Mensajes desde entonces",
  "You wrote after this": "Escribiste después de esto",
  "A newer message came after this": "Después llegó un mensaje más nuevo",
  "Latest messages": "Últimos mensajes",
  "This chat": "Esta conversación",
  "This chat: where it stands, what is new and its files": "Esta conversación: cómo va, qué hay de nuevo y sus archivos",
  "Laying out the pages…": "Componiendo las páginas…",
  "Your requests on hold": "Tus peticiones en pausa",
  "Nothing new is blocked on you": "Nada nuevo depende de ti",
  "1 wants your thoughts": "1 quiere tu opinión",
  // a part of the board, or the project list, that didn't load (views/comms.js PART, oldCards; views/yours.js; ui/shell.js olderBand), R9-7
  "Nothing in the messages that loaded. The older ones are missing.": "Nada en los mensajes que se cargaron. Faltan los anteriores.",
  "Older messages are missing": "Faltan mensajes anteriores",
  "Older messages didn't load.": "Los mensajes anteriores no se cargaron.",
  "Older activity didn't load.": "La actividad anterior no se cargó.",
  "Trying again every few minutes.": "Se vuelve a intentar cada pocos minutos.",
  "Couldn't refresh the projects.": "No se pudieron actualizar los proyectos.",
  "Couldn't refresh the focuses.": "No se pudieron actualizar los enfoques.",
  __patterns: [
    [/^(\d+) match(?:es)? in (\d+) (conversation|thread)s?(, older messages missing|, still loading older messages)?$/, (_, n, m, w, x) => `${n} ${n === "1" ? "coincidencia" : "coincidencias"} en ${m} ${w === "thread" ? (m === "1" ? "hilo" : "hilos") : m === "1" ? "conversación" : "conversaciones"}` + (!x ? "" : x === ", older messages missing" ? ", faltan mensajes anteriores" : ", aún se cargan mensajes anteriores")],   // the search list's first row (views/comms.js)
    [/^Older messages didn't load, so anything from before (.+) may be missing here\.$/, "Los mensajes anteriores no se cargaron, así que aquí puede faltar lo de antes del $1."],
    [/^Couldn't refresh the (projects|focuses)\. What you see is from (.+)\.$/, (_, w, t) => `${w === "projects" ? "No se pudieron actualizar los proyectos." : "No se pudieron actualizar los enfoques."} Lo que ves es del ${t}.`],
    [/^Showing the ones since (.+)\. Trying again every few minutes\.$/, "Se muestran los que hay desde el $1. Se vuelve a intentar cada pocos minutos."],
  ],
};
export default SELF;
