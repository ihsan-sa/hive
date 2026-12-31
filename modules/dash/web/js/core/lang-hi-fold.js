// hi: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "→",
  "Fold them back into one line": "फिर से एक पंक्ति में समेटें",
  "Show them here": "यहाँ दिखाएँ",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "अभी कोई प्लान नहीं? एजेंटों को एक सशुल्क प्लान चाहिए:",
  "No plan yet? Your Hive needs a paid one:": "अभी कोई प्लान नहीं? आपके Hive को एक सशुल्क प्लान चाहिए:",
  "Claude Pro or Max": "Claude Pro या Max",
  ". Sign in once you have it.": "। मिल जाने पर साइन इन करें।",
  "ChatGPT Plus or Pro": "ChatGPT Plus या Pro",
  ", or an API key with credit from": ", या क्रेडिट वाली API कुंजी, यहाँ से:",
  "or": "या",
  ". Any one of them is enough.": "। इनमें से कोई एक काफ़ी है।",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "ईमेल से भेजें",
  "Not done": "नहीं हुआ",
  "Add at least one email": "कम से कम एक ईमेल जोड़ें",
  "Link made and copied.": "लिंक बना और कॉपी हुआ।",
  "Link made.": "लिंक बना।",
  "Anyone who has it can read the page.": "जिसके पास यह है, वह पेज पढ़ सकता है।",
  "Send it with Email it; only those emails can open it.": "इसे ईमेल से भेजें से भेजें; केवल वे ईमेल इसे खोल सकते हैं।",
  "It shows the conversation as it is now; Turn off ends it.": "यह बातचीत को अभी जैसी है वैसी दिखाता है; बंद करें इसे खत्म करता है।",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "एजेंट $1").replace(/ and /g, " और ");
const N = (n, k) => k === "u" ? `${n} अपडेट` : `${n} संदेश`;
const say = (n, k, x, w) => (x === "between agents" ? "एजेंटों के बीच " : x === "behind the scenes" ? "पर्दे के पीछे " : w ? nm(w) + (x === "between" ? " के बीच " : " से ") : "") + N(n, k);
const fold = (h, n, k, x, w) => say(n, k, x, w) + (h ? " छिपाएँ" : "");
export default {
  ...W,
  "All projects": "सभी प्रोजेक्ट",
  "Today and yesterday": "आज और कल",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "आज और कल क्या आगे बढ़ा, प्रोजेक्ट के हिसाब से। पूरी तस्वीर के लिए प्रोजेक्ट के नाम पर क्लिक करें।",
  __patterns: [
    [/^(\d+) more tracks$/, "$1 और ट्रैक"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "$1 और प्रोजेक्ट"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "$1 और चैट"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "1 और चैट"], [/^(\d+) chats had new messages$/, "$1 चैट में नए संदेश आए"], [/^had new messages\.$/, "में नए संदेश आए।"], [/^Machine notices$/, "सिस्टम की सूचनाएँ"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} छिपे संदेश: दिखाने का तरीका देखने के लिए खोलें`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
