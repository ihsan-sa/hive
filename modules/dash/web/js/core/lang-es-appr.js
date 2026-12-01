// es: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Una tarjeta sale de esta lista cuando la apruebas o cuando root registra tu palabra. Solo se muestra la copia más reciente de cada tarjeta.",
  "Approvals here": "Aprobaciones aquí",
  "Approvals waiting for you": "Aprobaciones que te esperan",
  "Cards in this conversation waiting for your approval, beside it": "Tarjetas de esta conversación que esperan tu aprobación, al lado",
  "Nothing in this conversation is waiting for your approval.": "Nada en esta conversación espera tu aprobación.",
  "Scroll the conversation to this card's message": "Desplaza la conversación hasta el mensaje de esta tarjeta",
  "Show in chat": "Mostrar en el chat",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 tarjeta de esta conversación espera tu aprobación, al lado"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 tarjetas de esta conversación esperan tu aprobación, al lado"],
  ],
};
export default W;
