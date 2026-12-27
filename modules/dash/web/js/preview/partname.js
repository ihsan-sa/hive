// A part's name in a CAD file. Some programs write a word of their own where a part has no name: the kernel's kind of shape
// ("COMPOUND", "SOLID"), a count ("mesh_0"), the writer's own line ("Open CASCADE STEP translator 7.7 1"), an instance's number ("=>[0:1:1:3]") or a
// made-up id. None of those helps anybody find a part, so the viewer (model3d.js) and the comparison (diff_model.js) leave them out.
const WORDS = /^(compound|compsolid|solid|shell|shape|(mesh|geometry)_\d+|open cascade( .*)?)$/i, NUMBER = /^=>|^\[?\d+(:\d+)+\]?$/, ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const noName = s => { const t = String(s || "").trim(); return !t || NUMBER.test(t) || WORDS.test(t) || ID.test(t); };

/** What a file's only part is called when the file doesn't name it: "lid.step" → "lid". */
export const fileTitle = name => String(name || "").replace(/^.*\//, "").replace(/\.[a-z0-9_]{1,10}$/i, "");

// A part's order number, under whichever of its usual names the design has it: the maker's, else the shop's. A field called just LCSC goes before
// any longer name for it: that one is the design's own pick, and "LCSC Part" often came with the library's footprint and is another part's.
const MAKER = /^(mpn|mfr\.? ?part.*|manufacturer[ _]?part.*|part ?(number|no\.?))$/i, SHOP = /^(lcsc|jlc|jlcpcb|digi-?key|mouser)\b/i;
const inShop = (p, ok = () => true) => { const l = Object.entries(p).filter(([k, v]) => SHOP.test(k) && ok(String(v).trim())); return String((l.find(([k]) => k.toLowerCase() === "lcsc") || l[0] || [, ""])[1]).trim(); };
export const partNo = p => (Object.entries(p).find(([k]) => MAKER.test(k)) || [])[1] || inShop(p);
// Its number at LCSC, JLC's own shop: C and digits, under any name the design keeps it by.
export const shopNo = p => inShop(p, v => /^C\d{2,}$/.test(v));
