// id: asks folded as probably not theirs now, or taken as one already put away (core/needs.js laterSays, views/yours.js, model.js OFF_COUNT). Exact English keys.
const SELF = {
  "Probably not yours now": "Mungkin bukan urusan Anda sekarang",
  "Not in the count. Each says why; Show again keeps it on your list.": "Tidak masuk hitungan. Masing-masing menyebut alasannya; Tampilkan lagi menyimpannya di daftar Anda.",
  "Show again": "Tampilkan lagi",
  "Looks done or past": "Tampaknya sudah selesai atau lewat",
  "An agent can do this": "Agen bisa mengerjakannya",
  "Nothing waits on it": "Tidak ada yang menunggu ini",
  "Same as another one here": "Sama dengan yang lain di sini",
  "Folded": "Dilipat",
  "It looked like it isn't yours to do now": "Tampaknya ini bukan tugas Anda sekarang",
  __patterns: [
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Dianggap sama dengan yang Anda singkirkan${d ? ` (${d})` : ""}: “${t}”` : `Dianggap sama dengan yang disingkirkan ${w}${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
