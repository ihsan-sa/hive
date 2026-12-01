// fr: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "ont terminé", "asked you": "t'ont posé une question", "got stuck": "se sont bloqués", "were stopped": "ont été arrêtés", "started": "ont démarré"};   // several chats
const B = {"finished": "ont démarré et ont terminé", "asked you": "ont démarré et t'ont posé une question", "got stuck": "ont démarré et se sont bloqués", "were stopped": "ont démarré et ont été arrêtés"};   // several that started and then did this, the same day
export default {
  "How the work moved": "Comment le travail a avancé",
  "and": "et",
  "finished.": "a terminé.",
  "asked you.": "t'a posé une question.",
  "got stuck.": "s'est bloqué.",
  "was stopped.": "a été arrêté.",
  "started.": "a démarré.",
  "started and finished.": "a démarré et a terminé.",
  "started and asked you.": "a démarré et t'a posé une question.",
  "started and got stuck.": "a démarré et s'est bloqué.",
  "started and was stopped.": "a démarré et a été arrêté.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} ${nw ? "nouveaux chats" : "chats"} ${v}${t === ":" ? " :" : ", dont"}`; }],
  ],
};
