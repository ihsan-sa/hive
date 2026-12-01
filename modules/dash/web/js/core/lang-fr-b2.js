// fr: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that fr lacked after lang-fr-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "Chats des projets",
  "Chats": "Chats",
  "Modules": "Modules",
  "Other conversations": "Autres conversations",
  "marked not needed": "marqué comme inutile",
  "more chat": "chat de plus",
  "more chats": "chats de plus",
  "Bring back: up the list again": "Remettre : remonter dans la liste",
  "Not needed: move it to the bottom of the list": "Inutile : le déplacer en bas de la liste",
  "Back to the first": "Revenir aux premiers",
  "waiting for": "en attente de",
  "Move some tracks or chats to a new project or another one": "Déplacer des pistes ou des chats vers un nouveau projet ou un autre",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "y sont déplacés, et ses tâches ouvertes y sont copiées. Une piste du même nom rejoint celle qui s'y trouve.",
  "Done: puts a one-line “done” in the conversation and clears the card": "Fait : met un « fait » d'une ligne dans la conversation et retire la carte",
  "Fold Projects": "Replier Projets",
  "Show Projects": "Afficher Projets",
  "Fold Project chats": "Replier Chats des projets",
  "Show Project chats": "Afficher Chats des projets",
  "Fold Chats": "Replier Chats",
  "Show Chats": "Afficher Chats",
  "Fold Modules": "Replier Modules",
  "Show Modules": "Afficher Modules",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "Aussi en cours",
  "Temporary files": "Fichiers temporaires",
  "outside the board": "hors du tableau",
  "Root approved": "Root a approuvé",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "Affichés en entier",
  "Folded into lines": "Repliés en lignes",
  __patterns: [
    [/^(\d+) more chats? after these$/, "$1 chats de plus après ceux-ci"],
    [/^Bring back: (.+)$/, "Remettre : $1"],
    [/^Not needed: (.+)$/, "Inutile : $1"],
  ],
};
export default SELF;
