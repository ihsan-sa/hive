// ko: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-ko.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const HOW = u => (u.includes("one after another") ? "하나씩 차례로 쓰면 " : u.includes("side by side") ? "나란히 쓰면 " : "");
const WHO = { "The one plan in use": "사용 중인 유일한 요금제", "Your plan": "요금제" };
export default {
  "How your plans are used": "요금제 사용 방식",
  "All at once": "모두 동시에",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "새 에이전트는 이번 주 여유가 가장 많은 요금제에서 시작하므로 요금제들이 나란히 사용됩니다.",
  "One after another": "하나씩 차례로",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "에이전트는 여유가 있는 첫 번째 요금제에서 시작하고, 그 요금제가 소진되면 다음으로 넘어갑니다.",
  "Your plans, first used first": "요금제, 사용하는 순서",
  "That wasn't saved, so your plans are used as before.": "저장되지 않아 요금제는 이전처럼 사용됩니다.",
  "No run-out time yet: its pace isn't known": "언제 소진될지 아직 알 수 없습니다(속도를 모름)",
  "Isn't being used": "사용하지 않는 중",
  "Used up until it resets": "소진됨, 초기화를 기다리는 중",
  "None of your plans is being used.": "사용 중인 요금제가 없습니다.",
  "Your plan isn't being used.": "요금제를 사용하고 있지 않습니다.",
  "No run-out time yet: the pace isn't known.": "언제 소진될지 아직 알 수 없습니다(속도를 모름).",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "사용 중인 유일한 요금제",
  "Your plans have": "모든 요금제",
  "one after another": "하나씩 차례로",
  "side by side": "나란히",
  "run out": "소진되었습니다",
  "the first": "첫 번째",
  "it resets": "초기화됩니다",
  "they reset, the last one": "마지막 초기화",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "아직 기록이 없습니다. 계정을 읽는 대로 채워집니다.",
  "Plans": "요금제",
  "View as a table": "표로 보기",
  "View as a graph": "그래프로 보기",
  "Work done": "한 작업",
  "How full each plan's week is": "요금제별 이번 주 사용률",
  "Together": "합계",
  "No work": "작업 없음",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n}: 가장 먼저 ${w}에 복구됩니다.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `${w}에 전부 복구됩니다.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `소진됨, ${w}에 초기화됩니다`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `이 속도면 ${w}에 소진됩니다${p ? `(중단선 ${p}%)` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `소진되지 않습니다. ${w}에 초기화될 때 약 ${p}% 남습니다`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => n === "have" ? `요금제가 모두 소진되었습니다.${w ? ` 첫 번째는 ${w}에 초기화됩니다.` : ""}` : `${WHO[who]}가 소진되었습니다.${w ? ` ${w}에 초기화됩니다.` : ""}`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => n === "run" ? `${HOW(who)}이 속도로는 ${w}에 요금제가 모두 소진됩니다.` : `이 속도면 ${WHO[who]}가 ${w}에 소진됩니다.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => n === "it resets"
      ? `이 속도면 ${WHO[who]}가 소진되지 않습니다. ${w}에 초기화될 때 약 ${p}% 남습니다.` : `${HOW(who)}이 속도로는 요금제가 소진되지 않습니다. 마지막 요금제가 ${w}에 초기화될 때 약 ${p}% 남습니다.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `여유가 있는 로그인이 없어 새로 시작되는 것이 없습니다.${l ? ` 가장 먼저 초기화되는 것은 ${l}이며 ${d} 후입니다.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (?:are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, p) => `${one ? `${one}만` : `로그인 ${m}개 중 ${n}개가`} 새 실행을 받을 수 있습니다.${hot ? ` ${hot}의 사용량은 5시간 한도의 ${p}%입니다.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "$1 위로 이동"],
    [/^Move (.+) down$/, "$1 아래로 이동"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1: 이제 $3개 중 $2번째입니다"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "시작기가 $1을(를) 다시 사용할 수 있습니다. 새 실행은 정한 순서에서 여유가 있는 첫 번째 계정으로 갑니다."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `에이전트는 ${b}%에서 멈췄고 ${w}에 다시 시작합니다.` : `에이전트는 ${a}%에서 멈춥니다.`) + ` 직접 요청한 작업은 ${s}%까지 계속됩니다.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "에이전트는 $1%에서 멈춥니다. 이 중단선은 직접 요청한 작업에 적용됩니다."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "정가 기준 $1"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "정가 기준 $1, 최근 7일"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "한 작업: 오늘 $1, 월요일부터 $2(API 정가 기준). 이 금액과 관계없이 요금제 가격은 같습니다."],
    [/^Together (\$[\d.,\s]+)$/, "합계 $1"],
    [/^Other (\$[\d.,\s]+)$/, "기타 $1"],
  ],
};
