// ja: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "カードは、あなたが承認するか root があなたの言葉を記録すると、この一覧から消えます。各カードは最新のものだけを表示します。",
  "Approvals here": "ここの承認",
  "Approvals waiting for you": "あなたを待っている承認",
  "Cards in this conversation waiting for your approval, beside it": "この会話であなたの承認を待っているカード（横に表示）",
  "Copy this text": "このテキストをコピー",
  "Nothing in this conversation is waiting for your approval.": "この会話にはあなたの承認を待っているものはありません。",
  "Scroll the conversation to this card's message": "この会話をこのカードのメッセージまでスクロールします",
  "Show in chat": "チャットで表示",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "この会話で 1 件のカードがあなたの承認を待っています（横に表示）"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "この会話で $1 件のカードがあなたの承認を待っています（横に表示）"],
  ],
};
export default W;
