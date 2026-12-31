// ja: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "→",
  "Fold them back into one line": "1 行にたたむ",
  "Show them here": "ここに表示",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "まだプランがない？エージェントには有料プランが必要です：",
  "No plan yet? Your Hive needs a paid one:": "まだプランがない？Hive には有料プランが必要です：",
  "Claude Pro or Max": "Claude Pro または Max",
  ". Sign in once you have it.": "。取得したらサインインしてください。",
  "ChatGPT Plus or Pro": "ChatGPT Plus または Pro",
  ", or an API key with credit from": "、またはクレジットのある API キー（",
  "or": "または",
  ". Any one of them is enough.": "）。どれか 1 つで十分です。",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "メールで送る",
  "Not done": "実行されませんでした",
  "Add at least one email": "メールアドレスを1つ以上追加してください",
  "Link made and copied.": "リンクを作成してコピーしました。",
  "Link made.": "リンクを作成しました。",
  "Anyone who has it can read the page.": "リンクを持っている人は誰でもページを読めます。",
  "Send it with Email it; only those emails can open it.": "「メールで送る」で送ってください。そのアドレスの人だけが開けます。",
  "It shows the conversation as it is now; Turn off ends it.": "今の会話をそのまま表示します。「オフにする」で終了します。",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "エージェント $1").replace(/ and /g, "と");
const N = (n, k) => k === "u" ? `更新 ${n} 件` : `メッセージ ${n} 件`;
const say = (n, k, x, w) => (x === "between agents" ? "エージェント間の" : x === "behind the scenes" ? "舞台裏の" : w ? nm(w) + (x === "between" ? " の間の" : " からの") : "") + N(n, k);
const fold = (h, n, k, x, w) => say(n, k, x, w) + (h ? "を隠す" : "");
export default {
  ...W,
  "All projects": "すべてのプロジェクト",
  "Today and yesterday": "今日と昨日",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "今日と昨日に動きがあったことを、プロジェクトごとに表示します。プロジェクト名をクリックすると全体が見られます。",
  __patterns: [
    [/^(\d+) more tracks$/, "他に$1件のトラック"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "他に$1件のプロジェクト"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "他に$1件のチャット"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "他1件のチャット"], [/^(\d+) chats had new messages$/, "$1件のチャットに新しいメッセージ"], [/^had new messages\.$/, "に新しいメッセージがありました。"], [/^Machine notices$/, "システムからのお知らせ"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `非表示のメッセージ ${n} 件: 開くと表示する方法がわかります`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
