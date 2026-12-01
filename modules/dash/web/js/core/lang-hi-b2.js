// hi: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that hi lacked after lang-hi-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "प्रोजेक्ट चैट",
  "Chats": "चैट",
  "Modules": "मॉड्यूल",
  "Other conversations": "दूसरी बातचीत",
  "marked not needed": "ज़रूरी नहीं के रूप में चिह्नित",
  "more chat": "और चैट",
  "more chats": "और चैट",
  "Bring back: up the list again": "वापस लाएँ: सूची में फिर ऊपर",
  "Not needed: move it to the bottom of the list": "ज़रूरी नहीं: इसे सूची के नीचे ले जाएँ",
  "Back to the first": "पहले वालों पर लौटें",
  "waiting for": "इंतज़ार में:",
  "Move some tracks or chats to a new project or another one": "कुछ ट्रैक या चैट किसी नए या दूसरे प्रोजेक्ट में ले जाएँ",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "वहाँ चले जाते हैं, और इसके खुले काम कॉपी हो जाते हैं। उसी नाम का ट्रैक वहाँ वाले ट्रैक में जुड़ जाता है।",
  "Done: puts a one-line “done” in the conversation and clears the card": "पूरा: बातचीत में एक पंक्ति का “पूरा” लिखता है और कार्ड हटा देता है",
  "Fold Projects": "समेटें: प्रोजेक्ट",
  "Show Projects": "दिखाएँ: प्रोजेक्ट",
  "Fold Project chats": "समेटें: प्रोजेक्ट चैट",
  "Show Project chats": "दिखाएँ: प्रोजेक्ट चैट",
  "Fold Chats": "समेटें: चैट",
  "Show Chats": "दिखाएँ: चैट",
  "Fold Modules": "समेटें: मॉड्यूल",
  "Show Modules": "दिखाएँ: मॉड्यूल",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "यह भी चल रहा है",
  "Temporary files": "अस्थायी फ़ाइलें",
  "outside the board": "बोर्ड के बाहर",
  "Root approved": "Root ने मंज़ूरी दी",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "पूरा दिखाया गया",
  "Folded into lines": "पंक्तियों में समेटा गया",
  __patterns: [
    [/^(\d+) more chats? after these$/, "इनके बाद $1 और चैट"],
    [/^Bring back: (.+)$/, "वापस लाएँ: $1"],
    [/^Not needed: (.+)$/, "ज़रूरी नहीं: $1"],
  ],
};
export default SELF;
