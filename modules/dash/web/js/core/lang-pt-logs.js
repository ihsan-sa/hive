// pt: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "Empacotar registros",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "O que os agentes fizeram no período que você escolher, em um zip: as transcrições, o quadro e os eventos do Hive. Os segredos são mascarados e verificados de novo antes de o zip ser oferecido.",
  "How far back": "Desde quando",
  "Last hour": "Última hora",
  "Last 6 hours": "Últimas 6 horas",
  "Last day": "Último dia",
  "Last 3 days": "Últimos 3 dias",
  "Last week": "Última semana",
  "Package": "Empacotar",
  "Package the logs as a zip": "Empacotar os registros em um zip",
  "Checking how much there is to pack…": "Verificando quanto há para empacotar…",
  "Packing the logs": "Empacotando os registros",
  "What the pack holds": "O que o pacote contém",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "este login não consegue mais acompanhar (o acesso completo terminou após um tempo sem atividade); entre de novo e empacote os registros outra vez",
  "your Hive stopped answering; try again in a while": "seu Hive parou de responder; tente de novo daqui a pouco",
  "logs are already being packed; try again when it's done": "já há registros sendo empacotados; tente de novo quando terminar",
  "this Hive can't pack logs: the hivelog module isn't installed": "este Hive não pode empacotar registros: o módulo hivelog não está instalado",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "a última verificação ainda encontrou algo que parece um segredo, então nenhum zip é oferecido; peça a um agente para examinar o empacotamento do hivelog",
  "the pack didn't make its zip": "o empacotamento não gerou o zip",
  "can't reach the server": "não foi possível acessar o servidor",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `esse período tem cerca de ${a} GB de transcrições aqui, mais do que este Hive consegue empacotar de uma vez (${c} GB no máximo); ` + (n ? `escolha um período de ${n} ${n === "1" ? "hora" : "horas"} ou menos` : (l ? `até a última hora tem ${l} GB; ` : "") + `peça a um agente para empacotar com o hivelog só as conversas de que você precisa`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n} ainda estava em execução ao empacotar: empacote de novo quando terminar`); return b + (m ? `, e mais ${k} parecidas` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `o hivelog parou com este erro: ${x}`; } const m = SZ.exec(e); const c = x => x && x.replace(".", ","); return m ? big(c(m[1]), c(m[2]), m[3], c(m[4])) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `Empacotando os registros… ${t} até agora.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} está sendo baixado. Alguns registros não puderam ser empacotados; eles estão listados abaixo.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} está sendo baixado.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `Os registros não foram empacotados: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `Empacotando os registros: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `${s} sessões e ${f} arquivos empacotados, ${m} segredos mascarados.`],
    [/^Missing: (.+)$/, (_, x) => "Faltando: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "Observação: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `e mais ${n}, listados no manifesto do zip`],
  ],
};
