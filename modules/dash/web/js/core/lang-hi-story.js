// hi: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "पूरी हुईं", "asked you": "ने आपसे पूछा", "got stuck": "अटक गईं", "were stopped": "रोकी गईं", "started": "शुरू हुईं"};   // several chats
const B = {"finished": "शुरू हुईं और पूरी हुईं", "asked you": "शुरू हुईं और उन्होंने आपसे पूछा", "got stuck": "शुरू हुईं और अटक गईं", "were stopped": "शुरू हुईं और रोकी गईं"};   // several that started and then did this, the same day
export default {
  "How the work moved": "काम कैसे आगे बढ़ा",
  "and": "और",
  "finished.": "पूरी हुई।",
  "asked you.": "ने आपसे पूछा।",
  "got stuck.": "अटक गई।",
  "was stopped.": "रोकी गई।",
  "started.": "शुरू हुई।",
  "started and finished.": "शुरू हुई और पूरी हुई।",
  "started and asked you.": "शुरू हुई और उसने आपसे पूछा।",
  "started and got stuck.": "शुरू हुई और अटक गई।",
  "started and was stopped.": "शुरू हुई और रोकी गई।",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} ${nw ? "नई " : ""}चैट ${v}${t === ":" ? ":" : ", इनमें"}`; }],
  ],
};
