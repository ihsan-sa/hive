// The colours a STEP file sets on single faces. occt-import-js gives a part's own colour and drops those of its faces, and KiCad colours
// nearly every part face by face. So they are read from the file's text here and put on the faces of the meshes, for step2glb.mjs.
//   faceColours(text, meshes) puts a colour on each face of meshes ([{ name, color, attributes, index, brep_faces }]) that the file gives one; answers how many
// A mesh and a solid of the file belong together when they have as many faces and the same shape, face by face. Where that isn't sure, nothing is coloured.

const ENT = /#(\d+)\s*=\s*((?:[^;']|'[^']*')*);/g, REF = /#(\d+)/g;
const NAMED = { red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], yellow: [1, 1, 0], magenta: [1, 0, 1], cyan: [0, 1, 1], black: [0, 0, 0], white: [1, 1, 1] };
const light = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;   // the file has screen values, OpenCASCADE and glTF have light
const bare = s => s.replace(/'[^']*'/g, "''"), refs = s => Array.from(bare(s).matchAll(REF), m => +m[1]);

function read(text) {
  const all = new Map(), of = new Map();
  for (const m of text.matchAll(ENT)) { const type = (m[2].match(/^\(?\s*([A-Z0-9_]+)/) || [])[1]; all.set(+m[1], m[2]); if (!of.has(type)) of.set(type, []); of.get(type).push(+m[1]); }
  return { get: i => all.get(i) || "", type: i => ((all.get(i) || "").match(/^\(?\s*([A-Z0-9_]+)/) || [])[1] || "", list: (...t) => t.flatMap(k => of.get(k) || []) };
}

/** entity a style is on -> its surface colour. Lines have styles of their own, which are passed over. */
function styles(d) {
  const out = new Map(), known = new Map();
  const colour = (i, deep = 0) => {
    if (known.has(i)) return known.get(i); if (deep > 9) return null; known.set(i, null);   // set first: a file can point back at itself
    const t = d.type(i), s = d.get(i); let c = null;
    if (t === "COLOUR_RGB") { const n = bare(s).match(/-?\d*\.?\d+(?:E[-+]?\d+)?/gi); c = n && n.length >= 3 ? n.slice(-3).map(v => light(Math.min(1, Math.max(0, +v)))) : null; }
    else if (t === "DRAUGHTING_PRE_DEFINED_COLOUR") c = NAMED[(s.match(/'([^']*)'/) || [])[1]] || null;
    else if (!/^(CURVE_STYLE|POINT_STYLE|SURFACE_STYLE_BOUNDARY|SURFACE_STYLE_PARAMETER_LINE)$/.test(t)) for (const r of refs(s)) if (c = colour(r, deep + 1)) break;
    known.set(i, c); return c;
  };
  for (const i of d.list("STYLED_ITEM")) { const r = refs(d.get(i)), on = r.pop(); for (const q of r) { const c = colour(q); if (c) { out.set(on, c); break; } } }
  return out;
}

const point = (d, i) => (d.get(i).match(/\(\s*(-?[\d.E+-]+)\s*,\s*(-?[\d.E+-]+)\s*,\s*(-?[\d.E+-]+)\s*\)/i) || []).slice(1).map(Number);
const wide = p => { let w = 0; for (let i = 0; i < p.length; i++) for (let k = 0; k < i; k++) w = Math.max(w, Math.hypot(p[i][0] - p[k][0], p[i][1] - p[k][1], p[i][2] - p[k][2])); return w; };

/** How far apart the corners of a face are, or 0 when it has a curved edge or side: the mesh of such a face reaches past its corners. */
function faceSize(d, f) {
  const r = refs(d.get(f)); if (d.type(r[r.length - 1]) !== "PLANE") return 0; const pts = [];
  for (const b of r.slice(0, -1)) for (const oe of refs(d.get(refs(d.get(b))[0]))) {
    const e = refs(d.get(oe)).pop(), [a, z, c] = refs(d.get(e)), curve = /^(SURFACE|INTERSECTION)_CURVE$/.test(d.type(c)) ? refs(d.get(c))[0] : c; if (d.type(curve) !== "LINE") return 0;
    for (const v of [a, z]) { const p = point(d, refs(d.get(v))[0]); if (p.length !== 3) return 0; pts.push(p); }
  }
  return pts.length > 80 ? 0 : wide(pts);
}

function meshSizes(m) {
  const p = m.attributes.position.array, ix = m.index.array, kept = new Map();
  return i => { if (kept.has(i)) return kept.get(i); const f = m.brep_faces[i], at = new Set(); for (let k = f.first * 3; k < (f.last + 1) * 3; k++) at.add(ix[k]); const w = at.size > 400 ? 0 : wide([...at].map(v => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]])); kept.set(i, w); return w; };
}

/** shape -> the name of the part it is the shape of */
function names(d) {
  const out = new Map(), word = i => (d.get(i).match(/'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'/) || []).slice(1).reverse().find(Boolean) || "";
  for (const i of d.list("SHAPE_DEFINITION_REPRESENTATION")) {
    const [of, shape] = refs(d.get(i)); let at = of; for (let n = 0; n < 4 && at && d.type(at) !== "PRODUCT"; n++) at = refs(d.get(at))[0];
    if (d.type(at) === "PRODUCT") out.set(shape, word(at).replace(/''/g, "'"));
  }
  for (const i of d.list("SHAPE_REPRESENTATION_RELATIONSHIP")) { const [a, b] = refs(d.get(i)); if (out.has(a) && !out.has(b)) out.set(b, out.get(a)); else if (out.has(b) && !out.has(a)) out.set(a, out.get(b)); }
  return out;
}

export function faceColours(text, meshes) {
  if (!/STYLED_ITEM/.test(text) || !meshes.some(m => m.brep_faces && m.brep_faces.length)) return 0;
  const d = read(text), style = styles(d); if (!style.size) return 0;
  // The solids, and the shapes made of several: OpenCASCADE gives one mesh for either
  const SOLID = ["MANIFOLD_SOLID_BREP", "BREP_WITH_VOIDS", "FACETED_BREP", "SHELL_BASED_SURFACE_MODEL"], solids = new Map(), groups = [], named = names(d);
  const shell = i => d.type(i) === "ORIENTED_CLOSED_SHELL" ? refs(d.get(i)).flatMap(shell) : /^(CLOSED|OPEN)_SHELL$/.test(d.type(i)) ? refs(d.get(i)) : [];
  for (const i of d.list(...SOLID)) solids.set(i, refs(d.get(i)).flatMap(shell).map(face => ({ face, own: style.get(face) || null, colour: style.get(face) || style.get(i) || null })));
  for (const i of d.list("ADVANCED_BREP_SHAPE_REPRESENTATION", "MANIFOLD_SURFACE_SHAPE_REPRESENTATION", "FACETED_BREP_SHAPE_REPRESENTATION", "SHAPE_REPRESENTATION")) {
    const has = refs(d.get(i)).filter(r => solids.has(r)), name = named.get(i) || "";
    for (const r of has) groups.push({ faces: solids.get(r), name }); if (has.length > 1) groups.push({ faces: has.flatMap(r => solids.get(r)), name });
  }
  const byCount = new Map(); for (const { faces, name } of groups) if (faces.length) { if (!byCount.has(faces.length)) byCount.set(faces.length, []); byCount.get(faces.length).push({ faces, name, size: new Map() }); }
  // One unit for the whole file: the file's own (mm, inch, m), the meshes are in mm. It is the same for every part, so it is taken from the first that fits.
  const sizeOf = (g, i) => { if (!g.size.has(i)) g.size.set(i, faceSize(d, g.faces[i].face)); return g.size.get(i); };
  const fits = (g, mine, unit) => { let seen = 0; for (let i = 0; i < g.faces.length && seen < 60; i++) { const a = sizeOf(g, i) * unit; if (!a) continue; seen++; if (Math.abs(a - mine(i)) > 0.002 + a * 0.002) return false; } return seen ? true : null; };
  let unit = 0, n = 0;
  for (const m of meshes) {
    const faces = m.brep_faces || [], near = byCount.get(faces.length); if (!near || !near.some(g => g.faces.some(f => f.colour))) continue;
    const mine = meshSizes(m); let ok = [];
    for (const u of unit ? [unit] : [1, 25.4, 1000, 10]) { ok = near.filter(g => fits(g, mine, u) === true); if (ok.length) { unit = u; break; } }
    if (!ok.length && near.length === 1 && fits(near[0], mine, 1) === null) ok = near;   // round all over, and the only one with as many faces
    if (!ok.length) continue;
    const called = m.name ? ok.filter(g => g.name === m.name) : []; if (called.length) ok = called;   // a capacitor and a coil can have one shape and two colours
    faces.forEach((f, i) => {
      if (f.color) return; const c = ok.map(g => m.color ? g.faces[i].own : g.faces[i].colour), k = String(c[0]);
      if (c[0] && c.every(x => String(x) === k)) { f.color = c[0]; n++; }   // two parts of one shape in two colours: nothing says which this is
    });
  }
  return n;
}
