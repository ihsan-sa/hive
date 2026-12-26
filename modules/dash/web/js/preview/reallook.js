// The 3D view's "Real look": a board as it would look on a desk under studio lamps. The parts keep their own meshes and only their materials change; the board's
// two faces are drawn from one picture each of their copper, mask openings and print (cad.py pcb_real). Reads nothing else, and off() puts everything back.
// A 3D file that is no board stands under the same lamps on a plain table: what each part is made of is told by its name first, then by its colour (cadLook, names).
// The lamps, the board's colours and the film curve come from Backplane's sexcrandr (MIT, Copyright (c) 2026 i2cjak: ../../vendor/backplane/LICENSE).
const PI = Math.PI, RAD = PI / 180;
// each mask over bare laminate and over copper (linear light), then how rough it is over each and how much clear shine it has over each
const MASK = {
  green: [[0.00121, 0.02416, 0.01444], [0.00518, 0.0999, 0.03955], [0.225, 0.18, 0.62, 0.7]], red: [[0.04092, 0.00152, 0.00518], [0.17465, 0.00402, 0.01161], [0.235, 0.19, 0.59, 0.68]],
  blue: [[0.00273, 0.016, 0.05127], [0.008, 0.0782, 0.2542], [0.22, 0.18, 0.61, 0.7]], purple: [[0.01444, 0.00402, 0.0382], [0.0782, 0.0152, 0.1779], [0.225, 0.18, 0.6, 0.68]],
  yellow: [[0.13287, 0.05613, 0.00368], [0.7454, 0.2016, 0], [0.23, 0.19, 0.6, 0.68]], white: [[0.6445, 0.6445, 0.5841], [0.8148, 0.8148, 0.7758], [0.19, 0.17, 0.65, 0.7]],
  black: [[0.005, 0.006, 0.009], [0.017, 0.019, 0.023], [0.28, 0.23, 0.49, 0.58]], matte: [[0.007, 0.008, 0.011], [0.017, 0.019, 0.023], [0.52, 0.43, 0.08, 0.14]],
};
const FINISH = { hasl: [[0.84, 0.85, 0.87], 0.22], enig: [[0.79, 0.49, 0.18], 0.285], osp: [[0.88, 0.44, 0.24], 0.2] };
const INK = { white: [0.76, 0.75, 0.72], black: [0.012, 0.012, 0.013], yellow: [0.7, 0.44, 0.02] };
const BARE = [0.145, 0.112, 0.036];
const LONGEST = 4000;   // ms a still picture goes on sharpening: a graphics card is done in about one second
// The plain picture stays until the sharp one is steady: nothing begins until the view has been still for WAIT ms, and the first STEADY pictures are only added up. Then the one fades into the other in FADE ms.
// A machine so slow that it hasn't STEADY / 2 of them after twice LONGEST keeps the plain picture.
const WAIT = 150, STEADY = 16, FADE = 450;
// azimuth, elevation (degrees), distance, width, height (in board diagonals), light on the board, colour, spread (degrees)
const LAMPS = [[-42, 38, 2.2, 1.45, 1.05, 2.45, [1, 0.836, 0.709], 70], [118, 25, 2.1, 2.2, 0.42, 1.75, [0.893, 0.889, 1], 56], [-12, 74, 2.4, 1.45, 0.45, 0.72, [1, 0.923, 0.846], 76], [60, 28, 2.4, 1.65, 1.1, 0.38, [0.748, 0.804, 1], 86]];
const SKY = 0.42;   // light from all round, on top of the lamps
// What the finished picture shows as black and as white. Under these lamps a board uses the middle only, and looked 0.4 to 0.6 stops darker than the pictures on the website
const BLACK = 0.02, WHITE = 0.84;
/** The same for the ray-traced picture laid over the look, as a CSS filter: the two have to match, or the board jumps as it fades in. */
export const LEVELS = `contrast(${(1 / (1 - 2 * BLACK)).toFixed(4)}) brightness(${((1 - 2 * BLACK) / (WHITE - BLACK)).toFixed(4)})`;

