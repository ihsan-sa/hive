// 3D files in the side panel (STEP, IGES, STL, VRML, GLB, glTF) and the KiCad viewer's 3D tab, drawn with three.js
// (web/vendor/three, r170, MIT). The server meshes a file once (cad.py model3d: step2glb.mjs, OpenCASCADE via occt-import-js;
// a board through kicad-cli pcb export glb) and caches a GLB by the file's hash, with the assembly's parts as named nodes.
// What an engineer can do here:
//   - turn (drag), zoom (wheel, pinch), pan (right-drag, two fingers); Fit, Top, Front, Side, Below;
//   - the parts tree: search it, click a part to select it (or click the part on the model), hide, isolate, show all;
//   - explode the assembly with a slider, and drag a selected part to move it (Move); Reset puts every part back;
//   - cut the model with a section plane (X, Y or Z) to see inside;
//   - comment on a part: a numbered pin on the model, kept on the server (/api/cad/notes, ~/kb/cad-notes) for everyone.
// No network beyond this app; three.js loads the first time a 3D file opens.
import { h, tr } from "../core/dom.js";
import { noteBox, touch } from "./notebox.js";
import { noteList, stateOf, paintTool } from "./notelist.js";

const API = "/api/cad/";
const V = "../../vendor/three/";
let LIB = null;
const loadLib = () => LIB || (LIB = Promise.all(["three.module.min.js", "GLTFLoader.js", "OrbitControls.js", "TransformControls.js", "RoomEnvironment.js"].map(f => import(V + f)))
  .then(([T, G, O, X, R]) => ({ T, GLTFLoader: G.GLTFLoader, OrbitControls: O.OrbitControls, TransformControls: X.TransformControls, RoomEnvironment: R.RoomEnvironment }))
  .catch(e => { LIB = null; throw e; }));
const said = async r => { if (r.ok) return r.json(); let m = ""; try { m = (await r.json()).error || ""; } catch {} throw new Error(m || "the server said " + r.status); };
const kfmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + " M" : n >= 1e3 ? Math.round(n / 1e3) + " k" : String(n);
const mm = v => v >= 100 ? Math.round(v) + "" : v >= 10 ? v.toFixed(1) : v.toFixed(2);

/** Asks the server to mesh a file: ?path= a project file, ?file= a post's file. Resolves to { key, f, triangles, missing, ... }. */
export function mesh(q, signal) {
  return fetch(API + "model3d?" + new URLSearchParams(q), { cache: "no-store", signal }).then(said);
}

/** Comments pinned to a design's parts. doc: "path:<project path>" or "file:<post id>/<name>". */
export function notesApi(doc) {
  const call = body => fetch(API + "notes", { method: "POST", headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: JSON.stringify({ doc, ...body }) }).then(said).then(r => r.notes || []);
  return { list: () => call({ do: "list" }), add: n => call({ do: "add", ...n }), act: (id, what, text, reply) => call({ do: what, id, text, reply }), sent: (ids, to) => call({ do: "sent", ids, to }) };
}

