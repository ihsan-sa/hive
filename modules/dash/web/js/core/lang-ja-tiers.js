// ja: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Take it back and choose again": "回答を取り消して選び直す",
  "finishing up": "仕上げ中",
  "Pause gently": "穏やかに一時停止",
  "Stop now": "今すぐ停止",
  "pause gently": "穏やかに一時停止",
  "stop now": "今すぐ停止",
  "pausing gently": "穏やかに一時停止中",
  "How": "方法",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "新しい作業は始まりません。あなたが書いたメッセージでは引き続き始まります。再開すると止まったところから作業を続けます。",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "作業中のエージェントは、どこまで進んだかを1行書いてから、次のステップでターンを終えます。",
  "All work is pausing gently until you resume it.": "再開するまで、すべての作業を穏やかに一時停止しています。",
  "All work is stopped until you resume it.": "再開するまで、すべての作業を停止しています。",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "1つのフォーカスや会話だけを一時停止するには、そのメニューを使ってください。設定の作業ティアでも、週の使用量の一定割合でティアを自動的に一時停止または停止できます。",
  "No usage level to pause gently": "穏やかに一時停止する使用量レベルなし",
  "No usage level to stop now": "今すぐ停止する使用量レベルなし",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "週の使用量がこの割合を超えると、ティアは穏やかに一時停止します。エージェントは区切りのよいところまで進めます",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "週の使用量がこの割合を超えると、ティアは今すぐ停止します。エージェントは次のステップでターンを終えます",
  // an automatic usage pause (core/tiers.py usage_levels) and its Resume: design pass 1218 #1
  "Paused by usage": "使用量で一時停止中",
  "Resume anyway": "それでも再開",
  "It runs past its usage level until usage next drops back under it": "使用量が再びこの水準を下回るまで、水準を超えても動き続けます",
  "usage passed this tier's level, so nothing new starts; it runs again by itself once usage is back under": "使用量がこのティアの水準を超えたため、新しい作業は始まりません。使用量が下回ると自動で再開します",
  // design pass 1218 #2, #3: the labels over a tier's stop point and levels, and the Stop now ask
  "Start nothing new past": "これを超えたら新しく始めない",
  "Pause gently past": "これを超えたら穏やかに一時停止",
  "Stop now past": "これを超えたら今すぐ停止",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "週の$1%で穏やかに一時停止"],
    [/^Stop now at (\d+)% of the week$/, "週の$1%で今すぐ停止"],
  ],
};
