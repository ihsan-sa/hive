// ko: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that ko lacked after lang-ko-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "프로젝트 채팅",
  "Chats": "채팅",
  "Modules": "모듈",
  "Other conversations": "다른 대화",
  "marked not needed": "필요 없음으로 표시됨",
  "more chat": "개 채팅 더",
  "more chats": "개 채팅 더",
  "Bring back: up the list again": "되돌리기: 목록 위로 다시 올립니다",
  "Not needed: move it to the bottom of the list": "필요 없음: 목록 맨 아래로 옮깁니다",
  "Back to the first": "처음으로 돌아가기",
  "waiting for": "대기 중:",
  "Move some tracks or chats to a new project or another one": "트랙이나 채팅 일부를 새 프로젝트나 다른 프로젝트로 옮기기",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "이(가) 그곳으로 옮겨지고, 열린 할 일은 복사됩니다. 같은 이름의 트랙은 그곳의 트랙에 합쳐집니다.",
  "Done: puts a one-line “done” in the conversation and clears the card": "완료: 대화에 한 줄짜리 “완료”를 남기고 카드를 지웁니다",
  "Fold Projects": "접기: 프로젝트",
  "Show Projects": "보기: 프로젝트",
  "Fold Project chats": "접기: 프로젝트 채팅",
  "Show Project chats": "보기: 프로젝트 채팅",
  "Fold Chats": "접기: 채팅",
  "Show Chats": "보기: 채팅",
  "Fold Modules": "접기: 모듈",
  "Show Modules": "보기: 모듈",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "함께 실행 중",
  "Temporary files": "임시 파일",
  "outside the board": "보드 밖",
  "Root approved": "Root가 승인함",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "전체 표시",
  "Folded into lines": "줄로 접어 표시",
  __patterns: [
    [/^(\d+) more chats? after these$/, "이 뒤로 채팅 $1개 더"],
    [/^Bring back: (.+)$/, "되돌리기: $1"],
    [/^Not needed: (.+)$/, "필요 없음: $1"],
  ],
};
export default SELF;
