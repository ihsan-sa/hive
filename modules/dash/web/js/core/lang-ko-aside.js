// ko: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "지금은 직접 하지 않아도 될 것 같은 항목",
  "Not in the count. Each says why; Show again keeps it on your list.": "개수에서 제외됩니다. 항목마다 이유가 있으며, 다시 표시를 누르면 목록에 남습니다.",
  "Show again": "다시 표시",
  "Looks done or past": "끝났거나 지난 것 같음",
  "An agent can do this": "에이전트가 할 수 있음",
  "Nothing waits on it": "이 일을 기다리는 것이 없음",
  "Same as another one here": "여기 있는 다른 항목과 같음",
  "Folded": "접힘",
  "It looked like it isn't yours to do now": "지금 직접 할 일이 아닌 것 같았습니다",
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "내가 처리해야 진행되는 작업을 영향이 큰 순으로 표시합니다. 각각 해당 대화의 그 메시지에서 열립니다.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "에이전트가 의견을 구하고 있으며, 그동안에도 작업은 계속됩니다. 영향이 큰 순으로 표시하며, 각각 해당 메시지에서 열립니다.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "개수에서 제외됨: 다음 차례 항목을 같은 순서로 표시합니다. 위에서 하나를 답하면 다음 항목이 올라옵니다.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "나중으로 미룬 항목이며 개수에서 제외됩니다. 직접 넣은 것은 다시 꺼낼 때까지 남아 있고, 에이전트가 넣은 것은 차례가 되면 돌아옵니다.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "확인을 기다리는 항목을 영향이 큰 순으로 표시합니다. 각 항목은 해당 대화의 그 메시지 위치에서 열립니다.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "확인 대기 항목을 영향이 큰 순으로 표시하며, 나눈 모든 대화는 그 아래에 있습니다",
  "What waits on you, what holds up the most first, each in its conversation": "확인을 기다리는 항목, 영향이 큰 순, 각각 해당 대화 안에 있습니다",
  "What waits on it": "기다리는 작업순",
  "Order: by what waits on it, or by focus": "정렬: 기다리는 작업순 또는 포커스별",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `나 때문에 멈춘 항목 ${n}건`],
    [/^(\d+) want your thoughts$/, (_, n) => `의견을 구하는 항목 ${n}건`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `대화 ${c}개에서 앞쪽 ${a}건, 다음 ${b}건`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n}건 더, 같은 순서`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `확인을 기다리는 항목 ${n}건, 영향이 큰 순.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `직접 치워 둔 것과 같은 항목으로 봄${d ? ` (${d})` : ""}: “${t}”` : `${w} 에이전트가 치워 둔 것과 같은 항목으로 봄${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
