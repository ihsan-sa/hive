// es: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "terminaron", "asked you": "te preguntaron", "got stuck": "se atascaron", "were stopped": "se detuvieron", "started": "empezaron"};   // several chats
const B = {"finished": "empezaron y terminaron", "asked you": "empezaron y te preguntaron", "got stuck": "empezaron y se atascaron", "were stopped": "empezaron y se detuvieron"};   // several that started and then did this, the same day
export default {
  "How the work moved": "Cómo avanzó el trabajo",
  "and": "y",
  "finished.": "terminó.",
  "asked you.": "te preguntó.",
  "got stuck.": "se atascó.",
  "was stopped.": "se detuvo.",
  "started.": "empezó.",
  "started and finished.": "empezó y terminó.",
  "started and asked you.": "empezó y te preguntó.",
  "started and got stuck.": "empezó y se atascó.",
  "started and was stopped.": "empezó y se detuvo.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} chats${nw ? " nuevos" : ""} ${v}${t === ":" ? ":" : ", entre ellos"}`; }],
  ],
};
