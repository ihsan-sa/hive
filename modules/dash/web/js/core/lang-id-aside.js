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
  // the front as a queue (core/needs.js queueOn)
  "Work that can't go on until you act, what holds up the most first. Each one opens in its conversation, at that message.": "Pekerjaan yang tidak bisa lanjut sampai Anda bertindak, yang paling menghambat dahulu. Masing-masing terbuka di percakapannya, pada pesan itu.",
  "Agents would like your view, and the work goes on meanwhile. What holds up the most first; each one opens at its message.": "Agen ingin pendapat Anda, dan pekerjaan tetap berjalan sementara itu. Yang paling menghambat dahulu; masing-masing terbuka pada pesannya.",
  "Not in the count: what comes next, in the same order. Answer one above and the next moves up.": "Tidak masuk hitungan: yang berikutnya, dalam urutan yang sama. Jawab satu di atas dan yang berikutnya naik.",
  "Put off for later, and out of the count. What you put here stays until you bring it back; what an agent put here comes back when it is its turn.": "Ditunda dan tidak masuk hitungan. Yang kamu taruh di sini tetap di sini sampai kamu mengembalikannya; yang ditaruh agen kembali saat gilirannya tiba.",
  "What waits on you, what holds up the most first: each one opens in its conversation, at that message.": "Yang menunggu Anda, yang paling menghambat dahulu: masing-masing terbuka di percakapannya, pada pesan itu.",
  "What waits on you, what holds up the most first; every exchange you had is under it": "Yang menunggu Anda, yang paling menghambat dahulu; setiap pertukaran pesan Anda ada di bawahnya",
  "What waits on you, what holds up the most first, each in its conversation": "Yang menunggu Anda, yang paling menghambat dahulu, masing-masing di percakapannya",
  "What waits on it": "Yang menunggunya",
  "Order: by what waits on it, or by focus": "Urutan: menurut yang menunggunya, atau menurut fokus",
  __patterns: [
    [/^(\d+) blocked on you$/, (_, n) => `${n} terhambat oleh Anda`],
    [/^(\d+) want your thoughts$/, (_, n) => `${n} ingin pendapat Anda`],
    [/^(\d+) in front, (\d+) next, in (\d+) conversations?$/, (_, a, b, c) => `${a} di depan, ${b} berikutnya, dalam ${c} percakapan`],
    [/^( · )?(\d+) more, in the same order$/, (_, d, n) => `${d || ""}${`${n} lagi, dalam urutan yang sama`}`],
    [/^(\d+) things? waits? on you, what holds up the most first\.$/, (_, n) => `${n} hal menunggu Anda, yang paling menghambat dahulu.`],
    [/^Probably not yours now · (\d+)$/, (_, n) => `${SELF["Probably not yours now"]} · ${n}`],
    [/^Taken as the same one (\S+) put away(?: (.+?))?: “([\s\S]*)”$/, (_, w, d, t) => (w === "you" ? `Dianggap sama dengan yang Anda singkirkan${d ? ` (${d})` : ""}: “${t}”` : `Dianggap sama dengan yang disingkirkan ${w}${d ? ` (${d})` : ""}: “${t}”`)],
    [/^(Looks done or past|An agent can do this|Nothing waits on it|Same as another one here|Probably not yours now): ([\s\S]+)$/, (_, l, x) => `${SELF[l]}: ${x}`],
    [/^Folded: ([\s\S]+)$/, (_, x) => `${SELF.Folded}: ${x}`],
  ],
};
export default SELF;
