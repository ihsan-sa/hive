// ko: Settings › Package logs, a zip of what the agents did (settings.js logsBlock, projJob, dash.py logs_done); ui-redesign R-1114-m, 2026-12-03.
// Exact English keys; the patterns are the status lines with a time, a file name, an error or a count in them.
const W = {
  "Package logs": "로그 묶기",
  "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.": "선택한 기간 동안 에이전트가 한 일을 zip 하나로: 대화 기록, 보드, Hive의 이벤트. 비밀 정보는 가린 뒤 내려받기 전에 한 번 더 확인합니다.",
  "How far back": "기간",
  "Last hour": "지난 1시간",
  "Last 6 hours": "지난 6시간",
  "Last day": "지난 하루",
  "Last 3 days": "지난 3일",
  "Last week": "지난 1주",
  "Package": "묶기",
  "Package the logs as a zip": "로그를 zip으로 묶기",
  "Checking how much there is to pack…": "묶을 양을 확인하는 중…",
  "Packing the logs": "로그를 묶는 중",
  "What the pack holds": "묶음에 든 것",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "이 로그인으로는 더 이상 따라갈 수 없습니다(한동안 활동이 없어 전체 권한이 끝났습니다). 다시 로그인해서 로그를 다시 묶으세요",
  "your Hive stopped answering; try again in a while": "Hive가 응답하지 않습니다. 잠시 후 다시 시도하세요",
  "logs are already being packed; try again when it's done": "이미 로그를 묶는 중입니다. 끝나면 다시 시도하세요",
  "this Hive can't pack logs: the hivelog module isn't installed": "이 Hive는 로그를 묶을 수 없습니다: hivelog 모듈이 설치되어 있지 않습니다",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "마지막 확인에서 비밀 정보로 보이는 것이 아직 남아 있어 zip을 제공하지 않습니다. 에이전트에게 hivelog의 묶기를 살펴보라고 하세요",
  "the pack didn't make its zip": "묶기가 zip을 만들지 못했습니다",
  "can't reach the server": "서버에 연결할 수 없습니다",
};
// R-1203-q: dash.py logs_guard refuses a span too big to pack, naming its size and the longest span that fits (or none).
const SZ = /^that span holds about ([\d.]+) GB of transcripts here, more than this Hive can pack at once \(([\d.]+) GB at most\)(?:; pick a span of (\d+) hours? or less|(?:, and even the last hour holds ([\d.]+) GB)?; ask an agent to pack only the threads you need with hivelog)$/;
const big = (a, c, n, l) => `이 기간의 대화 기록은 여기서 약 ${a} GB로, 이 Hive가 한 번에 묶을 수 있는 양(최대 ${c} GB)보다 많습니다. ` + (n ? `${n}시간 이하의 기간을 고르세요` : (l ? `지난 1시간만 해도 ${l} GB입니다. ` : "") + `필요한 스레드만 hivelog로 묶어 달라고 에이전트에게 요청하세요`);
// a gap or note line: the run still going is said in this language, and ", and N more like it" (dash.py logs_done groups lines of one shape);
// the rest is hivelog's own record (file paths, run and session ids), as the zip's manifest has it
const body = x => { const m = /, and (\d+) more like it$/.exec(x), k = m && m[1]; const b = (m ? x.slice(0, m.index) : x).replace(/^(\S+) was still running when packed: pack again after it stops$/, (_, n) => `${n}은(는) 묶을 때 아직 실행 중이었습니다. 멈춘 뒤 다시 묶으세요`); return b + (m ? `, 그 밖에 비슷한 것 ${k}개` : ""); };
const er = e => { if (W[e]) return W[e]; const st = /^hivelog stopped with this error: (.+)$/.exec(e); if (st) { const x = st[1]; return `hivelog가 다음 오류로 멈췄습니다: ${x}`; } const m = SZ.exec(e); return m ? big(m[1], m[2], m[3], m[4]) : e; };   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `로그를 묶는 중… 지금까지 ${t}.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} 내려받는 중입니다. 묶지 못한 로그가 있으며 아래에 나와 있습니다.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} 내려받는 중입니다.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `로그를 묶지 못했습니다: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `로그 묶기: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `세션 ${s}개, 파일 ${f}개를 묶고 비밀 정보 ${m}개를 가렸습니다.`],
    [/^Missing: (.+)$/, (_, x) => "빠짐: " + body(x)],
    [/^Note: (.+)$/, (_, x) => "참고: " + body(x)],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `그 밖에 ${n}개, zip의 목록 파일에 있음`],
  ],
};
