// ja: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "完了しました", "asked you": "あなたに質問しました", "got stuck": "行き詰まりました", "were stopped": "停止されました", "started": "始まりました"};   // several chats
const B = {"finished": "始まり、完了しました", "asked you": "始まり、あなたに質問しました", "got stuck": "始まり、行き詰まりました", "were stopped": "始まり、停止されました"};   // several that started and then did this, the same day
export default {
  "How the work moved": "作業の流れ",
  "and": "と",
  "finished.": "が完了しました。",
  "asked you.": "があなたに質問しました。",
  "got stuck.": "が行き詰まりました。",
  "was stopped.": "が停止されました。",
  "started.": "が始まりました。",
  "started and finished.": "が始まり、完了しました。",
  "started and asked you.": "が始まり、あなたに質問しました。",
  "started and got stuck.": "が始まり、行き詰まりました。",
  "started and was stopped.": "が始まり、停止されました。",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n}件の${nw ? "新しい" : ""}チャットが${v}${t === ":" ? "：" : "。主なもの："}`; }],
  ],
};
