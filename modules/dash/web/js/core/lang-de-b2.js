// de: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that de lacked after lang-de-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "Projekt-Chats",
  "Chats": "Chats",
  "Modules": "Module",
  "Other conversations": "Andere Unterhaltungen",
  "marked not needed": "als nicht nötig markiert",
  "more chat": "weiterer Chat",
  "more chats": "weitere Chats",
  "Bring back: up the list again": "Zurückholen: wieder nach oben in der Liste",
  "Not needed: move it to the bottom of the list": "Nicht nötig: ans Ende der Liste verschieben",
  "Back to the first": "Zurück zu den ersten",
  "waiting for": "wartet auf",
  "Move some tracks or chats to a new project or another one": "Einige Spuren oder Chats in ein neues oder anderes Projekt verschieben",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "werden dorthin verschoben, und offene Aufgaben werden mitkopiert. Eine Spur mit gleichem Namen wird mit der dortigen zusammengelegt.",
  "Done: puts a one-line “done” in the conversation and clears the card": "Erledigt: schreibt ein einzeiliges „erledigt“ in die Unterhaltung und entfernt die Karte",
  "Fold Projects": "Einklappen: Projekte",
  "Show Projects": "Anzeigen: Projekte",
  "Fold Project chats": "Einklappen: Projekt-Chats",
  "Show Project chats": "Anzeigen: Projekt-Chats",
  "Fold Chats": "Einklappen: Chats",
  "Show Chats": "Anzeigen: Chats",
  "Fold Modules": "Einklappen: Module",
  "Show Modules": "Anzeigen: Module",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "Läuft auch",
  "Temporary files": "Temporäre Dateien",
  "outside the board": "außerhalb des Boards",
  "Root approved": "Root hat zugestimmt",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "Ganz gezeigt",
  "Folded into lines": "In Zeilen gefaltet",
  __patterns: [
    [/^(\d+) more chats? after these$/, "$1 weitere Chats nach diesen"],
    [/^Bring back: (.+)$/, "Zurückholen: $1"],
    [/^Not needed: (.+)$/, "Nicht nötig: $1"],
  ],
};
export default SELF;
