// hi: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "लॉग पैक करें",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "आपके चुने समय में एजेंटों ने क्या किया, एक zip में: उनकी बातचीत, बोर्ड और Hive की घटनाएँ। गुप्त जानकारी छिपाई जाती है, फिर देने से पहले दोबारा जाँची जाती है।",
  "How far back": "कितना पीछे तक",
  "Last hour": "पिछला घंटा",
  "Last 6 hours": "पिछले 6 घंटे",
  "Last day": "पिछला दिन",
  "Last 3 days": "पिछले 3 दिन",
  "Last week": "पिछला सप्ताह",
  "Package": "पैक करें",
  "Package the logs as a zip": "लॉग को zip में पैक करें",
  "Checking how much there is to pack…": "देख रहे हैं कि कितना पैक करना है…",
  "Packing the logs": "लॉग पैक हो रहे हैं",
  "What the pack holds": "पैक में क्या है",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "यह साइन-इन अब इसे नहीं देख सकता (कुछ देर कोई गतिविधि न होने से पूरी पहुँच खत्म हो गई); फिर से साइन इन करें और लॉग दोबारा पैक करें",
  "your Hive stopped answering; try again in a while": "आपके Hive ने जवाब देना बंद कर दिया; थोड़ी देर बाद फिर कोशिश करें",
  "logs are already being packed; try again when it's done": "लॉग पहले से पैक हो रहे हैं; पूरा होने पर फिर कोशिश करें",
  "this Hive can't pack logs: the hivelog module isn't installed": "यह Hive लॉग पैक नहीं कर सकता: hivelog मॉड्यूल इंस्टॉल नहीं है",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "आखिरी जाँच में अब भी कुछ ऐसा मिला जो गुप्त जानकारी जैसा दिखता है, इसलिए कोई zip नहीं दिया गया; किसी एजेंट से hivelog की पैकिंग देखने को कहें",
  "the pack didn't make its zip": "पैकिंग से zip नहीं बना",
  "can't reach the server": "सर्वर तक नहीं पहुँचा जा सका",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `इस अवधि में यहाँ लगभग ${a} GB बातचीत है, जितनी यह Hive एक बार में पैक कर सकता है उससे ज़्यादा (अधिकतम ${c} GB); ` + (n ? `${n} घंटे या उससे कम की अवधि चुनें` : (l ? `पिछले एक घंटे में भी ${l} GB है; ` : "") + `किसी एजेंट से कहें कि hivelog से सिर्फ़ वे थ्रेड पैक करे जिनकी आपको ज़रूरत है`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} पैक करते समय अभी चल रहा था: इसके रुकने के बाद फिर से पैक करें`); return b + (m ? `, और ऐसे ही ${k} और` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog इस त्रुटि के साथ रुक गया: ${x}`; } const m = SZ.exec(e); return m ? big(m[1], m[2], m[3], m[4]) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `लॉग पैक हो रहे हैं… अब तक ${t}।`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} डाउनलोड हो रहा है। कुछ लॉग पैक नहीं हो सके; वे नीचे दिए हैं।`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} डाउनलोड हो रहा है।`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `लॉग पैक नहीं हुए: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `लॉग पैक हो रहे हैं: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `${s} सत्र, ${f} फ़ाइलें पैक हुईं, ${m} गुप्त जानकारियाँ छिपाई गईं।`],
    [/^Missing: (.+)$/, (_, x) => "नहीं मिला: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "ध्यान दें: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `और ${n} और, zip की सूची फ़ाइल में दिए गए`],
  ],
};
