// ja: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "オフラインです。この端末に保存されたコピーで、読み取り専用です。返信には接続が必要です。",
  "Showing the chats this device last read. Trying again every few seconds.": "この端末で最後に読んだチャットを表示しています。数秒ごとに再試行しています。",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "オン。各返信の最初の1行が付きます。スマホのロック画面に表示され、公開サービスの ntfy.sh を経由します。下のトピックを知っている人は誰でもその行を読めるので、人に教えないでください。",
  "Show the reply's first line in the alert": "通知に返信の最初の1行を表示",
  "Hide the reply's first line": "返信の最初の1行を隠す",
  "The alerts now carry the reply's first line.": "通知に返信の最初の1行が付くようになりました。",
  "The alerts no longer carry any words from a reply.": "通知に返信の言葉は一切含まれなくなりました。",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "オフ：通知は何かが待っていることだけを伝えるので、ロック画面に返信の内容は表示されません。",
  "Anyone who can see your phone's lock screen can read that line.": "スマホのロック画面を見られる人なら誰でもその行を読めます。",
  "it stopped without saying why": "理由を示さずに止まりました",
  "your Hive restarted while this ran; start it again": "実行中に Hive が再起動しました。もう一度始めてください",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "このサインインでは追えなくなりました(しばらく操作がなかったためフルアクセスが終了しました)。Hive では実行が続いているので、もう一度サインインしてプロジェクトを確認してください",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "Hive が応答しなくなりました。まだ実行中かもしれないので、しばらくしてからプロジェクトを確認してください",
  "Move a project and its history to another Hive, as a zip.": "プロジェクトを履歴ごと zip で別の Hive に移します。",
  "Project to export": "エクスポートするプロジェクト",
  "No projects yet": "プロジェクトはまだありません",
  "Couldn't read the projects": "プロジェクトを読み込めませんでした",
  "Export": "エクスポート",
  "Export the project as a zip": "プロジェクトを zip でエクスポート",
  "Name on this Hive (optional)": "この Hive での名前（任意）",
  "Name for the project brought in": "取り込むプロジェクトの名前",
  "Bring in a project…": "プロジェクトを取り込む…",
  "Bring in a project from a zip": "zip からプロジェクトを取り込む",
  "What it did": "実行した内容",
  "Bring in a project": "プロジェクトを取り込む",
  "Exporting": "エクスポート中",
  "Bringing in": "取り込み中",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "サーバーに接続できません",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "zip ファイルではありません",
  "not a project export": "プロジェクトのエクスポートではありません",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "HIVE-EXPORT.json が入っていないため、Hive のプロジェクトのエクスポートではありません",
  "it used git LFS; run git lfs install in it to get the large files back": "git LFS を使っていました。大きなファイルを取り戻すには、その中で git lfs install を実行してください",
  "a project is already being exported or brought in; try again when it's done": "別のプロジェクトをエクスポートまたは取り込み中です。終わってからもう一度試してください",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `${n} という名前のプロジェクトがすでにあります。「名前」欄で別の名前を付けてください`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `新しい Hive で作られています（形式 ${v}）。先にこの Hive を更新してください（hive update）`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `展開すると ${a} MB になりますが、空きは ${b} MB しかありません`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "新しいトラック",
  "Add track": "トラックを追加",
  "Agents on it": "担当エージェント",
  "Working now": "作業中",
  "Not running now": "現在は停止中",
  "No chats yet. Start one with +.": "まだチャットはありません。+ で始めましょう。",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "トラックはこのプロジェクトの作業の一部です。ここではレーンとして表示されます。最初のチャットはその + から始めます。",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `${n} の新しいトラック`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `${n} にトラックを追加：作業の一部のためのレーン。チャットが始まるまでチャットはありません`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `このプロジェクトには ${n} という名前のトラックがすでにあります。別の名前を選んでください`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `担当エージェント ${a} 人、うち ${b} 人が作業中`],
    [/^(\d+) agents? on it$/, (_, a) => `担当エージェント ${a} 人`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `${n} をエクスポート中` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `${n} を取り込み中` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} をダウンロードしています。もう一方の Hive の設定で「プロジェクトを取り込む」から取り込んでください。`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} をエクスポートできませんでした: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `${n} として取り込みました。プロジェクトに表示されています。`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} を取り込めませんでした: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} をエクスポートしました: ${c} ファイル${g ? "と git の履歴" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} を取り込みました: ${c} ファイル${h ? "、git は " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `含めなかったもの: リンク ${a} 個、その他の特殊ファイル ${b} 個（zip には通常のファイルしか入りません）`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `外部からのコマンドとして除外: git フック ${a} 個、.git/config の設定 ${b} 件（リモートとブランチは残しました）`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `含めなかったもの: サブモジュール ${a} 個。もう一度取得するには、その中で git submodule update --init を実行してください`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `注: エクスポートは ${h} の時点で作られました`],
  ],
};