const STUDIO = /* glsl */`
uniform vec4 pC[4], pR[4], pU[4]; uniform vec3 pL[4]; uniform vec4 lampP[2]; uniform vec2 lampL; uniform float upY, fillE;
varying vec3 vRW;
float gVis = 0.; int gLamp = 0;
float sEdge(float x, float w) { vec2 e = vec2(1. - x, 1. + x) / max(w, 1e-4); e *= inversesqrt(1. + e * e); return .5 * (e.x + e.y); }
// The lamps as this point's reflection sees them: each one a soft-edged rectangle at its real place, blurred by the roughness
vec3 lamps(vec3 p, vec3 v, vec3 n, float rough) {
  vec3 ray = reflect(-v, n), sum = vec3(0.), t = cross(n, v); float nv = max(.001, dot(n, v)), w = 2. * rough * rough;
  t = length(t) > 1e-4 ? normalize(t) : normalize(cross(n, abs(n.x) < .9 ? vec3(1., 0., 0.) : vec3(0., 0., 1.)));
  vec3 b = cross(n, t), ta = (nv * t + dot(t, v) * n) * w, ba = (nv * b + dot(b, v) * n) * w;
  for (int i = 0; i < 4; i++) {
    vec3 axis = cross(pR[i].xyz, pU[i].xyz), q = pC[i].xyz - p; axis *= sign(dot(axis, q));
    float c = dot(ray, axis); if (c <= .05) continue;
    float d = dot(q, axis) / c; if (d <= 0.) continue;
    vec3 h = ray * d - q; vec2 half2 = vec2(pR[i].w, pU[i].w), uv = vec2(dot(h, pR[i].xyz), dot(h, pU[i].xyz)) / half2;
    vec3 a1 = ta - ray * (dot(ta, axis) / c), a2 = ba - ray * (dot(ba, axis) / c);
    vec2 blur = d * vec2(length(vec2(dot(a1, pR[i].xyz), dot(a2, pR[i].xyz))), length(vec2(dot(a1, pU[i].xyz), dot(a2, pU[i].xyz)))) / half2 + .002;
    vec2 s = clamp(uv / (1. + blur), vec2(-1.), vec2(1.)); float r = max(0., 1. - length(s));
    vec3 to = q + pR[i].xyz * (half2.x * s.x) + pU[i].xyz * (half2.y * s.y);
    sum += pL[i] * (sEdge(uv.x, blur.x) * sEdge(uv.y, blur.y) * mix(.35 + .9 * r * r, .468, min(1., .5 * length(blur))) * max(0., 1. - length(cross(to, axis)) / (d * c) * pC[i].w));
  }
  return sum;
}
float card(vec3 d, vec3 at, vec2 size, float w) {
  vec3 axis = normalize(at); float c = dot(d, axis); if (c <= .15) return 0.;
  vec3 r = normalize(vec3(axis.z, 0., -axis.x)); vec2 k = 2. * length(at) / size, uv = vec2(dot(d, r), dot(d, cross(axis, r))) * k / c, blur = k * w / c + .06, q = uv / (1. + blur);
  return sEdge(uv.x, blur.x) * sEdge(uv.y, blur.y) * max(.45, 1. - .28 * dot(q, q));
}
vec3 room(vec3 ray, float rough) {   // the faint room behind the lamps, so metal never turns black
  vec3 d = ray * vec3(-1., upY, -1.); float w = 2. * rough * rough, y = d.y - .12;
  vec3 e = vec3(.82, .9, 1.) * (abs(d.x) > .65 && abs(d.y) < .48 ? .002 : .014 + .065 * exp(-10. * y * y));
  e += vec3(.085, .088, .098) * smoothstep(.08, -.45, d.y);
  e += vec3(1., .96, .9) * 1.4 * card(d, vec3(-16., 16., 10.), vec2(18., 22.), w) + vec3(.76, .88, 1.) * 2.2 * card(d, vec3(18., 12., -16.), vec2(24., 7.), w) + vec3(.96, .97, 1.) * 1.5 * card(d, vec3(-4., 24., -10.), vec2(12.), w);
  return e * .45;
}`;
// The two lamps with shadows light the matt part of a surface; its shine is read from lamps() above, or it would be sparkle
const DIRECT = /* glsl */`
void RE_Direct_Real(const in IncidentLight l, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 Ncc, const in PhysicalMaterial m, inout ReflectedLight o) {
  vec3 q = lampP[gLamp].xyz - vRW, E = l.color * (lampP[gLamp].w / dot(q, q)) * saturate(dot(N, l.direction));
  gVis += dot(l.color, vec3(.2126, .7152, .0722)) * (gLamp == 0 ? lampL.x : lampL.y); gLamp++;
  o.directDiffuse += E * BRDF_Lambert(m.diffuseColor);
  float wide = smoothstep(.25, .48, m.roughness); if (wide > 0.) o.directSpecular += SHINY * wide * E * BRDF_GGX(l.direction, V, N, m);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Real
`;
const SHINE = /* glsl */`
{ vec3 wn = inverseTransformDirection(geometryNormal, viewMatrix), wv = inverseTransformDirection(geometryViewDir, viewMatrix);
  float seen = mix(.35, 1., saturate(gVis)) * SHINY, wide = smoothstep(.25, .48, material.roughness);
  irradiance += vec3(1.04, 1.02, 1.) * fillE * (1. + .35 * max(wn.y * upY, 0.)) * mix(.6, 1., saturate(gVis));
  radiance += (lamps(vRW, wv, wn, material.roughness) * (1. - wide) * GLOSS + room(reflect(-wv, wn), material.roughness) * (1. + metalnessFactor)) * seen;
  #ifdef USE_CLEARCOAT
  vec3 wc = inverseTransformDirection(geometryClearcoatNormal, viewMatrix);
  clearcoatRadiance += (lamps(vRW, wv, wc, material.clearcoatRoughness) * .26 + room(reflect(-wv, wc), material.clearcoatRoughness)) * seen;
  #ifdef REAL_FACE
  if (mirror > .5) { vec4 rc = mirrorM * vec4(vRW, 1.); vec4 rm = texture2D(mirrorT, rc.xy / rc.w + (viewMatrix * vec4(wc.x, 0., wc.z, 0.)).xy * .35);
    clearcoatRadiance = clearcoatRadiance * (1. - rm.a) + rm.rgb; radiance = radiance * (1. - rm.a * .7) + rm.rgb * .7; }
  #endif
  #endif
}`;
const FACE_PARS = /* glsl */`
uniform sampler2D layers, mirrorT; uniform mat4 mirrorM; uniform float mirror; uniform vec4 bBox; uniform vec3 bShow, cLam, cCu, cFin, cInk, cBare; uniform vec4 cGloss; uniform float rFin, bSide; uniform vec2 bPx;
varying vec2 vB;
float bH(vec2 uv) { vec4 l = texture2D(layers, uv, 1.); float open = max(l.g, 1. - bShow.y); return .034 * l.r * bShow.x - .019 * open + .025 * l.b * bShow.z * (1. - open) - .06 * (1. - l.a); }`;
const FACE = /* glsl */`
vec4 bl = texture2D(layers, vB); float bCu = bl.r * bShow.x, bOpen = max(bl.g, 1. - bShow.y), bInk = bl.b * bShow.z * (1. - bOpen), bHole = 1. - bl.a;
diffuseColor.rgb = mix(mix(mix(cLam, cCu, bCu), mix(cBare, cFin, bCu), bOpen), cInk, bInk) * (1. - .85 * bHole);
float bRough = mix(mix(mix(cGloss.x, cGloss.y, bCu), mix(.62, rFin, bCu), bOpen), .47, bInk), bMetal = bOpen * bCu * (1. - bInk) * (1. - bHole), bCoat = (1. - bOpen) * mix(cGloss.z, cGloss.w, bCu) * (1. - .85 * bInk) * (1. - bHole);
vec2 be = max(bPx, fwidth(vB) * .7); vec3 bN = vec3((bH(vB - vec2(be.x, 0.)) - bH(vB + vec2(be.x, 0.))) / (2. * be.x * bBox.z * 1e3), bSide, (bH(vB - vec2(0., be.y)) - bH(vB + vec2(0., be.y))) / (2. * be.y * bBox.w * 1e3));
vec3 bNv = normalize((viewMatrix * vec4(normalize(bN), 0.)).xyz), bNc = normalize((viewMatrix * vec4(normalize(vec3(bN.x * .55, bN.y, bN.z * .55)), 0.)).xyz);`;
const EDGE = /* glsl */`
vec3 eN = inverseTransformDirection(normalize(vNormal), viewMatrix); vec4 el = texture2D(layers, vB - eN.xz * 1.5e-4 / bBox.zw); float ePl = step(.5, el.r * el.g);
diffuseColor.rgb = mix(vec3(.23, .17, .062), cFin, ePl);`;
const FLOOR = /* glsl */`
{ vec2 g = (vRW.xz - fMid.xy) / fMid.z, w = fwidth(g) + 1e-5, a = abs(fract(g - .5) - .5) / w, m = abs(fract(g / 5. - .5) - .5) * 5. / w; float r = length(vRW.xz - fMid.xy) / fMid.w;
  float dash = step(.5, fract((a.x < a.y ? g.y : g.x) * 4.)), thin = (1. - min(min(a.x, a.y), 1.)) * dash * .35, bold = 1. - min(min(m.x, m.y) / 1.3, 1.);
  float fade = 1. - smoothstep(.55, 1.5, r); diffuseColor.rgb = vec3(.0042, .0046, .0054) + vec3(.062, .064, .068) * max(thin, bold) * fade; diffuseColor.rgb *= 1. - .75 * smoothstep(.7, 1.9, r); }`;
