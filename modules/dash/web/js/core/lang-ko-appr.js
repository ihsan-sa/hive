// ko: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "카드는 승인하거나 root가 당신의 말을 기록하면 이 목록에서 사라집니다. 각 카드는 가장 최신 것만 보입니다.",
  "Approve on the newer message": "새 메시지에서 승인하기",
  "Approvals here": "여기의 승인",
  "Approvals waiting for you": "승인을 기다리는 항목",
  "Cards in this conversation waiting for your approval, beside it": "이 대화에서 승인을 기다리는 카드, 옆에 표시",
  "Copy this text": "이 텍스트 복사",
  "Nothing in this conversation is waiting for your approval.": "이 대화에는 승인을 기다리는 항목이 없습니다.",
  "Scroll the conversation to this card's message": "이 카드의 메시지까지 대화를 스크롤합니다",
  "Show in chat": "채팅에서 보기",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "설정 단계",
  "A step only you can take": "당신만 할 수 있는 단계",
  "Not done yet, as of the last check.": "마지막 확인 기준으로 아직 끝나지 않았습니다.",
  "Press No in the message box under the request to turn this step down.": "이 단계를 거절하려면 요청 아래 메시지 상자에서 아니요를 누르세요.",
  "Scroll the conversation to this request": "대화를 이 요청까지 스크롤",
  "Sends a signed No under this request: the agent goes on without this step": "이 요청 아래에 서명된 아니요를 보냅니다. 에이전트는 이 단계 없이 계속합니다",
  "Won't do it": "하지 않겠습니다",
  "the place the request names": "요청이 가리키는 곳",
  "· a step only you can take": "· 당신만 할 수 있는 단계",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "이 대화에서 카드 1개가 승인을 기다립니다, 옆에 표시"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "이 대화에서 카드 $1개가 승인을 기다립니다, 옆에 표시"],
  ],
};
export default W;
