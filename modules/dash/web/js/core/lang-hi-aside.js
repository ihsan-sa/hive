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
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `इसे वही माना गया जिसे आपने हटा रखा था${d ? ` (${d})` : ""}: “${t}”` : `इसे वही माना गया जिसे ${w} ने हटा रखा था${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
