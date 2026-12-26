// id: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Kartu hilang dari daftar ini setelah kamu menyetujuinya atau root mencatat kata-katamu. Hanya salinan terbaru tiap kartu yang ditampilkan.",
  "Approve on the newer message": "Setujui di pesan yang lebih baru",
  "Approvals here": "Persetujuan di sini",
  "Approvals waiting for you": "Persetujuan yang menunggumu",
  "Cards in this conversation waiting for your approval, beside it": "Kartu di percakapan ini yang menunggu persetujuanmu, di samping",
  "Copy this text": "Salin teks ini",
  "Nothing in this conversation is waiting for your approval.": "Tidak ada di percakapan ini yang menunggu persetujuanmu.",
  "Scroll the conversation to this card's message": "Menggulir percakapan ke pesan kartu ini",
  "Show in chat": "Tampilkan di chat",
  // setup cards (goal-to-board G4b, ui/threadmeta.js setupAct + ui/approvals.js), aabe2 2026-12-03
  "A setup step": "Langkah penyiapan",
  "A step only you can take": "Langkah yang hanya bisa kamu lakukan",
  "Not done yet, as of the last check.": "Belum selesai, menurut pemeriksaan terakhir.",
  "Press No in the message box under the request to turn this step down.": "Tekan Tidak di kotak pesan di bawah permintaan untuk menolak langkah ini.",
  "Scroll the conversation to this request": "Gulir percakapan ke permintaan ini",
  "Sends a signed No under this request: the agent goes on without this step": "Mengirim Tidak yang ditandatangani di bawah permintaan ini: agen lanjut tanpa langkah ini",
  "Won't do it": "Tidak akan saya lakukan",
  "the place the request names": "tempat yang disebut permintaan",
  "· a step only you can take": "· langkah yang hanya bisa kamu lakukan",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 kartu di percakapan ini menunggu persetujuanmu, di samping"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 kartu di percakapan ini menunggu persetujuanmu, di samping"],
  ],
};
export default W;
