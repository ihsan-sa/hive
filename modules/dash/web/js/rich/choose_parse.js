// The words of a choose fence: one or more questions, each with lettered options. No DOM here, so node tests can load it (test/test_choose.mjs).
//
//   ```choose
//   ? Which battery?
//   A: Two 18650 cells | 6 h runtime, the case grows 8 mm
//   B*: One LiPo pouch | 4 h, the thinnest case
//   C: Three AA cells | easy swaps, the heaviest
//   ? Which charge port?
//   A: USB-C (recommended)
//   B: Barrel jack | cheaper, needs its own adapter
//   ```
//
// A line starting "?" starts a question (a line ending in "?" works too, before any option). An option is a capital letter A–H then ":",
// ")" or ". " (bold or a list dash around it is fine; "E.g." and "a." stay words of the note), its label, and after " | " or " — " the one-line consequence. "*" after the letter or
// "(recommended)" anywhere marks the recommended option. Other lines under a question are its note. The card adds "Not sure, you decide"
// and "Other…" to every question by itself, so they are never written. Words before the first question are the card's lead-in.

const OPT = /^\s*(?:[-*]\s+)?(?:\*\*)?\(?([A-H])(\*?)\s*(?:\*\*\s*)?(?:[:)]|\.(?=\s))\s*(?:\*\*\s*)?(\S.*)$/;
const REC = /\s*[([]\s*recommended\s*[)\]]\s*/i;
export const MAX_Q = 12, MAX_OPT = 8;

/** {title, intro, questions: [{q, note, options: [{key, label, then, rec}]}]}. Throws an Error with one short line when it can't be read. */
export function parseChoose(code) {
  const qs = []; let cur = null, title = "", intro = "";
  for (const raw of String(code || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^title\s*:/i.test(line) && !qs.length) { title = line.replace(/^title\s*:\s*/i, "").slice(0, 120); continue; }
    const om = cur && line.match(OPT);
    if (om) {
      let rest = om[3].replace(/\*\*/g, "").trim(), rec = om[2] === "*";
      if (REC.test(rest)) { rec = true; rest = rest.replace(REC, " ").trim(); }
      const cut = rest.match(/^(.*?)(?<!\s)\s+(?:\||—|–|--)\s+(\S.*|)$/);
      const label = (cut ? cut[1] : rest).trim(), then = cut ? cut[2].trim() : "";
      const key = om[1].toUpperCase();
      if (!label) continue;
      if (cur.options.some(o => o.key === key)) throw Error(`Option ${key} appears twice in “${cur.q}”`);
      cur.options.push({ key, label: label.slice(0, 200), then: then.slice(0, 300), rec });
      continue;
    }
    if (line.startsWith("?") || (!cur || cur.options.length) && /\?\s*$/.test(line) && !OPT.test(line)) {
      const q = line.replace(/^\?\s*/, "").replace(/^\*\*(.*)\*\*$/, "$1").trim();
      if (!q) continue;
      qs.push(cur = { q: q.slice(0, 300), note: "", options: [] });
      continue;
    }
    if (cur) cur.note = (cur.note ? cur.note + " " : "") + line.slice(0, 300);
    else intro = (intro ? intro + " " : "") + line.slice(0, 300);
  }
  if (!qs.length) throw Error("No question: start one with a line beginning with “?”");
  if (qs.length > MAX_Q) throw Error(`Too many questions (${qs.length}); ${MAX_Q} at most`);
  for (const x of qs) {
    if (x.options.length < 2) throw Error(`“${x.q}” needs at least two options (A: …, B: …)`);
    if (x.options.length > MAX_OPT) throw Error(`“${x.q}” has ${x.options.length} options; ${MAX_OPT} at most`);
    if (x.options.filter(o => o.rec).length > 1) throw Error(`“${x.q}” recommends more than one option`);
  }
  return { title, intro: intro.slice(0, 600), questions: qs };
}

