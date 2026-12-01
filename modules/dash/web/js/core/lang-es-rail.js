// es: look A's sidebar sections (views/comms.js laRail): Project chats, the fold buttons, Not needed and Bring back, the Other conversations row.
// Exact English keys, then the fold titles and the counted "more" line.
const SELF = {
  "Project chats": "Chats de proyectos",
  "Chats": "Chats",
  "Modules": "Módulos",
  "Projects": "Proyectos",
  "Other conversations": "Otras conversaciones",
  "marked not needed": "marcado como no necesario",
  "more chat": "chat más",
  "Bring back: up the list again": "Recuperar: sube otra vez en la lista",
  "Not needed: move it to the bottom of the list": "No hace falta: pasarlo al final de la lista",
  "Back to the first": "Volver a los primeros",
  "waiting for": "esperando",
  // left over from the project moves (views/focus.js) and the Needs you Done button (ui/quick.js)
  "Move some tracks or chats to a new project or another one": "Mover algunas pistas o chats a un proyecto nuevo o a otro",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "se mueven allí, y sus tareas abiertas se copian. Una pista con el mismo nombre se une a la de allí.",
  "Done: puts a one-line “done” in the conversation and clears the card": "Hecho: pone un “hecho” de una línea en la conversación y quita la tarjeta",
  __patterns: [
    [/^Fold (Projects|Project chats|Chats|Modules)$/, "Plegar $1"],
    [/^Show (Projects|Project chats|Chats|Modules)$/, "Mostrar $1"],
    [/^(\d+) more chats? after these$/, "$1 chats más después de estos"],
    [/^Bring back: (.+)$/, "Recuperar: $1"],
    [/^Not needed: (.+)$/, "No hace falta: $1"],
  ],
};
export default SELF;
