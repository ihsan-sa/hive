// id: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "Offline. Ini salinan yang disimpan di perangkat ini, hanya baca; membalas perlu koneksi.",
  "Showing the chats this device last read. Trying again every few seconds.": "Menampilkan chat yang terakhir dibaca di perangkat ini. Mencoba lagi setiap beberapa detik.",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "Aktif, dengan baris pertama setiap balasan. Baris itu tampil di layar kunci ponsel dan lewat ntfy.sh, layanan publik. Siapa pun yang tahu topik di bawah bisa membaca baris itu, jadi simpan sendiri.",
  "Show the reply's first line in the alert": "Tampilkan baris pertama balasan di peringatan",
  "Hide the reply's first line": "Sembunyikan baris pertama balasan",
  "The alerts now carry the reply's first line.": "Peringatan sekarang memuat baris pertama balasan.",
  "The alerts no longer carry any words from a reply.": "Peringatan tidak lagi memuat kata apa pun dari balasan.",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "Nonaktif: peringatan hanya bilang ada yang menunggu, jadi tidak ada isi balasan di layar kunci.",
  "Anyone who can see your phone's lock screen can read that line.": "Siapa pun yang bisa melihat layar kunci ponselmu bisa membaca baris itu.",
  "it stopped without saying why": "berhenti tanpa menyebutkan alasannya",
  "your Hive restarted while this ran; start it again": "Hive Anda dimulai ulang saat ini berjalan; mulai lagi",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "sesi masuk ini tidak bisa mengikutinya lagi (akses penuh berakhir setelah lama tidak aktif); prosesnya tetap berjalan di Hive Anda, jadi masuk lagi dan lihat di Proyek",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "Hive Anda berhenti merespons; mungkin masih berjalan, jadi lihat di Proyek sebentar lagi",
  "Move a project and its history to another Hive, as a zip.": "Pindahkan proyek beserta riwayatnya ke Hive lain, sebagai zip.",
  "Project to export": "Proyek yang diekspor",
  "No projects yet": "Belum ada proyek",
  "Couldn't read the projects": "Tidak bisa membaca proyek",
  "Export": "Ekspor",
  "Export the project as a zip": "Ekspor proyek sebagai zip",
  "Name on this Hive (optional)": "Nama di Hive ini (opsional)",
  "Name for the project brought in": "Nama untuk proyek yang dibawa masuk",
  "Bring in a project…": "Bawa masuk proyek…",
  "Bring in a project from a zip": "Bawa masuk proyek dari zip",
  "What it did": "Yang dilakukan",
  "Bring in a project": "Bawa masuk proyek",
  "Exporting": "Mengekspor",
  "Bringing in": "Membawa masuk",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "tidak dapat menjangkau server",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "ini bukan file zip",
  "not a project export": "ini bukan ekspor proyek",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "tidak ada HIVE-EXPORT.json di dalamnya, jadi ini bukan ekspor proyek dari Hive",
  "it used git LFS; run git lfs install in it to get the large files back": "proyek ini memakai git LFS; jalankan git lfs install di dalamnya untuk mendapatkan kembali file besarnya",
  "a project is already being exported or brought in; try again when it's done": "sebuah proyek sedang diekspor atau dibawa masuk; coba lagi setelah selesai",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `proyek bernama ${n} sudah ada di sini; beri nama lain di kotak Nama`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `dibuat oleh Hive yang lebih baru (format ${v}); perbarui Hive ini dulu (hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `setelah dibuka ukurannya ${a} MB dan hanya ada ${b} MB ruang kosong`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "Jalur baru",
  "Add track": "Tambah jalur",
  "Agents on it": "Agen di jalur ini",
  "Working now": "Sedang bekerja",
  "Not running now": "Sedang tidak berjalan",
  "No chats yet. Start one with +.": "Belum ada obrolan. Mulai satu dengan +.",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "Jalur adalah satu bagian pekerjaan dalam proyek ini. Jalur tampil di sini sebagai lajur; mulai obrolan pertamanya dengan tombol + miliknya.",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `Jalur baru di ${n}`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `Tambah jalur ke ${n}: lajur untuk satu bagian pekerjaan, tanpa obrolan sampai ada yang dimulai di sana`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `jalur bernama ${n} sudah ada di proyek ini; pilih nama lain`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `${a} agen di jalur ini, ${b} sedang bekerja`],
    [/^(\d+) agents? on it$/, (_, a) => `${a} agen di jalur ini`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `Mengekspor ${n}` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `Membawa masuk ${n}` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} sedang diunduh. Bawa masuk di Hive lain dengan "Bawa masuk proyek", di Pengaturannya.`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n} tidak diekspor: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `Dibawa masuk sebagai ${n}: sekarang ada di Proyek.`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n} tidak dibawa masuk: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} diekspor: ${c} file${g ? " dan riwayat git-nya" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} dibawa masuk: ${c} file${h ? ", git di " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `ditinggalkan: ${a} tautan, ${b} file khusus lain (zip hanya memuat file biasa)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `ditinggalkan karena berupa perintah dari tempat lain: ${a} hook git, ${b} pengaturan .git/config (remote dan branch tetap ada)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `ditinggalkan: ${a} submodul; jalankan git submodule update --init di dalamnya untuk mengambilnya lagi`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `catatan: ekspor dibuat pada ${h}`],
  ],
};
