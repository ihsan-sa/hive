// A part's name in a CAD file. Some programs write a word of their own where a part has no name: the kernel's kind of shape
// ("COMPOUND", "SOLID"), the writer's own line ("Open CASCADE STEP translator 7.7 1"), an instance's number ("=>[0:1:1:3]") or a
// made-up id. None of those helps anybody find a part, so the viewer (model3d.js) and the comparison (diff_model.js) leave them out.
const WORDS = /^(compound|compsolid|solid|shell|shape|open cascade( .*)?)$/i, NUMBER = /^=>|^\[?\d+(:\d+)+\]?$/, ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const noName = s => { const t = String(s || "").trim(); return !t || NUMBER.test(t) || WORDS.test(t) || ID.test(t); };

/** What a file's only part is called when the file doesn't name it: "lid.step" → "lid". */
export const fileTitle = name => String(name || "").replace(/^.*\//, "").replace(/\.[a-z0-9_]{1,10}$/i, "");
