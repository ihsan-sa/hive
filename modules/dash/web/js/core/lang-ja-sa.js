// Japanese: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "アカウントと上限",
  "Purchases": "購入",
  "Devices and sign-in": "デバイスとサインイン",
  "Advanced": "詳細設定",
  "Don't use this account": "このアカウントを使わない",
  "Weekly line": "週の上限",
  "Projects export and import": "プロジェクトの書き出しと取り込み",
  "Models and power": "モデルと電源",
  "Data and secrets": "データとシークレット",
  "This Hive": "この Hive",
  "Back to Settings": "設定に戻る",
  "Weekly use not read yet": "週の使用量はまだ読み込まれていません",
  "Style": "スタイル",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Etsy や Mouser のようにエージェントを拒むサイト向け：Hive のブラウザーで一度サインインすると、エージェントがページを読めます。購入、投稿、変更は一切しません。銀行や決済サイトは対象外です。",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "$1 を使わない"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "今週の $1 を使用"],
  ],
};
export default SELF;
