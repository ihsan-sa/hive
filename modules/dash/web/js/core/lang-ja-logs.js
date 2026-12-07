// ja: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "ログをまとめる",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "選んだ期間にエージェントがしたことを1つのzipに：会話記録、ボード、Hiveのイベント。秘密情報は伏せ字にし、渡す前にもう一度確認します。",
  "How far back": "期間",
  "Last hour": "過去1時間",
  "Last 6 hours": "過去6時間",
  "Last day": "過去1日",
  "Last 3 days": "過去3日",
  "Last week": "過去1週間",
  "Package": "まとめる",
  "Package the logs as a zip": "ログをzipにまとめる",
  "Checking how much there is to pack…": "まとめる量を確かめています…",
  "Packing the logs": "ログをまとめています",
  "What the pack holds": "まとめた内容",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "このサインインではもう追えません（しばらく操作がなかったためフルアクセスが終了しました）。もう一度サインインして、ログをまとめ直してください",
  "your Hive stopped answering; try again in a while": "Hiveが応答しなくなりました。しばらくしてからもう一度お試しください",
  "logs are already being packed; try again when it's done": "ログはすでにまとめている最中です。終わってからもう一度お試しください",
  "this Hive can't pack logs: the hivelog module isn't installed": "このHiveではログをまとめられません：hivelogモジュールがインストールされていません",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "最後の確認で秘密情報のようなものがまだ見つかったため、zipは渡しません。hivelogのまとめ処理を調べるようエージェントに頼んでください",
  "the pack didn't make its zip": "まとめ処理がzipを作りませんでした",
  "can't reach the server": "サーバーに接続できません",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `この期間の会話記録はここで約${a} GBあり、このHiveが一度にまとめられる量（最大${c} GB）を超えています。` + (n ? `${n}時間以内の期間を選んでください` : (l ? `過去1時間でも${l} GBあります。` : "") + `必要なスレッドだけをhivelogでまとめるようエージェントに頼んでください`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} はまとめた時点でまだ動いていました。止まってからもう一度まとめてください`); return b + (m ? `、ほか同様のもの ${k} 件` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog が次のエラーで止まりました：${x}`; } const m = SZ.exec(e); return m ? big(m[1], m[2], m[3], m[4]) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `ログをまとめています… 経過 ${t}。`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} をダウンロードしています。まとめられなかったログがあります。下に一覧があります。`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} をダウンロードしています。`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `ログをまとめられませんでした：${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `ログのまとめ：${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `${s} セッション、${f} ファイルをまとめ、秘密情報 ${m} 件を伏せ字にしました。`],
    [/^Missing: (.+)$/, (_, x) => "不足：" + body(x)],
    [/^Note: (.+)$/, (_, x) => "注：" + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `ほか ${n} 件（zipのマニフェストに記載）`],
  ],
};
