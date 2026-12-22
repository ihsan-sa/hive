// hi: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("en-IN");
const SELF = {
  "Rules and judgement": "नियम और अपनी समझ",
  "Told at the start": "शुरुआत में बताया गया",
  "Decided without asking": "बिना पूछे तय किया",
  "Stopped by a check": "जाँच ने रोका",
  "From the page every agent starts with": "उस पेज से जिससे हर एजेंट शुरू करता है",
  "From the agents' memory list": "एजेंटों की मेमोरी सूची से",
  "From the message that started it": "उस संदेश से जिसने इसे शुरू किया",
  "The check on posts": "पोस्ट की जाँच",
  "The check on waiting": "इंतज़ार की जाँच",
  "The GitHub block list": "GitHub की ब्लॉक सूची",
  "The check for new messages": "नए संदेशों की जाँच",
  "The check at the end of a turn": "बारी के अंत की जाँच",
  "A check": "एक जाँच",
  "Change this": "इसे बदलें",
  "Start a chat about changing this. Nothing is sent until you press Send.": "इसे बदलने के लिए चैट शुरू करें। जब तक आप “भेजें” न दबाएँ, कुछ नहीं भेजा जाता।",
  "Couldn't load these.": "ये लोड नहीं हो सके।",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "अधिकतम " : ""}` + `${N(r)} नियम` + ", " + (l === "1" ? `${N(l)} सख़्त सीमा` : `${N(l)} सख़्त सीमाएँ`)],
    [/^([\d,]+) hard limits?$/, (_, n) => (n === "1" ? `${N(n)} सख़्त सीमा` : `${N(n)} सख़्त सीमाएँ`)],
    [/^([\d,]+) rules? on how to act$/, (_, n) => `काम करने के तरीके पर ${N(n)} नियम`],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => (n === "1" ? `यहाँ चीज़ें कैसे चलती हैं, इस पर ${N(n)} पंक्ति` : `यहाँ चीज़ें कैसे चलती हैं, इस पर ${N(n)} पंक्तियाँ`)],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => (n === "1" ? `${N(n)} पंक्ति अभी छाँटी नहीं गई` : `${N(n)} पंक्तियाँ अभी छाँटी नहीं गईं`)],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => `कुल ${N(n)} शब्द` + (f ? `, जिनमें आपके बारे में ${N(f)} तथ्य` : "")],
    [/^([\d,]+) things?$/, (_, n) => (n === "1" ? `${N(n)} चीज़` : `${N(n)} चीज़ें`)],
    [/^([\d,]+) times?$/, (_, n) => `${N(n)} बार`],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => (n === "1" ? `और ${N(n)} पिछला एजेंट` : `और ${N(n)} पिछले एजेंट`)],
  ],
};
export default SELF;
