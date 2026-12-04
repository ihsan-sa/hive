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
  "Packing the logs… A day takes a few minutes.": "로그를 묶는 중… 하루치는 몇 분 걸립니다.",
  "Packing the logs": "로그를 묶는 중",
  "What the pack holds": "묶음에 든 것",
  "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again": "이 로그인으로는 더 이상 따라갈 수 없습니다(한동안 활동이 없어 전체 권한이 끝났습니다). 다시 로그인해서 로그를 다시 묶으세요",
  "your Hive stopped answering; try again in a while": "Hive가 응답하지 않습니다. 잠시 후 다시 시도하세요",
  "logs are already being packed; try again when it's done": "이미 로그를 묶는 중입니다. 끝나면 다시 시도하세요",
  "this Hive can't pack logs: the hivelog module isn't installed": "이 Hive는 로그를 묶을 수 없습니다: hivelog 모듈이 설치되어 있지 않습니다",
  "its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack": "마지막 확인에서 비밀 정보로 보이는 것이 아직 남아 있어 zip을 제공하지 않습니다. 에이전트에게 hivelog의 묶기를 살펴보라고 하세요",
  "the pack didn't make its zip": "묶기가 zip을 만들지 못했습니다",
};
const er = e => W[e] || e;   // the job's own error words, when they are these
export default {
  ...W,
  __patterns: [
    [/^Packing the logs… (\d+:\d\d) so far\.$/, (_, t) => `로그를 묶는 중… 지금까지 ${t}.`],
    [/^(.+) is downloading\. Some logs couldn't be packed; they're listed below\.$/, (_, f) => `${f} 내려받는 중입니다. 묶지 못한 로그가 있으며 아래에 나와 있습니다.`],
    [/^(.+\.zip) is downloading\.$/, (_, f) => `${f} 내려받는 중입니다.`],
    [/^The logs weren't packed: (.+)$/, (_, x) => { const e = er(x); return `로그를 묶지 못했습니다: ${e}`; }],
    [/^Packing the logs: (.+)$/, (_, x) => { const e = er(x); return `로그 묶기: ${e}`; }],
    [/^Packed (\d+) sessions, (\d+) files, (\d+) secrets masked\.$/, (_, s, f, m) => `세션 ${s}개, 파일 ${f}개를 묶고 비밀 정보 ${m}개를 가렸습니다.`],
    [/^Missing: (.+)$/, (_, x) => "빠짐: " + x],
    [/^Note: (.+)$/, (_, x) => "참고: " + x],
    [/^and (\d+) more, listed in the zip's manifest$/, (_, n) => `그 밖에 ${n}개, zip의 목록 파일에 있음`],
  ],
};
