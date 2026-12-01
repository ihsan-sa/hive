// pt: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Um cartão sai desta lista assim que o aprovas ou que o root regista a tua palavra. Só se mostra a cópia mais recente de cada cartão.",
  "Approvals here": "Aprovações aqui",
  "Approvals waiting for you": "Aprovações à tua espera",
  "Cards in this conversation waiting for your approval, beside it": "Cartões desta conversa à espera da tua aprovação, ao lado",
  "Copy this text": "Copiar este texto",
  "Nothing in this conversation is waiting for your approval.": "Nada nesta conversa aguarda a tua aprovação.",
  "Scroll the conversation to this card's message": "Desloca a conversa até à mensagem deste cartão",
  "Show in chat": "Mostrar no chat",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 cartão desta conversa aguarda a tua aprovação, ao lado"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 cartões desta conversa aguardam a tua aprovação, ao lado"],
  ],
};
export default W;
