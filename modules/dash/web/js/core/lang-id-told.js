// id: Rules and judgement, the part of a chat's side panel that shows what its agents were told, decided and were stopped on (js/preview/told.js). Exact English keys.
const N = n => Number(n.replace(/,/g, "")).toLocaleString("id-ID");
const SELF = {
  "Rules and judgement": "Aturan dan pertimbangan sendiri",
  "Told at the start": "Diberi tahu di awal",
  "Decided without asking": "Diputuskan tanpa bertanya",
  "Stopped by a check": "Dihentikan oleh pemeriksaan",
  "From the page every agent starts with": "Dari halaman awal setiap agen",
  "From the agents' memory list": "Dari daftar memori agen",
  "From the message that started it": "Dari pesan yang memulainya",
  "The check on posts": "Pemeriksaan kiriman",
  "The check on waiting": "Pemeriksaan saat menunggu",
  "The GitHub block list": "Daftar blokir GitHub",
  "The check for new messages": "Pemeriksaan pesan baru",
  "The check at the end of a turn": "Pemeriksaan di akhir giliran",
  "A check": "Sebuah pemeriksaan",
  "Change this": "Ubah ini",
  "Start a chat about changing this. Nothing is sent until you press Send.": "Mulai obrolan untuk mengubah ini. Tidak ada yang dikirim sampai Anda menekan Kirim.",
  "Couldn't load these.": "Tidak dapat dimuat.",
  __patterns: [
    [/^(up to )?([\d,]+) rules?, ([\d,]+) hard limits?$/, (_, u, r, l) => `${u ? "hingga " : ""}` + `${N(r)} aturan` + ", " + `${N(l)} batas mutlak`],
    [/^([\d,]+) hard limits?$/, (_, n) => `${N(n)} batas mutlak`],
    [/^([\d,]+) rules? on how to act$/, (_, n) => `${N(n)} aturan cara bertindak`],
    [/^([\d,]+) lines? on how things work here$/, (_, n) => `${N(n)} baris tentang cara kerja di sini`],
    [/^([\d,]+) lines? not sorted yet$/, (_, n) => `${N(n)} baris belum dipilah`],
    [/^([\d,]+) words? in all(?:, with ([\d,]+) facts? about you)?$/, (_, n, f) => `${N(n)} kata seluruhnya` + (f ? `, dengan ${N(f)} fakta tentang Anda` : "")],
    [/^([\d,]+) things?$/, (_, n) => `${N(n)} hal`],
    [/^([\d,]+) times?$/, (_, n) => `${N(n)} kali`],
    [/^And ([\d,]+) earlier agents?$/, (_, n) => `Dan ${N(n)} agen sebelumnya`],
  ],
};
export default SELF;
