// Indonesian: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "Akun dan batas",
  "Purchases": "Pembelian",
  "Devices and sign-in": "Perangkat dan proses masuk",
  "Advanced": "Lanjutan",
  "Don't use this account": "Jangan pakai akun ini",
  "Weekly line": "Batas mingguan",
  "Projects export and import": "Ekspor dan impor proyek",
  "Models and power": "Model dan daya",
  "Data and secrets": "Data dan rahasia",
  "This Hive": "Hive ini",
  "Back to Settings": "Kembali ke Pengaturan",
  "Weekly use not read yet": "Pemakaian minggu ini belum terbaca",
  "Style": "Gaya",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Untuk situs yang menolak agen, seperti Etsy atau Mouser: masuk sekali lewat peramban Hive dan agen bisa membaca halamannya. Mereka tidak pernah membeli, memposting, atau mengubah apa pun. Tanpa bank atau situs pembayaran.",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "Jangan pakai $1"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "$1 minggu ini terpakai"],
  ],
};
export default SELF;
