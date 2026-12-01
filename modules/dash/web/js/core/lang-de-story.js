// de: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "sind fertig", "asked you": "haben dich gefragt", "got stuck": "stecken fest", "were stopped": "wurden gestoppt", "started": "haben begonnen"};   // several chats
const B = {"finished": "haben begonnen und sind fertig", "asked you": "haben begonnen und dich gefragt", "got stuck": "haben begonnen und stecken fest", "were stopped": "haben begonnen und wurden gestoppt"};   // several that started and then did this, the same day
export default {
  "How the work moved": "Wie die Arbeit vorankam",
  "and": "und",
  "finished.": "ist fertig.",
  "asked you.": "hat dich gefragt.",
  "got stuck.": "steckt fest.",
  "was stopped.": "wurde gestoppt.",
  "started.": "hat begonnen.",
  "started and finished.": "hat begonnen und ist fertig.",
  "started and asked you.": "hat begonnen und dich gefragt.",
  "started and got stuck.": "hat begonnen und steckt fest.",
  "started and was stopped.": "hat begonnen und wurde gestoppt.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} ${nw ? "neue " : ""}Chats ${v}${t === ":" ? ":" : ", darunter"}`; }],
  ],
};
