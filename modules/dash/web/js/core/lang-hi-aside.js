// hi: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "शायद अभी आपके करने का नहीं",
  "Not in the count. Each says why; Show again keeps it on your list.": "गिनती में नहीं। हर एक में कारण लिखा है; फिर दिखाएँ दबाने पर वह आपकी सूची में रहता है।",
  "Show again": "फिर दिखाएँ",
  "Looks done or past": "लगता है पूरा हो चुका या बीत चुका",
  "An agent can do this": "यह कोई एजेंट कर सकता है",
  "Nothing waits on it": "इस पर कुछ रुका नहीं है",
  "Same as another one here": "यहाँ के दूसरे अनुरोध जैसा ही",
  "Folded": "समेटा हुआ",
  "It looked like it isn't yours to do now": "लगा कि यह अभी आपके करने का नहीं है",
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "काम जो आपके कुछ करने तक आगे नहीं बढ़ सकता, जिससे सबसे ज़्यादा काम रुका है वह पहले। हर एक अपनी बातचीत में उसी संदेश पर खुलता है।",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "एजेंट आपकी राय चाहते हैं, और इस बीच काम चलता रहता है। जिससे सबसे ज़्यादा काम रुका है वह पहले; हर एक अपने संदेश पर खुलता है।",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "गिनती में नहीं: जो इसके बाद आता है, उसी क्रम में। ऊपर किसी एक का जवाब दें और अगला ऊपर आ जाएगा।",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "बाद के लिए रखा गया, गिनती में नहीं। जो आपने यहाँ रखा वह तब तक रहेगा जब तक आप उसे वापस न लाएँ; जो किसी एजेंट ने रखा वह अपनी बारी आने पर लौट आएगा।",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "जो आपकी प्रतीक्षा में है, जिससे सबसे ज़्यादा काम रुका है वह पहले: हर एक अपनी बातचीत में उसी संदेश पर खुलता है।",
  "What waits on you, what holds up the most first; every exchange you had is under it": "जो आपकी प्रतीक्षा में है, जिससे सबसे ज़्यादा काम रुका है वह पहले; आपका हर आदान-प्रदान इसके नीचे है",
  "What waits on you, what holds up the most first, each in its conversation": "जो आपकी प्रतीक्षा में है, जिससे सबसे ज़्यादा काम रुका है वह पहले, हर एक अपनी बातचीत में",
  "What waits on it": "इस पर क्या रुका है",
  "Order: by what waits on it, or by focus": "क्रम: इस पर क्या रुका है, या फ़ोकस के अनुसार",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} ${n === "1" ? "आप पर रुका है" : "आप पर रुके हैं"}`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} को आपकी राय चाहिए`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${c} ${c === "1" ? "बातचीत" : "बातचीतों"} में ${a} आगे, ${b} इसके बाद`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n} और, उसी क्रम में`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} ${n === "1" ? "चीज़ आपकी प्रतीक्षा में है" : "चीज़ें आपकी प्रतीक्षा में हैं"}, जिससे सबसे ज़्यादा काम रुका है वह पहले।`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `इसे वही माना गया जिसे आपने हटा रखा था${d ? ` (${d})` : ""}: “${t}”` : `इसे वही माना गया जिसे ${w} ने हटा रखा था${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