/** The conversation a design was opened from: the item's own, else the chat the page shows. */
export const threadOf = it => (it && it.thread) || ((m => m && decodeURIComponent(m[1]))(/^#comms\/([^/?]+)/.exec(location.hash)) || null);

/** Send, under a design's comments list: the open comments not sent yet go to this conversation's agent as one post, under the hood,
 *  as the file preview's notes do (markup.js). Pinning alone only keeps a comment on the design; the person, 121719546fd2:
 *  "how am i supposed to send the comment". The server marks what went (do: "sent"); an edit or a reopen makes it due again.
 *  → { node, paint(notes), send() }; onSent(notes) gets the list back. send() is the button's own act, for Ctrl+Enter in a comment box. */
export function sendRow({ api, name, path, thread, onSent }) {
  const node = h("div", { class: "m3d-send" });
  // held: posted to the chat here but the server didn't mark them sent; they stay off due() so Send can't post them twice (design pass 1218 #4)
  let notes = [], busy = false, said = "", bad = false; const held = new Set();
  const due = () => notes.filter(n => n.status !== "done" && !n.sent && !held.has(n.id));
  const place = n => n.view === "sch" ? "schematic" + (n.sheet ? " sheet " + n.sheet : "") + (n.at ? ` at (${n.at.map(v => +v.toFixed(2)).join(", ")}) mm` : "")
    : n.view === "board" ? "board" + (n.at ? ` at (${n.at.map(v => +v.toFixed(2)).join(", ")}) mm` : "") : "3D model";
  async function send() {
    const ns = due(), th = thread(); if (!ns.length || !th || busy) return;
    busy = true; said = ""; bad = false; paint();
    try {
      const [{ agentOf }, { post }] = await Promise.all([import("./markup.js"), import("../core/store.js")]);
      const who = agentOf(th);
      const again = n => { const rs = n.replies || [], i = rs.findLastIndex(r => r.by); return rs.slice(i + 1).map(r => `\n   ${i < 0 ? "And" : "Reply"}: ${r.text}`).join(""); };   // what the person added since the last answer
      const text = (who ? "@" + who + " " : "") + `Comments on ${name}${path ? " (" + path + ")" : ""}, pinned in the design viewer:\n\n` +
        ns.map(n => `${n.id}. ${n.target ? n.target + ", " : ""}${place(n)}: ${n.text}${again(n)}`).join("\n\n") +
        (/\.kicad_(pcb|sch)$/.test(path) ? `\n\nAnswer each one under its pin, the words on standard input: \`python3 ~/modules/dash/designs.py answer ${/\s/.test(path) ? `"${path}"` : path} NUMBER\`, with \`--fixed\` once the fix is saved.` : "");
      await post("/api/post", { text, thread: th });
      let x; try { x = await api.sent(ns.map(n => n.id), who || ""); }
      catch (e) { for (const n of ns) held.add(n.id); said = tr("Sent to the chat; couldn't mark them sent") + ": " + tr(e.message || String(e)); bad = true; busy = false; paint(); return; }
      said = tr(ns.length === 1 ? "Comment sent" : ns.length + " comments sent") + (who ? " " + tr("to") + " " + who : "");
      busy = false; onSent(x); return;
    } catch (e) { said = tr("Couldn't send") + ": " + tr(e.message || String(e)); bad = true; }
    busy = false; paint();
  }
  function paint(ns) {
    // a comment pinned since the last send: the old "Comment sent" gives way to its "not sent yet" (design pass 1218 #8)
    if (ns) { const was = new Set(notes.map(n => n.id)); notes = ns; if (!busy && due().some(n => !was.has(n.id))) { said = ""; bad = false; } }
    const k = due().length, th = thread();
    const b = h("button", { type: "button", class: "m3d-b m3d-go m3d-sendb", title: th ? tr("Sends them to the agent in this chat") : tr("Open this design from a chat to send comments") },
      busy ? tr("Sending…") : tr(k === 1 ? "Send comment to the chat" : "Send " + k + " comments to the chat"));
    b.disabled = busy || !k || !th; b.addEventListener("click", send);
    const line = said ? h("p", { class: "meta m3d-sent" + (bad ? " bad" : ""), role: bad ? "alert" : "status" }, said)
      : k && !th ? h("p", { class: "meta m3d-sent" }, tr("Open this design from a chat to send comments"))   // touch shows no title (design pass 1218 #5)
      : k ? h("p", { class: "meta m3d-sent" }, tr(k === 1 ? "Pinned, not sent yet: the agent sees it when you press Send." : "Pinned, not sent yet: the agent sees them when you press Send."))
      : notes.some(n => n.sent) ? h("p", { class: "meta m3d-sent" }, tr("Every open comment has been sent.")) : null;
    node.replaceChildren(...[k || busy ? b : null, line].filter(Boolean));
    node.hidden = !node.childNodes.length;
  }
  return { node, paint, send };
}

const VIEWS = [["Fit", null, "Fit the whole model (F)"], ["Top", [0, 1, 0.0001]], ["Front", [0, 0, 1]], ["Side", [1, 0, 0]], ["Below", [0, -1, 0.0001]]];
const HOME = [-0.55, 0.75, 0.95];
const instName = s => !s || /^=>|^\[?\d+(:\d+)+\]?$/.test(s);   // KiCad's "=>[0:1:1:3]" instance names: the part's name is its parent's

/** A viewer for one GLB: { node, tools, reset, key, select }. opts: name, info (a line under it), big (no extras for ~1 M triangles),
 *  doc (notes id; no comments without it), onPick(name) when a part is clicked,
 *  onNote(note) to open a board or schematic comment in its own tab (else it only picks the part here),
 *  rev() the design's older revision shown, onRev(id) and onCompare(older, newer | null) to show others (notelist.js),
 *  onAim(on) when commenting is turned on or off (+ Comment or C), from: another viewer's at(), to open looking from the same place.
 *  ready resolves when the model is drawn, or can't be. */
export function viewer(src, { name = "", info = "", big = false, doc = "", thread = () => threadOf(null), onPick = null, onNote = null, onAim = null, from = null, rev = () => "", onRev = null, onCompare = null } = {}) {
  const canvas = h("canvas", { class: "m3d-cv", tabindex: "0", "aria-label": "3D model of " + name });
  const pins = h("div", { class: "m3d-pins" });
  const bar = h("div", { class: "m3d-prog" }, h("i"));
  const card = h("div", { class: "m3d-card", hidden: "" });
  const tree = h("div", { class: "m3d-side m3d-tree", hidden: "" });
  const notesEl = h("div", { class: "m3d-side m3d-notes", hidden: "" });
  const hint = h("div", { class: "m3d-hint", hidden: "" });
  const stage = h("div", { class: "m3d-stage" }, canvas, pins, bar, tree, notesEl, card, hint);
  const status = h("p", { class: "m3d-status meta" }, "Drawing it…");
  const node = h("div", { class: "m3d" }, stage, status);
  const B = (label, title, fn, extra = {}) => { const b = h("button", { type: "button", class: "m3d-b", title: title || label, ...extra }, label); b.addEventListener("click", fn); return b; };
  const api = { ready: false };
  const tools = [];
  const later = [];   // calls made before three.js is in
  const call = (f, ...a) => api.ready ? api[f](...a) : later.push([f, a]);
  for (const [label, dir, title] of VIEWS) tools.push(B(label, title || "Look from " + label.toLowerCase(), () => call("look", dir)));
  const partsB = B("Parts", "The parts tree", () => call("side", "tree"), { "aria-pressed": "false" });
  const notesB = doc ? B("Comments", "Comments pinned to parts", () => call("side", "notes"), { "aria-pressed": "false" }) : null;
  const addB = doc ? B("+ Comment", "Comment on the model (C)", () => call("comment"), { "aria-pressed": "false" }) : null;
  const moveB = B("Move", "Drag the selected part to move it (M)", () => call("moveMode"), { "aria-pressed": "false", disabled: "" });
  const resetB = B("Reset parts", "Put every part back and show them all", () => call("resetParts"));
  const ex = h("input", { type: "range", min: "0", max: "100", value: "0", class: "m3d-range", "aria-label": "Explode" });
  ex.addEventListener("input", () => call("explode", +ex.value / 100));
  ex.addEventListener("change", () => call("fitOut"));
  const secAxis = h("select", { class: "m3d-sel", "aria-label": "Section plane" }, ...[["", "No section"], ["x", "Section X"], ["y", "Section Y"], ["z", "Section Z"]].map(([v, t]) => h("option", { value: v }, t)));
  const sec = h("input", { type: "range", min: "0", max: "1000", value: "500", class: "m3d-range", "aria-label": "Section position", disabled: "" });
  const secFlip = B("Flip", "Flip which side is cut away", () => call("section", secAxis.value, +sec.value / 1000, true), { disabled: "" });
  secAxis.addEventListener("change", () => { sec.disabled = secFlip.disabled = !secAxis.value; call("section", secAxis.value, +sec.value / 1000); });
  sec.addEventListener("input", () => call("section", secAxis.value, +sec.value / 1000));
  // R-1211-j (2026-12-10, aabe2): one row. Fit and the views stay out; the rest goes behind More, a menu laid out in three
  // labelled lines (the parts tools, Explode, Section), so no pill row wraps to three at 1280 or four at 390.
  const menu = h("div", { class: "m3d-menu", role: "group", "aria-label": "More 3D tools", hidden: "" },
    h("div", { class: "m3d-mrow" }, partsB, ...(notesB ? [notesB] : []), moveB, resetB),
    h("label", { class: "m3d-mrow m3d-lab" }, h("span", {}, "Explode"), ex),
    h("div", { class: "m3d-mrow m3d-lab" }, h("span", {}, "Section"), secAxis, sec, secFlip));
  const moreB = B("More", "Parts, comments, explode and section", () => setMenu(menu.hidden), { class: "m3d-b m3d-more", "aria-expanded": "false", "aria-haspopup": "true" });
  const setMenu = on => { menu.hidden = !on; moreB.setAttribute("aria-expanded", String(on)); };
  // A tool that opens something closes the menu; the sliders, the plane and Flip leave it open to be used again.
  for (const b of [partsB, notesB, moveB, resetB]) b && b.addEventListener("click", () => setMenu(false));
  const away = e => { if (!menu.hidden && !moreW.contains(e.target)) setMenu(false); };
  const moreW = h("span", { class: "m3d-morew" }, moreB, menu);
  moreW.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { e.stopPropagation(); setMenu(false); moreB.focus(); } });
  document.addEventListener("pointerdown", away, true);
  if (addB) tools.push(addB);
  tools.push(moreW);

  let dead = false, drawn; const ready = new Promise(r => { drawn = r; });
  const watch = setInterval(() => { if (api.ready && !node.isConnected) { dead = true; clearInterval(watch); document.removeEventListener("pointerdown", away, true); api.dispose(); } }, 3000);
  loadLib().then(L => build(L)).catch(e => { status.textContent = tr("The 3D viewer didn't load:") + " " + (e.message || e); clearInterval(watch); drawn(); });

  function build({ T, GLTFLoader, OrbitControls, TransformControls, RoomEnvironment }) {
    if (dead) return;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, big ? 1.5 : 2));
    renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
    renderer.localClippingEnabled = false;
    const scene = new T.Scene();
    const pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.add(new T.HemisphereLight(0xffffff, 0x8a8f99, 0.6));
    const sun = new T.DirectionalLight(0xffffff, 1.2); sun.position.set(1, 2, 1.5); scene.add(sun);
    const camera = new T.PerspectiveCamera(35, 1, 0.001, 1000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.15; controls.screenSpacePanning = true;
    const tc = new TransformControls(camera, canvas); tc.setSize(0.8);
    const tcHelper = tc.getHelper(); scene.add(tcHelper); tcHelper.visible = false; tc.enabled = false;
    const clip = new T.Plane(new T.Vector3(1, 0, 0), 0);
    const ray = new T.Raycaster();
    const v3 = new T.Vector3(), box = new T.Box3();

    let model = null, parts = [], json = null, assoc = null, center = new T.Vector3(), size = 1, thin = 1;
    let sel = null, hov = null, explodeK = 0, moving = false, commenting = false, notes = [], noteSel = 0, flip = false;
    let need = true;
    const render = () => { need = true; };

    // ---- names: the GLB's own (GLTFLoader strips "[]:." from them), an instance takes its parent's ----
    const raw = o => { const a = assoc && assoc.get(o); const n = a && a.nodes !== undefined && json.nodes[a.nodes]; return (n && n.name) || o.name || ""; };
    const label = o => { let x = o; while (x && x !== model && !(x.userData.m3dName || !instName(raw(x)))) x = x.parent; return x && x !== model ? x.userData.m3dName || raw(x) : (raw(o) || "part"); };
    // A piece with only an instance name (KiCad's board layers, "=>[0:1:1:62]") is named by its mesh: "lite-main_soldermask" → "Board soldermask".
    const meshName = o => { let n = ""; o.traverse(m => { const a = !n && m.isMesh && assoc && assoc.get(m); if (a && a.meshes !== undefined) n = (json.meshes[a.meshes] || {}).name || ""; }); return n; };
    const nameOf = (o, seen) => {
      let n = label(o);
      if (instName(n)) { const m = meshName(o), k = m.replace(/^.*_(?=[^_]+$)/, ""); n = !m ? "Part" : /^pcb$/i.test(k) ? "Board" : m !== k ? "Board " + k : m; }
      const c = seen.get(n) || 0; seen.set(n, c + 1); return c ? `${n} ${c + 1}` : n;
    };

    // ---- highlight: a hovered or selected part's meshes get a tinted copy of their material ----
    const tint = new Map();
    const tinted = (m, kind) => {
      let t = tint.get(m); if (!t) tint.set(m, t = {});
      if (!t[kind]) { const c = m.clone(); if (c.emissive) { c.emissive = new T.Color(kind === "sel" ? 0x2f7bff : 0x5aa0ff); c.emissiveIntensity = kind === "sel" ? 0.55 : 0.3; } else if (c.color) c.color = c.color.clone().lerp(new T.Color(0x2f7bff), 0.5); t[kind] = c; }
      return t[kind];
    };
    const paint = (o, kind) => o && o.traverse(m => {
      if (!m.isMesh) return;
      if (!m.userData.m0) m.userData.m0 = m.material;
      m.material = kind ? (Array.isArray(m.userData.m0) ? m.userData.m0.map(x => tinted(x, kind)) : tinted(m.userData.m0, kind)) : m.userData.m0;
    });
    const repaint = () => { for (const p of parts) paint(p.o, null); if (hov && hov !== sel) paint(hov, "hov"); if (sel) paint(sel, "sel"); render(); };

    // ---- the parts: the model's top level under any single-child wrappers; each remembers where it was ----
    function collect() {
      let top = model;
      while (top.children.length === 1 && !top.children[0].isMesh && top.children[0].children.length) top = top.children[0];
      if (top.children.length === 1 && top.children[0].isMesh) top = model;
      const seen = new Map();
      parts = top.children.map(o => { const name = nameOf(o, seen); o.userData.m3dName = name; return { o, p0: o.position.clone(), moved: new T.Vector3(), dir: new T.Vector3(), name }; });
      model.updateMatrixWorld(true);
      box.setFromObject(model); box.getCenter(center); const s = box.getSize(new T.Vector3()); size = Math.max(s.x, s.y, s.z) || 1;
      thin = s.x <= s.y && s.x <= s.z ? 0 : s.y <= s.z ? 1 : 2;
      const flat = [s.x, s.y, s.z][thin] < 0.25 * size;
      // Each part's full-explode offset, scaled to the model: it spreads out SPREAD times its distance from the middle,
      // plus a push of at least PUSH model sizes, so parts packed near the middle also come well apart.
      // The biggest part (a board, a case) stays put when it fills most of the model.
      const SPREAD = 3, PUSH = 0.5, boxes = parts.map(p => new T.Box3().setFromObject(p.o)), diag = s.length() || 1;
      const len = b => b.isEmpty() ? 0 : b.getSize(new T.Vector3()).length();
      let base = -1, big = 0; boxes.forEach((b, i) => { if (len(b) > big) { big = len(b); base = i; } });
      if (big < 0.6 * diag) base = -1;
      const golden = Math.PI * (3 - Math.sqrt(5));
      parts.forEach((p, i) => {
        const b = boxes[i], d = b.isEmpty() ? new T.Vector3() : b.getCenter(new T.Vector3()).sub(center);
        if (i === base) d.set(0, 0, 0);
        else if (flat) {
          const t = d.getComponent(thin), h = b.isEmpty() ? 0 : b.getSize(new T.Vector3()).getComponent(thin);
          d.setComponent(thin, 0).multiplyScalar(SPREAD);
          d.setComponent(thin, (t >= 0 ? 1 : -1) * (PUSH * size + Math.abs(t) * 3 + h * 2));
        } else {
          const r = d.length();
          if (r < 0.02 * size) { const y = 1 - 2 * (i + 0.5) / parts.length, q = Math.sqrt(1 - y * y), a = golden * i; d.set(Math.cos(a) * q, y, Math.sin(a) * q); }
          else d.divideScalar(r);
          d.multiplyScalar(r * SPREAD + PUSH * size);
        }
        const inv = new T.Matrix4().copy(p.o.parent.matrixWorld).invert(); inv.setPosition(0, 0, 0);
        p.dir.copy(d).applyMatrix4(inv);
        p.o.userData.part = p;
      });
    }
    const partOf = o => { while (o && !(o.userData && o.userData.part)) o = o.parent; return o; };
    const place = p => { p.o.position.copy(p.p0).addScaledVector(p.dir, explodeK).add(p.moved); };

    // ---- camera ----
    function frame(target, dir) {
      box.setFromObject(target || model); if (box.isEmpty()) return;
      const c = box.getCenter(new T.Vector3()), r = box.getSize(new T.Vector3()).length() / 2 || size / 2;
      const d = dir ? new T.Vector3(...dir) : camera.position.clone().sub(controls.target);
      if (d.lengthSq() < 1e-12) d.set(...HOME);
      d.normalize();
      const dist = r / Math.sin((camera.fov * Math.PI / 180) / 2) * (camera.aspect < 1 ? 1 / camera.aspect : 1) * 1.05;
      controls.target.copy(c); camera.position.copy(c).addScaledVector(d, dist);
      camera.near = Math.max(dist / 1000, 1e-5); camera.far = dist * 100; camera.updateProjectionMatrix(); controls.update(); render();
    }

    // ---- picking ----
    const ndc = e => { const r = canvas.getBoundingClientRect(); return new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
    const shown = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    function hit(e) {
      if (!model) return null;
      ray.setFromCamera(ndc(e), camera);
      for (const x of ray.intersectObject(model, true)) {
        if (!shown(x.object)) continue;
        if (renderer.localClippingEnabled && clip.distanceToPoint(x.point) < 0) continue;
        return x;
      }
      return null;
    }
    let down = null, hoverT = 0;
    canvas.addEventListener("pointerdown", e => { down = { x: e.clientX, y: e.clientY, b: e.button }; });
    canvas.addEventListener("pointerup", e => {
      if (!down || tc.dragging) { down = null; return; }
      const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5 && down.b === 0; down = null;
      if (!still) return;
      const x = hit(e);
      if (doc && (commenting || e.shiftKey)) { if (x) askNote(x); return; }   // commenting stays on until C, the button or Escape
      choose(x ? partOf(x.object) : null, true);
    });
    canvas.addEventListener("dblclick", e => { const x = hit(e); if (x) frame(partOf(x.object)); });
    canvas.addEventListener("pointermove", e => {
      if (e.buttons || big && parts.length > 400) return;
      clearTimeout(hoverT);
      hoverT = setTimeout(() => { const x = hit(e), o = x ? partOf(x.object) : null; if (o !== hov) { hov = o; repaint(); canvas.title = o ? label(o) : ""; } }, 40);
    });
    canvas.addEventListener("pointerleave", () => { clearTimeout(hoverT); if (hov) { hov = null; repaint(); } });

    function choose(o, fromModel) {
      sel = o || null; repaint();
      moveB.disabled = !sel; if (!sel && moving) moveMode(false);
      if (moving && sel) tc.attach(sel);
      showCard(); markTree();
      if (sel && fromModel && onPick) onPick(label(sel));
    }
    function showCard() {
      if (!sel) { card.hidden = true; return; }
      box.setFromObject(sel); const s = box.getSize(new T.Vector3()).multiplyScalar(1000);
      let n = 0, tris = 0; sel.traverse(m => { if (m.isMesh) { n++; const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
      const nn = notes.filter(x => x.target === label(sel)).length;
      card.replaceChildren(
        h("b", {}, label(sel)),
        h("span", { class: "meta" }, `${mm(s.x)} × ${mm(s.y)} × ${mm(s.z)} mm · ${kfmt(Math.round(tris))} triangles${n > 1 ? " · " + n + " meshes" : ""}`),
        h("span", { class: "m3d-card-b" },
          B("Fit", "Zoom to this part", () => frame(sel)), B("Hide", "Hide this part (H)", () => hide(sel)), B("Isolate", "Show only this part (I)", () => isolate(sel)),
          ...(doc ? [B(nn ? `Comment (${nn})` : "Comment", "Pin a comment on this part", () => startNote(sel))] : [])));
      card.hidden = false;
    }

    // ---- hide, isolate, show all ----
    const hide = o => { o.visible = false; if (o === sel) choose(null); markTree(); render(); };
    const isolate = o => { for (const p of parts) p.o.visible = p.o === o; markTree(); frame(o); };
    const showAll = () => { for (const p of parts) p.o.visible = true; model.traverse(x => { x.visible = true; }); markTree(); render(); };

    // ---- the parts tree ----
    const q = h("input", { type: "search", class: "m3d-q", placeholder: "Find a part", "aria-label": "Find a part" });
    const list = h("ul", { class: "m3d-list" });
    const treeHead = h("div", { class: "m3d-side-h" }, h("b", {}, "Parts"), h("span", { class: "meta m3d-count" }), B("Show all", "Show every part", showAll), B("×", "Close", () => side("tree")));
    tree.append(treeHead, q, list);
    q.addEventListener("input", () => fillTree());
    function kidsOf(o) { return o.children.filter(c => !c.isMesh || c.name).filter(c => !(c.isMesh && instName(raw(c)))); }
    function row(o, depth) {
      const kids = kidsOf(o).filter(c => c.children.length || !instName(raw(c)));
      const li = h("li", { class: "m3d-li", "data-d": depth });
      const eye = h("input", { type: "checkbox", class: "m3d-eye", title: "Shown", "aria-label": "Show " + label(o) });
      eye.checked = o.visible; eye.addEventListener("change", () => { o.visible = eye.checked; if (!eye.checked && sel === o) choose(null); render(); });
      const tw = kids.length ? h("button", { type: "button", class: "m3d-tw", "aria-expanded": "false", title: "Open" }, "▸") : h("span", { class: "m3d-tw" });
      const nm = h("button", { type: "button", class: "m3d-nm", title: label(o) }, label(o));
      nm.addEventListener("click", () => choose(o, false));
      nm.addEventListener("dblclick", () => frame(o));
      li.append(h("div", { class: "m3d-row", style: `padding-left:${depth * 12}px` }, tw, eye, nm));
      li._o = o;
      if (kids.length) tw.addEventListener("click", () => {
        const open = tw.getAttribute("aria-expanded") === "true";
        tw.setAttribute("aria-expanded", String(!open)); tw.textContent = open ? "▸" : "▾";
        if (open) li.querySelector("ul")?.remove();
        else li.append(h("ul", { class: "m3d-list" }, ...kids.slice(0, 500).map(c => row(c, depth + 1))));
        markTree();
      });
      return li;
    }
    function fillTree() {
      const s = q.value.trim().toLowerCase();
      const ps = parts.filter(p => !s || p.name.toLowerCase().includes(s));
      list.replaceChildren(...ps.slice(0, 1500).map(p => row(p.o, 0)));
      treeHead.querySelector(".m3d-count").textContent = s ? tr(`${ps.length} of ${parts.length}`) : `${parts.length}`;
      markTree();
    }
    function markTree() {
      if (tree.hidden) return;
      for (const li of tree.querySelectorAll(".m3d-li")) {
        li.classList.toggle("on", li._o === sel);
        const eye = li.querySelector(":scope > .m3d-row > .m3d-eye"); if (eye) eye.checked = li._o.visible;
      }
      const on = tree.querySelector(".m3d-li.on"); if (on) on.scrollIntoView({ block: "nearest" });
    }
    function side(which) {
      const el = which === "tree" ? tree : notesEl, b = which === "tree" ? partsB : notesB;
      el.hidden = !el.hidden; b.setAttribute("aria-pressed", String(!el.hidden));
      if (!el.hidden) { (which === "tree" ? fillTree : fillNotes)(); if (which !== "tree") loadNotes(); }   // fresh: the board and schematic tabs add to the same list
    }

    // ---- explode and move ----
    function explode(k) { explodeK = k * k; for (const p of parts) place(p); render(); }
    // On letting go of the slider: zoom out, keeping the angle, if the spread parts no longer fit the view.
    function fitOut() {
      box.setFromObject(model); if (box.isEmpty()) return;
      const c = box.getCenter(new T.Vector3()), r = box.getSize(new T.Vector3()).length() / 2;
      const need = r / Math.sin((camera.fov * Math.PI / 180) / 2) * (camera.aspect < 1 ? 1 / camera.aspect : 1) * 1.05;
      if (camera.position.distanceTo(c) < need * 0.9) frame(null);
    }
    function moveMode(on = !moving) {
      moving = on && !!sel; moveB.setAttribute("aria-pressed", String(moving));
      tc.enabled = moving; tcHelper.visible = moving;
      if (moving) tc.attach(sel); else tc.detach();
      render();
    }
    tc.addEventListener("dragging-changed", e => { controls.enabled = !e.value; });
    tc.addEventListener("objectChange", () => {
      const p = tc.object && tc.object.userData.part;
      if (p) p.moved.copy(p.o.position).sub(p.p0).addScaledVector(p.dir, -explodeK);
      render();
    });
    tc.addEventListener("change", render);
    function resetParts() { ex.value = "0"; explodeK = 0; for (const p of parts) { p.moved.set(0, 0, 0); place(p); } showAll(); }

    // ---- section ----
    function section(axis, t, doFlip) {
      if (doFlip) flip = !flip;
      renderer.localClippingEnabled = !!axis;
      const mats = new Set(); model.traverse(m => { if (m.isMesh) for (const x of [].concat(m.userData.m0 || m.material, m.material)) mats.add(x); });
      for (const t2 of tint.values()) for (const x of Object.values(t2)) mats.add(x);
      for (const x of mats) { if (x.userData.side0 === undefined) x.userData.side0 = x.side; x.clippingPlanes = axis ? [clip] : null; x.side = axis ? T.DoubleSide : x.userData.side0; x.needsUpdate = true; }
      if (axis) {
        box.setFromObject(model); const i = "xyz".indexOf(axis);
        const lo = box.min.getComponent(i), hi = box.max.getComponent(i), at = lo + (hi - lo) * t;
        const n = new T.Vector3(); n.setComponent(i, flip ? 1 : -1);
        clip.set(n, flip ? -at : at);
      }
      render();
    }

    // ---- comments ----
    const nApi = doc ? notesApi(doc) : null;
    const took = n => { notes = n; drawPins(); fillNotes(); showCard(); };   // a new list, from here or from the server
    const nl = noteList({ here: "3d", api: () => nApi, notes: () => notes, set: took, sel: id => id === undefined ? noteSel : (noteSel = id), open: n => openNote(n.id), send: () => sendAll(),
      fail: e => { status.textContent = tr("That didn't save:") + " " + (e.message || e); }, gone: n => (n.view || "3d") === "3d" && !!n.target && !findPart(n.target), rev: onRev, compare: onCompare,
      empty: finger => finger ? "No comments yet. Tap a part and press Comment, or + Comment and tap a part." : "No comments yet. Select a part and press Comment, or + Comment and click a part." });
    const nHead = h("div", { class: "m3d-side-h" }, h("b", {}, "Comments"), B("+ Comment", "Click a part to pin a comment on it", () => startNote(sel)), B("×", "Close", () => side("notes")));
    const nSend = nApi ? sendRow({ api: nApi, name, path: doc.startsWith("path:") ? doc.slice(5) : "", thread, onSent: took }) : null;
    notesEl.append(nHead, h("p", { class: "meta m3d-nhelp" }, "Pins sit on parts and move with them. Everyone opening this design sees them."), nl.node, ...(nSend ? [nSend.node] : []));
    const loadNotes = () => nApi && nApi.list().then(took).catch(e => { status.textContent = tr("Comments couldn't be read:") + " " + (e.message || e); });
    function startNote(o) {
      if (o) {   // a pin at the part's middle, on its surface facing the camera
        box.setFromObject(o); const c = box.getCenter(new T.Vector3());
        ray.set(camera.position, c.clone().sub(camera.position).normalize());
        const x = ray.intersectObject(o, true)[0];
        askNote(x || { point: c, object: o });
        return;
      }
      comment(true);
    }
    function comment(on = !commenting) {
      if (!doc || on === commenting) return;
      commenting = on; hint.textContent = tr(touch() ? "Tap a part to comment · + Comment stops" : "Click a part to comment · Esc stops"); hint.hidden = !on; canvas.classList.toggle("m3d-aim", on); pins.classList.toggle("m3d-thru", on);   // a click meant for the part goes through a pin on it
      addB.setAttribute("aria-pressed", String(on)); if (on) canvas.focus({ preventScroll: true }); if (onAim) onAim(on);
    }
    function askNote(x) {
      const o = partOf(x.object) || model, tgt = o === model ? "" : label(o);
      const local = o.worldToLocal(x.point.clone());
      const f = noteBox({ title: tgt || "Comment", place: tgt ? "Comment on " + tgt : "Comment", cancel: () => { f.remove(); canvas.focus({ preventScroll: true }); }, send: sendAll,
        save: async text => {
          notes = await nApi.add({ view: "3d", target: tgt, at: [local.x, local.y, local.z], text, rev: rev() || "" });
          f.remove(); noteSel = notes.length ? notes[notes.length - 1].id : 0; drawPins(); if (notesEl.hidden) side("notes"); else fillNotes(); nl.show(); showCard();
        } });
      stage.querySelector(".m3d-ask")?.remove(); stage.append(f); f.focus();
    }
    hint._shut = () => { const f = stage.querySelector(".m3d-ask"); f ? f._shut() : comment(false); };   // the panel's Escape (ui/preview.js) stops the aim
    function sendAll() { if (notesEl.hidden) side("notes"); else fillNotes(); if (nSend) nSend.send(); }
    const findPart = name => parts.find(p => p.name === name) || null;
    function pinWorld(n) {
      if (!n.at) return null;
      const p = n.target ? findPart(n.target) : null, o = p ? p.o : model;
      if (n.target && !p) return null;
      return { o, w: o.localToWorld(new T.Vector3(...n.at)) };
    }
    function drawPins() {
      pins.replaceChildren(...notes.filter(n => (n.view || "3d") === "3d" && n.at).map((n, i) => {
        const b = h("button", { type: "button", class: "m3d-pin" + (n.status === "done" ? " done" : stateOf(n) === "fixed" ? " fixed" : ""), title: (n.target ? n.target + ": " : "") + n.text }, String(n.id));
        b._n = n; b.addEventListener("click", () => openNote(n.id)); return b;
      }));
      if (notesB) { paintTool(notesB, notes, "Comments pinned to parts"); moreB.toggleAttribute("data-back", notesB.hasAttribute("data-back")); }
      render();
    }
    function placePins() {
      const r = canvas.getBoundingClientRect();
      for (const b of pins.children) {
        const pw = pinWorld(b._n);
        if (!pw || !shown(pw.o) || (renderer.localClippingEnabled && clip.distanceToPoint(pw.w) < 0)) { b.hidden = true; continue; }
        v3.copy(pw.w).project(camera);
        if (v3.z > 1) { b.hidden = true; continue; }
        b.hidden = false; b.classList.toggle("on", b._n.id === noteSel);
        b.style.transform = `translate(${((v3.x + 1) / 2) * r.width}px,${((1 - v3.y) / 2) * r.height}px)`;
      }
    }
    function openNote(id) {
      noteSel = id; const n = notes.find(x => x.id === id); if (!n) return;
      if (onNote && (n.view === "board" || n.view === "sch")) { fillNotes(); onNote(n); return; }   // made in the board or schematic tab: open it there
      if (notesEl.hidden) side("notes"); else fillNotes();
      const p = n.target && findPart(n.target); if (p) { if (!p.o.visible) p.o.visible = true; choose(p.o); }
      nl.show(); render();
    }
    function fillNotes() {
      if (notesEl.hidden) return;
      nl.paint(); if (nSend) nSend.paint(notes);
    }

    // ---- the loop: draws only when something changed ----
    function size2() { const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return; renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); render(); }
    const ro = new ResizeObserver(size2); ro.observe(stage);
    controls.addEventListener("change", render);
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (controls.update()) need = true;
      if (!need) return; need = false;
      renderer.render(scene, camera); placePins();
    };

    const keyFn = e => {
      if (e.target.closest && e.target.closest("input,textarea,select")) return;
      const k = e.key;
      if (k === "f" || k === "F" || k === "0") frame(null, HOME);
      else if (k === "Escape" && (commenting || sel)) { if (commenting) hint._shut(); else choose(null); }
      else if ((k === "c" || k === "C") && doc && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!e.repeat) comment(); }
      else if ((k === "h" || k === "H") && sel) hide(sel);
      else if ((k === "i" || k === "I") && sel) isolate(sel);
      else if ((k === "m" || k === "M") && sel) moveMode();
      else if (k === "Delete" && moving) moveMode(false);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    canvas.addEventListener("keydown", keyFn);

    Object.assign(api, {
      look: d => frame(null, d || HOME), side, moveMode, resetParts, explode, fitOut, section, comment,
      key: keyFn, openNote: id => openNote(id), loadNotes: () => loadNotes(), select: (name, zoom = true) => { const p = findPart(name); if (p) { choose(p.o); if (zoom) frame(p.o); } return !!p; },   // zoom false: keep the whole view, just pick it
      reset: () => frame(null, HOME),
      at: () => ({ eye: camera.position.toArray(), to: controls.target.toArray(), near: camera.near, far: camera.far, sel: sel ? label(sel) : "", ex: ex.value, sec: [secAxis.value, sec.value] }),
      put: v => {
        if (+v.ex) { ex.value = v.ex; api.explode(+v.ex / 100); }
        if (v.sec[0]) { secAxis.value = v.sec[0]; sec.value = v.sec[1]; sec.disabled = secFlip.disabled = false; api.section(v.sec[0], +v.sec[1] / 1000); }
        const p = v.sel && findPart(v.sel); if (p) choose(p.o);
        camera.position.fromArray(v.eye); controls.target.fromArray(v.to); camera.near = v.near; camera.far = v.far; camera.updateProjectionMatrix(); controls.update(); render();
      },
      dispose: () => { cancelAnimationFrame(raf); ro.disconnect(); tc.dispose(); controls.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss && renderer.forceContextLoss(); },
    });

    const loader = new GLTFLoader();
    loader.load(src, g => {
      if (dead) return;
      json = g.parser.json; assoc = g.parser.associations; model = g.scene; scene.add(model);
      collect(); size2(); frame(null, HOME); bar.hidden = true;
      const n = parts.length;
      status.textContent = tr(touch() ? `${n} part${n === 1 ? "" : "s"} · tap a part to select it · drag to turn, two fingers to move or zoom` : `${n} part${n === 1 ? "" : "s"} · click a part to select it, double-click to zoom to it · drag to turn, right-drag to pan`) + (info ? " · " + info : "");
      api.ready = true; canvas.dataset.ready = ""; node.dataset.ready = "";
      node._m3d = { parts: () => parts.map(p => p.name), sel: () => sel && label(sel), api, notes: () => notes, pins: () => [...pins.children].filter(b => !b.hidden).length,
        // for tests: how far the parts sit from where they started (in model sizes), and how many pairs of parts still overlap
        spread: () => { model.updateMatrixWorld(true); const bs = parts.map(p => new T.Box3().setFromObject(p.o)), mv = parts.map(p => p.o.position.distanceTo(p.p0) / size).filter(x => x > 0);
          let o = 0, n = 0; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) if (parts[i].dir.lengthSq() && parts[j].dir.lengthSq()) { n++; if (bs[i].intersectsBox(bs[j])) o++; }
          return { moved: mv.length, parts: parts.length, minMove: mv.length ? Math.min(...mv) : 0, overlap: n ? o / n : 0 }; } };
      if (from) api.put(from);
      for (const [f, a] of later.splice(0)) api[f](...a);
      loadNotes(); loop(); drawn();
    }, e => { if (e.total) bar.firstChild.style.width = Math.round(e.loaded / e.total * 100) + "%"; },
    e => { status.textContent = tr("The 3D model couldn't be drawn:") + " " + (e.message || e); bar.hidden = true; drawn(); });
  }

  const key = e => api.ready && api.key(e);
  return { node, tools, key, ready, at: () => api.ready ? api.at() : from, reset: () => call("reset"), select: (name, zoom) => call("select", name, zoom), openNote: id => call("openNote", id), loadNotes: () => call("loadNotes"), comment: on => call("comment", on), mv: canvas };
}

