// it: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that it lacked after lang-it-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "Chat dei progetti",
  "Chats": "Chat",
  "Modules": "Moduli",
  "Other conversations": "Altre conversazioni",
  "marked not needed": "segnato come non necessario",
  "more chat": "chat in più",
  "more chats": "chat in più",
  "Bring back: up the list again": "Recupera: risale nella lista",
  "Not needed: move it to the bottom of the list": "Non serve: spostalo in fondo alla lista",
  "Back to the first": "Torna ai primi",
  "waiting for": "in attesa di",
  "Move some tracks or chats to a new project or another one": "Sposta alcune tracce o chat in un progetto nuovo o in un altro",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "vengono spostati lì, e le sue cose da fare aperte vengono copiate. Una traccia con lo stesso nome si unisce a quella che c'è lì.",
  "Done: puts a one-line “done” in the conversation and clears the card": "Fatto: mette un “fatto” di una riga nella conversazione e toglie la scheda",
  "Fold Projects": "Comprimi Progetti",
  "Show Projects": "Mostra Progetti",
  "Fold Project chats": "Comprimi Chat dei progetti",
  "Show Project chats": "Mostra Chat dei progetti",
  "Fold Chats": "Comprimi Chat",
  "Show Chats": "Mostra Chat",
  "Fold Modules": "Comprimi Moduli",
  "Show Modules": "Mostra Moduli",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "In corso anche",
  "Temporary files": "File temporanei",
  "outside the board": "fuori dalla bacheca",
  "Root approved": "Root ha approvato",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "Mostrati per intero",
  "Folded into lines": "Raccolti in righe",
  __patterns: [
    [/^(\d+) more chats? after these$/, "$1 chat in più dopo queste"],
    [/^Bring back: (.+)$/, "Recupera: $1"],
    [/^Not needed: (.+)$/, "Non serve: $1"],
  ],
};
export default SELF;
