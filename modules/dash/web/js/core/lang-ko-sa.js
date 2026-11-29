// Korean: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "계정 및 한도",
  "Purchases": "구매",
  "Devices and sign-in": "기기 및 로그인",
  "Advanced": "고급",
  "Don't use this account": "이 계정 사용 안 함",
  "Weekly line": "주간 기준선",
  "Projects export and import": "프로젝트 내보내기 및 가져오기",
  "Models and power": "모델 및 전원",
  "Data and secrets": "데이터 및 비밀",
  "This Hive": "이 Hive",
  "Back to Settings": "설정으로 돌아가기",
  "Weekly use not read yet": "주간 사용량을 아직 읽지 못했습니다",
  "Style": "스타일",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Etsy나 Mouser처럼 에이전트를 막는 사이트용: Hive의 브라우저로 한 번 로그인하면 에이전트가 페이지를 읽습니다. 구매, 게시, 변경은 절대 하지 않습니다. 은행이나 결제 사이트는 제외합니다.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "$1 사용 안 함"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "이번 주 $1 사용"],
  ],
};
export default SELF;
