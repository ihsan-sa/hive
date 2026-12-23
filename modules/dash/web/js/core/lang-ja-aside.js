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
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "あなたが対応するまで進められない作業です。影響の大きい順に並び、それぞれスレッドの該当メッセージで開きます。",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "エージェントが意見を求めています。その間も作業は進みます。影響の大きい順に並び、それぞれ該当メッセージで開きます。",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "件数に含まれないもの: 次に来る項目を同じ順で表示します。上の項目に答えると、次の項目が繰り上がります。",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "後回しにした項目で、件数には含まれません。自分で入れたものは戻すまでここに残り、エージェントが入れたものは順番が来ると戻ります。",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "対応待ちを影響の大きい順に表示します。各項目はスレッドのそのメッセージで開きます。",
  "What waits on you, what holds up the most first; every exchange you had is under it": "対応待ちを影響の大きい順に表示します。これまでのやり取りはその下にあります",
  "What waits on you, what holds up the most first, each in its conversation": "対応待ち(影響の大きい順、各スレッドごと)",
  "What waits on it": "待っている作業の順",
  "Order: by what waits on it, or by focus": "並び順: 待っている作業の順、またはフォーカス別",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n}件があなた待ちで停止中`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n}件が意見を求めています`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${c}件のスレッドに先頭${a}件、次に${b}件`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`ほか${n}件(同じ順)`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n}件が対応待ちです(影響の大きい順)。`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `あなたが片付けたものと同じと判断${d ? ` (${d})` : ""}:「${t}」` : `${w} が片付けたものと同じと判断${d ? ` (${d})` : ""}:「${t}」`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
