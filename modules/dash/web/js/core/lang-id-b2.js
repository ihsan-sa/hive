// id: look A's sidebar words (lang-es-rail.js) and the rest Spanish had that id lacked after lang-id-b1; product-test ask k3709, 2026-11-30.
const SELF = {
  "Project chats": "Obrolan proyek",
  "Chats": "Obrolan",
  "Modules": "Modul",
  "Other conversations": "Percakapan lain",
  "marked not needed": "ditandai tidak perlu",
  "more chat": "obrolan lagi",
  "more chats": "obrolan lagi",
  "Bring back: up the list again": "Kembalikan: naik lagi di daftar",
  "Not needed: move it to the bottom of the list": "Tidak perlu: pindahkan ke bawah daftar",
  "Back to the first": "Kembali ke yang pertama",
  "waiting for": "menunggu",
  "Move some tracks or chats to a new project or another one": "Pindahkan beberapa jalur atau obrolan ke proyek baru atau proyek lain",
  "move there, and its open to-dos are copied over. A track with the same name joins the one there.": "pindah ke sana, dan tugasnya yang masih terbuka ikut disalin. Jalur dengan nama yang sama bergabung dengan yang ada di sana.",
  "Done: puts a one-line “done” in the conversation and clears the card": "Selesai: menaruh “selesai” satu baris di percakapan dan menghapus kartunya",
  "Fold Projects": "Ciutkan Proyek",
  "Show Projects": "Tampilkan Proyek",
  "Fold Project chats": "Ciutkan Obrolan proyek",
  "Show Project chats": "Tampilkan Obrolan proyek",
  "Fold Chats": "Ciutkan Obrolan",
  "Show Chats": "Tampilkan Obrolan",
  "Fold Modules": "Ciutkan Modul",
  "Show Modules": "Tampilkan Modul",
  // Working's "Also running" fold and the rootwarden approval card (Spanish: lang-es-15.js, lang-es-rootok.js); product-test, 2026-11-30.
  "Also running": "Juga berjalan",
  "Temporary files": "File sementara",
  "outside the board": "di luar papan",
  "Root approved": "Root menyetujui",
  // the Behind the scenes switch in a chat's menu (Spanish: lang-es-15.js); product-test, 2026-12-01.
  "Shown in full": "Ditampilkan penuh",
  "Folded into lines": "Dilipat jadi baris",
  __patterns: [
    [/^(\d+) more chats? after these$/, "$1 obrolan lagi setelah ini"],
    [/^Bring back: (.+)$/, "Kembalikan: $1"],
    [/^Not needed: (.+)$/, "Tidak perlu: $1"],
  ],
};
export default SELF;
