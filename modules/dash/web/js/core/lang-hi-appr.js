// hi: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "कोई कार्ड इस सूची से तब हटता है जब आप उसे मंज़ूर करते हैं या root आपका वचन दर्ज करता है। हर कार्ड की केवल सबसे नई प्रति दिखती है।",
  "Approvals here": "यहाँ की मंज़ूरियाँ",
  "Approvals waiting for you": "आपका इंतज़ार कर रही मंज़ूरियाँ",
  "Cards in this conversation waiting for your approval, beside it": "इस बातचीत के कार्ड जो आपकी मंज़ूरी का इंतज़ार कर रहे हैं, बगल में",
  "Copy this text": "यह टेक्स्ट कॉपी करें",
  "Nothing in this conversation is waiting for your approval.": "इस बातचीत में कुछ भी आपकी मंज़ूरी का इंतज़ार नहीं कर रहा।",
  "Scroll the conversation to this card's message": "बातचीत को इस कार्ड के संदेश तक स्क्रॉल करता है",
  "Show in chat": "चैट में दिखाएँ",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "इस बातचीत का 1 कार्ड आपकी मंज़ूरी का इंतज़ार कर रहा है, बगल में"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "इस बातचीत के $1 कार्ड आपकी मंज़ूरी का इंतज़ार कर रहे हैं, बगल में"],
  ],
};
export default W;
