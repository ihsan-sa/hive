// ko: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Take it back and choose again": "답을 취소하고 다시 고르기",
  "finishing up": "마무리하는 중",
  "Pause gently": "천천히 일시 중지",
  "Stop now": "지금 중지",
  "pause gently": "천천히 일시 중지",
  "stop now": "지금 중지",
  "pausing gently": "천천히 일시 중지하는 중",
  "How": "방법",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "새 작업은 시작되지 않습니다. 직접 쓴 메시지는 여전히 작업을 시작합니다. 재개하면 멈춘 곳부터 이어서 합니다.",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "작업 중인 에이전트는 어디까지 했는지 한 줄 남기고 다음 단계에서 차례를 끝냅니다.",
  "All work is pausing gently until you resume it.": "재개할 때까지 모든 작업을 천천히 일시 중지하는 중입니다.",
  "All work is stopped until you resume it.": "재개할 때까지 모든 작업이 중지되었습니다.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "포커스나 대화 하나만 일시 중지하려면 그 메뉴를 쓰세요. 설정의 작업 티어에서도 주간 사용량의 일정 비율에서 티어를 스스로 일시 중지하거나 중지할 수 있습니다.",
  "No usage level to pause gently": "천천히 일시 중지할 사용량 수준 없음",
  "No usage level to stop now": "지금 중지할 사용량 수준 없음",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "주간 사용량이 이 비율을 넘으면 티어가 천천히 일시 중지됩니다. 에이전트는 적당한 멈춤 지점까지 마칩니다",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "주간 사용량이 이 비율을 넘으면 티어가 지금 중지됩니다. 에이전트는 다음 단계에서 차례를 끝냅니다",
  // an automatic usage pause (core/tiers.py usage_levels) and its Resume: design pass 1218 #1
  "Paused by usage": "사용량으로 일시 중지됨",
  "Resume anyway": "그래도 재개",
  "It runs past its usage level until usage next drops back under it": "사용량이 다시 이 기준 아래로 내려갈 때까지 기준을 넘어도 계속 실행됩니다",
  "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under": "사용량이 이 티어의 기준을 넘어 새 작업이 시작되지 않습니다. 사용량이 다시 내려가면 저절로 다시 실행됩니다",
  // design pass 1218 #2, #3: the labels over a tier's stop point and levels, and the Stop now ask
  "Start nothing new past": "이 수준을 넘으면 새로 시작 안 함",
  "Pause gently past": "이 수준을 넘으면 부드럽게 일시 중지",
  "Stop now past": "이 수준을 넘으면 지금 중지",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "주간 $1%에서 천천히 일시 중지"],
    [/^Stop now at (\d+)% of the week$/, "주간 $1%에서 지금 중지"],
  ],
};
