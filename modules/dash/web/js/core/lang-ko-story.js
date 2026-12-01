// ko: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "완료됨", "asked you": "질문함", "got stuck": "막힘", "were stopped": "중지됨", "started": "시작됨"};   // several chats
const B = {"finished": "시작 후 완료됨", "asked you": "시작 후 질문함", "got stuck": "시작 후 막힘", "were stopped": "시작 후 중지됨"};   // several that started and then did this, the same day
export default {
  "How the work moved": "작업 진행 과정",
  "and": "및",
  "finished.": "완료됨.",
  "asked you.": "질문함.",
  "got stuck.": "막힘.",
  "was stopped.": "중지됨.",
  "started.": "시작됨.",
  "started and finished.": "시작 후 완료됨.",
  "started and asked you.": "시작 후 질문함.",
  "started and got stuck.": "시작 후 막힘.",
  "started and was stopped.": "시작 후 중지됨.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${nw ? "새 " : ""}채팅 ${n}개 ${v}${t === ":" ? ":" : ", 그중"}`; }],
  ],
};