const LAYERS = /* glsl */`
float lh(float x) { return fract(sin(floor(x) * 127.1) * 43758.5453); }
vec3 printed(vec3 n) {   // a print stands in 0.2 mm layers up its sides and 0.42 mm passes over its flat faces. Both fade out before they are too fine to draw
  vec3 w = inverseTransformDirection(n, viewMatrix); float flat_ = smoothstep(.9, .99, abs(w.y));
  float a = vB.x / .0002, b = vB.y / .00042, fa = 1. - smoothstep(.25, .7, fwidth(a)), fb = 1. - smoothstep(.25, .7, fwidth(b));
  float up = (sin(a * 6.2832) * .3 + (lh(a) - .5) * .1) * fa * (1. - flat_), side = sin(b * 6.2832) * .1 * fb * flat_;
  return normalize(n + (viewMatrix * vec4(side * .7071, up, side * .7071, 0.)).xyz);
}`;
const WOOD = /* glsl */`
{ vec2 t = vRW.xz / tSize; diffuseColor.rgb *= texture2D(tMap, t).rgb; tR = texture2D(tRough, t).g; tN = texture2D(tNormal, t).xyz * 2. - 1.; }`;
const TABLE = /* glsl */`
{ float r = length(vRW.xz - fMid.xy) / fMid.w; outgoingLight = mix(outgoingLight, backC, smoothstep(.5, 1.2, r)); }
#include <opaque_fragment>`;   // no line where the table ends: it turns into what is behind it
const BACK = [0.088, 0.091, 0.098];   // that colour, in linear light
const FILM = /* glsl */`
uniform sampler2D a, b; uniform float k, gain; varying vec2 u;
float curve(float x) { float n = clamp(((log2(max(x, 1e-10)) + 2.4739311883) * 1.2 - 2.4739311883 + 12.47393) / 16.5, 0., 1.), d = (n - 10. / 16.5) * 2.396491, l = d >= 0. ? .719617 : .562127, p = d >= 0. ? 1.489628 : 1.525021;
  return d / pow(1. + pow(abs(d) / l, p), 1. / p) + .48929125; }
void main() {
  vec3 v = max(mix(texture2D(a, u), texture2D(b, u), k).rgb, 0.) * gain; vec2 c = u - .5; v *= 1. - .24 * dot(c, c);
  vec3 s = vec3(dot(v, vec3(.573793, .345088, .081119)), dot(v, vec3(.094147, .830934, .074919)), dot(v, vec3(.083802, .08183, .834368))); s = vec3(curve(s.x), curve(s.y), curve(s.z));
  s = pow(max(vec3(0.), vec3(dot(s, vec3(1.057168, -.039414, -.017754)), dot(s, vec3(-.023556, .984542, .039014)), dot(s, vec3(-.266861, .149165, 1.117696)))), vec3(2.4));
  s = clamp(vec3(dot(s, vec3(1.6605, -.5876, -.0728)), dot(s, vec3(-.1246, 1.1329, -.0083)), dot(s, vec3(-.0182, -.1006, 1.1187))), 0., 1.);
  s = mix(1.055 * pow(s, vec3(1. / 2.4)) - .055, s * 12.92, vec3(lessThanEqual(s, vec3(.0031308))));
  s = (s - ${BLACK.toFixed(4)}) / ${(WHITE - BLACK).toFixed(4)};
  gl_FragColor = vec4(s + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.);
}`;

