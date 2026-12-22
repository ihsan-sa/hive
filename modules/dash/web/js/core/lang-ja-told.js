// ja: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("ja-JP");
const SELF = {
  "Rules and judgement": "ルールと判断",
  "Told at the start": "開始時の指示",
  "Decided without asking": "確認せずに決めたこと",
  "Stopped by a check": "チェックで止められた回数",
  "From the page every agent starts with": "すべてのエージェントが最初に読むページから",
  "From the agents' memory list": "エージェントのメモリ一覧から",
  "From the message that started it": "起動のきっかけになったメッセージから",
  "The check on posts": "投稿内容のチェック",
  "The check on waiting": "待機のチェック",
  "The GitHub block list": "GitHubのブロックリスト",
  "The check for new messages": "新着メッセージのチェック",
  "The check at the end of a turn": "ターン終了時のチェック",
  "A check": "チェック",
  "Change this": "これを変える",
  "Start a chat about changing this. Nothing is sent until you press Send.": "これを変えるためのチャットを始めます。「送信」を押すまで何も送られません。",
  "Couldn't load these.": "読み込めませんでした。",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `ルール${u ? "最大" : ""}${N(r)}件、厳格な制限${N(l)}件`],
    [/^([\d,]+) hard limits?$/, (_, n) => `厳格な制限${N(n)}件`],
    [/^([\d,]+) rules? on how to act$/, (_, n) => `行動のしかたに関するルール${N(n)}件`],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => `ここでの仕組みに関する説明${N(n)}行`],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => `未分類${N(n)}行`],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => `全部で${N(n)}語` + (f ? `（あなたに関する事実${N(f)}件を含む）` : "")],
    [/^([\d,]+) things?$/, (_, n) => `${N(n)}件`],
    [/^([\d,]+) times?$/, (_, n) => `${N(n)}回`],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => `ほかに以前のエージェント${N(n)}件`],
  ],
};
export default SELF;
