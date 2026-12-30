// The calc fence's words, no DOM (test/test_calc.mjs): one calculation with what went in, the formula, and who checked it.
//   title: Trace width for the 3 A rail
//   result: width = 1.2 mm            (one or more)
//   in: current = 3 A (datasheet p. 4)  (any number; the source goes in the last brackets)
//   formula: w = I / (k * dT^0.44)      (one or more lines)
//   checked: a7a72 122520253885         (who, and the post where they say so)
const MAX = 40, KEYS = { title: "title", result: "result", in: "in", input: "in", formula: "formula", checked: "checked", "checked by": "checked" };
const ID = /^[0-9a-f]{12}$/;

/** "name = value (source)", split at the first "=", the source only from an input. */
function pair(v, src) {
  const i = v.indexOf("=");
  if (i < 1 || !v.slice(i + 1).trim()) throw new Error(`Write "name = value": ${v.slice(0, 60)}`);
  const name = v.slice(0, i).trim(); let value = v.slice(i + 1).trim(), from = "";
  const m = src && /^(.*\S)\s+\(([^()]+)\)$/.exec(value);
  if (m) { value = m[1]; from = m[2].trim(); }
  return { name, value, from };
}

export function parseCalc(code) {
  const d = { title: "", results: [], inputs: [], formula: [], checked: null };
  const lines = String(code || "").split("\n").map(l => l.trim()).filter(Boolean);
  if (lines.length > MAX) throw new Error(`Too many lines (${MAX} at most)`);
  for (const l of lines) {
    const m = /^([a-z ]*[a-z])\s*:\s*(\S.*|)$/i.exec(l), k = m && Object.hasOwn(KEYS, m[1].toLowerCase()) ? KEYS[m[1].toLowerCase()] : null;
    if (!k) throw new Error(`Each line starts with title, result, in, formula or checked: ${l.slice(0, 60)}`);
    const v = m[2].trim();
    if (!v) { if (k === "checked") continue; throw new Error(`Nothing after "${m[1]}:"`); }
    if (k === "title") d.title = v;
    else if (k === "result") d.results.push(pair(v, false));
    else if (k === "in") d.inputs.push(pair(v, true));
    else if (k === "formula") d.formula.push(v);
    else {
      if (d.checked) throw new Error("Only one checked line");
      const w = v.replace(/[@`#,]/g, " ").trim().split(/\s+/), id = w.find(x => ID.test(x)) || "";
      d.checked = /^(no|not|nobody|none)\b/i.test(v) ? null : { by: w.filter(x => x !== id).join(" "), id };
    }
  }
  if (!d.results.length) throw new Error("No result line");
  if (!d.formula.length) throw new Error("No formula line");
  return d;
}

/** What the card may say about the check. Anyone can type a name, so "yes" needs a post by that name, not by the card's own author.
 *  why: name (no post given), self, other (the post is someone else's), away (the post isn't read in yet), or "". */
export function checkOf(c, get, author) {
  if (!c) return { ok: false, why: "" };
  if (!c.id || !c.by) return { ok: false, why: "name" };
  const p = get(c.id), by = c.by.toLowerCase();
  if (author && by === author) return { ok: false, why: "self" };
  if (!p) return { ok: false, why: "away" };
  if (p.from !== by) return { ok: false, why: "other" };
  return { ok: true, why: "" };
}