// What a CAD part is made of, by the words in its name: the first line that has one of them. [words, colour or null for the file's own, metal, roughness, see-through]
const STUFF = [   // words, colour (null: the file's own), metal, roughness, see-through, printed in layers
  [/^(oxide|blackened)$/, [0.03, 0.031, 0.034], 1, 0.4],
  [/^(rolled|sheetmetal)$/, [0.3, 0.305, 0.315], 1, 0.52],
  [/^(glass|lens|window|acrylic|perspex|plexi\w*|polycarbonate|lightpipe)$/, [0.86, 0.93, 0.95], 0, 0.06, 0.24],
  [/^(display|screen|lcd|oled|touchscreen)$/, [0.006, 0.007, 0.009], 0, 0.08],
  [/^(pcb|pcba|board|mainboard|motherboard)$/, [0.006, 0.075, 0.034], 0, 0.3],
  [/^(rubber|gasket|seal|oring|grommet|foot|feet|silicone|tyre|tire|belt|bumper)$/, [0.016, 0.016, 0.017], 0, 0.82],
  [/^(brass|insert|inserts|heatset)$/, [0.78, 0.55, 0.22], 1, 0.3],
  [/^(copper)$/, [0.88, 0.44, 0.24], 1, 0.28],
  [/^(aluminium|aluminum|alu|heatsink|extrusion|2020|2040)$/, [0.72, 0.73, 0.745], 1, 0.42],
  [/^(screws?|bolts?|nuts?|washers?|pins?|dowels?|shafts?|rods?|rails?|bearings?|springs?|standoffs?|magnets?|setscrews?|steel|stainless|shcs|bhcs|needles?|axles?|circlips?|leadscrews?|m\d+(x\d+)?)$/, [0.6, 0.605, 0.615], 1, 0.3],
  [/^(btn|buttons?|keys?|keycaps?|knobs?|triggers?|levers?|switch|switches)$/, [0.028, 0.03, 0.034], 0, 0.5],
  [/^(printed|petg|pla)$/, null, 0, 0.5, 0, 1],   // these two last: a printed circuit board is a board and a plastic window is a window
  [/^(plastic|painted)$/, null, 0, 0.5],
];
const wordsOf = s => String(s).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).flatMap(w => [w, w.replace(/\d+$/, "")]).filter(Boolean);
const HOLDS = /^(holder|bracket|mount|cover|case|housing|bezel|frame|plate|clamp|carrier|guide|jig|tray|hole|holes|base|lid|cap)$/, SAID = /^(glass|acrylic|rubber|silicone|brass|copper|aluminium|aluminum|alu|steel|stainless|printed|petg|pla|plastic)$/;   // a pin holder is no pin, but a steel plate is steel
const stuffOf = name => { const all = wordsOf(name), ws = all.some(w => HOLDS.test(w)) ? all.filter(w => SAID.test(w)) : all; return STUFF.findIndex(([re]) => ws.some(w => re.test(w))); };
const bare = c => Math.abs(c.r - 0.58) < 0.004 && Math.abs(c.g - 0.6) < 0.004 && Math.abs(c.b - 0.64) < 0.004;   // step2glb.mjs GREY: the file gives this part no colour
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export function realLook({ T, renderer, scene, camera, model, kind = () => null, face = null, names = null, table = null, small = false, samples = small ? 24 : 64 }) {
  const V = (...a) => new T.Vector3(...a), box = new T.Box3().setFromObject(model), mine = new T.Group(), made = [], keep = x => (made.push(x), x);
  const layer = {}; model.updateMatrixWorld(true); model.traverse(m => { const k = m.isMesh && kind(m); if (k) (layer[k] = layer[k] || []).push(m); });
  const boards = (layer.PCB || []).map(m => ({ m, y0: m.matrixWorld.elements[13], box: new T.Box3().setFromObject(m) })); const cad = !boards.length; if (cad && !names) return null;   // KiCad cuts a board with several outlines into as many pieces
  const pb = cad ? box.clone() : boards.reduce((b, x) => b.union(x.box), new T.Box3()), size = pb.getSize(V()), mid = pb.getCenter(V()), D = cad ? size.length() * 0.92 || 1 : Math.hypot(size.x, size.z), LIFT = 1e-4, topY = pb.max.y + LIFT, botY = pb.min.y - LIFT;
  const u = { pC: { value: [] }, pR: { value: [] }, pU: { value: [] }, pL: { value: [] }, lampP: { value: [new T.Vector4(), new T.Vector4()] }, lampL: { value: new T.Vector2() }, upY: { value: 1 }, fillE: { value: 0.1 } };
  for (let i = 0; i < 4; i++) { u.pC.value.push(new T.Vector4()); u.pR.value.push(new T.Vector4()); u.pU.value.push(new T.Vector4()); u.pL.value.push(V()); }

  // ---- lamps ----
  const lamps = LAMPS.map(([az, el, d, w, h, e, c, spread]) => { const b = spread / 2 * RAD, dir = V(Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), Math.cos(az * RAD) * Math.cos(el * RAD));
    return { dir, d: d * D, w: w * D / 2, h: h * D / 2, e: 0.9 * e, c: V(...c).lerp(V(1, 1, 1), cad ? 0.65 : 0), cot: 1 / Math.tan(b), L: e * d * d * Math.sin(b) ** 2 / (w * h * (1 - b / Math.tan(b))) }; });
  const sun = [0, 1].map(() => { const s = new T.SpotLight(0xffffff, 1, 0, (cad ? 52 : 26) * RAD, 0.35, 0); s.castShadow = true; s.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); s.target.position.copy(mid); mine.add(s, s.target); return s; });
  const reach0 = box.getSize(V()).length() / 2;
  let up = 1, wide = 1, reach = reach0;   // wide: how many times further out the parts on show reach than at rest. The lamps stand that much further off, and are that much bigger
  const flip = p => V(p.x, p.y * up, p.z);
  function placeLamps() {
    lamps.forEach((l, i) => { const a = flip(l.dir), r = V(0, 1, 0).cross(a).normalize(), t = a.clone().cross(r), c = mid.clone().addScaledVector(a, l.d * wide);
      l.at = c; l.r = r; l.t = t; u.pC.value[i].set(c.x, c.y, c.z, l.cot); u.pR.value[i].set(r.x, r.y, r.z, l.w * wide); u.pU.value[i].set(t.x, t.y, t.z, l.h * wide); u.pL.value[i].copy(l.c).multiplyScalar(l.L); });
    u.upY.value = up; reach = reach0 * wide;
  }
  const lum = c => 0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z;
  function aim(i, at, c, share) {   // a lamp with shadows: where it stands and the light it puts on the board's middle
    const s = sun[i], d = at.distanceTo(mid); s.position.copy(at); s.color.setRGB(c.x, c.y, c.z, T.LinearSRGBColorSpace); s.intensity = 1;
    s.shadow.camera.near = Math.max(d - reach * 1.3, d * 0.05); s.shadow.camera.far = d + reach * 1.6; s.shadow.focus = Math.min(1, Math.asin(Math.min(0.9, reach * 1.04 / d)) / s.angle); s.shadow.bias = -2e-4; s.shadow.normalBias = D * wide * 8e-4;
    u.lampP.value[i].set(at.x, at.y, at.z, d * d); u.lampL.value.setComponent(i, share / lum(c));
  }
  const rest = [];   // the other three lamps and the sky, one of them drawn each time by how much light it gives
  { const all = lamps.slice(1).map(l => l.e * lum(l.c)).concat(SKY), sum = all.reduce((a, b) => a + b); all.forEach((e, i) => rest.push({ i: i + 1, p: e / sum, had: 0 })); }
  // Whose turn it is: always the one furthest behind its share, so that every few pictures hold them all in the right measure. Picked at random, a weak lamp came up late and lit the whole view for one frame.
  const turns = [null]; for (let n = 1; n <= samples; n++) { const k = rest.reduce((a, b) => b.p * n - b.had > a.p * n - a.had ? b : a); turns.push({ k, j: ++k.had }); }
  // The plain picture's lamps are as strong as makes it nearest to the finished one, tried on an enclosure and on a phone with its boards inside: a brighter one is seen as a flash each time the view stops or starts.
  function still() { if (cad) u.fillE.value = 0.6; aim(0, lamps[0].at, lamps[0].c.clone().multiplyScalar(lamps[0].e), 0.5); const c = V(); for (const l of lamps.slice(1)) c.addScaledVector(l.c, l.e); c.addScalar(SKY * 0.8);
    aim(1, mid.clone().addScaledVector(flip(V(0.32, 1, -0.16).normalize()), 2.3 * D * wide), c.multiplyScalar(cad ? 0.45 : 0.8), 0.5); for (const s of sun) { s.shadow.radius = 3.5; s.shadow.normalBias = reach * 7.6 / s.shadow.mapSize.x; s.shadow.bias = -15e-4; } }
  function jitter(n) {
    u.fillE.value = 0.1;
    const l = lamps[0], x = halton(n + 7, 5) * 2 - 1, y = halton(n + 11, 7) * 2 - 1;
    aim(0, l.at.clone().addScaledVector(l.r, x * l.w * wide).addScaledVector(l.t, y * l.h * wide), l.c.clone().multiplyScalar(l.e), 0.5);
    const { k, j } = turns[n], a = halton(j, 2), b = halton(j, 3);
    if (k.i < 4) { const o = lamps[k.i]; aim(1, o.at.clone().addScaledVector(o.r, (a * 2 - 1) * o.w * wide).addScaledVector(o.t, (b * 2 - 1) * o.h * wide), o.c.clone().multiplyScalar(o.e / k.p), 0.5); }
    else { const q = Math.sqrt(1 - b * 0.96), f = 2 * PI * a, y2 = Math.sqrt(b * 0.96 + 0.04), dir = flip(V(q * Math.cos(f), y2, q * Math.sin(f)).normalize()); aim(1, mid.clone().addScaledVector(dir, 2.4 * D * wide), V(0.93, 0.97, 1).multiplyScalar(SKY / k.p / Math.max(0.2, y2)), 0.5); }
    for (const s of sun) s.shadow.radius = 1;
  }

  // ---- materials ----
  function patch(m, name, uniforms = {}, { pars = "", colour = "", last = "", vert = "", rough = "", metal = "", normal = "", coat = "", defs = "" } = {}) {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u, uniforms);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRW;\n" + (vert ? "varying vec2 vB;" : "")).replace("#include <project_vertex>", "#include <project_vertex>\nvec4 rwp = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\nrwp = instanceMatrix * rwp;\n#endif\nvRW = (modelMatrix * rwp).xyz;\n" + vert);
      let f = s.fragmentShader; const put = (at, x) => { f = f.replace(`#include <${at}>`, x); };
      put("common", "#include <common>\n" + (defs.includes("SHINY") ? "" : "#define SHINY 1.\n") + (defs.includes("GLOSS") ? "" : "#define GLOSS 1.\n") + defs + STUDIO + pars); put("lights_physical_pars_fragment", "#include <lights_physical_pars_fragment>\n" + DIRECT); put("lights_fragment_maps", SHINE);
      put("map_fragment", "#include <map_fragment>\n" + colour); if (rough) put("roughnessmap_fragment", `float roughnessFactor = ${rough};`); if (metal) put("metalnessmap_fragment", `float metalnessFactor = ${metal};`);
      put("normal_fragment_begin", "#include <normal_fragment_begin>\n" + (normal ? `normal = ${normal};` : ""));
      if (coat) put("clearcoat_normal_fragment_begin", "vec3 clearcoatNormal = bNc;");
      // plated metal is never a clean mirror: some of its light goes every way, so a pin that stands in the light looks lit
      put("lights_physical_fragment", "#include <lights_physical_fragment>\nmaterial.diffuseColor += diffuseColor.rgb * metalnessFactor * .3;" + (coat ? ` material.clearcoat = ${coat};` : ""));
      if (last) put("opaque_fragment", last);
      s.fragmentShader = f;
    };
    m.customProgramCacheKey = () => "real:" + name; m.clipShadows = true;
    m.clone = function () { return patch(T[m.type].prototype.clone.call(this), name, uniforms, { pars, colour, last, vert, rough, metal, normal, coat, defs }); };
    return keep(m);
  }
  const cache = new Map(), cads = new Map();
  function dressCad(m0, name) {   // one material for each of the file's and each stuff
    const i = stuffOf(name), key = m0.uuid + " " + i; if (cads.has(key)) return cads.get(key);
    const c = m0.color || new T.Color(1, 1, 1), own = m0.map || !bare(c), p = { color: c.clone(), metalness: 0, roughness: 0.52, transparent: m0.transparent, opacity: m0.opacity, side: m0.userData.side0 ?? m0.side, map: m0.map || null };
    const hi = Math.max(c.r, c.g, c.b), sat = hi ? (hi - Math.min(c.r, c.g, c.b)) / hi : 0, y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    if (i >= 0) { const [, col, metal, rough, clear] = STUFF[i]; p.metalness = metal; p.roughness = rough; if (!own || col && metal && sat < 0.12) p.color.setRGB(...(col || [0.5, 0.505, 0.515])); if (clear) { p.transparent = true; p.opacity = clear; p.depthWrite = false; } }
    else if (!own) p.color.setRGB(0.5, 0.505, 0.515);   // a printed or moulded part
    else if (!m0.map && y > 0.44 && y < 0.93 && sat < 0.12) { p.metalness = 1; p.roughness = 0.34; }
    else if (!m0.map) { p.color.multiplyScalar(y > 0.5 ? 0.8 : 1); p.roughness = 0.45; }
    const m = i >= 0 && STUFF[i][5] ? patch(new T.MeshStandardMaterial(p), "printed", {}, { pars: LAYERS, vert: "vB = vec2(position.y, (position.x + position.z) * .7071);", normal: "printed(normal)", defs: "varying vec2 vB;\n" }) : patch(new T.MeshStandardMaterial(p), "part"); m.name = m0.name; m.userData.clear = i >= 0 && !!STUFF[i][4]; cads.set(key, m); return m;
  }
  function dress(m0) {   // KiCad and STEP files give a part a colour and nothing else: metal, plastic and print are told apart by it
    if (cache.has(m0)) return cache.get(m0);
    const c = m0.color || new T.Color(1, 1, 1), { r, g, b } = c, hi = Math.max(r, g, b), lo = Math.min(r, g, b), sat = hi ? (hi - lo) / hi : 0, y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const p = { color: c.clone(), metalness: 0, roughness: 0.42, transparent: m0.transparent, opacity: m0.opacity, side: m0.userData.side0 ?? m0.side, map: m0.map || null };
    const metal = (col, rough) => { p.color = col; p.metalness = 1; p.roughness = rough; };
    if (r > g && g > b && sat > 0.4 && g / r > 0.55 && (r > 0.5 ? b / r > 0.18 : r > 0.25 && g / r < 0.78)) metal(new T.Color(0.92, 0.66, 0.27), 0.27);
    else if (y > 0.44 && y < 0.93 && (sat < 0.16 || (b >= g && g >= r && sat < 0.36))) metal(c.clone().lerp(new T.Color(0.83, 0.835, 0.845), 0.6), 0.27);
    else if (y >= 0.93) { p.color.multiplyScalar(0.72); p.roughness = 0.55; }
    else if (y > 0.5) { p.color.multiplyScalar(0.84); p.roughness = 0.4; }
    else if (y < 0.12 && sat < 0.35) { p.color.setRGB(Math.max(0.011, r * 0.55), Math.max(0.011, g * 0.55), Math.max(0.0115, b * 0.55)); p.roughness = 0.46; }
    else p.roughness = 0.4;
    const m = patch(new T.MeshStandardMaterial(p), "part"); m.name = m0.name; cache.set(m0, m); return m;
  }
  const faint = new Map();
  function fade(m, k = null) {   // a part turned see-through, and back with null. A plain clone() of its material loses the lamps, so the copy is made here
    if (!on || !m.isMesh || !m.userData.m0 || m.userData.real || m.userData.m0 === none) return;
    const thin = x => { const key = x.uuid + " " + k; if (!faint.has(key)) { const c = x.clone(); c.transparent = true; c.opacity = x.opacity * k; c.depthWrite = false; faint.set(key, c); } return faint.get(key); };
    const x = m.userData.m0; m.material = k === null ? x : Array.isArray(x) ? x.map(thin) : thin(x); m.castShadow = k === null && ![].concat(x).every(y => y.userData.clear); dirty = true;
  }
  const shapes = new Map();
  function sharp(g) {   // some models smooth the light over a box's sharp corners, so it looks bent: those corners get the light of their own face back
    if (shapes.has(g)) return shapes.get(g);
    const P = g.attributes.position, Q = g.attributes.normal, I = g.index, N = (I || P).count, at = k => I ? I.getX(k) : k, F = new Float32Array(N), bad = new Map(); let out = g;
    if (Q && !g.morphAttributes.position && N < 6e5) {
      for (let k = 0; k + 2 < N; k += 3) {
        const a = at(k), b = at(k + 1), c = at(k + 2), ax = P.getX(a), ay = P.getY(a), az = P.getZ(a), ux = P.getX(b) - ax, uy = P.getY(b) - ay, uz = P.getZ(b) - az, vx = P.getX(c) - ax, vy = P.getY(c) - ay, vz = P.getZ(c) - az;
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z); F[k] = x; F[k + 1] = y; F[k + 2] = z; if (l < 1e-14) continue;
        for (const i of [a, b, c]) if (Q.getX(i) * x + Q.getY(i) * y + Q.getZ(i) * z < 0.9 * l) bad.set(i, []);
      }
      if (bad.size) {
        for (let k = 0; k < N; k++) { const l = bad.get(at(k)); if (l) l.push(k - k % 3); }
        out = keep(I ? g.toNonIndexed() : g.clone()); const O = out.attributes.normal, e = V(), f = V();
        for (let k = 0; k < N; k++) { const l = bad.get(at(k)); if (!l) continue; const t = k - k % 3; f.set(F[t], F[t + 1], F[t + 2]); const fl = f.length(); if (!fl) continue; e.set(0, 0, 0);
          for (const j of l) { const d = F[j] * f.x + F[j + 1] * f.y + F[j + 2] * f.z; if (d > 0.8 * fl * Math.hypot(F[j], F[j + 1], F[j + 2])) { e.x += F[j]; e.y += F[j + 1]; e.z += F[j + 2]; } }
          e.normalize(); O.setXYZ(k, e.x, e.y, e.z); }
      }
    }
    shapes.set(g, out); return out;
  }
  const none = keep(new T.MeshBasicMaterial({ visible: false }));

  // ---- the board: KiCad's own outline with its holes, each face painted from its picture ----
  const bBox = { value: cad ? new T.Vector4() : new T.Vector4(...face.box.slice(0, 2).map(v => v / 1000), (face.box[2] - face.box[0]) / 1000, (face.box[3] - face.box[1]) / 1000) };
  let loaded; const ready = new Promise(r => { loaded = r; });   // true once both pictures are in, false when one can't be had
  const tex = side => { const t = keep(new T.TextureLoader().load(face[side], () => { left--; redraw(); if (!left) loaded(true); }, undefined, () => loaded(false))); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = T.NoColorSpace; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return t; };
  let left = cad ? 0 : 2, redraw = () => { n = 0; dirty = true; }; if (cad) loaded(true);
  const tint = m => { if (!/^#/.test(m)) return MASK[m] || MASK.green; const c = new T.Color(m).toArray(); return [c.map(v => v * 0.4), c, MASK.green[2]]; };
  const col = a => ({ value: V(...a) }), bShow = { value: V(1, 1, 1) }, mirrorT = { value: null }, mirrorM = { value: new T.Matrix4() }, mirror = { value: 0 };
  const paint = (side, s) => { const [lam, cu, gl] = tint(face.mask), [fin, rf] = FINISH[face.finish] || FINISH.hasl, layers = { value: tex(side) }, bPx = { value: new T.Vector2(1 / face.px[0], 1 / face.px[1]) };
    return { layers, bBox, bPx, bShow, mirrorT, mirrorM, mirror, cLam: col(lam), cCu: col(cu), cFin: col(fin), rFin: { value: rf }, cGloss: { value: new T.Vector4(...gl) }, cInk: col(INK[face.ink] || (/^#/.test(face.ink) ? new T.Color(face.ink).toArray() : INK.white)), cBare: col(BARE), bSide: { value: s } }; };
  const top = cad ? {} : paint("top", 1), bot = cad ? {} : paint("bot", -1);
  const VB = "vB = uv;", F = { pars: FACE_PARS, colour: FACE, vert: VB, rough: "bRough", metal: "bMetal", normal: "bNv", coat: "bCoat", defs: "#define REAL_FACE\n#define GLOSS mix(.4, 1., metalnessFactor)\n" };
  const faceMat = un => patch(new T.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.085 }), "face", un, F);
  const edgeMat = patch(new T.MeshStandardMaterial({ roughness: 0.6 }), "edge", top, { pars: "uniform sampler2D layers; uniform vec4 bBox; uniform vec3 cFin; varying vec2 vB;", colour: EDGE, vert: VB, rough: "mix(.68, .3, ePl)", metal: "ePl" });
  const slabOf = pcb => {
    const g0 = pcb.geometry, P = g0.attributes.position, I = g0.index, N = (I || P).count, at = i => V().fromBufferAttribute(P, I ? I.getX(i) : i), W = pcb.matrixWorld, inv = W.clone().invert(), cut = [[], [], []], mY = (pb.min.y + pb.max.y) / 2;
    for (let i = 0; i < N; i += 3) { const a = at(i).applyMatrix4(W), b = at(i + 1).applyMatrix4(W), c = at(i + 2).applyMatrix4(W), nn = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), k = nn.y > 0.7 ? 0 : nn.y < -0.7 ? 1 : 2; cut[k].push([a, b, c, nn]); }
    const n3 = cut.reduce((s, c) => s + c.length, 0), pos = new Float32Array(n3 * 9), nor = new Float32Array(n3 * 9), uv = new Float32Array(n3 * 6), g = keep(new T.BufferGeometry()); let o = 0;
    cut.forEach((list, k) => { g.addGroup(o / 3, list.length * 3, k); for (const [a, b, c, nn] of list) for (const p of [a, b, c]) { uv[o / 3 * 2] = (p.x - bBox.value.x) / bBox.value.z; uv[o / 3 * 2 + 1] = (p.z - bBox.value.y) / bBox.value.w; p.y += p.y > mY ? LIFT : -LIFT; p.applyMatrix4(inv).toArray(pos, o); nn.toArray(nor, o); o += 3; } });
    g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setAttribute("uv", new T.BufferAttribute(uv, 2));   // the picture goes where the board goes
    const m = new T.Mesh(g, [faceMat(top), faceMat(bot), edgeMat]); m.castShadow = m.receiveShadow = true; m.userData.real = true; m.raycast = () => {}; return m;
  };

  // ---- solder: one shape for a pad's film, one for the slope up to a lead, one ring per pin size, each drawn once per joint ----
  const solderOf = (() => {
    const grid = (nu, nv, at, turn) => { const P = [], I = [];   // a sheet of nu by nv points
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) P.push(...at(i, j)); for (let i = 0; i + 1 < nu; i++) for (let j = 0; j + 1 < nv; j++) { const a = i * nv + j, b = a + nv; I.push(...(turn ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1])); }
      const g = keep(new T.BufferGeometry()); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g; };
    const E = [-1, -1, -0.93, -0.72, 0, 0.72, 0.93, 1, 1], C = [-1, -1, -0.86, -0.5, 0, 0.5, 0.86, 1, 1], dome = v => Math.sqrt(Math.max(0, 1 - v ** 6));   // the doubled ends go down into the board
    const film = grid(9, 9, (i, j) => [E[i] / 2, i % 8 && j % 8 ? 0.12 + 0.88 * dome(E[i]) * dome(E[j]) : -0.6, E[j] / 2]);
    const A = [0, 0, 0.3, 0.52, 0.7, 0.84, 0.94, 1, 1], slope = grid(9, 9, (i, j) => [A[i], i % 8 && j % 8 ? 0.03 + 0.97 * A[i] ** 2.3 * (0.35 + 0.65 * Math.sqrt(1 - (0.97 * C[j]) ** 2)) : -0.25, C[j] / 2 * (0.88 + 0.12 * Math.sin(Math.min(1, 1.4 * A[i]) * PI / 2))]);
    const K = [0, 0, 0.22, 0.42, 0.6, 0.75, 0.88, 1, 1], ring = pin => { const g = grid(9, 25, (i, j) => { const a = j / 12 * PI, r = i === 8 ? 0 : 1 - K[i] * (1 - pin); return [r * Math.cos(a), i ? 0.03 + 0.97 * K[i] ** 2.2 : -0.2, r * Math.sin(a)]; }, true);
      const Q = g.attributes.normal; for (let i = 0; i < 9; i++) { const a = i * 25, b = a + 24, n = V(Q.getX(a) + Q.getX(b), Q.getY(a) + Q.getY(b), Q.getZ(a) + Q.getZ(b)).normalize(); Q.setXYZ(a, n.x, n.y, n.z); Q.setXYZ(b, n.x, n.y, n.z); } return g; };
    const mat = patch(new T.MeshStandardMaterial({ color: new T.Color(0.6, 0.615, 0.64), metalness: 1, roughness: 0.24 }), "part"), rings = new Map(), M = new T.Matrix4(), X = V(), Y = V(), Z = V();
    const ringOf = p => { if (!rings.has(p)) rings.set(p, ring(p)); return rings.get(p); };
    return (pcb, smd, tht) => { const sets = new Map();   // one piece of the board and the joints on it
    const put = (key, shape, x, z, turn, up, along, high, across) => {   // the shape's own along, up and across, laid on the board
      if (!sets.has(key)) sets.set(key, { shape, list: [] }); const a = turn * RAD, c = Math.cos(a), n = Math.sin(a), k = up ? 1 : -1;
      X.set(c * along, 0, -n * along); Y.set(0, k * high, 0); Z.set(n * across * k, 0, c * across * k); sets.get(key).list.push(M.clone().makeBasis(X, Y, Z).setPosition(x, up ? topY : botY, z)); };
    for (const [x, y, turn, L, B, gap, tall, up] of smd) {
      const c = Math.cos(turn * RAD), n = -Math.sin(turn * RAD), w = 0.96e-3; put("film", film, x / 1e3, y / 1e3, turn, up, L * w, Math.min(0.055, 0.02 + 0.06 * Math.min(L, B)) / 1e3, B * w);
      if (gap > 0.03) put("slope", slope, (x - c * L * 0.48) / 1e3, (y - n * L * 0.48) / 1e3, turn, up, (gap + 0.03) / 1e3, tall / 1e3, B * w * 0.94);
    }
    for (const [x, y, turn, rx, ry, pin, tall, up] of tht) { const p = Math.min(9, Math.max(2, Math.round(pin * 10))) / 10; put("ring" + p, ringOf(p), x / 1e3, y / 1e3, turn, up, rx / 1e3, tall / 1e3, ry / 1e3); }
    const back = pcb.matrixWorld.clone().invert();
    return [...sets].map(([key, { shape, list }]) => { const m = new T.InstancedMesh(shape, mat, list.length); list.forEach((q, i) => m.setMatrixAt(i, q)); m.matrixAutoUpdate = false; m.matrix.copy(back);
      m.receiveShadow = true; m.castShadow = key !== "film"; m.userData.real = true; m.raycast = () => {}; m.computeBoundingSphere(); keep(m); return m; }); };
  })();
  const pieceOf = ([x, y]) => Math.max(0, boards.findIndex(({ box: b }) => x / 1e3 >= b.min.x && x / 1e3 <= b.max.x && y / 1e3 >= b.min.z && y / 1e3 <= b.max.z));
  boards.forEach((b, i) => { const on = j => pieceOf(j) === i; b.add = [slabOf(b.m), ...solderOf(b.m, (face.smd || []).filter(on), (face.tht || []).filter(on))]; });

  // ---- the desk ----
  const backC = { value: V(...BACK) }, backdrop = new T.Color().setRGB(...(cad ? BACK : [0, 0, 0])), step = D < 0.035 ? 0.005 : D > 0.34 ? 0.02 : 0.01, fMid = { value: new T.Vector4(mid.x, mid.z, step, D * 1.05) };
  let pics = 3;   // the grey table stands there until all three pictures are in, and stays if one can't be had
  const pic = (url, colour) => { const t = keep(new T.TextureLoader().load(url, () => { if (--pics) return; desk.material = wood; redraw(); if (table.changed) table.changed(); })); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (colour) t.colorSpace = T.SRGBColorSpace; return { value: t }; };
  const wood = cad && table && patch(new T.MeshStandardMaterial({ color: new T.Color(...(table.tint || [1, 1, 1])), roughness: 0.6, metalness: 0 }), "wood", { fMid, backC, tMap: pic(table.map, true), tNormal: pic(table.normal), tRough: pic(table.rough), tSize: { value: table.size } },
    { pars: "uniform vec4 fMid; uniform vec3 backC; uniform sampler2D tMap, tNormal, tRough; uniform float tSize; vec3 tN; float tR;", colour: WOOD, rough: "clamp(tR + .1, .3, 1.)", normal: "normalize(normal + (viewMatrix * vec4(tN.x, 0., -tN.y, 0.)).xyz * .6)", last: TABLE.replace(".5, 1.2", ".6, 3."), defs: "#define SHINY .25\n" });
  const desk = new T.Mesh(keep(new T.PlaneGeometry(D * 14, D * 14)), cad ? patch(new T.MeshStandardMaterial({ color: new T.Color(0.08, 0.082, 0.087), roughness: 0.6, metalness: 0 }), "table", { fMid, backC }, { pars: "uniform vec4 fMid; uniform vec3 backC;", last: TABLE, defs: "#define SHINY .1\n" })
    : patch(new T.MeshStandardMaterial({ roughness: 0.5, metalness: 0 }), "desk", { fMid }, { pars: "uniform vec4 fMid;", colour: FLOOR, defs: "#define SHINY .12\n" }));
  const deskY = Math.min(box.min.y, botY), low = new T.Box3(); desk.rotation.x = -PI / 2; desk.position.set(mid.x, deskY - D * 0.002, mid.z); desk.receiveShadow = true; desk.raycast = () => {}; mine.add(desk);

  const far = V(), above = () => camera.position.y >= (cad ? desk.position.y : mid.y) ? 1 : -1;   // a board is lit from the side it is seen from; a CAD part from above until the view goes under the table
  function sink() {   // parts pulled apart or dragged off: the desk stays under everything on show, and the lamps reach all of it
    let y = table && table.floor ? table.floor() : deskY, r = reach0; model.updateMatrixWorld();
    model.traverseVisible(m => { if (!m.isMesh || m.isInstancedMesh || m.material === none) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); low.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      if (!(table && table.floor)) y = Math.min(y, low.min.y); r = Math.max(r, far.set(Math.max(mid.x - low.min.x, low.max.x - mid.x), Math.max(mid.y - low.min.y, low.max.y - mid.y), Math.max(mid.z - low.min.z, low.max.z - mid.z)).length()); });
    desk.position.y = y - D * (table && table.floor ? 0.0004 : 0.002); const w = r > reach0 * 1.15 ? r / reach0 : 1; if (Math.abs(w - wide) < 1e-3) return;
    wide = w; desk.scale.setScalar(w); fMid.value.w = D * 1.05 * w; placeLamps(); dirty = true;
  }

  // ---- drawing ----
  const quad = (frag, uniforms) => { const s = new T.Scene(), m = keep(new T.ShaderMaterial({ uniforms, vertexShader: "varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: frag, depthTest: false, depthWrite: false, toneMapped: false })), q = new T.Mesh(keep(new T.PlaneGeometry(2, 2)), m); q.frustumCulled = false; s.add(q); return s; };
  const cam2 = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), rt = o => keep(new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, ...o }));
  const shot = rt({ samples: 4 }), live = rt({ depthBuffer: false }), sums = [rt({ depthBuffer: false }), rt({ depthBuffer: false })], glass = rt({ samples: 2 });
  const mixU = { a: { value: null }, b: { value: null }, k: { value: 1 } }, mixS = quad("uniform sampler2D a, b; uniform float k; varying vec2 u; void main() { gl_FragColor = mix(texture2D(a, u), min(texture2D(b, u), vec4(24.)), k); }", mixU);
  const filmU = { a: { value: null }, b: { value: null }, k: { value: 0 }, gain: { value: 2 ** -0.15 } }, filmS = quad(FILM, filmU);
  const vcam = new T.PerspectiveCamera(), px = new T.Vector2(), was = new T.Matrix4(), wasP = new T.Matrix4(), plane = new T.Plane(), q4 = new T.Vector4(), cp = new T.Vector4();
  let on = false, n = 0, since = 0, still0 = 0, tick = 0, blend = 0, dirty = true, atRest = false, saved = null, got = 0, enough = true;   // got: how many pictures are added up
  // Nothing of the first STEADY pictures reaches the screen, so the browser doesn't hold them back: on a slow card they would all be ordered at once, and the page would stand still until the last was done.
  // So a new one waits until the card has finished: one ahead at most, and none where a picture takes over 100 ms
  const ctx = renderer.getContext(); let due = [], heavy = false;
  const ordered = () => { const s = ctx.fenceSync?.(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0); if (s) { ctx.flush(); due.push([s, performance.now()]); } };
  const forget = () => { for (const [s] of due) ctx.deleteSync(s); due = []; };
  const busy = t => { while (due.length && ctx.getSyncParameter(due[0][0], ctx.SYNC_STATUS) !== ctx.UNSIGNALED) { const [s, t0] = due.shift(); heavy = t - t0 > 100; ctx.deleteSync(s); } return due.length > (heavy ? 0 : 1); };

  function reflect(y) {   // the parts as the shiny board mirrors them: the same scene without the board, seen from under it
    const e = camera.matrixWorld.elements, p = V().setFromMatrixPosition(camera.matrixWorld), d = V(-e[8], -e[9], -e[10]), h = V(e[4], e[5], e[6]);
    vcam.position.set(p.x, 2 * y - p.y, p.z); vcam.up.set(h.x, -h.y, h.z); vcam.lookAt(vcam.position.x + d.x, vcam.position.y - d.y, vcam.position.z + d.z); vcam.near = camera.near; vcam.far = camera.far; vcam.updateMatrixWorld();
    const M = vcam.projectionMatrix.copy(camera.projectionMatrix);
    mirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(M).multiply(vcam.matrixWorldInverse);
    plane.setFromNormalAndCoplanarPoint(V(0, up, 0), V(0, y + up * 3e-5, 0)).applyMatrix4(vcam.matrixWorldInverse); cp.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const m = M.elements; q4.set((Math.sign(cp.x) + m[8]) / m[0], (Math.sign(cp.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]); cp.multiplyScalar(2 / cp.dot(q4)); m[2] = cp.x; m[6] = cp.y; m[10] = cp.z + 1; m[14] = cp.w; vcam.projectionMatrixInverse.copy(M).invert();
    mirror.value = 0; mirrorT.value = null; renderer.setRenderTarget(glass); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, vcam);
    mirror.value = 1; mirrorT.value = glass.texture;
  }
  function pass(target) {   // the shine mirrors the parts at the board's own height, wherever it was dragged; pieces at two heights mirror none
    if (!cad) { mirrorAt(); renderer.shadowMap.needsUpdate = false; } renderer.setRenderTarget(target); renderer.setClearColor(backdrop, 1); renderer.clear(); renderer.render(scene, camera);
  }
  function mirrorAt() {
    const ys = boards.map(b => b.m.matrixWorld.elements[13] - b.y0), same = ys.every(y => Math.abs(y - ys[0]) < 1e-5); if (same) reflect((up > 0 ? topY : botY) + ys[0]); else mirror.value = 0;
  }
  function draw(moved, parts = false) {   // moved: the view or something in it. parts: something in it, for one who knows, so its shadow goes along even while the view turns
    if (parts) dirty = moved = true;
    if (!on || left > 0) return false;
    camera.updateMatrixWorld();
    renderer.getDrawingBufferSize(px); if (shot.width !== px.x || shot.height !== px.y) { for (const t of [shot, live, ...sums]) t.setSize(px.x, px.y); glass.setSize(px.x >> 1, px.y >> 1); moved = true; }
    const now = above(); if (now !== up) { up = now; placeLamps(); dirty = true; } desk.visible = up > 0;
    const shown = k => (layer[k] || []).some(m => { for (let o = m; o; o = o.parent) if (!o.visible) return false; return true; }) ? 1 : 0; bShow.value.set(shown("copper"), shown("soldermask"), shown("silkscreen"));
    if (moved && camera.matrixWorld.equals(was) && camera.projectionMatrix.equals(wasP)) dirty = true;   // drawn again from the same place: something in it changed
    was.copy(camera.matrixWorld); wasP.copy(camera.projectionMatrix);
    if (moved || dirty) n = 0; if (!n) sink();
    const t = performance.now(); if (n > 1 && busy(t)) return true;
    const dt = Math.min(40, t - tick); tick = t; if (!n) { still0 = t; blend = 0; forget(); }
    if (n > samples && (blend >= 1 || !enough)) return false;
    if (n === 1) { if (t - still0 < WAIT) return true; since = t; }
    else if (n > 1 && n <= samples && t - since > (n > STEADY / 2 ? LONGEST : 2 * LONGEST)) { n = samples + 1; if (!(enough = got >= STEADY / 2)) return false; }   // without a graphics card a pass takes about a second: what is there by then is what it fades to
    const gl = renderer, ac = gl.autoClear, tm = gl.toneMapping; gl.autoClear = false; gl.toneMapping = T.NoToneMapping;
    if (!n) { if (dirty || !atRest) { still(); gl.shadowMap.needsUpdate = true; atRest = true; dirty = false; } pass(shot); blit(shot, live); got = 0; enough = true; n = 1; }
    else if (n <= samples) {
      jitter(n); atRest = false; gl.shadowMap.needsUpdate = true;
      const P = camera.projectionMatrix.elements, p8 = P[8], p9 = P[9]; P[8] += (2 * halton(n, 2) - 1) / px.x; P[9] += (2 * halton(n, 3) - 1) / px.y; pass(shot); P[8] = p8; P[9] = p9;
      mixU.a.value = sums[0].texture; mixU.b.value = shot.texture; mixU.k.value = 1 / n; gl.setRenderTarget(sums[1]); gl.render(mixS, cam2); sums.reverse(); got = n++; ordered();
    }
    filmU.a.value = live.texture; filmU.b.value = sums[0].texture; if (got >= Math.min(STEADY, samples) || n > samples) blend = Math.min(1, blend + dt / FADE);   // by the clock, and never far in one frame
    if (!got || blend) { filmU.k.value = blend * blend * (3 - 2 * blend); gl.setRenderTarget(null); gl.render(filmS, cam2); } else gl.setRenderTarget(null);
    gl.autoClear = ac; gl.toneMapping = tm; return n <= samples || blend < 1;
  }
  const blit = (from, to) => { mixU.a.value = mixU.b.value = from.texture; mixU.k.value = 1; renderer.setRenderTarget(to); renderer.render(mixS, cam2); };

  const wear = (m0, m) => cad ? dressCad(m0, names(m)) : dress(m0);
  function set(want) {
    if (want === on) return; on = want;
    if (on) {
      saved = { env: scene.environment, bg: scene.background, shadow: renderer.shadowMap.enabled, type: renderer.shadowMap.type, auto: renderer.shadowMap.autoUpdate, lights: [] };
      scene.traverse(o => { if (o.isLight && o.visible) { o.visible = false; saved.lights.push(o); } });
      scene.environment = null; scene.background = null; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
      model.traverse(m => { if (!m.isMesh || m.userData.real) return; const m0 = m.userData.m0 || m.material, k = kind(m); m.userData.plain = m0; m.userData.m0 = m.material = k ? none : Array.isArray(m0) ? m0.map(x => wear(x, m)) : wear(m0, m); m.receiveShadow = !k; m.castShadow = !k && ![].concat(m.material).every(x => x.userData.clear); if (!k) { m.userData.shape = m.geometry; m.geometry = sharp(m.geometry); } });
      up = above(); placeLamps(); for (const b of boards) b.m.add(...b.add); scene.add(mine); redraw(); atRest = false;
    } else {
      model.traverse(m => { if (!m.isMesh || !m.userData.plain) return; m.userData.m0 = m.material = m.userData.plain; delete m.userData.plain; m.castShadow = m.receiveShadow = false; if (m.userData.shape) { m.geometry = m.userData.shape; delete m.userData.shape; } });
      for (const b of boards) b.m.remove(...b.add); scene.remove(mine); scene.environment = saved.env; scene.background = saved.bg; for (const l of saved.lights) l.visible = true;
      renderer.shadowMap.enabled = saved.shadow; renderer.shadowMap.type = saved.type; renderer.shadowMap.autoUpdate = saved.auto; renderer.setRenderTarget(null); renderer.setClearColor(0, 0);
    }
  }
  const restored = e => { due = []; atRest = false; redraw(); if (saved && saved.env === e.was) saved.env = e.env; };   // the graphics came back empty (stand() in lib3d.js): the old fences went with them
  scene.addEventListener("restored", restored);
  const dispose = () => { scene.removeEventListener("restored", restored); set(false); for (const x of made) x.dispose(); for (const s of sun) s.dispose(); };
  return { set, draw, fade, dispose, get on() { return on; }, get n() { return n; }, get steady() { return blend >= 1; }, ready, samples, mid };
}

