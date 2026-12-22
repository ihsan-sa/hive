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
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `직접 치워 둔 것과 같은 항목으로 봄${d ? ` (${d})` : ""}: “${t}”` : `${w} 에이전트가 치워 둔 것과 같은 항목으로 봄${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
