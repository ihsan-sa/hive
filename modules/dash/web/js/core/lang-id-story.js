// id: the project page's "How the work moved" (js/ui/pjstory.js), ui-redesign ROUTING.md step 1, 2026-11-30.
// One chat: its name, then one of the whole keys below. Several: the count first, "3 chats finished:" or "10 chats finished, among them".
const V = {"finished": "selesai", "asked you": "bertanya kepada Anda", "got stuck": "macet", "were stopped": "dihentikan", "started": "dimulai"};   // several chats
const B = {"finished": "dimulai dan selesai", "asked you": "dimulai dan bertanya kepada Anda", "got stuck": "dimulai dan macet", "were stopped": "dimulai dan dihentikan"};   // several that started and then did this, the same day
export default {
  "How the work moved": "Perjalanan pekerjaan",
  "and": "dan",
  "finished.": "selesai.",
  "asked you.": "bertanya kepada Anda.",
  "got stuck.": "macet.",
  "was stopped.": "dihentikan.",
  "started.": "dimulai.",
  "started and finished.": "dimulai dan selesai.",
  "started and asked you.": "dimulai dan bertanya kepada Anda.",
  "started and got stuck.": "dimulai dan macet.",
  "started and was stopped.": "dimulai dan dihentikan.",
  __patterns: [
    [/^(\d+) (new )?chats (started and )?(finished|asked you|got stuck|were stopped|started)(, among them|:)$/, (_, n, nw, b, w, t) => { const v = b ? B[w] : V[w]; return `${n} obrolan${nw ? " baru" : ""} ${v}${t === ":" ? ":" : ", di antaranya"}`; }],
  ],
};
