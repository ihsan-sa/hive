// hi: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "Approve on the newer message": "नए संदेश पर मंज़ूरी दें",
  "Approvals here": "यहाँ की मंज़ूरियाँ",
  "Approvals waiting for you": "आपका इंतज़ार कर रही मंज़ूरियाँ",
  "Cards in this conversation waiting for your approval, beside it": "इस बातचीत के कार्ड जो आपकी मंज़ूरी का इंतज़ार कर रहे हैं, बगल में",
  "Copy this text": "यह टेक्स्ट कॉपी करें",
  "Nothing in this conversation is waiting for your approval.": "इस बातचीत में कुछ भी आपकी मंज़ूरी का इंतज़ार नहीं कर रहा।",
  "Scroll the conversation to this card's message": "बातचीत को इस कार्ड के संदेश तक स्क्रॉल करता है",
  "Show in chat": "चैट में दिखाएँ",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "एक सेटअप चरण",
  "A step only you can take": "एक चरण जो सिर्फ़ आप कर सकते हैं",
  "Not done yet, as of the last check.": "अभी पूरा नहीं हुआ, पिछली जाँच के अनुसार।",
  "Scroll the conversation to this request": "बातचीत को इस अनुरोध तक स्क्रॉल करें",
  "Won't do it": "मैं नहीं करूँगा",
  "the place the request names": "अनुरोध में बताई गई जगह",
  "· a step only you can take": "· एक चरण जो सिर्फ़ आप कर सकते हैं",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "इस बातचीत का 1 कार्ड आपकी मंज़ूरी का इंतज़ार कर रहा है, बगल में"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "इस बातचीत के $1 कार्ड आपकी मंज़ूरी का इंतज़ार कर रहे हैं, बगल में"],
  ],
};
export default W;
