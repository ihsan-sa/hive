// id: how your plans are used and when they run out (ui/plans.js, views/usage.js), thread 122318389782, 2026-12-23.
// Same rules as lang-id.js: exact English keys, and patterns for the lines built with a name, a time or a share of the week.
const at = w => w.replace(/(\d+\.\d+)$/, "pukul $1");   // "20.00" or "Jum 20.00"
const WHO = { "Used one after another, your plans": "Dipakai satu per satu, paket Anda", "Used side by side, your plans": "Dipakai berdampingan, paket Anda", "The one plan in use": "Satu-satunya paket yang dipakai", "Your plan": "Paket Anda", "Your plans": "Semua paket Anda" };
export default {
  "How your plans are used": "Cara paket Anda dipakai",
  "All at once": "Semua sekaligus",
  "Each new agent starts on the plan with the most room left this week, so your plans are used side by side.": "Setiap agen baru mulai di paket dengan sisa terbanyak minggu ini, jadi paket Anda dipakai berdampingan.",
  "One after another": "Satu per satu",
  "Agents start on the first plan that has room, and move to the next when it is used up.": "Agen mulai di paket pertama yang masih punya ruang, lalu pindah ke paket berikutnya saat paket itu habis.",
  "Your plans, first used first": "Paket Anda, sesuai urutan pemakaian",
  "That wasn't saved, so your plans are used as before.": "Perubahan itu tidak tersimpan, jadi paket Anda dipakai seperti sebelumnya.",
  "No run-out time yet: its pace isn't known": "Belum tahu kapan habis: lajunya belum diketahui",
  "Isn't being used": "Tidak sedang dipakai",
  "Used up until it resets": "Habis sampai direset",
  "None of your plans is being used.": "Tidak ada paket Anda yang sedang dipakai.",
  "Your plan isn't being used.": "Paket Anda tidak sedang dipakai.",
  "No run-out time yet: the pace isn't known.": "Belum tahu kapan habis: lajunya belum diketahui.",
  // pieces of the sentences below (allRuns), never alone on the page
  "The one plan in use": "Satu-satunya paket yang dipakai",
  "Your plans have": "Semua paket Anda",
  "one after another": "satu per satu",
  "side by side": "berdampingan",
  "run out": "habis",
  "the first": "yang pertama",
  "it resets": "direset",
  "they reset, the last one": "semuanya direset, yang terakhir",
  // the usage page's graph (ui/usagegraph.js)
  "No history yet: it fills in as the accounts are read.": "Belum ada riwayat: terisi seiring akun dibaca.",
  "Plans": "Paket",
  "View as a table": "Tampilkan sebagai tabel",
  "View as a graph": "Tampilkan sebagai grafik",
  "Work done": "Pekerjaan selesai",
  "How full each plan's week is": "Seberapa penuh minggu tiap paket",
  "Together": "Total",
  "No work": "Tidak ada pekerjaan",
  __patterns: [
    [/^(\S+) comes back first, (.+)\.$/, (_, n, w) => `${n} pulih lebih dulu, ${at(w)}.`],
    [/^It comes back in full ([^,]+)\.$/, (_, w) => `Pulih penuh ${at(w)}.`],
    // one plan's line (planRuns)
    [/^Used up until it resets (.+)$/, (_, w) => `Habis sampai direset ${at(w)}`],
    [/^Runs out (.+) at this pace(?:, at its (\d+)% line)?$/, (_, w, p) => `Habis ${at(w)} dengan laju ini${p ? `, di garis hentinya ${p}%` : ""}`],
    [/^Won't run out: about (\d+)% left when it resets (.+)$/, (_, p, w) => `Tidak akan habis: tersisa sekitar ${p}% saat direset ${at(w)}`],
    // all the plans together (allRuns)
    [/^(Your plans|The one plan in use|Your plan) (have|has) run out(?:; (?:the first|it) resets (.+))?\.$/, (_, who, n, w) => `${WHO[who]} sudah habis${w ? `; ${n === "have" ? "yang pertama " : ""}direset ${at(w)}` : ""}.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) runs? out (.+) at this pace\.$/, (_, who, w) => `${WHO[who]} habis ${at(w)} dengan laju ini.`],
    [/^(Used .+, your plans|The one plan in use|Your plan) won't run out at this pace: about (\d+)% is left when (they reset, the last one|it resets) (.+)\.$/, (_, who, p, n, w) => `${WHO[who]} tidak akan habis dengan laju ini: tersisa sekitar ${p}% saat ${n === "it resets" ? "direset" : "semuanya direset, yang terakhir"} ${at(w)}.`],
    // the page's first line (usageAnswer)
    [/^No login has room, so nothing new starts\.(?: The first to reset is (.+), in (.+)\.)?$/, (_, l, d) => `Tidak ada akun yang masih punya ruang, jadi tidak ada yang baru dimulai.${l ? ` Yang pertama direset adalah ${l}, dalam ${d}.` : ""}`],
    [/^(?:Only (\S+)|(\d+) of (\d+) logins) can take new runs\.(?: (.+) (?:are|is) at (\d+)% of the 5-hour limit\.)?$/, (_, one, n, m, hot, p) => `${one ? `Hanya ${one} yang` : `${n} dari ${m} akun`} bisa menerima proses baru.${hot ? ` ${hot} sudah di ${p}% dari batas 5 jam.` : ""}`],
    // the list in your order, and turning an account on again
    [/^Move (.+) up$/, "Naikkan $1"],
    [/^Move (.+) down$/, "Turunkan $1"],
    [/^(.+) is now number (\d+) of (\d+)$/, "$1 sekarang nomor $2 dari $3"],
    [/^The starter can use (.+) again\. New runs go to the first account in your order that has room\.$/, "Starter bisa memakai $1 lagi. Proses baru masuk ke akun pertama dalam urutan Anda yang masih punya ruang."],
    // where agents stop on Codex, and the person's own line (usage.js agentsLine, actions.js askProviderLine)
    [/^Agents (?:stop at ([\d.]+)%|stopped at ([\d.]+)% and start again (.+))\. What you ask runs up to ([\d.]+)%\.$/, (_, a, b, w, s) => (w ? `Agen berhenti di ${b}% dan mulai lagi ${at(w)}.` : `Agen berhenti di ${a}%.`) + ` Yang Anda minta tetap berjalan sampai ${s}%.`],
    [/^Agents stop at ([\d.]+)%\. This line is for what you ask\.$/, "Agen berhenti di $1%. Garis ini berlaku untuk yang Anda minta."],
    // the usage page's graph: what the work came to
    [/^(\$[\d.,\s]+) at list prices$/, "$1 dengan harga daftar"],
    [/^(\$[\d.,\s]+) at list prices, last 7 days$/, "$1 dengan harga daftar, 7 hari terakhir"],
    [/^Work done: (\$[\d.,\s]+) today, (\$[\d.,\s]+) since Monday, at API list prices\. The plans cost the same whatever this says\.$/, "Pekerjaan selesai: $1 hari ini, $2 sejak Senin, dengan harga daftar API. Harga paket Anda tetap sama, berapa pun angka ini."],
    [/^Together (\$[\d.,\s]+)$/, "Total $1"],
    [/^Other (\$[\d.,\s]+)$/, "Lainnya $1"],
  ],
};
