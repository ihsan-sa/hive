// The chosen language's word tables, and only those: an English reader fetches none (rung R-1125-f; all 126 used to load before Chat).
// dom.js imports this file, so every module that can call h() or tr() waits for the table, and lang.js (first in each page's entry) sets it
// before any of them runs. A table that can't be fetched leaves the page in English.
// To add a file: put its suffix after "lang-<code>" in that language's row (projects/everyday/LANGUAGES.md).
// A row is in pattern order (earlier patterns are tried first); on a shared word the file earlier in the row wins.
// es-5: screen words; es-6: a conversation's head; es-7: the wall display; es-8 to -13: the rest, view by view; es-15: helpers; -kbwipe, es-16:
// Wipe the knowledge base, documents; -proj (every language): Settings › Projects, export and bring in; es-17: Buying, Orders, the shop sign-in; -mcp: Add a connector by address; -qr: Open on your phone; es-19: ink (pen toolbar, writing sheets) and where ink shows; es-20: joined ink words, Link's approve line; -outbox: the Outbox page and the outward email card; -copy: the sign-in copy buttons' titles; -write (every language): the writer, Documents' Writing list and fenceWords' words; -story (every language): a project page's How the work moved (js/ui/pjstory.js); -waits (every language): Blocked on you and Your thoughts wanted, Moved here. -ideas (every language): the chat's question and plan cards, the run line's steps and Modules › All tools. -logs (every language): Settings › Package logs. -fold (every language): a conversation's folds and its details button. -files (every language): the Files page. -checkin (every language): the setup check-in (start.js, setup.js). -study (every language): the study call (ui/study.js). -tiers (every language): the two ways to pause and a tier's usage levels (ui/worktiers.js). -plans (every language): how your plans are used and when they run out (ui/plans.js, views/usage.js). -aside (every language): asks folded as probably not theirs now or taken as one put away (needs.js laterSays). -told (every language): the rules a chat's agents were given (preview/told.js). fr, de, it, pt, ja, ko, hi, id follow the same way. -lineage (every language): Lineage, the words round its graph and in its panels.
// -shop (every language, first so its patterns win): the board factory's sign-in and why it can't be done now.
// -kinds (every language): what a file is, in words (ui/filekind.js).
const FILES = {
  es: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-13", "-14", "-15", "-kbwipe", "-16", "-17", "-mcp", "-qr", "-18", "-19", "-20", "-21", "-outbox", "-copy", "-proj", "-write", "-waits", "-sa", "-dec", "-cad", "-outyes", "-rootok", "-hive", "-board", "-rail", "-story", "-pjctl", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  fr: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-13", "-14", "-mcp", "-qr", "-15", "-16", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  de: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  it: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  pt: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  ja: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  ko: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  hi: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
  id: ["-shop", "-ask", "", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9", "-10", "-11", "-12", "-mcp", "-qr", "-copy", "-proj", "-write", "-waits", "-sa", "-b1", "-b2", "-story", "-box", "-appr", "-demo", "-ideas", "-logs", "-fold", "-files", "-ink2", "-checkin", "-recon", "-study", "-ink3", "-start", "-share", "-tiers", "-plans", "-aside", "-told", "-graphs", "-apps", "-lineage", "-kinds"],
};

function chosen() {
  let v = null; try { v = localStorage.getItem("lang"); } catch {}
  return Object.hasOwn(FILES, v) ? v : "en";
}
export const getLang = chosen;

const words = async name => (await import(`./${name}.js`)).default;
let code = chosen(), table = null, left = null;
if (code !== "en") try {
  const [parts, rest] = await Promise.all([
    Promise.all(FILES[code].map(s => words(`lang-${code}${s}`))),
    code === "es" ? words("lang-left") : null,   // the app's words with no Spanish yet, generated by test/lang_left.mjs
  ]);
  table = Object.assign({}, ...[...parts].reverse(), { __patterns: parts.flatMap(p => p.__patterns || []) });
  left = rest;
} catch (e) { console.error('language tables did not load, showing English', e); code = "en"; }
export { code, table, left };
