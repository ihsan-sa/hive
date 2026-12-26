// What the 3D viewer (model3d.js) and the 3D compare (compare_model.js) both draw with: three.js, loaded the first time a model opens, the
// light a model stands in, the corner it is first seen from, and the dark lines along a part's edges.
const V = "../../vendor/three/";
let LIB = null;
// A file's own pictures come as blob: addresses. The page's policy lets an <img> open those and fetch() not, and the loader would use fetch(): the parts stayed white.
const withPictures = (T, Loader) => class extends Loader { constructor(manager) { super(manager); this.register(p => { p.textureLoader = new T.TextureLoader(p.options.manager); return { name: "pictures" }; }); } };
export const loadLib = () => LIB || (LIB = Promise.all(["three.module.min.js", "GLTFLoader.js", "OrbitControls.js", "TransformControls.js", "RoomEnvironment.js"].map(f => import(V + f)))
  .then(([T, G, O, X, R]) => ({ T, GLTFLoader: withPictures(T, G.GLTFLoader), OrbitControls: O.OrbitControls, TransformControls: X.TransformControls, RoomEnvironment: R.RoomEnvironment }))
  .catch(e => { LIB = null; throw e; }));
export const HOME = [-0.55, 0.75, 0.95];

/** A renderer on this canvas and a scene with the same light in both views. The light goes round with the camera, so the side looked at is
 *  never the dark one. Returns { renderer, scene, dispose }.
 *  The browser can take the graphics away and give them back empty (its graphics process ended, a phone went to sleep). three.js sends its shapes and pictures again by itself, but
 *  not what it had drawn for itself: the light of the room is made anew here, and the scene then tells "restored" { was, env }, so whoever draws only on a change draws again. */
export function stand({ T, RoomEnvironment }, canvas, ratio = 2) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
  // Graphics taken away while a view is being made: the browser then answers null for a shader's log, three.js trims it and throws, and the view never opened. An empty log lets it go on until they are back.
  const gl = renderer.getContext(); for (const k of ["getProgramInfoLog", "getShaderInfoLog"]) { const ask = gl[k]; gl[k] = x => ask.call(gl, x) || ""; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, ratio));
  renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
  const scene = new T.Scene(), pmrem = new T.PMREMGenerator(renderer);
  const room = () => pmrem.fromScene(new RoomEnvironment(), 0.04).texture; let env = scene.environment = room();
  const restored = () => { const was = env; env = room(); if (scene.environment === was) scene.environment = env; scene.dispatchEvent({ type: "restored", was, env }); };
  canvas.addEventListener("webglcontextrestored", restored);   // after three.js's own, which was there first
  const sky = new T.HemisphereLight(0xffffff, 0x8a8f99, 0.6), sun = new T.DirectionalLight(0xffffff, 1.2); sun.position.set(1, 2, 1.5);
  for (const l of [sky, sun]) { l.layers.enableAll(); scene.add(l); }
  const seat = new T.Object3D(), from = sun.position.clone(), back = new T.Vector3(), az = v => Math.atan2(v.x, v.z), az0 = az({ x: HOME[0], z: HOME[2] }); seat.position.set(...HOME); seat.lookAt(0, 0, 0); seat.rotateY(Math.PI);
  from.applyQuaternion(seat.quaternion.clone().invert());   // where the sun stands as the camera sees it, in the first view
  scene.onBeforeRender = (r, sc, camera) => { sun.position.copy(from).applyQuaternion(camera.quaternion); sun.updateMatrixWorld(); back.set(0, 0, 1).applyQuaternion(camera.quaternion); if (Math.hypot(back.x, back.z) > .02) scene.environmentRotation.y = az(back) - az0; };
  return { renderer, scene, dispose() { canvas.removeEventListener("webglcontextrestored", restored); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss && renderer.forceContextLoss(); } };
}
/** How far to stand from a ball of radius r to see all of it. */
export const away = (camera, r) => r / Math.sin((camera.fov * Math.PI / 180) / 2) * (camera.aspect < 1 ? 1 / camera.aspect : 1) * 1.05;

/** Dark lines where two faces meet at an angle, as CAD programs draw them: made a mesh at a time so the page stays quick, and not at all for a
 *  model too large for it. material: the lines' own, one for all of them. drawn() after each step, done() after the last, over() to stop early. */
export function edgeLines(T, model, material, { drawn, done = () => {}, over = () => false }) {
  const ms = []; let tris = 0; model.traverse(m => { if (m.isMesh && m.geometry.attributes.position) { ms.push(m); tris += (m.geometry.index || m.geometry.attributes.position).count / 3; } });
  if (tris > 150000) return false;
  const made = new Map(), p = new T.Vector3();   // a part used many times shares its lines, as it shares its mesh
  const of = g => {
    if (made.has(g)) return made.get(g);
    // EdgesGeometry takes corners closer than 0.0001 for one: a part in metres is made larger for it, and its lines small again
    const a = g.attributes.position; if (!g.boundingBox) g.computeBoundingBox(); const k = 100 / (g.boundingBox.getSize(p).length() || 1), big = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) p.fromBufferAttribute(a, i).multiplyScalar(k).toArray(big, i * 3);
    const b = new T.BufferGeometry(); b.setAttribute("position", new T.BufferAttribute(big, 3)); if (g.index) b.setIndex(g.index);
    const e = new T.EdgesGeometry(b, 30); e.scale(1 / k, 1 / k, 1 / k); b.dispose(); made.set(g, e); return e;
  };
  for (const m of ms) for (const x of [].concat(m.userData.m0 || m.material)) { x.polygonOffset = true; x.polygonOffsetFactor = 1; x.polygonOffsetUnits = 1; }   // the faces a hair behind their lines
  const step = () => {
    const t = performance.now();
    while (ms.length && performance.now() - t < 12) { const m = ms.shift(), l = new T.LineSegments(of(m.geometry), material); l.userData.edge = true; l.layers.mask = m.layers.mask; l.raycast = () => {}; m.add(l); }
    drawn(); if (ms.length && !over()) setTimeout(step, 16); else done();
  };
  setTimeout(step, 60); return true;
}