/** The panel's view of a 3D file (preview/render.js). */
export function model3dView(it, { signal } = {}) {
  const top = h("div", { class: "m3d-tools" });
  const root = h("div", { class: "m3d-wrap" }, top, h("p", { class: "m3d-status meta" }, "Reading ", it.name, " (a big STEP file takes a while the first time)…"));
  const gltf = /\.gltf$/i.test(it.name);
  if (gltf && it.kb) { root.lastChild.textContent = tr("A project's .gltf doesn't show here yet; attach it, or export a .glb."); return root; }
  (async () => {
    try {
      let src = null, info = "";
      if (gltf) src = `/files/${String(it.id).split("/").map(encodeURIComponent).join("/")}/${encodeURIComponent(it.name)}`;   // its .bin and textures sit beside it
      else {
        const r = await mesh(it.kb ? { path: it.kb } : { file: `${it.id}/${it.name}` }, signal);
        src = API + "glb?" + new URLSearchParams({ key: r.key, f: r.f });
        info = r.triangles ? kfmt(r.triangles) + " triangles" : "";
      }
      const doc = it.kb ? "path:" + String(it.kb).replace(/^\/+/, "") : `file:${it.id}/${it.name}`;
      const v = viewer(src, { name: it.name, info, doc, thread: () => threadOf(it) });
      top.replaceChildren(...v.tools);
      root.replaceChildren(top, v.node);
    } catch (e) {
      if (e.name !== "AbortError") root.lastChild.textContent = tr("It couldn't be read as 3D:") + " " + (e.message || e);
    }
  })();
  return root;
}
