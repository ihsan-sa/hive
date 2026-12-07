// it: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "Impacchetta i log",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "Cosa hanno fatto gli agenti nel periodo che scegli, in un unico zip: le loro trascrizioni, la bacheca e gli eventi dell'Hive. I segreti vengono mascherati e poi ricontrollati prima che lo zip sia offerto.",
  "How far back": "Da quanto tempo",
  "Last hour": "Ultima ora",
  "Last 6 hours": "Ultime 6 ore",
  "Last day": "Ultimo giorno",
  "Last 3 days": "Ultimi 3 giorni",
  "Last week": "Ultima settimana",
  "Package": "Impacchetta",
  "Package the logs as a zip": "Impacchetta i log in uno zip",
  "Checking how much there is to pack…": "Controllo di quanto c'è da impacchettare…",
  "Packing the logs": "Impacchettamento dei log",
  "What the pack holds": "Cosa contiene il pacchetto",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "questo accesso non può più seguirla (l'accesso completo è terminato dopo un po' di inattività); accedi di nuovo e impacchetta di nuovo i log",
  "your Hive stopped answering; try again in a while": "il tuo Hive ha smesso di rispondere; riprova tra un po'",
  "logs are already being packed; try again when it's done": "i log sono già in fase di impacchettamento; riprova quando ha finito",
  "this Hive can't pack logs: the hivelog module isn't installed": "questo Hive non può impacchettare i log: il modulo hivelog non è installato",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "l'ultimo controllo ha ancora trovato qualcosa che sembra un segreto, quindi non viene offerto nessuno zip; chiedi a un agente di controllare l'impacchettamento di hivelog",
  "the pack didn't make its zip": "l'impacchettamento non ha creato il suo zip",
  "can't reach the server": "impossibile raggiungere il server",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `quel periodo contiene qui circa ${a} GB di trascrizioni, più di quanto questo Hive possa impacchettare in una volta (${c} GB al massimo); ` + (n ? `scegli un periodo di ${n} ${n === "1" ? "ora" : "ore"} o meno` : (l ? `anche solo l'ultima ora contiene ${l} GB; ` : "") + `chiedi a un agente di impacchettare con hivelog solo i thread che ti servono`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} era ancora in corso durante l'impacchettamento: impacchetta di nuovo quando finisce`); return b + (m ? `, e altre ${k} simili` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog si è fermato con questo errore: ${x}`; } const m = SZ.exec(e); const c = x => x && x.replace(".", ","); return m ? big(c(m[1]), c(m[2]), m[3], c(m[4])) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Impacchettamento dei log… ${t} finora.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} è in download. Alcuni log non sono stati impacchettati; sono elencati qui sotto.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} è in download.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `I log non sono stati impacchettati: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Impacchettamento dei log: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `Impacchettate ${s} sessioni, ${f} file, ${m} segreti mascherati.`],
    [/^Missing: (.+)$/, (_, x) => "Mancante: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "Nota: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `e altri ${n}, elencati nel manifesto dello zip`],
  ],
};
