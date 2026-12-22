// ko: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("ko-KR");
const SELF = {
  "Rules and judgement": "규칙과 판단",
  "Told at the start": "시작할 때 들은 내용",
  "Decided without asking": "묻지 않고 결정한 것",
  "Stopped by a check": "검사에서 막힌 횟수",
  "From the page every agent starts with": "모든 에이전트가 처음 받는 페이지에서",
  "From the agents' memory list": "에이전트의 메모리 목록에서",
  "From the message that started it": "에이전트를 시작한 메시지에서",
  "The check on posts": "게시물 검사",
  "The check on waiting": "대기 검사",
  "The GitHub block list": "GitHub 차단 목록",
  "The check for new messages": "새 메시지 검사",
  "The check at the end of a turn": "턴이 끝날 때의 검사",
  "A check": "검사",
  "Change this": "이것 바꾸기",
  "Start a chat about changing this. Nothing is sent until you press Send.": "이것을 바꾸기 위한 채팅을 시작합니다. 보내기를 누르기 전에는 아무것도 전송되지 않습니다.",
  "Couldn't load these.": "불러오지 못했습니다.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `규칙 ${u ? "최대 " : ""}${N(r)}개, 엄격한 제한 ${N(l)}개`],
    [/^([\d,]+) hard limits?$/, (_, n) => `엄격한 제한 ${N(n)}개`],
    [/^([\d,]+) rules? on how to act$/, (_, n) => `행동 방식에 관한 규칙 ${N(n)}개`],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => `이곳의 작동 방식에 관한 설명 ${N(n)}줄`],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => `아직 분류되지 않은 내용 ${N(n)}줄`],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => `모두 ${N(n)}단어` + (f ? `, 나에 관한 사실 ${N(f)}개 포함` : "")],
    [/^([\d,]+) things?$/, (_, n) => `${N(n)}개`],
    [/^([\d,]+) times?$/, (_, n) => `${N(n)}번`],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => `그 외 이전 에이전트 ${N(n)}개`],
  ],
};
export default SELF;
