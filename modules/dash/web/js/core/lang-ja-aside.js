// ja: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "今はあなたの対応が不要と思われるもの",
  "Not in the count. Each says why; Show again keeps it on your list.": "件数に含まれません。それぞれに理由があります。「再表示」でリストに残せます。",
  "Show again": "再表示",
  "Looks done or past": "完了または期限切れのようです",
  "An agent can do this": "エージェントができます",
  "Nothing waits on it": "これを待っているものはありません",
  "Same as another one here": "ここにある別の依頼と同じです",
  "Folded": "折りたたみ",
  "It looked like it isn't yours to do now": "今はあなたの対応が不要に見えました",
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `あなたが片付けたものと同じと判断${d ? ` (${d})` : ""}:「${t}」` : `${w} が片付けたものと同じと判断${d ? ` (${d})` : ""}:「${t}」`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
