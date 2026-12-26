// de: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Eine Karte verschwindet aus dieser Liste, sobald du sie freigibst oder root dein Wort ablegt. Von jeder Karte wird nur die neueste Fassung gezeigt.",
  "Approve on the newer message": "Auf der neueren Nachricht freigeben",
  "Approvals here": "Freigaben hier",
  "Approvals waiting for you": "Freigaben, die auf dich warten",
  "Cards in this conversation waiting for your approval, beside it": "Karten in diesem Gespräch, die auf deine Freigabe warten, daneben",
  "Copy this text": "Diesen Text kopieren",
  "Nothing in this conversation is waiting for your approval.": "Nichts in diesem Gespräch wartet auf deine Freigabe.",
  "Scroll the conversation to this card's message": "Scrollt das Gespräch zur Nachricht dieser Karte",
  "Show in chat": "Im Chat zeigen",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "Ein Einrichtungsschritt",
  "A step only you can take": "Ein Schritt, den nur du machen kannst",
  "Not done yet, as of the last check.": "Noch nicht erledigt, laut der letzten Prüfung.",
  "Press No in the message box under the request to turn this step down.": "Drück im Nachrichtenfeld unter der Anfrage auf Nein, um diesen Schritt abzulehnen.",
  "Scroll the conversation to this request": "Zur Anfrage in der Unterhaltung scrollen",
  "Sends a signed No under this request: the agent goes on without this step": "Sendet ein signiertes Nein unter diese Anfrage: Der Agent macht ohne diesen Schritt weiter",
  "Won't do it": "Mache ich nicht",
  "the place the request names": "dem Ort, den die Anfrage nennt",
  "· a step only you can take": "· ein Schritt, den nur du machen kannst",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 Karte in diesem Gespräch wartet auf deine Freigabe, daneben"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 Karten in diesem Gespräch warten auf deine Freigabe, daneben"],
  ],
};
export default W;
