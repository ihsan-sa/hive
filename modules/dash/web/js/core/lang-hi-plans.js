// hi: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-hi.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const WHO = { "Used one after another, your plans": "एक के बाद एक इस्तेमाल करने पर आपके प्लान", "Used side by side, your plans": "साथ-साथ इस्तेमाल करने पर आपके प्लान", "The one plan in use": "इस्तेमाल हो रहा इकलौता प्लान", "Your plan": "आपका प्लान", "Your plans": "आपके प्लान" };
export default {
  "How your plans are used": "आपके प्लान कैसे इस्तेमाल होते हैं",
  "All at once": "सभी एक साथ",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "हर नया एजेंट उस प्लान पर शुरू होता है जिसमें इस हफ़्ते सबसे ज़्यादा गुंजाइश बची हो, इसलिए आपके प्लान साथ-साथ इस्तेमाल होते हैं।",
  "One after another": "एक के बाद एक",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "एजेंट उस पहले प्लान पर शुरू होते हैं जिसमें गुंजाइश हो, और उसके खत्म होने पर अगले पर चले जाते हैं।",
  "Your plans, first used first": "आपके प्लान, इस्तेमाल के क्रम में",
  "That wasn't saved, so your plans are used as before.": "यह सहेजा नहीं गया, इसलिए आपके प्लान पहले की तरह इस्तेमाल होते हैं।",
  "No run-out time yet: its pace isn't known": "कब खत्म होगा, अभी पता नहीं: इसकी गति मालूम नहीं है",
  "Isn't being used": "इस्तेमाल नहीं हो रहा",
  "Used up until it resets": "रीसेट होने तक खत्म",
  "None of your plans is being used.": "आपका कोई भी प्लान इस्तेमाल नहीं हो रहा है।",
  "Your plan isn't being used.": "आपका प्लान इस्तेमाल नहीं हो रहा है।",
  "No run-out time yet: the pace isn't known.": "कब खत्म होगा, अभी पता नहीं: गति मालूम नहीं है।",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "इस्तेमाल हो रहा इकलौता प्लान",
  "Your plans have": "आपके प्लान",
  "one after another": "एक के बाद एक",
  "side by side": "साथ-साथ",
  "run out": "खत्म",
  "the first": "पहला",
  "it resets": "रीसेट होगा",
  "they reset, the last one": "आखिरी रीसेट होगा",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "अभी कोई इतिहास नहीं: खाते पढ़े जाने पर यह भरता जाता है।",
  "Plans": "प्लान",
  "View as a table": "तालिका के रूप में दिखाएँ",
  "View as a graph": "ग्राफ़ के रूप में दिखाएँ",
  "Work done": "किया गया काम",
  "How full each plan's week is": "हर प्लान का सप्ताह कितना भरा है",
  "Together": "कुल मिलाकर",
  "No work": "कोई काम नहीं",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `सबसे पहले ${n} ${w} पर लौटता है।`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `यह ${w} पर पूरा लौटता है।`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `खत्म हो गया, ${w} पर रीसेट होगा`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `इस गति से ${w} पर${p ? ` अपनी ${p}% की रोक-सीमा पर` : ""} खत्म हो जाएगा`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `खत्म नहीं होगा: ${w} पर रीसेट होते समय लगभग ${p}% बचा होगा`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} खत्म ${n === "have" ? "हो गए हैं" : "हो गया है"}${w ? `; ${n === "have" ? "पहला" : "यह"} ${w} पर रीसेट होगा` : ""}।`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => `${WHO[who]} इस गति से ${w} पर खत्म ${n === "run" ? "हो जाएँगे" : "हो जाएगा"}।`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => n === "it resets"
      ? `${WHO[who]} इस गति से खत्म नहीं होगा: ${w} पर रीसेट होते समय लगभग ${p}% बचा होगा।` : `${WHO[who]} इस गति से खत्म नहीं होंगे: जब आखिरी प्लान ${w} पर रीसेट होगा, तब लगभग ${p}% बचा होगा।`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `किसी लॉगिन में गुंजाइश नहीं है, इसलिए कुछ नया शुरू नहीं होता।${l ? ` सबसे पहले ${l} रीसेट होगा, ${d} में।` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, v, p) => `${one ? `केवल ${one} नए रन ले सकता है` : `${m} लॉगिन में से ${n} नए रन ले सकते हैं`}।${hot ? ` ${hot} 5 घंटे की सीमा के ${p}% पर ${v === "are" ? "हैं" : "है"}।` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "$1 को ऊपर ले जाएँ"],
    [/^Move (.+) down$/, "$1 को नीचे ले जाएँ"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 अब $3 में से नंबर $2 पर है"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "स्टार्टर $1 को फिर इस्तेमाल कर सकता है। नए रन आपके क्रम के उस पहले खाते को जाते हैं जिसमें गुंजाइश हो।"],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `एजेंट ${b}% पर रुक गए हैं और ${w} पर फिर शुरू होंगे।` : `एजेंट ${a}% पर रुक जाते हैं।`) + ` आप जो कहते हैं, वह ${s}% तक चलता है।`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "एजेंट $1% पर रुक जाते हैं। यह रेखा उसके लिए है जो आप कहते हैं।"],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "सूची दरों पर $1"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "सूची दरों पर $1, पिछले 7 दिन"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "किया गया काम: आज $1, सोमवार से $2, API की सूची दरों पर। यह रकम जो भी हो, आपके प्लान की कीमत वही रहती है।"],
    [/^Together (\$[\d.,\s]+)$/, "कुल मिलाकर $1"],
    [/^Other (\$[\d.,\s]+)$/, "अन्य $1"],
  ],
};
