// ko: Settings › Projects, export a project and bring one in (settings.js projectsBlock, projJob); product-test rung, 2026-11-27.
// Exact English keys; the patterns are the status lines with a project or file name in them.
const W = {
  // E207: the line in a conversation's reply place while it shows the copy kept on this device (views/comms.js readOnly)
  "Offline. This is the copy kept on this device, read only; replies need a connection.": "오프라인입니다. 이 기기에 저장된 사본이며 읽기 전용입니다. 답장하려면 연결이 필요합니다.",
  "Showing the chats this device last read. Trying again every few seconds.": "이 기기에서 마지막으로 읽은 채팅을 보여 줍니다. 몇 초마다 다시 시도합니다.",
  "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself.": "켜짐, 각 답장의 첫 줄과 함께. 휴대폰 잠금 화면에 보이고 공개 서비스인 ntfy.sh를 거칩니다. 아래 주제를 아는 사람은 누구나 그 줄을 읽을 수 있으니 혼자만 알고 계세요.",
  "Show the reply's first line in the alert": "알림에 답장 첫 줄 보이기",
  "Hide the reply's first line": "답장 첫 줄 숨기기",
  "The alerts now carry the reply's first line.": "이제 알림에 답장의 첫 줄이 들어갑니다.",
  "The alerts no longer carry any words from a reply.": "이제 알림에 답장의 어떤 말도 들어가지 않습니다.",
  "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen.": "꺼짐: 알림은 기다리는 것이 있다고만 알려서 잠금 화면에 답장 내용이 보이지 않습니다.",
  "Anyone who can see your phone's lock screen can read that line.": "휴대폰 잠금 화면을 볼 수 있는 사람은 누구나 그 줄을 읽을 수 있습니다.",
  "it stopped without saying why": "이유를 밝히지 않고 멈췄습니다",
  "your Hive restarted while this ran; start it again": "실행 중에 Hive가 다시 시작되었습니다. 다시 시작하세요",
  "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects": "이 로그인으로는 더 이상 따라갈 수 없습니다(한동안 활동이 없어 전체 접근이 끝났습니다). Hive에서는 계속 실행 중이니 다시 로그인한 뒤 프로젝트를 확인하세요",
  "your Hive stopped answering; it may still be running, so look in Projects in a while": "Hive가 응답하지 않습니다. 아직 실행 중일 수 있으니 잠시 후 프로젝트를 확인하세요",
  "Move a project and its history to another Hive, as a zip.": "프로젝트와 기록을 zip으로 다른 Hive로 옮깁니다.",
  "Project to export": "내보낼 프로젝트",
  "No projects yet": "아직 프로젝트가 없습니다",
  "Couldn't read the projects": "프로젝트를 읽지 못했습니다",
  "Export": "내보내기",
  "Export the project as a zip": "프로젝트를 zip으로 내보내기",
  "Name on this Hive (optional)": "이 Hive에서 쓸 이름 (선택)",
  "Name for the project brought in": "가져올 프로젝트의 이름",
  "Bring in a project…": "프로젝트 가져오기…",
  "Bring in a project from a zip": "zip에서 프로젝트 가져오기",
  "What it did": "한 일",
  "Bring in a project": "프로젝트 가져오기",
  "Exporting": "내보내는 중",
  "Bringing in": "가져오는 중",
  // the store's own failure when the Hive gives no answer (store.js ask), in "X wasn't exported: …" (drive_app_lang notices, 11-27)
  "can't reach the server": "서버에 연결할 수 없습니다",
  // the job's own refusals and lines (core/projmove.py through dash.py proj_run; design pass 12-04)
  "it isn't a zip file": "zip 파일이 아닙니다",
  "not a project export": "프로젝트 내보내기 파일이 아닙니다",
  "no HIVE-EXPORT.json in it, so it isn't a project export from a Hive": "HIVE-EXPORT.json이 없어서 Hive의 프로젝트 내보내기 파일이 아닙니다",
  "it used git LFS; run git lfs install in it to get the large files back": "git LFS를 사용했습니다. 큰 파일을 되찾으려면 그 안에서 git lfs install을 실행하세요",
  "a project is already being exported or brought in; try again when it's done": "이미 프로젝트를 내보내거나 가져오는 중입니다. 끝나면 다시 시도하세요",
};
// refusals with a name or number in them (design pass 12-04)
const E = [
  [/^a project named (.+) is already here; give it another name in the Name box$/, (_, n) => `${n}(이)라는 프로젝트가 이미 있습니다. 이름 칸에 다른 이름을 넣으세요`],
  [/^made by a newer Hive \(format (.+)\); update this Hive first \(hive update\)$/, (_, v) => `더 새로운 Hive에서 만들었습니다(형식 ${v}). 먼저 이 Hive를 업데이트하세요(hive update)`],
  [/^it unpacks to (\d+) MB and only (\d+) MB is free$/, (_, a, b) => `압축을 풀면 ${a} MB인데 남은 공간은 ${b} MB뿐입니다`],
];
const er = e => { if (W[e]) return W[e]; for (const [re, f] of E) if (re.test(e)) return e.replace(re, f); return e; };   // the job's own error words, when they are these
export default {
  ...W,
  "New track": "새 트랙",
  "Add track": "트랙 추가",
  "Agents on it": "맡은 에이전트",
  "Working now": "지금 작업 중",
  "Not running now": "지금은 멈춤",
  "No chats yet. Start one with +.": "아직 채팅이 없습니다. +로 시작하세요.",
  "A track is one piece of the work in this project. It shows as a lane here; start its first chat with its +.": "트랙은 이 프로젝트 작업의 한 부분입니다. 여기에서는 레인으로 보입니다. 첫 채팅은 트랙의 +로 시작하세요.",
  __patterns: [
    // D25: a track as a lane in the project (tracks.js newTrackDialog, the Agents on it line)
    [/^New track in (.+)$/, (_, n) => `${n}의 새 트랙`],
    [/^Add a track to (.+): a lane for one piece of work, with no chat until one starts in it$/, (_, n) => `${n}에 트랙 추가: 작업 한 부분을 위한 레인이며, 채팅이 시작되기 전까지는 채팅이 없습니다`],
    [/^a track called (.+) is already in this project; pick another name$/, (_, n) => `이 프로젝트에 ${n}이라는 트랙이 이미 있습니다. 다른 이름을 고르세요`],
    [/^(\d+) agents? on it, (\d+) working now$/, (_, a, b) => `맡은 에이전트 ${a}명, ${b}명 지금 작업 중`],
    [/^(\d+) agents? on it$/, (_, a) => `맡은 에이전트 ${a}명`],
    [/^Exporting (.+?)(…?)$/, (_, n, d) => `${n} 내보내는 중` + d],
    [/^Bringing in (.+?)(…?)$/, (_, n, d) => `${n} 가져오는 중` + d],
    [/^(.+) is downloading\. Bring it in on the other Hive with "Bring in a project", here in its Settings\.$/, (_, f) => `${f} 다운로드 중입니다. 다른 Hive의 설정에서 "프로젝트 가져오기"로 가져오세요.`],
    [/^(.+) wasn't exported: (.+)$/, (_, n, x) => { const e = er(x); return `${n}을(를) 내보내지 못했습니다: ${e}`; }],
    [/^Brought in as (.+): it's in Projects now\.$/, (_, n) => `${n}(으)로 가져왔습니다. 이제 프로젝트에 있습니다.`],
    [/^(.+) wasn't brought in: (.+)$/, (_, n, x) => { const e = er(x); return `${n}을(를) 가져오지 못했습니다: ${e}`; }],
    // the lines under What it did: core/projmove.py's own output (design pass 12-04)
    [/^exported (.+?): (\d+) files( and its git history)?$/, (_, n, c, g) => `${n} 내보냄: 파일 ${c}개${g ? "와 git 기록" : ""}`],
    [/^brought in (.+?): (\d+) files(?:, git at ([0-9a-f]+))?$/, (_, n, c, h) => `${n} 가져옴: 파일 ${c}개${h ? ", git " + h : ""}`],
    [/^left out: (\d+) links, (\d+) other special files \(a zip holds plain files only\)$/, (_, a, b) => `제외됨: 링크 ${a}개, 기타 특수 파일 ${b}개(zip에는 일반 파일만 들어갑니다)`],
    [/^left out, as commands from elsewhere: (\d+) git hooks, (\d+) \.git\/config settings \(remotes and branches kept\)$/, (_, a, b) => `외부 명령이라 제외됨: git 훅 ${a}개, .git/config 설정 ${b}개(원격과 브랜치는 유지)`],
    [/^left out: (\d+) submodules; run git submodule update --init in it to fetch them again$/, (_, a) => `제외됨: 하위 모듈 ${a}개. 다시 받으려면 그 안에서 git submodule update --init을 실행하세요`],
    [/^note: the export was made at ([0-9a-f]+)$/, (_, h) => `참고: 내보내기는 ${h} 시점에 만들어졌습니다`],
  ],
};
