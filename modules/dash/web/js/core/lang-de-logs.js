// de: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "Protokolle packen",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "Was die Agenten im gewählten Zeitraum getan haben, in einem Zip: ihre Transkripte, das Board und die Ereignisse des Hive. Geheimnisse werden maskiert und vor dem Angebot noch einmal geprüft.",
  "How far back": "Wie weit zurück",
  "Last hour": "Letzte Stunde",
  "Last 6 hours": "Letzte 6 Stunden",
  "Last day": "Letzter Tag",
  "Last 3 days": "Letzte 3 Tage",
  "Last week": "Letzte Woche",
  "Package": "Packen",
  "Package the logs as a zip": "Die Protokolle als Zip packen",
  "Checking how much there is to pack…": "Prüfe, wie viel zu packen ist…",
  "Packing the logs": "Protokolle werden gepackt",
  "What the pack holds": "Was das Paket enthält",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "diese Anmeldung kann den Vorgang nicht mehr verfolgen (der Vollzugriff endete nach einer Weile ohne Aktivität); melde dich erneut an und packe die Protokolle noch einmal",
  "your Hive stopped answering; try again in a while": "dein Hive antwortet nicht mehr; versuche es in einer Weile noch einmal",
  "logs are already being packed; try again when it's done": "es werden bereits Protokolle gepackt; versuche es erneut, wenn das fertig ist",
  "this Hive can't pack logs: the hivelog module isn't installed": "dieser Hive kann keine Protokolle packen: das Modul hivelog ist nicht installiert",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "die letzte Prüfung hat noch etwas gefunden, das wie ein Geheimnis aussieht, daher wird kein Zip angeboten; bitte einen Agenten, sich das Packen von hivelog anzusehen",
  "the pack didn't make its zip": "das Packen hat kein Zip erzeugt",
  "can't reach the server": "Server nicht erreichbar",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `dieser Zeitraum enthält hier etwa ${a} GB Transkripte, mehr als dieser Hive auf einmal packen kann (höchstens ${c} GB); ` + (n ? `wähle einen Zeitraum von ${n} ${n === "1" ? "Stunde" : "Stunden"} oder weniger` : (l ? `selbst die letzte Stunde enthält ${l} GB; ` : "") + `bitte einen Agenten, mit hivelog nur die Threads zu packen, die du brauchst`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} lief beim Packen noch: pack noch einmal, wenn es fertig ist`); return b + (m ? `, und ${k} weitere dieser Art` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog brach mit diesem Fehler ab: ${x}`; } const m = SZ.exec(e); const c = x => x && x.replace(".", ","); return m ? big(c(m[1]), c(m[2]), m[3], c(m[4])) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Protokolle werden gepackt… bisher ${t}.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} wird heruntergeladen. Einige Protokolle konnten nicht gepackt werden; sie stehen unten.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} wird heruntergeladen.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `Die Protokolle wurden nicht gepackt: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Protokolle werden gepackt: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `${s} Sitzungen, ${f} Dateien gepackt, ${m} Geheimnisse maskiert.`],
    [/^Missing: (.+)$/, (_, x) => "Fehlt: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "Hinweis: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `und ${n} weitere, im Manifest des Zips aufgeführt`],
  ],
};
