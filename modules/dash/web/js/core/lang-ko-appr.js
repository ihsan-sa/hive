// ko: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "카드는 승인하거나 root가 당신의 말을 기록하면 이 목록에서 사라집니다. 각 카드는 가장 최신 것만 보입니다.",
  "Approvals here": "여기의 승인",
  "Approvals waiting for you": "승인을 기다리는 항목",
  "Cards in this conversation waiting for your approval, beside it": "이 대화에서 승인을 기다리는 카드, 옆에 표시",
  "Copy this text": "이 텍스트 복사",
  "Nothing in this conversation is waiting for your approval.": "이 대화에는 승인을 기다리는 항목이 없습니다.",
  "Scroll the conversation to this card's message": "이 카드의 메시지까지 대화를 스크롤합니다",
  "Show in chat": "채팅에서 보기",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "이 대화에서 카드 1개가 승인을 기다립니다, 옆에 표시"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "이 대화에서 카드 $1개가 승인을 기다립니다, 옆에 표시"],
  ],
};
export default W;
