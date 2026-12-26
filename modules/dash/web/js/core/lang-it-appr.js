// it: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "Approve on the newer message": "Approva nel messaggio più recente",
  "Approvals here": "Approvazioni qui",
  "Approvals waiting for you": "Approvazioni che ti aspettano",
  "Cards in this conversation waiting for your approval, beside it": "Schede di questa conversazione che attendono la tua approvazione, a lato",
  "Copy this text": "Copia questo testo",
  "Nothing in this conversation is waiting for your approval.": "Niente in questa conversazione attende la tua approvazione.",
  "Scroll the conversation to this card's message": "Scorre la conversazione fino al messaggio di questa scheda",
  "Show in chat": "Mostra nella chat",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "Un passaggio di configurazione",
  "A step only you can take": "Un passaggio che solo tu puoi fare",
  "Not done yet, as of the last check.": "Non ancora fatto, secondo l'ultimo controllo.",
  "Scroll the conversation to this request": "Scorri la conversazione fino a questa richiesta",
  "Won't do it": "Non lo farò",
  "the place the request names": "il posto indicato nella richiesta",
  "· a step only you can take": "· un passaggio che solo tu puoi fare",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 scheda di questa conversazione attende la tua approvazione, a lato"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 schede di questa conversazione attendono la tua approvazione, a lato"],
  ],
};
export default W;
