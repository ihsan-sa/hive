// id: Approvals here (ui/approvals.js, the title menu's row in ui/threadmeta.js): the side panel of cards still waiting for the person.
// Exact English keys; __patterns for the menu row's count. aabe2, 2026-12-01.
const W = {
  "A card leaves this list once you approve it or root files your word. Only the newest copy of each card is shown.": "Kartu hilang dari daftar ini setelah kamu menyetujuinya atau root mencatat kata-katamu. Hanya salinan terbaru tiap kartu yang ditampilkan.",
  "Approvals here": "Persetujuan di sini",
  "Approvals waiting for you": "Persetujuan yang menunggumu",
  "Cards in this conversation waiting for your approval, beside it": "Kartu di percakapan ini yang menunggu persetujuanmu, di samping",
  "Copy this text": "Salin teks ini",
  "Nothing in this conversation is waiting for your approval.": "Tidak ada di percakapan ini yang menunggu persetujuanmu.",
  "Scroll the conversation to this card's message": "Menggulir percakapan ke pesan kartu ini",
  "Show in chat": "Tampilkan di chat",
  __patterns: [
    [/^1 card in this conversation waiting for your approval, beside it$/, "1 kartu di percakapan ini menunggu persetujuanmu, di samping"],
    [/^(\d+) cards in this conversation waiting for your approval, beside it$/, "$1 kartu di percakapan ini menunggu persetujuanmu, di samping"],
  ],
};
export default W;
