// ja: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that ja lacked after lang-ja-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "プロジェクトのチャット",
  "Chats": "チャット",
  "Modules": "モジュール",
  "Other conversations": "ほかの会話",
  "marked not needed": "不要にしました",
  "more chat": "件のチャット",
  "more chats": "件のチャット",
  "Bring back: up the list again": "戻す: リストの上に戻します",
  "Not needed: move it to the bottom of the list": "不要: リストの最後に移動します",
  "Back to the first": "最初に戻る",
  "waiting for": "待機中:",
  "Move some tracks or chats to a new project or another one": "いくつかのトラックやチャットを新しいプロジェクトか別のプロジェクトに移動",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "がそこへ移動し、未完了のやることはコピーされます。同じ名前のトラックはそこのトラックに合流します。",
  "Done: puts a one-line “done” in the conversation and clears the card": "完了: 会話に1行の「完了」を書き、カードを消します",
  "Fold Projects": "折りたたむ: プロジェクト",
  "Show Projects": "表示: プロジェクト",
  "Fold Project chats": "折りたたむ: プロジェクトのチャット",
  "Show Project chats": "表示: プロジェクトのチャット",
  "Fold Chats": "折りたたむ: チャット",
  "Show Chats": "表示: チャット",
  "Fold Modules": "折りたたむ: モジュール",
  "Show Modules": "表示: モジュール",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "ほかに実行中",
  "Temporary files": "一時ファイル",
  "outside the board": "ボードの外",
  "Root approved": "Root が承認",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "すべて表示",
  "Folded into lines": "行にまとめて表示",
  __patterns: [
    [/^(\d+) more chats? after these$/, "ほかに $1 件のチャット"],
    [/^Bring back: (.+)$/, "戻す: $1"],
    [/^Not needed: (.+)$/, "不要: $1"],
  ],
};
export default SELF;
