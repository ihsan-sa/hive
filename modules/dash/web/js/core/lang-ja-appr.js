// ja: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "カードは、あなたが承認するか root があなたの言葉を記録すると、この一覧から消えます。各カードは最新のものだけを表示します。",
  "Approve on the newer message": "新しいメッセージで承認する",
  "Approvals here": "ここの承認",
  "Approvals waiting for you": "あなたを待っている承認",
  "Cards in this conversation waiting for your approval, beside it": "この会話であなたの承認を待っているカード（横に表示）",
  "Copy this text": "このテキストをコピー",
  "Nothing in this conversation is waiting for your approval.": "この会話にはあなたの承認を待っているものはありません。",
  "Scroll the conversation to this card's message": "この会話をこのカードのメッセージまでスクロールします",
  "Show in chat": "チャットで表示",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "設定の手順",
  "A step only you can take": "あなたにしかできない手順",
  "Not done yet, as of the last check.": "前回の確認では、まだ終わっていません。",
  "Press No in the message box under the request to turn this step down.": "この手順を断るには、依頼の下のメッセージ欄で「いいえ」を押してください。",
  "Scroll the conversation to this request": "会話をこの依頼までスクロール",
  "Sends a signed No under this request: the agent goes on without this step": "この依頼の下に署名付きの「いいえ」を送ります。エージェントはこの手順なしで進めます",
  "Won't do it": "やりません",
  "the place the request names": "依頼が示す場所",
  "· a step only you can take": "· あなたにしかできない手順",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "この会話で 1 件のカードがあなたの承認を待っています（横に表示）"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "この会話で $1 件のカードがあなたの承認を待っています（横に表示）"],
  ],
};
export default W;
