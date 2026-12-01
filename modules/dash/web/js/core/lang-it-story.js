// it: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "sono terminate", "asked you": "ti hanno chiesto qualcosa", "got stuck": "si sono bloccate", "were stopped": "sono state fermate", "started": "sono iniziate"};   // several chats
const B = {"finished": "sono iniziate e terminate", "asked you": "sono iniziate e ti hanno chiesto qualcosa", "got stuck": "sono iniziate e si sono bloccate", "were stopped": "sono iniziate e sono state fermate"};   // several that started and then did this, the same day
export default {
  "How the work moved": "Come è andato avanti il lavoro",
  "and": "e",
  "finished.": "è terminata.",
  "asked you.": "ti ha chiesto qualcosa.",
  "got stuck.": "si è bloccata.",
  "was stopped.": "è stata fermata.",
  "started.": "è iniziata.",
  "started and finished.": "è iniziata ed è terminata.",
  "started and asked you.": "è iniziata e ti ha chiesto qualcosa.",
  "started and got stuck.": "è iniziata e si è bloccata.",
  "started and was stopped.": "è iniziata ed è stata fermata.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} chat${nw ? " nuove" : ""} ${v}${t === ":" ? ":" : ", tra cui"}`; }],
  ],
};