export const DECIDE = "decide", OTHER = "other", NONE = "(no answer)";
/** What one answer says in the reply: "B · One LiPo pouch", "Not sure, you decide", "Other: …". a: {key} | {key: DECIDE} | {key: OTHER, text}. */
export function answerWords(question, a) {
  if (!a) return "";
  if (a.key === DECIDE) return "Not sure, you decide";
  if (a.key === OTHER) return `Other: ${String(a.text || "").replace(/\s+/g, " ").trim()}`;
  const o = question.options.find(x => x.key === a.key);
  return o ? `${o.key} · ${o.label}` : "";
}
/** The reply the person's answers post as: one line per question, in order, so the agent reads them without the card. */
export function answersText(d, answers) {
  const lines = d.questions.map((x, i) => `${d.questions.length > 1 ? `${i + 1}. ` : ""}${x.q} → ${answerWords(x, answers[i]) || NONE}`);
  return `My answers:\n${lines.join("\n")}`;
}
/** Read a reply made by answersText back into answers, so a card already answered shows what was chosen. [] when it isn't one. */
export function readAnswers(d, text) {
  const t = String(text || "");
  // As the board keeps it: "@a4431 reply to message 1202…: (from phone, web app) My answers:" (dash.py's post route adds the routing words).
  if (!/^\s*(?:@\S+\s+)*(?:reply to message \S+:\s*)?(?:\([^)\n]*\)\s*)?My answers:/.test(t)) return [];
  const out = [], one = d.questions.length === 1;
  for (const l of t.split("\n").slice(1)) {
    let i = -1, w = "";
    const m = !one && l.match(/^\s*(\d+)\.\s+(.*)$/);
    if (m) { i = +m[1] - 1; const x = d.questions[i]; if (!x || !m[2].startsWith(x.q + " → ")) continue; w = m[2].slice(x.q.length + 3); }
    else if (one && l.trim().startsWith(d.questions[0].q + " → ")) { i = 0; w = l.trim().slice(d.questions[0].q.length + 3); }
    else continue;
    w = w.trim(); const x = d.questions[i];
    if (w === "Not sure, you decide") out[i] = { key: DECIDE };
    else if (w.startsWith("Other: ")) out[i] = { key: OTHER, text: w.slice(7) };
    else { const k = w.match(/^([A-H]) · /); if (k && x.options.some(o => o.key === k[1])) out[i] = { key: k[1] }; }
  }
  return out;
}

// ---- the answers as the page keeps and sends them ----
const FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*choose\b[^\n]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/gm;
/** The choose fences in a post's text that can be read: [{code, d}], in order. */
export function fencesIn(text) {
  const out = [];
  for (const m of String(text || "").matchAll(FENCE)) { try { out.push({ code: m[2], d: parseChoose(m[2]) }); } catch { /* drawn as code */ } }
  return out;
}
/** Words the page may send as an answer by itself: one plain line, no mention, no code, nothing that reads as a word to root (dash.py ANSWER_OTHER).
 *  Anything else goes into the message box, where the person sends it. */
export const plainOther = t => { const s = String(t || ""); return !!s.trim() && s.length <= 500 && !/[@`\u0000-\u001f\u007f\u2028\u2029]/.test(s) && !/\b(?:yes|approved?)\s*:/i.test(s) && !/\bstanding\s*:/i.test(s); };
/** The picks as the server takes them (dash.py answers): the question's and the option's own words, which it finds again in the post. none: a question left open. */
export const picksOf = (d, answers) => d.questions.map((x, i) => {
  const a = answers[i] || {}, o = x.options.find(o => o.key === a.key); if (!o && a.key !== OTHER && a.key !== DECIDE) return { q: x.q, none: true };
  return a.key === OTHER ? { q: x.q, other: String(a.text || "").replace(/\s+/g, " ").trim() } : o ? { q: x.q, key: o.key, label: o.label } : { q: x.q };
});
/** An answer in a word or two, for the chat: the option's label, the person's own words, or "You decide". */
export function answerShort(question, a) {
  if (!a) return "";
  if (a.key === DECIDE) return "You decide";
  if (a.key === OTHER) return String(a.text || "").trim();
  const o = question.options.find(x => x.key === a.key); return o ? o.label : "";
}
/** The lines of a "My answers:" post that answer: a question left open has nothing to show. */
const given = t => t.split("\n").slice(1).map(l => l.trim()).filter(l => l && !l.endsWith(" → " + NONE));
/** The answers inside a "My answers:" post, read without its questions: ["One LiPo pouch", "USB-C"], or [] when it isn't one. */
export function answerLines(text) {
  const t = String(text || "").replace(ANSWER_TAIL, "");
  if (!ANSWERS.test(t)) return [];
  return given(t).map(l => { const i = l.lastIndexOf(" → "); return i < 0 ? "" : l.slice(i + 3).replace(/^[A-H] · /, "").replace(/^Other: /, "").replace(/^Not sure, you decide$/, "You decide"); }).filter(Boolean);
}
/** The same for a message that is only answers, in the chat's own words, one per line: "" when the person wrote anything else with them. */
export function answersShown(text) {
  const t = String(text || "").replace(ANSWER_TAIL, "");
  if (!ANSWERS.test(t) || !/^[^\n]*My answers:\s*$/.test(t.split("\n")[0])) return "";
  const ls = given(t), got = answerLines(t);
  return ls.length && got.length === ls.length ? got.join("  \n") : "";
}
const ANSWERS = /^\s*(?:@\S+\s+)*(?:reply to message \S+:\s*)?(?:\([^)\n]*\)\s*)?My answers:/;
/** The dash's own line under answers it posted for a press (dash.py ANSWERS_TAIL): for the agent, never shown in the chat. */
export const ANSWER_TAIL = /\n+\(The person pressed these answers[^\n]*Not a signed message\.\)\s*$/;
export const isAnswers = p => !!p && (p.from === "person" || p.from === "you" || p.from === "dash") && ANSWERS.test(String(p.text || ""));
