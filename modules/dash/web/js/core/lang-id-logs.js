// id: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "Kemas log",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "Apa yang dikerjakan agen selama waktu yang Anda pilih, dalam satu zip: transkrip mereka, papan, dan peristiwa Hive. Rahasia disamarkan, lalu diperiksa lagi sebelum zip ditawarkan.",
  "How far back": "Seberapa jauh ke belakang",
  "Last hour": "Satu jam terakhir",
  "Last 6 hours": "6 jam terakhir",
  "Last day": "Satu hari terakhir",
  "Last 3 days": "3 hari terakhir",
  "Last week": "Satu minggu terakhir",
  "Package": "Kemas",
  "Package the logs as a zip": "Kemas log sebagai zip",
  "Checking how much there is to pack…": "Memeriksa seberapa banyak yang perlu dikemas…",
  "Packing the logs": "Mengemas log",
  "What the pack holds": "Isi paket",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "sesi masuk ini tidak bisa lagi mengikutinya (akses penuh berakhir setelah lama tidak aktif); masuk lagi dan kemas log sekali lagi",
  "your Hive stopped answering; try again in a while": "Hive Anda berhenti menjawab; coba lagi sebentar lagi",
  "logs are already being packed; try again when it's done": "log sedang dikemas; coba lagi setelah selesai",
  "this Hive can't pack logs: the hivelog module isn't installed": "Hive ini tidak bisa mengemas log: modul hivelog belum terpasang",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "pemeriksaan terakhirnya masih menemukan sesuatu yang tampak seperti rahasia, jadi tidak ada zip yang ditawarkan; minta agen memeriksa pengemasan hivelog",
  "the pack didn't make its zip": "pengemasan tidak menghasilkan zip-nya",
  "can't reach the server": "tidak dapat menjangkau server",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `rentang itu berisi sekitar ${a} GB transkrip di sini, lebih dari yang bisa dikemas Hive ini sekaligus (paling banyak ${c} GB); ` + (n ? `pilih rentang ${n} jam atau kurang` : (l ? `satu jam terakhir saja berisi ${l} GB; ` : "") + `minta agen mengemas dengan hivelog hanya utas yang Anda perlukan`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} masih berjalan saat dikemas: kemas lagi setelah selesai`); return b + (m ? `, dan ${k} lagi yang serupa` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog berhenti dengan galat ini: ${x}`; } const m = SZ.exec(e); const c = x => x && x.replace(".", ","); return m ? big(c(m[1]), c(m[2]), m[3], c(m[4])) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Mengemas log… sudah ${t}.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} sedang diunduh. Sebagian log tidak bisa dikemas; daftarnya di bawah.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} sedang diunduh.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `Log tidak dikemas: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Mengemas log: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `${s} sesi, ${f} berkas dikemas, ${m} rahasia disamarkan.`],
    [/^Missing: (.+)$/, (_, x) => "Tidak ada: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "Catatan: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `dan ${n} lagi, tercantum di manifes zip`],
  ],
};
