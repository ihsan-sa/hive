// ja: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-ja.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const HOW = u => (u.includes("one after another") ? "1つずつ順番に使うと、" : u.includes("side by side") ? "並行して使うと、" : "");
const WHO = { "The one plan in use": "使用中の唯一のプラン", "Your plan": "プラン" };
export default {
  "How your plans are used": "プランの使い方",
  "All at once": "すべて同時に",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "新しいエージェントは、今週の余裕が最も大きいプランで始まります。そのため、プランは並行して使われます。",
  "One after another": "1つずつ順番に",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "エージェントは余裕のある最初のプランで始まり、それを使い切ると次のプランに移ります。",
  "Your plans, first used first": "プラン（使う順）",
  "That wasn't saved, so your plans are used as before.": "保存できませんでした。プランはこれまでどおり使われます。",
  "No run-out time yet: its pace isn't known": "いつ使い切るかはまだ分かりません（ペースが不明です）",
  "Isn't being used": "使われていません",
  "Used up until it resets": "使い切りました。リセット待ちです",
  "None of your plans is being used.": "使われているプランはありません。",
  "Your plan isn't being used.": "プランは使われていません。",
  "No run-out time yet: the pace isn't known.": "いつ使い切るかはまだ分かりません（ペースが不明です）。",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "使用中の唯一のプラン",
  "Your plans have": "すべてのプラン",
  "one after another": "1つずつ順番に",
  "side by side": "同時に",
  "run out": "使い切りました",
  "the first": "最初のリセット",
  "it resets": "リセットされる",
  "they reset, the last one": "最後のリセット",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "まだ履歴がありません。アカウントの読み取りが進むと埋まっていきます。",
  "Plans": "プラン",
  "View as a table": "表で表示",
  "View as a graph": "グラフで表示",
  "Work done": "行った作業",
  "How full each plan's week is": "各プランの週の使用率",
  "Together": "合計",
  "No work": "作業なし",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `最初に戻るのは${n}で、${w}です。`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `${w}に全量が戻ります。`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `使い切りました。${w}にリセットされます`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `このペースでは${w}に使い切ります${p ? `（停止ライン ${p}%）` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `使い切りません。${w}のリセット時に約${p}%残ります`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => n === "have" ? `すべてのプランを使い切りました。${w ? `最初のリセットは${w}です。` : ""}` : `${WHO[who]}を使い切りました。${w ? `${w}にリセットされます。` : ""}`],
    [/^(Used .+, your plans|The one plan in use|Your plan) (runs?) out (.+) at this pace\.$/, (_, who, n, w) => n === "run" ? `${HOW(who)}このペースではすべてのプランを${w}に使い切ります。` : `このペースでは${WHO[who]}を${w}に使い切ります。`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => n === "it resets"
      ? `このペースでは${WHO[who]}を使い切りません。${w}のリセット時に約${p}%残ります。` : `${HOW(who)}このペースではプランを使い切りません。最後のプランが${w}にリセットされる時点で、約${p}%残ります。`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `余裕のあるアカウントがないため、新しい実行は始まりません。${l ? `最初にリセットされるのは${l}で、${d}後です。` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (?:are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, p) => `${one ? `新しい実行を受け付けられるのは${one}のみです。` : `${m}件のアカウントのうち${n}件が新しい実行を受け付けられます。`}${hot ? `${hot}は5時間の上限の${p}%に達しています。` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "$1 を上へ移動"],
    [/^Move (.+) down$/, "$1 を下へ移動"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 は$3件中$2番目になりました"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "起動役は $1 を再び使えます。新しい実行は、決めた順番で余裕のある最初のアカウントに割り当てられます。"],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `エージェントは${b}%で止まりました。${w}に再開します。` : `エージェントは${a}%で止まります。`) + `あなたの依頼は${s}%まで動きます。`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "エージェントは$1%で止まります。このラインはあなたの依頼に使われます。"],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "定価で$1"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "定価で$1、過去7日間"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "行った作業: 今日 $1、月曜日から $2（APIの定価）。この金額にかかわらず、プランの料金は変わりません。"],
    [/^Together (\$[\d.,\s]+)$/, "合計 $1"],
    [/^Other (\$[\d.,\s]+)$/, "その他 $1"],
  ],
};
