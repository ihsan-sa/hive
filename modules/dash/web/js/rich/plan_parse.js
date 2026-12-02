// The words of a plan fence: a long job's stages, each done, on now, not started or stuck. No DOM here, so node tests load it (test/test_plan.mjs).
//
//   ```plan
//   title: Power board
//   [x] Pick parts
//   [>] Schematic + ERC | wiring the charger
//   [ ] Place + route + DRC
//   [ ] Export + checks
//   ```
//
// A stage is a mark in brackets and its name: [x] done, [>] on now, [ ] not started, [!] stuck (a list dash before it is fine). After
// " | " or " — " comes one line on how it goes. The agent posts the fence again as the job moves; the newest one in a conversation is
// the one the chat's head reads ("Stage 2 of 4 · Schematic + ERC").
const ROW = /^\s*(?:[-*]\s+)?\[\s*([xX>~!]?)\s*\]\s*(\S.*)$/;
const STATE = { x: "done", X: "done", ">": "now", "~": "now", "!": "stuck", "": "todo" };
export const MAX_STAGES = 20;

/** {title, stages: [{name, note, state}]}. Throws an Error with one short line when it can't be read. */
export function parsePlan(code) {
  const stages = []; let title = "";
  for (const raw of String(code || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^title\s*:/i.test(line) && !stages.length) { title = line.replace(/^title\s*:\s*/i, "").slice(0, 120); continue; }
    const m = line.match(ROW);
    if (!m) throw Error(`Each line is a stage: [x], [>], [ ] or [!] then its name (“${line.slice(0, 40)}”)`);
    const cut = m[2].match(/^(.*?)\s+(?:\||—|–|--)\s+(.*)$/);
    const name = (cut ? cut[1] : m[2]).trim();
    if (name) stages.push({ name: name.slice(0, 160), note: cut ? cut[2].trim().slice(0, 300) : "", state: STATE[m[1]] });
  }
  if (!stages.length) throw Error("No stages: write one per line, like “[ ] Pick parts”");
  if (stages.length > MAX_STAGES) throw Error(`Too many stages (${stages.length}); ${MAX_STAGES} at most`);
  return { title, stages };
}

/** Where a plan stands: the stage on now (or stuck, or the first not started), its number, how many, how many done. */
export function planAt(d) {
  const n = d.stages.length, done = d.stages.filter(s => s.state === "done").length;
  let i = d.stages.findIndex(s => s.state === "now" || s.state === "stuck");
  if (i < 0) i = d.stages.findIndex(s => s.state !== "done");
  return { i, n, done, stage: i < 0 ? null : d.stages[i], finished: done === n };
}

/** The newest plan fence in a list of post texts (oldest first): {d, idx} or null. Fences it can't read are passed over. */
export function latestPlan(texts) {
  for (let k = texts.length - 1; k >= 0; k--) {
    const re = /(^|\n)```plan[^\n]*\n([\s\S]*?)\n```/g; let m, last = null;
    while ((m = re.exec(String(texts[k] || "")))) last = m[2];
    if (last != null) { try { return { d: parsePlan(last), idx: k }; } catch (e) { /* the next older one */ } }
  }
  return null;
}

/** The plan the chat's head reads: going back from the newest post, the newest version of each titled plan counts, and the first of
 *  those with stages left wins. So a finished plan doesn't hide another one still under way, and the head and the open card agree. */
export function currentPlan(texts) {
  const seen = new Set();
  for (let k = texts.length - 1; k >= 0; k--) {
    const re = /(^|\n)```plan[^\n]*\n([\s\S]*?)\n```/g, found = [];
    let m; while ((m = re.exec(String(texts[k] || "")))) found.push(m[2]);
    for (const code of found.reverse()) {
      let d; try { d = parsePlan(code); } catch (e) { continue; }
      if (seen.has(d.title)) continue;
      seen.add(d.title);
      if (!planAt(d).finished) return { d, idx: k };
    }
  }
  return null;
}
