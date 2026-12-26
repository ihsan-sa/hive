// Two versions of a 3D model in one scene. Overlay: what is the same is grey, what only the older one has is red and see-through, what only the
// newer one has is blue. Under a line you drag, or side by side, each has its own colours and both turn together. twoup.js has the frame and the
// list; what changed comes from diff_model.js, lengths in mm there and in metres here.
import { h } from "../core/dom.js";
import { loadLib, stand, away, edgeLines, HOME } from "./lib3d.js";
import { splitBar } from "./splitbar.js";

const OLD = 1, NEW = 2, BOTH = 3;   // the layer a part is drawn on: the older one's own, the newer one's own, or as it was
const FULL = `varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
/** Each pixel has the older version's colour and depth and the newer one's. The one that stands in front by more than two meshes of the same
 *  surface can differ is what only it has. A step to the next pixel is looked at too: on a slope the depth runs fast. */
const LAY = `varying vec2 at; uniform sampler2D ca, cb, da, db; uniform vec2 px; uniform float near, far, tol; uniform vec3 del, add;
float z(sampler2D d, vec2 p) { float v = texture2D(d, p).r; return v >= 1. ? 1e9 : near * far / (far - v * (far - near)); }
float front(sampler2D d) { float m = 1e9; for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) m = min(m, z(d, at + px * vec2(x, y))); return m; }
vec3 dye(vec3 ink, vec4 c) { float l = c.a > 0. ? dot(c.rgb / c.a, vec3(.2126, .7152, .0722)) : 0.; return ink * (.35 + 1.3 * l) * c.a; }
void main() {
  vec4 a = texture2D(ca, at), b = texture2D(cb, at), c = b; float x = z(da, at), y = z(db, at), t = tol + 2. * min(x, y) * min(x, y) / (near * 16777216.);
  if (x < front(db) - t) { vec4 r = vec4(dye(del, a), a.a) * .62; c = r + b * (1. - r.a); }
  else if (y < front(da) - t) c = vec4(mix(b.rgb, dye(add, b), .85), b.a);
  else if (b.a < a.a) c = a;
  gl_FragColor = c.a > 0. ? vec4(c.rgb / c.a, c.a) : vec4(0.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
}`;
const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7], ENDS = CORNERS.flatMap(i => [1, 2, 4].filter(b => !(i & b)).map(b => [i, i | b]));   // a box's corners by their bits, and the twelve edges between them

/** el: where to draw; buf: the newer version's GLB (a promise). onpick(row) when a change is pressed on the model, null when anything else is. */
export function mount(el, buf, { onpick } = {}) {
  const canvas = h("canvas", { class: "m3d-cv", tabindex: "0", "aria-label": "3D model, two revisions" }), ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), rule = h("div", { class: "ev-rule", "aria-hidden": "true" });
  svg.setAttribute("class", "cm3-marks"); svg.setAttribute("aria-hidden", "true"); let split = .5, need = true; const render = () => { need = true; };
  const bar = splitBar({ at: e => { const r = el.getBoundingClientRect(); return (e.clientX - r.left) / (r.width || 1); }, moved: k => { split = k; render(); }, ink: "var(--ink)", paper: "var(--surface)" });
  rule.style.cssText = "position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--ink-3);display:none;pointer-events:none"; el.append(canvas, svg, rule, bar.node);
  let dead = false, X = null; const api = { compare: async () => {}, view: () => null, setView() {}, show() {}, clear() {}, fit() {}, key: () => false };
  api.ready = Promise.all([loadLib(), buf]).then(async ([L, b]) => { if (!dead) { X = build(L); await X.start(b); } });
  api.destroy = () => { dead = true; if (X) X.stop(); };
  return api;

  function build(L) {
    const { T, GLTFLoader, OrbitControls } = L, { renderer, scene, dispose } = stand(L, canvas), camera = new T.PerspectiveCamera(35, 1, .001, 1000), controls = new OrbitControls(camera, canvas), ray = new T.Raycaster();
    controls.enableDamping = true; controls.dampingFactor = .15; controls.screenSpacePanning = true; renderer.autoClear = false;
    scene.addEventListener("restored", render);
    const v = new T.Vector3(), home = new T.Vector3(...HOME).normalize(), all = new T.Sphere(), lines = new T.LineBasicMaterial({ color: 0x15181d, transparent: true, opacity: .55 });
    let W = 1, H = 1, N = null, O = null, D = null, way = "over", mark = null, ghosts = new Set(), flight = 0, raf = 0;
    const parse = b => new Promise((ok, no) => new GLTFLoader().parse(b.slice(0), "", g => { const at = new Map(); g.scene.traverse(o => { const a = g.parser.associations.get(o); if (a && a.nodes !== undefined && !at.has(a.nodes)) at.set(a.nodes, o); }); ok({ root: g.scene, at }); }, no));

    // ---- what it is drawn with: clay in the overlay, the part's own colours otherwise, a faint shell when it stands in the way
    const kinds = new Map(), clay = (m, kind) => {
      const k = [kind, m.side, m.transparent && m.opacity < 1 ? m.opacity : 1].join(" "); let c = kinds.get(k); if (c) return c;
      c = new T.MeshStandardMaterial({ color: kind === "dye" ? 0xd9a13a : 0xb4b9c1, roughness: .8, metalness: 0, side: m.side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      if (kind === "ghost") { c.transparent = true; c.opacity = .1; c.depthWrite = false; } else if (m.transparent && m.opacity < 1) { c.transparent = true; c.opacity = m.opacity; c.depthWrite = m.depthWrite; }
      kinds.set(k, c); return c;
    };
    const meshes = (o, f) => o && o.traverse(m => { if (m.isMesh) f(m); }), of = (o, f) => Array.isArray(o) ? o.map(f) : f(o);
    const put = (m, layer, kind) => { m.layers.mask = layer === BOTH ? 1 << OLD | 1 << NEW : layer ? 1 << layer : 0; m.userData.on = layer; m.userData.m0 ||= m.material; m.material = kind ? of(m.userData.m0, x => clay(x, kind)) : m.userData.m0; for (const c of m.children) if (c.userData.edge) { c.layers.mask = m.layers.mask; c.visible = kind !== "ghost"; } };
    /** Which version each part belongs to, and what it is drawn with in this way of looking. */
    function dress() {
      const over = way === "over", see = m => ghosts.has(m) ? "ghost" : over ? "clay" : "";
      if (O) meshes(O.root, m => put(m, OLD, see(m))); meshes(N.root, m => put(m, O ? NEW : BOTH, see(m)));
      if (O && D) for (const [x, y, other] of D.kept) { const p = O.at.get(x), q = N.at.get(y); if (!p || !q || other && !over) continue; meshes(p, m => put(m, 0, "")); meshes(q, m => put(m, BOTH, ghosts.has(m) ? "ghost" : over ? other ? "dye" : "clay" : "")); }
      render();
    }

    // ---- the overlay's two pictures, and the page they are laid on each other on
    const sheet = new T.Scene(), flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), pic = () => new T.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: T.SRGBColorSpace, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType) });
    let two = null; const lay = new T.ShaderMaterial({ vertexShader: FULL, fragmentShader: LAY, depthTest: false, depthWrite: false, blending: T.NoBlending, uniforms: Object.fromEntries(["ca", "cb", "da", "db", "near", "far", "tol"].map(k => [k, { value: null }]).concat([["px", { value: new T.Vector2() }], ["del", { value: new T.Color() }], ["add", { value: new T.Color() }]])) });
    sheet.add(new T.Mesh(new T.PlaneGeometry(2, 2), lay));
    const probe = h("i", { hidden: true }), one = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); el.append(probe);
    const css = c => { probe.style.color = c; one.clearRect(0, 0, 1, 1); one.fillStyle = getComputedStyle(probe).color; one.fillRect(0, 0, 1, 1); const [r, g, b] = one.getImageData(0, 0, 1, 1).data; return [r / 255, g / 255, b / 255]; };

    function overlay() {
      const w = Math.floor(W * renderer.getPixelRatio()), k = Math.floor(H * renderer.getPixelRatio()), u = lay.uniforms; two ||= [pic(), pic()];
      two.forEach((t, i) => { if (t.width !== w || t.height !== k) t.setSize(w, k); camera.layers.set(i ? NEW : OLD); renderer.setRenderTarget(t); renderer.clear(); renderer.render(scene, camera); });
      renderer.setRenderTarget(null); renderer.clear(); u.ca.value = two[0].texture; u.cb.value = two[1].texture; u.da.value = two[0].depthTexture; u.db.value = two[1].depthTexture; u.px.value.set(1 / w, 1 / k); u.near.value = camera.near; u.far.value = camera.far;
      u.tol.value = Math.max(D ? D.tol : 0, (D ? D.size : 0) * 1.5e-4) / 1000; u.del.value.setRGB(...css("var(--del)"), T.SRGBColorSpace); u.add.value.setRGB(...css("var(--add)"), T.SRGBColorSpace); renderer.render(sheet, flat);
    }
    function part(layer, x, w, sx, sw) { if (sw <= 0) return; renderer.setViewport(x, 0, w, H); renderer.setScissor(sx, 0, sw, H); camera.layers.set(layer); renderer.render(scene, camera); }
    function draw() {
      const side = !!O && way === "side", slide = !!O && way === "slide", d = camera.position.distanceTo(all.center); camera.aspect = (side ? W / 2 : W) / H; camera.near = Math.max(d - all.radius * 1.02, all.radius / 400); camera.far = Math.max(d + all.radius * 1.02, camera.near * 2); camera.updateProjectionMatrix();
      renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
      if (O && way === "over") overlay();
      else { renderer.clear(); renderer.setScissorTest(true); if (side) { part(OLD, 0, W / 2, 0, W / 2); part(NEW, W / 2, W / 2, W / 2, W / 2); } else if (slide) { const x = Math.round(W * split); part(OLD, 0, W, 0, x); part(NEW, 0, W, x, W - x); } else part(NEW, 0, W, 0, W); renderer.setScissorTest(false); }
      camera.layers.enableAll(); rule.style.display = side ? "block" : "none"; bar.place(slide ? W * split : null, split); frame(side);
    }
    /** The change looked at, as a box drawn over everything. */
    function frame(side) {
      if (!mark) return svg.replaceChildren(); const w = side ? W / 2 : W, at = CORNERS.map(i => { v.set(mark[i & 1 ? 3 : 0], mark[i & 2 ? 4 : 1], mark[i & 4 ? 5 : 2]).project(camera); return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * H, v.z]; });
      const d = (side ? [0, w] : [0]).map(x => ENDS.filter(([i, j]) => at[i][2] < 1 && at[j][2] < 1).map(([i, j]) => `M${(at[i][0] + x).toFixed(1)} ${at[i][1].toFixed(1)}L${(at[j][0] + x).toFixed(1)} ${at[j][1].toFixed(1)}`).join("")).join("");
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.replaceChildren(...["halo", "line"].map(c => { const p = document.createElementNS(ns, "path"); p.setAttribute("class", c); p.setAttribute("d", d); return p; }));
    }

    // ---- where it is seen from
    const still = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
    /** Goes to look at `to` along `dir` from `far` away, in a third of a second, or at once. */
    function fly(to, dir, dist, now = still()) {
      const t0 = performance.now(), p0 = controls.target.clone(), d0 = camera.position.clone().sub(p0), r0 = d0.length() || dist; if (d0.lengthSq()) d0.normalize(); else d0.copy(dir); const turn = new T.Quaternion().setFromUnitVectors(d0, dir), q = new T.Quaternion(); cancelAnimationFrame(flight); flight = 0;
      const step = k => { const e = k * k * (3 - 2 * k), d = d0.clone().applyQuaternion(q.identity().slerp(turn, e)); controls.target.lerpVectors(p0, to, e); camera.position.copy(controls.target).addScaledVector(d, r0 * (dist / r0) ** e); controls.update(); render(); }, go = () => { const k = Math.min(1, (performance.now() - t0) / 350); flight = k < 1 ? requestAnimationFrame(go) : 0; step(k); };
      if (now) step(1); else go();
    }
    const wide = m => (O && m === "side" ? W / 2 : W) / H, reach = (r, m = way) => away({ fov: camera.fov, aspect: wide(m) }, r), fit = now => fly(all.center.clone(), home.clone(), reach(all.radius), now);
    controls.addEventListener("start", () => { cancelAnimationFrame(flight); flight = 0; }); controls.addEventListener("change", render);

    // ---- one change: gone to, framed, and what stands before it made faint
    const metres = b => b.map(x => x / 1000), mine = ids => { const s = new Set(); (ids || []).forEach((id, i) => meshes(id == null ? null : (i ? N : O)?.at.get(id), m => s.add(m))); return s; };
    function show({ box, ids, dir, two: either, place, stay } = {}) {
      if (!box) return clear(); mark = metres(box); if (stay) { if (ghosts.size) { ghosts = new Set(); dress(); } return render(); }
      const lo = new T.Vector3(...mark), hi = new T.Vector3(...mark.slice(3)), mid = lo.clone().add(hi).multiplyScalar(.5), half = hi.distanceTo(lo) / 2, now = camera.position.clone().sub(controls.target).normalize(), to = place && dir ? new T.Vector3(...dir) : now.clone();
      if (place && dir) { if (either && to.dot(now) < 0) to.negate(); const lean = Math.abs(to.dot(home)) > .85 ? now.dot(to) > -.5 ? now : v.set(0, 1, 0).clone() : home; to.addScaledVector(lean, .45).normalize(); }
      const dist = reach(Math.max(half * 1.2, all.radius * .12)), eye = mid.clone().addScaledVector(to, dist), own = mine(ids), before = new Set(), seen = hits => { for (const x of hits) { const m = x.object; if (own.has(m)) break; if (!before.has(m)) before.add(m); } };
      ray.layers.enableAll(); for (const i of [...CORNERS, 8]) { const p = i > 7 ? mid : v.set(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).lerp(mid, .15).clone(), d = p.clone().sub(eye), l = d.length(); ray.set(eye, d.divideScalar(l)); ray.near = 0; ray.far = l * (1 - 1e-4); seen(ray.intersectObjects([N.root, O && O.root].filter(Boolean), true).filter(x => x.object.userData.on)); }
      ray.far = Infinity; ghosts = before; dress(); fly(mid, to, dist);
    }
    function clear() { mark = null; if (ghosts.size) { ghosts = new Set(); dress(); } render(); }

    // ---- a press on a change picks its row
    let down = null; canvas.addEventListener("pointerdown", e => { down = e.button ? null : [e.clientX, e.clientY]; });
    canvas.addEventListener("pointerup", e => {
      const still = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5; down = null; if (!still || !O || !D || !onpick) return;
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, side = way === "side", w = side ? W / 2 : W, only = side ? x < w ? OLD : NEW : way === "slide" ? x < W * split ? OLD : NEW : 0;
      ray.layers.enableAll(); ray.setFromCamera(new T.Vector2((side ? x % w : x) / w * 2 - 1, 1 - y / H * 2), camera);
      const hit = ray.intersectObjects([N.root, O.root], true).find(x => { const on = x.object.userData.on; return on && !ghosts.has(x.object) && (!only || on === BOTH || on === only); }); if (!hit) return onpick(null);
      const p = hit.point.clone().multiplyScalar(1000).toArray(), slack = Math.max(D.tol, D.size * .002), side1 = hit.object.userData.on === OLD ? O : N, i = side1 === O ? 0 : 1, inside = r => r.place && r.where && r.where.every((v, k) => k < 3 ? p[k] >= v - slack : p[k - 3] <= v + slack);
      const up = o => { const s = new Set(); for (; o; o = o.parent) s.add(o); return s; }, line = up(hit.object), its = D.changes.filter(r => r.ids && r.ids[i] != null && line.has(side1.at.get(r.ids[i])));
      onpick(its.find(inside) || its.find(r => !r.place) || null);
    });

    function key(e) {
      const go = (x, y) => { const s = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target)); s.theta += x; s.phi += y; s.makeSafe(); camera.position.setFromSpherical(s).add(controls.target); controls.update(); render(); }, near = k => { camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); controls.update(); render(); };
      const f = { ArrowLeft: () => go(-.15, 0), ArrowRight: () => go(.15, 0), ArrowUp: () => go(0, -.15), ArrowDown: () => go(0, .15), "+": () => near(.8), "=": () => near(.8), "-": () => near(1.25) }[e.key]; if (!f) return false; cancelAnimationFrame(flight); flight = 0; f(); e.preventDefault(); e.stopPropagation(); return true;
    }
    const size = () => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return; W = r.width; H = r.height; renderer.setSize(W, H, false); render(); }, ro = new ResizeObserver(size), theme = new MutationObserver(render), dark = matchMedia("(prefers-color-scheme:dark)");
    ro.observe(el); theme.observe(document.documentElement, { attributes: true }); dark.addEventListener("change", render);
    const loop = () => { raf = requestAnimationFrame(loop); if (controls.update()) need = true; if (need && N) { need = false; draw(); } };
    const around = () => { const b = new T.Box3().setFromObject(N.root); if (O) b.union(new T.Box3().setFromObject(O.root)); b.getBoundingSphere(all); all.radius = Math.max(all.radius, 1e-6); };
    const lined = m => edgeLines(T, m.root, lines, { drawn: render, done: () => dead || dress(), over: () => dead });

    Object.assign(api, {
      view: () => ({ eye: camera.position.toArray(), to: controls.target.toArray() }), setView: s => { if (!s || !s.eye) return; camera.position.fromArray(s.eye); controls.target.fromArray(s.to); controls.update(); render(); },
      show, clear, fit: () => fit(), key, state: () => ({ way, on: mark, ghosts: ghosts.size, lines: lines.visible, eye: camera.position.toArray(), to: controls.target.toArray(), size: all.radius, layers: [OLD, NEW, BOTH].map(k => { let n = 0; for (const s of [N, O]) meshes(s && s.root, m => { n += m.userData.on === k; }); return n; }) }),
      /** other: the older version's GLB (a promise); d: diffModels()'s answer. */
      async compare(other, m = "over", d = null) {
        const k = reach(1, m) / reach(1); way = m; if (k !== 1) { camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); controls.update(); }   // half the width: as much of it stays in sight
        if (!O && other) { const b = await other; if (dead) return; const o = await parse(b); if (dead) return; O = o; D = d; O.root.position.fromArray(metres(d ? d.shift : [0, 0, 0])); scene.add(O.root); O.root.updateMatrixWorld(true); const first = !all.moved; around(); dress(); if (first) fit(true); lined(O); }
        dress();
      },
    });
    return {
      async start(b) { N = await parse(b); if (dead) return; scene.add(N.root); N.root.updateMatrixWorld(true); around(); size(); fit(true); dress(); lined(N); loop(); },
      stop() { cancelAnimationFrame(raf); cancelAnimationFrame(flight); ro.disconnect(); theme.disconnect(); dark.removeEventListener("change", render); controls.dispose(); two?.forEach(t => { t.depthTexture.dispose(); t.dispose(); }); for (const s of [N, O]) meshes(s && s.root, m => { m.geometry.dispose(); of(m.userData.m0 || m.material, x => { for (const k in x) if (x[k] && x[k].isTexture) x[k].dispose(); x.dispose(); }); }); for (const c of kinds.values()) c.dispose(); lay.dispose(); lines.dispose(); dispose(); },
    };
  }
}
