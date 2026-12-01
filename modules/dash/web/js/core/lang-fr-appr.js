// fr: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Une carte quitte cette liste dès que tu l'approuves ou que root enregistre ta parole. Seule la copie la plus récente de chaque carte est affichée.",
  "Approvals here": "Approbations ici",
  "Approvals waiting for you": "Approbations qui t'attendent",
  "Cards in this conversation waiting for your approval, beside it": "Cartes de cette conversation qui attendent ton approbation, à côté",
  "Copy this text": "Copier ce texte",
  "Nothing in this conversation is waiting for your approval.": "Rien dans cette conversation n'attend ton approbation.",
  "Scroll the conversation to this card's message": "Fait défiler la conversation jusqu'au message de cette carte",
  "Show in chat": "Voir dans le chat",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 carte de cette conversation attend ton approbation, à côté"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 cartes de cette conversation attendent ton approbation, à côté"],
  ],
};
export default W;
