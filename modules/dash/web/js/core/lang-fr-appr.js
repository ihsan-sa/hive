// fr: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Une carte quitte cette liste dès que tu l'approuves ou que root enregistre ta parole. Seule la copie la plus récente de chaque carte est affichée.",
  "Approve on the newer message": "Approuver sur le message plus récent",
  "Approvals here": "Approbations ici",
  "Approvals waiting for you": "Approbations qui t'attendent",
  "Cards in this conversation waiting for your approval, beside it": "Cartes de cette conversation qui attendent ton approbation, à côté",
  "Copy this text": "Copier ce texte",
  "Nothing in this conversation is waiting for your approval.": "Rien dans cette conversation n'attend ton approbation.",
  "Scroll the conversation to this card's message": "Fait défiler la conversation jusqu'au message de cette carte",
  "Show in chat": "Voir dans le chat",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "Une étape de configuration",
  "A step only you can take": "Une étape que toi seul peux faire",
  "Not done yet, as of the last check.": "Pas encore fait, d'après la dernière vérification.",
  "Press No in the message box under the request to turn this step down.": "Appuie sur Non dans la zone de message sous la demande pour refuser cette étape.",
  "Scroll the conversation to this request": "Faire défiler la conversation jusqu'à cette demande",
  "Sends a signed No under this request: the agent goes on without this step": "Envoie un Non signé sous cette demande : l'agent continue sans cette étape",
  "Won't do it": "Je ne le ferai pas",
  "the place the request names": "l'endroit indiqué par la demande",
  "· a step only you can take": "· une étape que toi seul peux faire",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 carte de cette conversation attend ton approbation, à côté"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 cartes de cette conversation attendent ton approbation, à côté"],
  ],
};
export default W;
