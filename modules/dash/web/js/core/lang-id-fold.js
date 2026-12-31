// id: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "ke",
  "Fold them back into one line": "Lipat lagi jadi satu baris",
  "Show them here": "Tampilkan di sini",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "Belum punya paket? Agen butuh paket berbayar:",
  "No plan yet? Your Hive needs a paid one:": "Belum punya paket? Hive Anda butuh paket berbayar:",
  "Claude Pro or Max": "Claude Pro atau Max",
  ". Sign in once you have it.": ". Masuk setelah kamu punya.",
  "ChatGPT Plus or Pro": "ChatGPT Plus atau Pro",
  ", or an API key with credit from": ", atau kunci API dengan kredit dari",
  "or": "atau",
  ". Any one of them is enough.": ". Salah satunya sudah cukup.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "Kirim lewat email",
  "Not done": "Tidak jadi",
  "Add at least one email": "Tambahkan setidaknya satu email",
  "Link made and copied.": "Tautan dibuat dan disalin.",
  "Link made.": "Tautan dibuat.",
  "Anyone who has it can read the page.": "Siapa pun yang memilikinya dapat membaca halaman ini.",
  "Send it with Email it; only those emails can open it.": "Kirim dengan Kirim lewat email; hanya email tersebut yang dapat membukanya.",
  "It shows the conversation as it is now; Turn off ends it.": "Tautan menampilkan percakapan seperti sekarang; Matikan mengakhirinya.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "Agen $1").replace(/ and /g, " dan ");
const N = (n, k) => k === "u" ? `${n} pembaruan` : `${n} pesan`;
const say = (n, k, x, w) => N(n, k) + (x === "between agents" ? " antar-agen" : x === "behind the scenes" ? " di balik layar" : w ? (x === "between" ? " antara " : " dari ") + nm(w) : "");
const fold = (h, n, k, x, w) => (h ? "Sembunyikan " : "") + say(n, k, x, w);
export default {
  ...W,
  "All projects": "Semua proyek",
  "Today and yesterday": "Hari ini dan kemarin",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "Yang bergerak hari ini dan kemarin, per proyek. Klik nama proyek untuk melihat semuanya.",
  __patterns: [
    [/^(\d+) more tracks$/, "$1 jalur lagi"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "$1 proyek lagi"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "$1 obrolan lagi"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "1 chat lagi"], [/^(\d+) chats had new messages$/, "$1 chat mendapat pesan baru"], [/^had new messages\.$/, "mendapat pesan baru."], [/^Machine notices$/, "Pemberitahuan sistem"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `${n} pesan tersembunyi: buka untuk cara menampilkannya`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
