// ko: a conversation's folds (comms.js foldWords, foldRow); design pass 2026-12-04 #13 (ui-redesign R-1203-o).
// "3 messages between Agent A and Agent B", "Hide 1 update from Agent C": the names as the message heads say them (Agent X), the rest kept.
const W = {
  "to": "→",
  "Fold them back into one line": "한 줄로 다시 접기",
  "Show them here": "여기에 표시",
  // Start, step 1: the plan line (js/views/start.js noPlanLine; nightly 2026-12-04).
  "No plan yet? Agents need a paid one:": "아직 요금제가 없나요? 에이전트에는 유료 요금제가 필요합니다:",
  "No plan yet? Your Hive needs a paid one:": "아직 요금제가 없나요? Hive에는 유료 요금제가 필요합니다:",
  "Claude Pro or Max": "Claude Pro 또는 Max",
  ". Sign in once you have it.": ". 가입한 뒤 로그인하세요.",
  "ChatGPT Plus or Pro": "ChatGPT Plus 또는 Pro",
  ", or an API key with credit from": ", 또는 크레딧이 있는 API 키(",
  "or": "또는",
  ". Any one of them is enough.": "). 어느 하나면 충분합니다.",
  "Anthropic": "Anthropic",
  "OpenRouter": "OpenRouter",
  // Share this result: the share-link notices (js/ui/share.js; nightly 2026-12-05).
  "Email it": "이메일로 보내기",
  "Not done": "완료되지 않음",
  "Add at least one email": "이메일을 하나 이상 추가하세요",
  "Link made and copied.": "링크를 만들고 복사했습니다.",
  "Link made.": "링크를 만들었습니다.",
  "Anyone who has it can read the page.": "링크가 있는 사람은 누구나 페이지를 읽을 수 있습니다.",
  "Send it with Email it; only those emails can open it.": "이메일로 보내기로 보내세요. 그 이메일 주소만 열 수 있습니다.",
  "It shows the conversation as it is now; Turn off ends it.": "지금 상태의 대화를 보여 줍니다. 끄기를 누르면 끝납니다.",
};
const nm = w => w.replace(/\bAgent ([A-Z]{1,2})\b/g, "에이전트 $1").replace(/ and /g, "와 ");
const N = (n, k) => k === "u" ? `업데이트 ${n}개` : `메시지 ${n}개`;
const say = (n, k, x, w) => (x === "between agents" ? "에이전트 사이의 " : x === "behind the scenes" ? "뒤에서 오간 " : w ? nm(w) + (x === "between" ? " 사이의 " : "의 ") : "") + N(n, k);
const fold = (h, n, k, x, w) => say(n, k, x, w) + (h ? " 숨기기" : "");
export default {
  ...W,
  "All projects": "모든 프로젝트",
  "Today and yesterday": "오늘과 어제",
  "What moved today and yesterday, by project. Click a project's name for the whole picture.": "오늘과 어제 변화가 있었던 것을 프로젝트별로 보여줍니다. 프로젝트 이름을 클릭하면 전체를 볼 수 있습니다.",
  __patterns: [
    [/^(\d+) more tracks$/, "트랙 $1개 더 보기"],   // a project's fold of tracks at phone width (tracks.js trackBlocks, design pass 1220 #6); n is always 2 or more
    [/^(\d+) more projects$/, "프로젝트 $1개 더 보기"],   // the home's days past the first few projects (ui/homedays.js); 2 or more
    [/^(\d+) more chats$/, "채팅 $1개 더 보기"],   // a project's other chats that day (ui/homedays.js); 2 or more
    [/^1 more chat$/, "채팅 1개 더"], [/^(\d+) chats had new messages$/, "채팅 $1개에 새 메시지"], [/^had new messages\.$/, "에 새 메시지가 있었습니다."], [/^Machine notices$/, "시스템 알림"],
    // the title's orange dot (comms.js titleBtn, design pass #15): its count, on hover and to a screen reader
    [/^(\d+) hidden: open for the way to show them$/, (_, n) => `숨긴 메시지 ${n}개: 열면 표시하는 방법이 나옵니다`],
    [/^(Hide )?(\d+) (?:(message|update)s?)(?: (between agents|behind the scenes)| (between|from) (.+))?$/, (_, h, n, k, a, b, w) => fold(!!h, +n, k === "update" ? "u" : "m", a || b, w)],
  ],
};
