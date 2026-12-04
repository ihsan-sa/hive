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
  "Packing the logs… A day takes a few minutes.": "Impacchettamento dei log… Un giorno richiede qualche minuto.",
  "Packing the logs": "Impacchettamento dei log",
  "What the pack holds": "Cosa contiene il pacchetto",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "questo accesso non può più seguirla (l'accesso completo è terminato dopo un po' di inattività); accedi di nuovo e impacchetta di nuovo i log",
  "your Hive stopped answering; try again in a while": "il tuo Hive ha smesso di rispondere; riprova tra un po'",
  "logs are already being packed; try again when it's done": "i log sono già in fase di impacchettamento; riprova quando ha finito",
  "this Hive can't pack logs: the hivelog module isn't installed": "questo Hive non può impacchettare i log: il modulo hivelog non è installato",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "l'ultimo controllo ha ancora trovato qualcosa che sembra un segreto, quindi non viene offerto nessuno zip; chiedi a un agente di controllare l'impacchettamento di hivelog",
  "the pack didn't make its zip": "l'impacchettamento non ha creato il suo zip",
};
const er = e => W[e] || e;   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Impacchettamento dei log… ${t} finora.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} è in download. Alcuni log non sono stati impacchettati; sono elencati qui sotto.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} è in download.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `I log non sono stati impacchettati: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Impacchettamento dei log: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `Impacchettate ${s} sessioni, ${f} file, ${m} segreti mascherati.`],
    [/^Missing: (.+)$/, (_, x) => "Mancante: " + x],
    [/^Note: (.+)$/, (_, x) => "Nota: " + x],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `e altri ${n}, elencati nel manifesto dello zip`],
  ],
};
