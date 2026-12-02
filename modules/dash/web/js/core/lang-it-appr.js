// it: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Una scheda lascia questo elenco appena la approvi o root registra la tua parola. Di ogni scheda si vede solo la copia più recente.",
  "Approvals here": "Approvazioni qui",
  "Approvals waiting for you": "Approvazioni che ti aspettano",
  "Cards in this conversation waiting for your approval, beside it": "Schede di questa conversazione che attendono la tua approvazione, a lato",
  "Copy this text": "Copia questo testo",
  "Nothing in this conversation is waiting for your approval.": "Niente in questa conversazione attende la tua approvazione.",
  "Scroll the conversation to this card's message": "Scorre la conversazione fino al messaggio di questa scheda",
  "Show in chat": "Mostra nella chat",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 scheda di questa conversazione attende la tua approvazione, a lato"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 schede di questa conversazione attendono la tua approvazione, a lato"],
  ],
};
export default W;
