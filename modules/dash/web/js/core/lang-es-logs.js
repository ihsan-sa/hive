// es: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "Empaquetar registros",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "Lo que hicieron los agentes en el tiempo que elijas, en un zip: sus transcripciones, el tablero y los eventos del Hive. Los secretos se ocultan y se vuelven a comprobar antes de ofrecerlo.",
  "How far back": "Desde cuándo",
  "Last hour": "Última hora",
  "Last 6 hours": "Últimas 6 horas",
  "Last day": "Último día",
  "Last 3 days": "Últimos 3 días",
  "Last week": "Última semana",
  "Package": "Empaquetar",
  "Package the logs as a zip": "Empaquetar los registros en un zip",
  "Checking how much there is to pack…": "Comprobando cuánto hay que empaquetar…",
  "Packing the logs": "Empaquetando los registros",
  "What the pack holds": "Qué contiene el paquete",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "esta sesión ya no puede seguirlo (el acceso completo terminó tras un rato sin actividad); vuelve a iniciar sesión y empaqueta los registros otra vez",
  "your Hive stopped answering; try again in a while": "tu Hive dejó de responder; inténtalo de nuevo dentro de un rato",
  "logs are already being packed; try again when it's done": "ya se están empaquetando registros; inténtalo de nuevo cuando termine",
  "this Hive can't pack logs: the hivelog module isn't installed": "este Hive no puede empaquetar registros: el módulo hivelog no está instalado",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "su última comprobación aún encontró algo que parece un secreto, así que no se ofrece ningún zip; pide a un agente que revise el empaquetado de hivelog",
  "the pack didn't make its zip": "el empaquetado no generó su zip",
  "can't reach the server": "no se puede llegar al servidor",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `ese periodo tiene unos ${a} GB de transcripciones aquí, más de lo que este Hive puede empaquetar de una vez (${c} GB como máximo); ` + (n ? `elige un periodo de ${n} ${n === "1" ? "hora" : "horas"} o menos` : (l ? `e incluso la última hora tiene ${l} GB; ` : "") + `pide a un agente que empaquete con hivelog solo los hilos que necesitas`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} seguía en marcha al empaquetar: vuelve a empaquetar cuando termine`); return b + (m ? `, y otras ${k} parecidas` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog se detuvo con este error: ${x}`; } const m = SZ.exec(e); const c = x => x && x.replace(".", ","); return m ? big(c(m[1]), c(m[2]), m[3], c(m[4])) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Empaquetando los registros… ${t} hasta ahora.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} se está descargando. Algunos registros no se pudieron empaquetar; aparecen abajo.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} se está descargando.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `Los registros no se empaquetaron: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Empaquetando los registros: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `Se empaquetaron ${s} sesiones, ${f} archivos y se ocultaron ${m} secretos.`],
    [/^Missing: (.+)$/, (_, x) => "Falta: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "Nota: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `y ${n} más, listados en el manifiesto del zip`],
  ],
};
