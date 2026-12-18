// id: the two ways to pause and a tier's usage levels (ui/worktiers.js), the words Spanish has in lang-es-tiers.js; product-test, 2026-12-17.
// Exact English keys, as in lang-es.js; __patterns for a level's choice with its share of the week. Merged in lang.js.
export default {
  "Pause gently": "Jeda perlahan",
  "Stop now": "Hentikan sekarang",
  "pause gently": "jeda perlahan",
  "stop now": "hentikan sekarang",
  "pausing gently": "sedang dijeda perlahan",
  "How": "Cara",
  "Nothing new starts. A message you write still starts one. Resume picks work up where it stopped.": "Tidak ada yang baru dimulai. Pesan yang Anda tulis tetap memulai satu. Lanjutkan meneruskan kerja dari tempat ia berhenti.",
  "An agent at work ends its turn at its next step, after one line on where it stood.": "Agen yang sedang bekerja mengakhiri gilirannya pada langkah berikutnya, setelah satu baris tentang posisinya.",
  "All work is pausing gently until you resume it.": "Semua kerja sedang dijeda perlahan sampai Anda melanjutkannya.",
  "All work is stopped until you resume it.": "Semua kerja dihentikan sampai Anda melanjutkannya.",
  "To pause one focus or conversation instead, use its own menu. Settings, Work tiers can also pause or stop a tier by itself at a share of the week's usage.": "Untuk menjeda satu fokus atau percakapan saja, gunakan menunya sendiri. Pengaturan, Tingkat kerja juga bisa menjeda atau menghentikan satu tingkat dengan sendirinya pada bagian tertentu dari penggunaan minggu ini.",
  "No usage level to pause gently": "Tanpa batas penggunaan untuk jeda perlahan",
  "No usage level to stop now": "Tanpa batas penggunaan untuk berhenti sekarang",
  "Past this share of the week's usage, the tier pauses gently: agents finish to a good stopping point": "Melewati bagian penggunaan minggu ini, tingkat dijeda perlahan: agen bekerja sampai titik berhenti yang baik",
  "Past this share of the week's usage, the tier stops now: agents end their turn at their next step": "Melewati bagian penggunaan minggu ini, tingkat berhenti sekarang: agen mengakhiri giliran pada langkah berikutnya",
  __patterns: [
    [/^Pause gently at (\d+)% of the week$/, "Jeda perlahan pada $1% minggu ini"],
    [/^Stop now at (\d+)% of the week$/, "Hentikan sekarang pada $1% minggu ini"],
  ],
};
