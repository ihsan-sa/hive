// pt: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "terminaram", "asked you": "perguntaram algo a você", "got stuck": "travaram", "were stopped": "foram parados", "started": "começaram"};   // several chats
const B = {"finished": "começaram e terminaram", "asked you": "começaram e perguntaram algo a você", "got stuck": "começaram e travaram", "were stopped": "começaram e foram parados"};   // several that started and then did this, the same day
export default {
  "How the work moved": "Como o trabalho andou",
  "and": "e",
  "finished.": "terminou.",
  "asked you.": "perguntou algo a você.",
  "got stuck.": "travou.",
  "was stopped.": "foi parado.",
  "started.": "começou.",
  "started and finished.": "começou e terminou.",
  "started and asked you.": "começou e perguntou algo a você.",
  "started and got stuck.": "começou e travou.",
  "started and was stopped.": "começou e foi parado.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} chats${nw ? " novos" : ""} ${v}${t === ":" ? ":" : ", entre eles"}`; }],
  ],
};
