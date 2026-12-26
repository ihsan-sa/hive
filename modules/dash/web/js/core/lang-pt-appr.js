// pt: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "Approve on the newer message": "Aprovar na mensagem mais recente",
  "Approvals here": "Aprovações aqui",
  "Approvals waiting for you": "Aprovações à tua espera",
  "Cards in this conversation waiting for your approval, beside it": "Cartões desta conversa à espera da tua aprovação, ao lado",
  "Copy this text": "Copiar este texto",
  "Nothing in this conversation is waiting for your approval.": "Nada nesta conversa aguarda a tua aprovação.",
  "Scroll the conversation to this card's message": "Desloca a conversa até à mensagem deste cartão",
  "Show in chat": "Mostrar no chat",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "Uma etapa de configuração",
  "A step only you can take": "Uma etapa que só você pode fazer",
  "Not done yet, as of the last check.": "Ainda não feito, segundo a última verificação.",
  "Scroll the conversation to this request": "Rolar a conversa até este pedido",
  "Won't do it": "Não vou fazer",
  "the place the request names": "o lugar que o pedido indica",
  "· a step only you can take": "· uma etapa que só você pode fazer",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 cartão desta conversa aguarda a tua aprovação, ao lado"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 cartões desta conversa aguardam a tua aprovação, ao lado"],
  ],
};
export default W;