/** The same look for any scene of your own, with no board in it: cadLook({ T, renderer, scene, camera, model }) → { render(parts), rest(), fade(part, k), destroy(), look }.
 *  model: what stands on the table, in metres or any other unit, with every part where it is at rest. names(mesh): the words its material is chosen by (STUFF); without it the names
 *  of the mesh and of what it is in. Call render() when the view has moved, render(true) when a part has. Both, and rest(), are true while the picture can still get sharper: call rest() on the next frame then.
 *  render() begins the picture anew, so one who calls it every frame never gets the sharp one.
 *  table: { map, normal, rough, size, tint, floor }: pictures of a wooden top and how wide they are in the scene's unit. floor(): how high the top is now, for one whose parts come and go.
 *  changed(): the wood is in, so ask for a new picture with rest(); until then the table is the grey one.
 *  A part is hidden with its own .visible, and turned see-through with fade(part, 0.2), back with fade(part): then render(true).
 *  It hides the scene's own lights and changes the parts' materials; destroy() puts both back. The renderer's canvas needs no lights or tone mapping of its own. */
export function cadLook({ T, renderer, scene, camera, model, names, table = null, small = false, samples }) {
  const said = m => { const out = []; for (let o = m; o; o = o === model ? null : o.parent) out.push(o.userData.m3dName || o.name); return out.join(" "); };
  const look = realLook({ T, renderer, scene, camera, model, names: names || said, table, small, ...(samples ? { samples } : {}) }); look.set(true);
  return { look, render: (parts = false) => look.draw(true, parts), rest: () => look.draw(false), fade: (part, k = null) => part.traverse(m => look.fade(m, k)), destroy: () => look.dispose() };
}
