// 3D files in the side panel (STEP, IGES, STL, VRML, GLB, glTF) and the KiCad viewer's 3D tab, drawn with three.js
// (web/vendor/three, r170, MIT). The server meshes a file once (cad.py model3d: step2glb.mjs, OpenCASCADE via occt-import-js;
// a board through kicad-cli pcb export glb) and caches a GLB by the file's hash, with the assembly's parts as named nodes.
// What an engineer can do here:
//   - turn (drag), zoom (wheel, pinch), pan (right-drag, two fingers); Fit, Top, Front, Side, Below;
//   - the parts tree: search it, click a part to select it (or click the part on the model), hide, isolate, show all;
//   - explode the assembly with a slider, and drag a selected part to move it (Move); Reset puts every part back;
//   - cut the model with a section plane (X, Y or Z, the file's own axes) to see inside; what is hidden or cut is said on the model;
//   - measure between two points, which catch on corners (R); undo and redo what was hidden, moved or put back (Ctrl+Z, Ctrl+Shift+Z);
//   - comment on a part: a numbered pin on the model, kept on the server (/api/cad/notes, ~/kb/cad-notes) for everyone.
// No network beyond this app; three.js loads the first time a 3D file opens.
import { h, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { noteBox, draftOf, placeBox, touch } from "./notebox.js";
import { noteList, stateOf, paintTool, countOf, titleOf, revOf, pinned as pinShown, stillPicked } from "./notelist.js";
import { designView } from "./design.js";
import { twoUp } from "./twoup.js";
import { loadLib, stand, away as standOff, edgeLines, HOME } from "./lib3d.js";
import { noName as instName, fileTitle } from "./partname.js";

const API = "/api/cad/";
const said = async r => { if (r.ok) return r.json(); let m = ""; try { m = (await r.json()).error || ""; } catch {} throw new Error(m || "the server said " + r.status); };
// A GLB stands Y up, and the files it is made from Z up (step2glb.mjs, mesh2glb.py): the file's own axis → the GLB's, and its direction.
const AXES = { x: [0, 1], y: [2, -1], z: [1, 1] };
const long = v => (v * 1000).toFixed(v >= 0.1 ? 1 : 2);   // metres → mm
const mm = v => v >= 100 ? Math.round(v) + "" : v >= 10 ? v.toFixed(1) : v.toFixed(2);
// The Real look (viewer's real) as this browser keeps it. LOOK: what its button was last set to, "1" or "0". TRYING: when it was last begun, there only while it is made.
// A phone short of memory can end the page then and load it again. The mark is still there after that, so for a day the look waits for a press, or it would happen with every board.
const LOOK = "h2-real-look", TRYING = "h2-real-look-trying", stored = f => { try { return f(localStorage); } catch { return null; } };
let fell = Date.now() - (stored(s => s.getItem(TRYING)) || 0) < 864e5;
const trying = on => stored(s => on ? s.setItem(TRYING, String(Date.now())) : s.removeItem(TRYING));
const wantsLook = first => { const v = stored(s => s.getItem(LOOK)); return !fell && (v ? v === "1" : first); }, keepLook = on => { fell = false; stored(s => s.setItem(LOOK, on ? "1" : "0")); return on; };
document.addEventListener("visibilitychange", () => { if (document.hidden) trying(false); });   // closed, left or put aside while it was made: that is no fall

/** Asks the server to mesh a file: ?path= a project file, ?file= a post's file. Resolves to { key, f, triangles, missing, ... }. */
export function mesh(q, signal) {
  return fetch(API + "model3d?" + new URLSearchParams(q), { cache: "no-store", signal }).then(said);
}
/** The address a drawn file is read from. */
export const glbUrl = r => API + "glb?" + new URLSearchParams({ key: r.key, f: r.f });
// A board opened again: its file is read while the server still looks whether the board changed, since mostly it didn't. The browser has the file from last time.
// drawnAs: which file each board was drawn from last. early: the file being read, for the viewer that opens next; one that turns out old is dropped.
const drawnAs = new Map(); let early = null;
export async function boardMesh(q, signal) {
  const id = JSON.stringify(q), src = drawnAs.get(id), stop = new AbortController(), end = () => stop.abort(); let mine = null;
  if (src && !signal?.aborted) { signal?.addEventListener("abort", end, { once: true }); mine = early = { src, data: fetch(src, { signal: stop.signal }).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null) }; }
  const drop = () => { end(); if (early === mine) early = null; };
  try { const r = await mesh(q, signal), now = glbUrl(r); drawnAs.delete(id); drawnAs.set(id, now); if (drawnAs.size > 50) drawnAs.delete(drawnAs.keys().next().value); if (mine && now !== src) drop(); return r; }
  catch (e) { if (mine) drop(); throw e; }
}

/** Comments pinned to a design's parts, and the parts ticked in its Parts tab. doc: "path:<its path from home>", files/<post id>/<name> for a file in a post. */
export function notesApi(doc) {
  const ask = body => fetch(API + "notes", { method: "POST", headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: JSON.stringify({ doc, ...body }) }).then(said), call = body => ask(body).then(r => r.notes || []), boxes = body => ask(body).then(r => r.ticks || {});
  return { list: () => call({ do: "list" }), add: n => call({ do: "add", ...n }), act: (id, what, text, reply) => call({ do: what, id, text, reply }), sent: (ids, to) => call({ do: "sent", ids, to }),
    ticks: () => boxes({ do: "list" }), tick: ({ kind, set, lines }) => boxes({ do: "tick", kind, set, lines }) };
}

/** The conversation a design was opened from: the item's own, else the chat the page shows. */
export const threadOf = it => (it && it.thread) || ((m => m && decodeURIComponent(m[1]))(/^#comms\/([^/?]+)/.exec(location.hash)) || null);

/** Send, under a design's comments list: the open comments not sent yet go to this conversation's agent as one post, under the hood,
 *  as the file preview's notes do (markup.js). Pinning alone only keeps a comment on the design; the person, 121719546fd2:
 *  "how am i supposed to send the comment". The server marks what went (do: "sent"); an edit or a reopen makes it due again.
 *  With no chat open the person picks one here (chats.js). called(n): the parts in a region, for the agent's words.
 *  → { node, paint(notes), send() }; onSent(notes) gets the list back. send() is the button's own act, for Ctrl+Enter in a comment box. */
export function sendRow({ api, name, path, thread, onSent, called = () => null }) {
  const node = h("div", { class: "m3d-send" });
  let C = null; import("./chats.js").then(m => { C = m; if (notes.length) paint(); }).catch(() => {});   // the chats, and whether this sign-in may post
  const to = () => thread() || (C && C.chosen(path || name)) || "";
  // held: posted to the chat here but the server didn't mark them sent; they stay off due() so Send can't post them twice (design pass 1218 #4)
  let notes = [], busy = false, said = "", bad = false, backs = 0; const held = new Set();   // backs: how many answers were in when the last send went
  const due = () => notes.filter(n => n.status !== "done" && !n.sent && !held.has(n.id));
  const place = n => n.view === "sch" ? "schematic" + (n.sheet ? " sheet " + n.sheet : "") + (n.at ? ` at (${n.at.map(v => +v.toFixed(2)).join(", ")}) mm` : "")
    : n.view === "board" ? "board" + (n.sheet ? " in " + n.sheet : "") + (n.at ? ` at (${n.at.map(v => +v.toFixed(2)).join(", ")}) mm` : "")
    : n.view === "chip" ? "layout" + (n.at ? ` at (${n.at.map(v => +v.toFixed(3)).join(", ")}) µm` : "") : n.view === "plot" ? "plot" + (n.sheet ? " " + n.sheet : "") + (n.at ? ` at x = ${+n.at[0].toPrecision(6)}, y = ${+n.at[1].toPrecision(6)}` : "") : "3D model";
  async function send() {
    const ns = due(), th = to(); if (!ns.length || !th || busy || C && !C.maySend()) return;
    busy = true; said = ""; bad = false; paint();
    try {
      const [{ agentOf }, { post }, chats] = await Promise.all([import("./markup.js"), import("../core/store.js"), import("./chats.js")]);
      C = chats; if (!C.maySend()) { busy = false; paint(); return; }
      const fresh = th === C.NEW, who = fresh ? null : agentOf(th);
      const again = n => { const rs = n.replies || [], i = rs.findLastIndex(r => r.by); return rs.slice(i + 1).map(r => `\n   ${i < 0 ? "And" : "Reply"}: ${r.text}`).join(""); };   // what the person added since the last answer
      const msg = (who ? "@" + who + " " : "") + `Comments on ${name}${path ? " (" + path + ")" : ""}, pinned in the design viewer:\n\n` +
        ns.map(n => { const t = titleOf(n, called); return `${n.id}. ${t ? t + (t !== n.target ? " (" + n.target + ")" : "") + ", " : ""}${place(n)}${n.on ? ", on " + revOf(n.on) : ""}: ${n.text}${again(n)}`; }).join("\n\n") +
        (path ? `\n\nAnswer each one under its pin, the words on standard input. Add --fixed once the fix is saved.\n\n\`\`\`\npython3 ~/modules/dash/designs.py answer ${/\s/.test(path) ? `"${path}"` : path} NUMBER\n\`\`\`` : "");   // in a fence: the chat's Links leave it out
      const r = await post("/api/post", { text: msg, thread: fresh ? null : th });
      if (fresh && r && r.thread) C.choose(path || name, r.thread);   // what is said later goes to the same chat
      let x; try { x = await api.sent(ns.map(n => n.id), who || ""); }
      catch (e) { for (const n of ns) held.add(n.id); said = tr("Sent to the chat; couldn't mark them sent") + ": " + tr(e.message || String(e)); bad = true; busy = false; paint(); return; }
      said = tr(ns.length === 1 ? "Comment sent" : ns.length + " comments sent") + (who ? " " + tr("to") + " " + who : "");
      busy = false; backs = answers(x); onSent(x); return;
    } catch (e) { said = tr("Couldn't send") + ": " + tr(e.message || String(e)); bad = true; }
    busy = false; paint();
  }
  const answers = ns => ns.reduce((k, n) => k + (n.replies || []).filter(r => r.by).length, 0);
  /** Which chat the comments go to, when the design wasn't opened from one. */
  function pick(th) {
    const all = C.chatsFor(path || name), row = c => h("option", { value: c.th }, c.title), near = all.filter(c => c.about), rest = all.filter(c => !c.about);
    if (th && th !== C.NEW && !all.some(c => c.th === th)) near.unshift({ th, title: C.titleOf(th) });
    const s = h("select", { class: "m3d-sel m3d-to", "aria-label": "Chat to send to" }, th ? null : h("option", { value: "" }, "Choose a chat"),
      near.length ? h("optgroup", { label: "About this project" }, near.map(row)) : null, rest.length ? h("optgroup", { label: "Recent chats" }, rest.map(row)) : null, h("option", { value: C.NEW }, "A new chat"));
    s.value = th; s.addEventListener("change", () => { C.choose(path || name, s.value); paint(); node.querySelector("select")?.focus(); }); return h("label", { class: "m3d-pick" }, h("span", null, "Send to"), s);
  }
  function paint(ns) {
    // Something waits to go, or an answer came in, since the last send: the old "Comment sent" goes.
    if (ns) { const was = new Set(notes.map(n => n.id)); notes = ns; if (!busy && (due().some(n => !was.has(n.id)) || said && !bad && (due().length || answers(ns) !== backs))) { said = ""; bad = false; } }
    const k = due().length, own = thread(), th = to(), may = !C || C.maySend();
    const b = h("button", { type: "button", class: "m3d-b m3d-go m3d-sendb", title: own ? "Sends them to the agent in this chat" : "Sends them to the chat you chose" },
      busy ? tr("Sending…") : own ? tr(k === 1 ? "Send comment to the chat" : "Send " + k + " comments to the chat") : tr(k === 1 ? "Send comment" : "Send " + k + " comments"));
    b.disabled = busy || !k || !th; b.addEventListener("click", send);
    const line = said ? h("p", { class: "meta m3d-sent" + (bad ? " bad" : ""), role: bad ? "alert" : "status" }, said)
      : k && !may ? h("p", { class: "meta m3d-sent" }, "This sign-in can comment here but can't send to a chat.")
      : k ? h("p", { class: "meta m3d-sent m3d-due" }, tr(k === 1 ? "Pinned, not sent yet: the agent sees it when you press Send." : "Pinned, not sent yet: the agent sees them when you press Send."))
      : notes.some(n => n.sent) && !countOf(notes).back ? h("p", { class: "meta m3d-sent" }, tr("Every open comment has been sent.")) : null;
    if (node.contains(document.activeElement) && document.activeElement.tagName === "SELECT" && ns && k && may) { b.replaceWith(); node.querySelector(".m3d-sendb")?.replaceWith(b); return; }   // the list is open under a finger: it stays as it is
    node.replaceChildren(...[(k || busy) && may && !own && C ? pick(th) : null, (k || busy) && may ? b : null, line].filter(Boolean));
    node.hidden = !node.childNodes.length;
  }
  return { node, paint, send };
}

const VIEWS = [["Fit", null, "Fit the whole model (F)"], ["Top", [0, 1, 0.0001]], ["Front", [0, 0, 1]], ["Side", [1, 0, 0]], ["Below", [0, -1, 0.0001]]];

/** A viewer for one GLB: { node, tools, reset, key, select }. opts: name, info (a line under it), big (no extras for ~1 M triangles),
 *  doc (notes id; no comments without it), onPick(name) when a part is clicked,
 *  onNote(note) to open a board or schematic comment in its own tab (else it only picks the part here),
 *  rev() the design's revision on the screen (design.js st.at), onRev(id) and onCompare(older, newer | null) to show others (notelist.js),
 *  onAim(on) when commenting is turned on or off (+ Comment or C), from: another viewer's at(), to open looking from the same place.
 *  room: the frame's drawer (design.js), which shows one of its rooms at a time. ready resolves when the model is drawn, or can't be.
 *  real() asks for what a board's Real look is drawn with (cad.py pcb_real); realFirst: it comes on by itself, unless the person turned it off before. */
export function viewer(src, { name = "", info = "", big = false, doc = "", thread = () => threadOf(null), onPick = null, onNote = null, onAim = null, from = null, rev = () => "", onRev = null, onCompare = null, room = null, real = null, realFirst = false } = {}) {
  const canvas = h("canvas", { class: "m3d-cv", tabindex: "0", "aria-label": "3D model of " + name });
  const pins = h("div", { class: "m3d-pins" });
  const bar = h("div", { class: "m3d-prog" }, h("i"));
  const card = h("div", { class: "m3d-card", hidden: "" });
  const tree = h("div", { class: "m3d-side m3d-tree", hidden: "" });
  const notesEl = h("div", { class: "m3d-side m3d-notes", hidden: "" });
  const hint = h("div", { class: "m3d-hint", hidden: "" });
  const rule = h("div", { class: "ev-ruler", hidden: "" });
  const state = h("div", { class: "m3d-state", role: "status" });   // what isn't as the file has it: parts hidden, the model cut
  const stage = h("div", { class: "m3d-stage" }, canvas, rule, pins, bar, tree, notesEl, state, card, hint);
  const status = h("p", { class: "m3d-status meta" }, "Drawing it…");
  const node = h("div", { class: "m3d" }, stage, status);
  // The line under the stage. how: it is only how the view is used, so in the engineering views (design.css) it goes once the model is touched.
  const say = (text, how = false) => { status.textContent = text; status.toggleAttribute("data-how", how); };
  stage.addEventListener("pointerdown", () => { node.dataset.used = ""; }, { once: true });
  const B = (label, title, fn, extra = {}) => { const b = h("button", { type: "button", class: "m3d-b", title: title || label, ...extra }, label); b.addEventListener("click", fn); return b; };
  const X = fn => { const b = h("button", { type: "button", class: "cad-ib", title: "Close", "aria-label": "Close" }, icon("close")); b.addEventListener("click", fn); return b; };
  const api = { ready: false };
  const tools = [];
  const later = [];   // calls made before three.js is in
  const call = (f, ...a) => api.ready ? api[f](...a) : later.push([f, a]);
  const looks = () => VIEWS.map(([label, dir, title]) => B(label, title || "Look from " + label.toLowerCase(), () => call("look", dir), { class: "m3d-b" + (dir ? " m3d-v" : "") }));
  tools.push(...looks());
  const partsB = B("Parts", "The parts tree", () => call("side", "tree"), { "aria-pressed": "false" });
  const notesB = doc ? B("Comments", "Comments pinned to parts", () => call("side", "notes"), { "aria-pressed": "false" }) : null;
  const addB = doc ? B("+ Comment", "Comment on the model (C)", () => call("comment"), { "aria-pressed": "false", class: "m3d-b dgn-add" }) : null;
  let wantReal = !!real && (from ? from.real : wantsLook(realFirst)), asked = null;   // wantReal stays when the look can't be made, so the next save tries again. The button says whether it is on, or on its way
  const askReal = () => asked ||= Promise.all([import("./reallook.js"), real(), import("./traced.js")]), realOn = on => realB.setAttribute("aria-pressed", String(on));
  const realB = real ? B("Real look", "See the board as it would look on your desk", () => { wantReal = keepLook(realB.getAttribute("aria-pressed") !== "true"); realOn(wantReal); call("real", true); }, { "aria-pressed": String(wantReal) }) : null;
  const moveB = B("Move", "Drag the selected part to move it (M)", () => call("moveMode"), { "aria-pressed": "false", disabled: "" });
  const ruleB = B("Measure", "Measure between two points (R)", () => call("measure"), { "aria-pressed": "false" });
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
  // Comments stays out, as in every other view. In a narrow panel the four views go in More instead (model3d.css).
  const menu = h("div", { class: "m3d-menu", role: "group", "aria-label": "More 3D tools", hidden: "" },
    h("div", { class: "m3d-mrow m3d-vrow" }, ...looks().slice(1)),
    h("div", { class: "m3d-mrow" }, partsB, ruleB, moveB, resetB),
    h("label", { class: "m3d-mrow m3d-lab" }, h("span", {}, "Explode"), ex),
    h("div", { class: "m3d-mrow m3d-lab" }, h("span", {}, "Section"), secAxis, sec, secFlip));
  const moreB = B("More", "Parts, measure, explode and section", () => setMenu(menu.hidden), { class: "m3d-b m3d-more", "aria-expanded": "false", "aria-haspopup": "true" });
  const setMenu = on => { menu.hidden = !on; moreB.setAttribute("aria-expanded", String(on)); };
  // A tool that opens something closes the menu; the sliders, the plane and Flip leave it open to be used again.
  for (const b of [partsB, ruleB, moveB, resetB]) b.addEventListener("click", () => setMenu(false));
  const away = e => { if (!menu.hidden && !moreW.contains(e.target)) setMenu(false); };
  const moreW = h("span", { class: "m3d-morew" }, moreB, menu);
  moreW.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { e.stopPropagation(); setMenu(false); moreB.focus(); } });
  moreW._shut = () => { setMenu(false); moreB.focus(); };   // Escape with the focus anywhere else in the panel (ui/preview.js)
  document.addEventListener("pointerdown", away, true);
  if (real) tools.push(realB);
  if (doc) tools.push(notesB, addB);
  tools.push(moreW);

  const inHand = early && early.src === src ? early.data : null; if (inHand) early = null;   // read already (boardMesh)
  let dead = false, drawn; const ready = new Promise(r => { drawn = r; });
  const watch = setInterval(() => { if (api.ready && !node.isConnected) destroy(); }, 3000);
  /** Gives the drawing back: the frame calls it once another is shown in its place, or the panel went on to something else. */
  function destroy() { if (dead) return; dead = true; clearInterval(watch); document.removeEventListener("pointerdown", away, true); if (api.dispose) api.dispose(); drawn(); }
  if (wantReal) askReal().catch(() => {});   // while the model loads, so the plain view shows for as short as can be
  loadLib().then(L => build(L)).catch(e => { say(tr("The 3D viewer didn't load:") + " " + (e.message || e)); clearInterval(watch); drawn(); });

  function build(L) {
    if (dead) return;
    const { T, GLTFLoader, OrbitControls, TransformControls } = L, { renderer, scene, dispose: put } = stand(L, canvas, big ? 1.5 : 2);
    renderer.localClippingEnabled = false;
    const camera = new T.PerspectiveCamera(35, 1, 0.001, 1000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.15; controls.screenSpacePanning = true;
    const tc = new TransformControls(camera, canvas); tc.setSize(0.8);
    const tcHelper = tc.getHelper(); scene.add(tcHelper); tcHelper.visible = false; tc.enabled = false;
    const clip = new T.Plane(new T.Vector3(1, 0, 0), 0);
    const ray = new T.Raycaster();
    const v3 = new T.Vector3(), box = new T.Box3();

    let model = null, parts = [], json = null, assoc = null, center = new T.Vector3(), size = 1, thin = 1;
    let deep = [0.01, 100], ball = 1; const lift = { value: 0 };   // for planes(): how near and far the view last framed can see, the radius of the ball around the whole model, how far the dark lines come forward
    let sel = null, hov = null, explodeK = 0, moving = false, commenting = false, notes = [], noteSel = 0, flip = false;
    let asking = null;   // the open comment box: { f, o, at, box }
    let measuring = false, ruler = [], near = null;   // the points measured between, and the one under the pointer
    let edges = null;    // the dark lines along the parts' edges, one material for all of them
    let need = true;
    const render = () => { need = true; };

    const title = fileTitle(name);
    // ---- names: the GLB's own (GLTFLoader strips "[]:." from them), an instance takes its parent's ----
    const raw = o => { const a = assoc && assoc.get(o); const n = a && a.nodes !== undefined && json.nodes[a.nodes]; return (n && n.name) || o.name || ""; };
    const label = o => { let x = o; while (x && x !== model && !(x.userData.m3dName || !instName(raw(x)))) x = x.parent; return x && x !== model ? x.userData.m3dName || raw(x) : raw(o); };
    // A piece with only an instance name (KiCad's board layers, "=>[0:1:1:62]") is named by its mesh: "lite-main_soldermask" → "Board soldermask".
    const meshName = o => { let n = ""; o.traverse(m => { const a = !n && m.isMesh && assoc && assoc.get(m); if (a && a.meshes !== undefined) n = (json.meshes[a.meshes] || {}).name || ""; }); return n; };
    const nameOf = (o, seen) => {
      let n = label(o);
      if (instName(n)) { const w = meshName(o), m = instName(w) ? "" : w, k = m.replace(/^.*_(?=[^_]+$)/, ""); n = !m ? "Part" : /^pcb$/i.test(k) ? "Board" : m !== k ? "Board " + k : m; }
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
      if (parts.length === 1 && parts[0].name === "Part" && title) parts[0].name = parts[0].o.userData.m3dName = title;   // a file with one part and no name for it: the file's own
      model.updateMatrixWorld(true);
      box.setFromObject(model); box.getCenter(center); const s = box.getSize(new T.Vector3()); size = Math.max(s.x, s.y, s.z) || 1; ball = s.length() / 2 || size / 2;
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
      const dist = standOff(camera, r);
      controls.target.copy(c); camera.position.copy(c).addScaledVector(d, dist);
      deep = [Math.max(dist / 1000, 1e-5), dist * 100]; controls.update(); render();
    }
    /** Near and far, right before each drawing: as tight around the model as they go. A board's green lies 0.015 mm over its copper, and with the wide pair one step of
     *  depth is more than that, so copper came through in specks. The dark lines come four of the wide pair's steps forward, so a track's still show through the green over it.
     *  The wide pair stays while parts are away from their places, and in the real look, which takes a new pair for a move. */
    function planes() {
      const snug = !(look && look.on) && !moving && !explodeK && !parts.some(p => p.moved.lengthSq()), d = camera.position.distanceTo(center), R = ball * 1.02;
      const [n, f] = snug ? [Math.max(d - R, T.MathUtils.clamp(camera.position.distanceTo(controls.target) / 20, ball / 1e5, ball / 400)), d + R] : deep;
      lift.value = snug ? n * f / (f - n) / (standOff(camera, ball) / 1000) / 2 ** 21 : 0;
      if (camera.near !== n || camera.far !== f) { camera.near = n; camera.far = f; camera.updateProjectionMatrix(); }
    }

    // ---- picking ----
    const ndc = e => { const r = canvas.getBoundingClientRect(); return new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
    const shown = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    const cut = p => renderer.localClippingEnabled && clip.distanceToPoint(p) < 0;
    function hit(e) {
      if (!model) return null;
      ray.setFromCamera(ndc(e), camera);
      for (const x of ray.intersectObject(model, true)) {
        if (!shown(x.object) || cut(x.point)) continue;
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
      if (measuring) { if (x) { ruler = ruler.length === 1 ? [ruler[0], corner(x, e)] : [corner(x, e)]; near = null; drawRule(); } return; }
      if (doc && (commenting || e.shiftKey)) { if (x) askNote(x); return; }   // commenting stays on until a comment is kept, or C, the button or Escape
      choose(x ? partOf(x.object) : null, true);
    });
    canvas.addEventListener("dblclick", e => { if (measuring) return; const x = hit(e); if (x) frame(partOf(x.object)); });
    canvas.addEventListener("pointermove", e => {
      if (e.buttons || big && parts.length > 400) return;
      clearTimeout(hoverT);
      if (measuring) { hoverT = setTimeout(() => { const x = ruler.length < 2 && hit(e); near = x ? corner(x, e) : null; drawRule(); }, 16); return; }
      hoverT = setTimeout(() => { const x = hit(e), o = x ? partOf(x.object) : null; if (o !== hov) { hov = o; repaint(); canvas.title = o ? label(o) : ""; } }, 40);
    });
    canvas.addEventListener("pointerleave", () => { clearTimeout(hoverT); if (near) { near = null; drawRule(); } if (hov) { hov = null; repaint(); } });

    const held = () => node.toggleAttribute("data-sel", !!sel || measuring);   // Escape lets go of these before it closes anything (ui/preview.js)
    function choose(o, fromModel) {
      sel = o || null; repaint();
      moveB.disabled = !sel; if (!sel && moving) moveMode(false);
      if (moving && sel) tc.attach(sel);
      showCard(); markTree(); held();
      if (sel && fromModel && onPick) onPick(label(sel));
    }
    function showCard() {
      if (!sel) { card.hidden = true; return; }
      box.setFromObject(sel); const s = box.getSize(new T.Vector3()).multiplyScalar(1000);
      const nn = notes.filter(x => x.target === label(sel) && x.status !== "done").length;
      card.replaceChildren(
        h("b", {}, label(sel)),
        h("span", { class: "meta" }, `${mm(s.x)} × ${mm(s.z)} × ${mm(s.y)} mm`),
        h("span", { class: "m3d-card-b" },
          B("Fit", "Zoom to this part", () => frame(sel)), B("Hide", "Hide this part (H)", () => hide(sel)), B("Isolate", "Show only this part (I)", () => isolate(sel)),
          ...(doc ? [B(nn ? `Comment (${nn})` : "Comment", "Pin a comment on this part", () => startNote(sel))] : [])));
      card.hidden = false;
    }

    // ---- hide, isolate, show all ----
    const hide = o => { keep(); o.visible = false; if (o === sel) choose(null); seen(); };
    const isolate = o => { keep(); const mine = partOf(o); for (const p of parts) p.o.visible = p.o === mine; if (o !== mine) mine.traverse(x => { if (x !== mine && !inside(x, o) && !inside(o, x)) x.visible = false; }); seen(); frame(o); };
    const showAll = () => { if (off().length) keep(); model.traverse(x => { x.visible = true; }); seen(); };
    const inside = (o, up) => { for (let x = o; x; x = x.parent) if (x === up) return true; return false; };
    /** What is hidden, each once: not what is inside something hidden. */
    function off(o = model, out = []) { for (const c of o.children) c.visible ? off(c, out) : out.push(c); return out; }
    const seen = () => { markTree(); sayState(); render(); };

    // ---- undo: what was hidden and where each part was, kept before a change. whole: the sliders too, for Reset parts ----
    const past = [], ahead = [];
    const now = whole => ({ off: off(), moved: parts.map(p => p.moved.clone()), ...(whole ? { ex: ex.value, sec: [secAxis.value, sec.value, flip] } : {}) });
    function keep(whole) { past.push(now(whole)); if (past.length > 60) past.shift(); ahead.length = 0; }
    function undo(from = past, to = ahead) {
      const s = from.pop(); if (!s) return; to.push(now(!!s.sec));
      model.traverse(x => { x.visible = true; }); for (const o of s.off) o.visible = false;
      parts.forEach((p, i) => p.moved.copy(s.moved[i]));
      if (s.sec) { ex.value = s.ex; explodeK = (+s.ex / 100) ** 2; setSection(...s.sec); }
      for (const p of parts) place(p);
      dropRule(); if (sel && !shown(sel)) choose(null); else showCard(); seen();
    }

    // ---- what the model doesn't show as the file has it, said on the model ----
    function sayState() {
      const n = off().length, a = AXES[secAxis.value], line = (text, label, title, fn) => h("div", { class: "m3d-st" }, h("span", {}, text), B(label, title, fn));
      const ax = a && span(a[0]);
      state.replaceChildren(...(n ? [line(tr(`${n} part${n === 1 ? "" : "s"} hidden`), "Show all", "Show every part", showAll)] : []),
        ...(a ? [line(`${tr("Cut at")} ${secAxis.value.toUpperCase()} ${long((ax[1] - ax[0]) * +sec.value / 1000)} ${tr("of")} ${long(ax[1] - ax[0])} mm`, "Turn off", "Show the whole model again", () => { setSection("", sec.value, flip); })] : []));
    }
    const span = i => { box.setFromObject(model); return [box.min.getComponent(i), box.max.getComponent(i)]; };

    // ---- the parts tree ----
    const q = h("input", { type: "search", class: "m3d-q", placeholder: "Find a part", "aria-label": "Find a part" });
    const list = h("ul", { class: "m3d-list" });
    const treeHead = h("div", { class: "m3d-side-h" }, h("b", {}, "Parts"), h("span", { class: "meta m3d-count" }), B("Show all", "Show every part", showAll), X(() => side("tree")));
    tree.append(treeHead, q, list);
    q.addEventListener("input", () => fillTree());
    function kidsOf(o) { return o.children.filter(c => !c.userData.edge && (!c.isMesh || c.name)).filter(c => !(c.isMesh && instName(raw(c)))); }
    function row(o, depth) {
      const kids = kidsOf(o).filter(c => c.children.length || !instName(raw(c)));
      const li = h("li", { class: "m3d-li", "data-d": depth });
      const eye = h("input", { type: "checkbox", class: "m3d-eye", title: "Shown", "aria-label": "Show " + label(o) });
      eye.checked = o.visible; eye.addEventListener("change", () => { keep(); o.visible = eye.checked; if (!eye.checked && sel === o) choose(null); seen(); });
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
    // One of the two at a time, in the frame's drawer when there is one. Shown again it is filled afresh: the board and schematic tabs add to the same comments.
    function side(which) {
      const [el, b, other] = which === "tree" ? [tree, partsB, notesEl] : [notesEl, notesB, tree], on = el.hidden;
      const set = v => { el.hidden = !v; b.setAttribute("aria-pressed", String(v)); };
      if (on && !other.hidden) side(which === "tree" ? "notes" : "tree");
      set(on); if (room) on ? room.open(which === "tree" ? "parts" : "comments", () => set(false)) : room.close(which === "tree" ? "parts" : "comments");
      if (on) { (which === "tree" ? fillTree : fillNotes)(); if (which !== "tree") loadNotes(); }
    }

    // ---- explode and move ----
    function explode(k) { explodeK = k * k; for (const p of parts) place(p); dropRule(); render(); }
    // On letting go of the slider: zoom out, keeping the angle, if the spread parts no longer fit the view.
    function fitOut() {
      box.setFromObject(model); if (box.isEmpty()) return;
      const c = box.getCenter(new T.Vector3()), r = box.getSize(new T.Vector3()).length() / 2;
      if (camera.position.distanceTo(c) < standOff(camera, r) * 0.9) frame(null);
    }
    function moveMode(on = !moving) {
      if (on && measuring) measure(false);
      moving = on && !!sel; moveB.setAttribute("aria-pressed", String(moving));
      tc.enabled = moving; tcHelper.visible = moving;
      if (moving) tc.attach(sel); else tc.detach();
      render();
    }
    tc.addEventListener("dragging-changed", e => { controls.enabled = !e.value; if (e.value) { keep(); dropRule(); } });
    tc.addEventListener("objectChange", () => {
      const p = tc.object && tc.object.userData.part;
      if (p) p.moved.copy(p.o.position).sub(p.p0).addScaledVector(p.dir, -explodeK);
      render();
    });
    tc.addEventListener("change", render);
    function resetParts() {
      const apart = explodeK > 0; keep(true); ex.value = "0"; explodeK = 0; for (const p of parts) { p.moved.set(0, 0, 0); place(p); } model.traverse(x => { x.visible = true; });
      setSection("", 500, false); dropRule(); showCard(); seen(); if (apart) fitOut();   // the view had moved out to hold the parts
    }

    // ---- section ----
    const setSection = (axis, at, turned) => { secAxis.value = axis; sec.value = at; flip = turned; sec.disabled = secFlip.disabled = !axis; section(axis, +at / 1000); };
    function section(axis, t, doFlip) {
      if (doFlip) flip = !flip;
      renderer.localClippingEnabled = !!axis;
      const mats = new Set(); model.traverse(m => { if (m.isMesh) for (const x of [].concat(m.userData.m0 || m.material, m.material)) mats.add(x); });
      for (const t2 of tint.values()) for (const x of Object.values(t2)) mats.add(x);
      for (const x of mats) { if (x.userData.side0 === undefined) x.userData.side0 = x.side; x.clippingPlanes = axis ? [clip] : null; x.side = axis ? T.DoubleSide : x.userData.side0; x.needsUpdate = true; }
      if (edges) { edges.clippingPlanes = axis ? [clip] : null; edges.needsUpdate = true; }
      if (axis) {
        const [i, way] = AXES[axis], [lo, hi] = span(i), at = way > 0 ? lo + (hi - lo) * t : hi - (hi - lo) * t, side = flip ? way : -way;
        const n = new T.Vector3(); n.setComponent(i, side); clip.set(n, -side * at);   // it keeps the lower end of the axis, or the upper one once flipped
      }
      sayState(); render();
    }

    // ---- the Real look (reallook.js): made the first time it is wanted. It dresses the same parts, so picking, moving, hiding and cutting them go on working ----
    // The plain view stays until it is ready. When it comes by itself (a board opened, a newer save) nothing is said, not even that it couldn't be made; after a press both are.
    let look = null, making = null, more = false, rays = null, told = null, word = null;   // told: the line that stood under the view before this look's own, word
    const tell = w => { if (status.textContent !== word) told = [status.textContent, status.hasAttribute("data-how")]; say(word = w); };
    const untold = () => { if (told && status.textContent === word) say(...told); told = word = null; };
    function realLook(press = false) {
      if (look) return dress(); if (!wantReal) return untold();
      if (press) tell(tr("Making the real look. The first time takes a few seconds."));
      if (making) return; trying(true);
      making = makeLook().then(() => { if (!dead) { dress(); untold(); } }).catch(e => {
        if (dead) return; if (look) look.dispose(); look = rays = asked = null; realOn(false); repaint(); console.info("the Real look didn't come:", e);
        if (told) tell(tr("The real look didn't come:") + " " + (e.message || e));
      }).finally(() => { making = null; setTimeout(trying, 4000, false); });   // once it has been drawn a while: that takes memory too
    }
    async function makeLook() {
      const [m, face, { traced }] = await askReal(); if (dead) return;
      let l; for (const p of parts) p.o.position.copy(p.p0);   // made with every part in its place, then each goes back to where it was
      try { l = m.realLook({ T, renderer, scene, camera, model, kind: o => { const k = /_(copper|pad|via|silkscreen|soldermask|PCB)(?:_\d+)?$/.exec(meshName(o)); return k && instName(raw(o.parent || o)) ? k[1] : null; }, face, small: touch() }); } finally { parts.forEach(place); model.updateMatrixWorld(true); }
      if (!l || !await l.ready) { if (l) l.dispose(); throw new Error(tr("a picture of the board is missing")); }
      if (dead) return l.dispose(); look = l;
      if (face.ray) rays = traced({ canvas, ask: face.ray, view: seenFrom, levels: m.LEVELS, hold: () => { controls.enableDamping = false; controls.update(); controls.enableDamping = true; } });
    }
    function dress() {
      if (look.on === wantReal) return;
      look.set(wantReal); if (edges) edges.visible = !wantReal; canvas.toggleAttribute("data-real", wantReal);
      repaint(); section(secAxis.value, +sec.value / 1000);
    }
    /** Where the look is seen from, as cad.py pcb_ray takes it: the picture's size, then the eye and what it looks at. "": the look is off, or the board isn't as its file has it. */
    function seenFrom() {
      if (!look.on || sel || explodeK || secAxis.value || parts.some(p => p.moved.lengthSq()) || off().length) return "";
      const { width: w, height: H } = canvas, k = Math.min(1, Math.sqrt(2.4e6 / (w * H)));   // 2.4 million pixels are enough: more take longer and hardly show
      return [Math.round(w * k), Math.round(H * k), ...[camera.position, controls.target].flatMap(p => [p.x, p.y - look.mid.y, p.z].map(v => (v * 1000).toFixed(4)))].join();
    }

    // ---- the dark lines along the edges, made after the first picture ----
    function drawEdges() {
      const lines = new T.LineBasicMaterial({ color: 0x15181d, transparent: true, opacity: 0.55, clippingPlanes: renderer.localClippingEnabled ? [clip] : null, visible: !(look && look.on) });
      lines.onBeforeCompile = s => { s.uniforms.lift = lift; s.vertexShader = "uniform float lift;\n" + s.vertexShader.replace("#include <project_vertex>", "$&\n\tgl_Position.z -= lift * gl_Position.w;"); };
      if (edgeLines(T, model, lines, { drawn: render, done: () => { if (!dead) node.dataset.edges = ""; }, over: () => dead })) edges = lines;
    }

    // ---- measure: two points on the model. A press near a corner takes the corner ----
    const onScreen = p => { v3.copy(p).project(camera); return v3.z > 1 ? null : [(v3.x + 1) / 2 * canvas.clientWidth, (1 - v3.y) / 2 * canvas.clientHeight]; };
    function corner(x, e) {
      const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, a = x.object.geometry.attributes.position, reach = 12;
      const px = 2 * x.distance * Math.tan(camera.fov * Math.PI / 360) / (canvas.clientHeight || 1), q = new T.Vector3(); let best = reach, at = x.point.clone();
      const look = i => {
        q.fromBufferAttribute(a, i); x.object.localToWorld(q); if (q.distanceTo(x.point) > reach * 3 * px || cut(q)) return;
        const s = onScreen(q); if (!s) return;
        const d = Math.hypot(s[0] - mx, s[1] - my) + Math.max(0, q.distanceTo(camera.position) - x.distance) / px / 4;   // of two on one spot, the one in front
        if (d < best) { best = d; at = q.clone(); }
      };
      if (a.count <= 60000) for (let i = 0; i < a.count; i++) look(i); else if (x.face) [x.face.a, x.face.b, x.face.c].forEach(look);
      return at;
    }
    function measure(on = !measuring) {
      if (on === measuring) return;
      if (on) { if (commenting) comment(false); if (asking) asking.f._shut(); if (moving) moveMode(false); choose(null); if (hov) { hov = null; repaint(); } canvas.title = ""; canvas.focus({ preventScroll: true }); }
      measuring = on; ruler = []; near = null; ruleB.setAttribute("aria-pressed", String(on)); canvas.classList.toggle("m3d-rule", on); pins.classList.toggle("m3d-thru", on); drawRule(); held();   // a press on a pin is a point too
    }
    const dropRule = () => { if (ruler.length) { ruler = []; near = null; drawRule(); } };   // the parts it was on have moved
    function drawRule() {
      rule.hidden = !measuring; if (!measuring) return;
      const [a, b = near] = ruler.length ? ruler : [near], p = a && onScreen(a), q = ruler.length && b && onScreen(b), end = (s, live) => h("i", { class: "ev-end", ...(live ? { "data-live": "" } : {}), style: `left:${s[0]}px;top:${s[1]}px` });
      const words = ruler.length === 2 ? null : h("span", { class: "ev-say" }, tr(ruler.length ? "Now the second point" : touch() ? "Tap the first point" : "Press the first point"));
      if (!p || !q) { rule.replaceChildren(...[p && end(p, !ruler.length), words].filter(Boolean)); return; }
      const d = b.clone().sub(a), along = Object.entries(AXES).map(([k, [i]]) => `${k.toUpperCase()} ${long(Math.abs(d.getComponent(i)))}`).join("  ");
      rule.replaceChildren(...[h("i", { class: "ev-line", style: `left:${p[0]}px;top:${p[1]}px;width:${Math.hypot(q[0] - p[0], q[1] - p[1])}px;transform:rotate(${Math.atan2(q[1] - p[1], q[0] - p[0])}rad)` }), end(p), end(q, ruler.length < 2),
        h("span", { class: "ev-len", style: `left:${(p[0] + q[0]) / 2}px;top:${(p[1] + q[1]) / 2}px` }, h("b", null, long(d.length()) + " mm"), h("span", null, along)), words].filter(Boolean));
    }

    // ---- comments ----
    const nApi = doc ? notesApi(doc) : null;
    const took = n => { noteSel = stillPicked(noteSel, notes, n); notes = n; drawPins(); fillNotes(); showCard(); };   // a new list, from here or from the server
    const nl = noteList({ here: "3d", api: () => nApi, notes: () => notes, set: took, sel: id => { if (id !== undefined) pickNote(id); return noteSel; }, open: n => openNote(n.id), send: () => sendAll(),
      fail: e => { say(tr("That didn't save:") + " " + (e.message || e)); }, gone: n => (n.view || "3d") === "3d" && !!n.target && !findPart(n.target), rev: onRev, compare: onCompare,
      empty: finger => finger ? "No comments yet. Tap a part and press Comment, or + Comment and tap a part." : "No comments yet. Select a part and press Comment, or + Comment and click a part.", doc });
    const nHead = h("div", { class: "m3d-side-h" }, h("b", {}, "Comments"), B("+ Comment", "Click a part to pin a comment on it", () => startNote(sel)), X(() => side("notes")));
    const nSend = nApi ? sendRow({ api: nApi, name, path: doc.startsWith("path:") ? doc.slice(5) : "", thread, onSent: took }) : null;
    notesEl.append(nHead, nl.node, ...(nSend ? [nSend.node] : []));
    let left = doc && draftOf(doc + " 3d");   // a comment half-written when the panel closed: its box again, on its part
    function resume() { const d = left, o = d && (d.target ? (findPart(d.target) || {}).o : model); left = null; if (o && !asking) askAt(o, new T.Vector3(...d.at), d.words, false, d.rev); }
    const loadNotes = () => nApi && nApi.list().then(took).catch(e => { say(tr("Comments couldn't be read:") + " " + (e.message || e)); });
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
      if (on && measuring) measure(false);
      commenting = on; hint.textContent = tr(touch() ? "Tap a part to comment. Press + Comment again to stop." : "Click a part to comment. Esc stops."); hint.hidden = !on; canvas.classList.toggle("m3d-aim", on); pins.classList.toggle("m3d-thru", on);   // a click meant for the part goes through a pin on it
      addB.setAttribute("aria-pressed", String(on)); if (on) canvas.focus({ preventScroll: true }); if (onAim) onAim(on);
    }
    function askNote(x) { const o = partOf(x.object) || model; askAt(o, o.worldToLocal(x.point.clone())); }
    function askAt(o, local, typed = "", focus = true, on = rev() || "") {   // on: the revision it is about, whatever is shown by the time it is added
      const tgt = o === model ? "" : label(o);
      const was = asking, words = was ? was.f.words() : typed;   // aimed again with words in the box: they come along
      const f = noteBox({ title: tgt || tr("The whole model"), text: words, place: tgt ? "Comment on " + tgt : "Comment", cancel: () => { f.remove(); asking = null; drawPins(); canvas.focus({ preventScroll: true }); }, send: sendAll, kept: { key: doc + " 3d", at: { target: tgt, at: local.toArray(), rev: on } },
        save: async text => {
          notes = await nApi.add({ view: "3d", target: tgt, at: [local.x, local.y, local.z], text, rev: on });
          f.remove(); asking = null; comment(false); noteSel = notes.length ? notes[notes.length - 1].id : 0; drawPins(); if (notesEl.hidden) side("notes"); else fillNotes(); nl.show(); showCard();
        } });
      if (was) was.f.remove(); asking = { f, o, at: local, box: null, rev: on }; stage.append(f); drawPins(); clear(); if (focus) f.focus();
    }
    /** The open box stays clear of the place it is about; where there is no room for both, the model moves down under it. */
    function clear() {
      if (!asking) return; const { f, o, at } = asking, w = canvas.clientWidth, H = canvas.clientHeight; if (!w || !H) return;
      const px = () => { v3.copy(at); o.localToWorld(v3).project(camera); return [(v3.x + 1) / 2 * w, (1 - v3.y) / 2 * H]; };
      const [x, y] = px(), strip = placeBox(f, stage, [x - 12, y - 30, x + 12, y + 4]); if (!strip) return;
      const to = Math.max(strip[0] + 34, Math.min(strip[1] - 6, (strip[0] + strip[1]) / 2)), d = camera.position.distanceTo(o.localToWorld(v3.copy(at))), up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      up.multiplyScalar((to - y) / H * 2 * d * Math.tan(camera.fov * Math.PI / 360)); camera.position.add(up); controls.target.add(up); controls.update(); render();
    }
    hint._shut = () => { asking ? asking.f._shut() : comment(false); };   // the panel's Escape (ui/preview.js) stops the aim
    function sendAll() { if (notesEl.hidden) side("notes"); else fillNotes(); if (nSend) nSend.send(); }
    const findPart = name => parts.find(p => p.name === name) || (parts.length === 1 && (name === title || /^part$/i.test(name) || instName(name)) ? parts[0] : null);   // a file's only part may get its name later: a comment on it stays
    function pinWorld(n) {
      if (!n.at) return null;
      const p = n.target ? findPart(n.target) : null, o = p ? p.o : model;
      if (n.target && !p) return null;
      return { o, w: o.localToWorld(flat(n) ? topOf(p) : new T.Vector3(...n.at)) };
    }
    /** A comment made on the board or schematic, about a part that is here too: its pin stands on top of the part, or under one on the board's back. */
    const flat = n => n.view === "board" || n.view === "sch", pinned = n => !!n.at && (flat(n) ? !!onNote && !!n.target && !!findPart(n.target) : (n.view || "3d") === "3d");
    function topOf(p) {
      if (!p.top) { box.setFromObject(p.o); const c = box.getCenter(new T.Vector3()); c.y = c.y < center.y ? box.min.y : box.max.y; p.top = p.o.worldToLocal(c); }
      return p.top.clone();
    }
    function drawPins() {
      pins.replaceChildren(...notes.filter(n => pinned(n) && pinShown(n, noteSel)).map(n => {
        const b = h("button", { type: "button", class: "m3d-pin" + (n.status === "done" ? " done" : stateOf(n) === "fixed" ? " fixed" : ""), title: (n.target ? n.target + ": " : "") + n.text }, String(n.id));
        b._n = n; b.addEventListener("click", () => openNote(n.id, true)); return b;
      }), ...(asking ? [(b => { b._o = asking; return b; })(h("span", { class: "m3d-pin on", title: "Your comment" }, "+"))] : []));
      if (notesB) { paintTool(notesB, notes, "Comments pinned to parts"); moreB.toggleAttribute("data-back", notesB.hasAttribute("data-back")); }
      render();
    }
    function placePins() {
      const r = canvas.getBoundingClientRect();
      for (const b of pins.children) {
        const pw = b._o ? { o: b._o.o, w: b._o.o.localToWorld(b._o.at.clone()) } : pinWorld(b._n);
        if (!pw || !shown(pw.o) || cut(pw.w)) { b.hidden = true; continue; }
        v3.copy(pw.w).project(camera);
        if (v3.z > 1) { b.hidden = true; continue; }
        b.hidden = false; b.classList.toggle("on", !!b._o || b._n.id === noteSel);
        b.style.transform = `translate(${((v3.x + 1) / 2) * r.width}px,${((1 - v3.y) / 2) * r.height}px)`;
      }
    }
    function pickNote(id) {   // a done comment has a pin only while it is picked, so the pins are drawn again when one is picked or let go
      const again = id !== noteSel && notes.some(n => n.status === "done" && (n.id === id || n.id === noteSel));
      noteSel = id; if (again) drawPins();
    }
    function openNote(id, here) {
      pickNote(id); const n = notes.find(x => x.id === id); if (!n) return;
      if (onNote && flat(n) && !here) { fillNotes(); onNote(n); return; }   // made in the board or schematic tab: the list opens it there, its pin here
      if (notesEl.hidden) side("notes"); else fillNotes();
      const p = n.target && findPart(n.target); if (p) { if (!p.o.visible) { p.o.visible = true; seen(); } choose(p.o); }
      nl.show(); render();
    }
    function fillNotes() {
      if (notesEl.hidden) return;
      nl.paint(); if (nSend) nSend.paint(notes);
    }

    // ---- the loop: draws only when something changed ----
    function size2() { const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return; renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); clear(); render(); }   // clear: a phone's keyboard makes the view shorter
    const ro = new ResizeObserver(size2); ro.observe(stage);
    controls.addEventListener("change", render);
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (controls.update()) need = true;
      if (!need && !more) return; const moved = need; need = false; planes();
      if (look && look.on) more = look.draw(moved); else { more = false; renderer.render(scene, camera); }   // the real look goes on sharpening for a second once the view rests
      if (moved) { placePins(); if (measuring) drawRule(); if (rays) rays.drew(); }
    };

    node._esc = () => { if (measuring) { if (ruler.length) { ruler = []; drawRule(); } else measure(false); } else choose(null); };
    const keyFn = e => {
      const k = e.key, t = e.target.closest && e.target.closest("input,textarea,select");
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (!t || t.matches("[type=checkbox],[type=range],select")) && /^[zy]$/i.test(k)) {
        e.preventDefault(); e.stopPropagation(); if (/z/i.test(k) && !e.shiftKey) undo(); else undo(ahead, past); return true;
      }
      if (t) return;
      if (k === "f" || k === "F" || k === "0") frame(null, HOME);
      else if ((k === "r" || k === "R") && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!e.repeat) measure(); }
      else if (k === "Escape" && (commenting || measuring || sel)) { if (commenting) hint._shut(); else node._esc(); }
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
      look: d => frame(null, d || HOME), side, real: realLook, moveMode, resetParts, explode, fitOut, section, comment, measure, undo: () => undo(), redo: () => undo(ahead, past),
      key: keyFn, openNote: id => openNote(id), loadNotes: () => loadNotes(), room: name => { const w = { parts: "tree", comments: "notes" }[name]; if (w && (w === "tree" ? tree : notesEl).hidden) side(w); }, select: (name, zoom = true) => { const p = findPart(name); if (p) { choose(p.o); if (zoom) frame(p.o); } return !!p; },   // zoom false: keep the whole view, just pick it
      reset: () => frame(null, HOME),
      at: () => ({ eye: camera.position.toArray(), to: controls.target.toArray(), near: deep[0], far: deep[1], sel: sel ? label(sel) : "", ex: ex.value, sec: [secAxis.value, sec.value, flip],
        off: parts.filter(p => !p.o.visible).map(p => p.name), moved: parts.filter(p => p.moved.lengthSq()).map(p => [p.name, p.moved.toArray()]),
        real: wantReal, ruler: measuring && ruler.map(p => p.toArray()), ask: asking && { of: asking.o === model ? "" : label(asking.o), at: asking.at.toArray(), words: asking.f.words(), rev: asking.rev } }),
      put: v => {
        for (const n of v.off || []) { const p = findPart(n); if (p) p.o.visible = false; }
        for (const [n, d] of v.moved || []) { const p = findPart(n); if (p) { p.moved.fromArray(d); place(p); } }
        if (+v.ex) { ex.value = v.ex; api.explode(+v.ex / 100); }
        flip = !!v.sec[2];
        if (v.sec[0]) setSection(...v.sec); else sayState();
        const p = v.sel && findPart(v.sel); if (p) choose(p.o);
        camera.position.fromArray(v.eye); controls.target.fromArray(v.to); deep = [v.near, v.far]; controls.update(); render();
        if (v.ruler) { measure(true); ruler = v.ruler.map(p => new T.Vector3(...p)); drawRule(); }
        const o = v.ask && (v.ask.of ? (findPart(v.ask.of) || {}).o : model); if (o) askAt(o, new T.Vector3(...v.ask.at), v.ask.words, true, v.ask.rev);   // a comment half written when a save came in
      },
      dispose: () => { cancelAnimationFrame(raf); if (rays) rays.stop(); if (look) look.dispose(); ro.disconnect(); tc.dispose(); controls.dispose(); put(); },
    });

    const loader = new GLTFLoader(), arrived = g => {
      if (dead) return;   // closed while it loaded
      json = g.parser.json; assoc = g.parser.associations; model = g.scene; scene.add(model);
      collect(); size2(); frame(null, HOME); bar.hidden = true;
      const n = parts.length;
      say(tr(touch() ? `${n} part${n === 1 ? "" : "s"}. Tap one to select it. Drag to turn, two fingers to move or zoom.` : `${n} part${n === 1 ? "" : "s"}. Click one to select it, double-click to zoom to it. Drag to turn, right-drag to pan.`) + (info ? " " + info : ""), true);
      api.ready = true; canvas.dataset.ready = ""; node.dataset.ready = "";
      node._m3d = { parts: () => parts.map(p => p.name), sel: () => sel && label(sel), api, notes: () => notes, pins: () => [...pins.children].filter(b => !b.hidden).length, off: () => off().length, ruler: () => ruler.map(p => p.toArray()), edges: () => { let n = 0; model.traverse(x => { n += !!x.userData.edge; }); return n; },
        planes: () => ({ near: camera.near, far: camera.far, away: camera.position.distanceTo(center), ball, lift: lift.value }),   // for tests: what planes() chose for the picture on the screen
        // for tests: how far the parts sit from where they started (in model sizes), and how many pairs of parts still overlap
        spread: () => { model.updateMatrixWorld(true); const bs = parts.map(p => new T.Box3().setFromObject(p.o)), mv = parts.map(p => p.o.position.distanceTo(p.p0) / size).filter(x => x > 0);
          let o = 0, n = 0; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) if (parts[i].dir.lengthSq() && parts[j].dir.lengthSq()) { n++; if (bs[i].intersectsBox(bs[j])) o++; }
          return { moved: mv.length, parts: parts.length, minMove: mv.length ? Math.min(...mv) : 0, overlap: n ? o / n : 0 }; } };
      if (from) api.put(from); realLook();
      for (const [f, a] of later.splice(0)) api[f](...a);
      loadNotes(); loop(); drawEdges(); drawn(); resume();
    }, failed = e => { say(tr("The 3D model couldn't be drawn:") + " " + (e.message || e)); bar.hidden = true; drawn(); };
    const read = () => loader.load(src, arrived, e => { if (e.total) bar.firstChild.style.width = Math.round(e.loaded / e.total * 100) + "%"; }, failed);
    if (inHand) inHand.then(data => { if (dead) return; if (data) loader.parse(data, "", arrived, failed); else read(); }); else read();
  }

  const key = e => api.ready && api.key(e);
  return { node, tools, key, ready, at: () => api.ready ? api.at() : from, reset: () => call("reset"), select: (name, zoom) => call("select", name, zoom), openNote: id => call("openNote", id), loadNotes: () => call("loadNotes"), room: name => call("room", name), comment: on => call("comment", on), destroy, mv: canvas };
}

/** The panel's view of a 3D file (preview/render.js): the frame every engineering view has (design.js), with one tab. */
export function modelView(it, opts = {}) {
  if (!/\.gltf$/i.test(it.name)) return designView(it, { ...opts, domain: model });
  const root = h("div", { class: "m3d-wrap" }, h("p", { class: "m3d-status meta" }, tr("A project's .gltf doesn't show here yet; attach it, or export a .glb.")));
  if (it.kb) return root;
  const v = viewer(`/files/${String(it.id).split("/").map(encodeURIComponent).join("/")}/${encodeURIComponent(it.name)}`, { name: it.name, doc: `path:files/${it.id}/${it.name}`, thread: () => threadOf(it) });   // its .bin and textures sit beside it
  root.replaceChildren(h("div", { class: "m3d-tools" }, ...v.tools), v.node); return root;
}
function model(F) {
  const { it, st } = F, file = it.kb ? {} : { file: `${it.id}/${it.name}` };
  let last = null;   // what is drawn: a save that left the shape as it was (a STEP written again with a new date) keeps it
  // Two revisions side by side need both files here and in numbers (diff_model.js). The last few stay, for the next pair asked for.
  const load = rev => F.load("model3d", file, rev), held = new Map(), url = d => API + "glb?" + new URLSearchParams({ key: d.key, f: d.f });
  const glb = d => { const k = url(d); let p = held.get(k); held.delete(k); held.set(k, p ||= fetch(k).then(r => { if (!r.ok) throw new Error(tr("the model is gone; open the file again")); return r.arrayBuffer(); })); p.catch(() => held.delete(k)); while (held.size > 4) held.delete(held.keys().next().value); return p; };
  async function diff(a, b, on) {
    const [L, x, y] = await Promise.all([import("./diff_model.js"), load(a).then(r => glb(r.data)), load(b).then(r => glb(r.data))]);
    return L.diffModels(L.readGlb(x), L.readGlb(y), async () => { await new Promise(r => setTimeout(r)); if (!on()) throw new DOMException("no longer asked for", "AbortError"); }, fileTitle(it.name));
  }
  F.compares = !!it.kb;
  return {
    first: "3d", tabs: () => [["3d", "3D"]], every: { "3d": 15000 }, wait: { "3d": "Reading the model…" },
    panes: { "3d": async was => {
      const { data: r, ver } = await F.load("model3d", file), mesh = `${r.key}/${r.f}`;
      if (last && last.mesh === mesh && was) return { ...last.made, ver };
      const v = viewer(API + "glb?" + new URLSearchParams({ key: r.key, f: r.f }), { name: it.name, big: r.size > 8e6, room: st.room,
        doc: "path:" + F.place.path, thread: st.thread, from: was && was.at ? was.at() : null, rev: st.at, onRev: st.goRev, onAim: on => { st.aim = on; } });
      if (was) await v.ready;
      last = { mesh, made: { node: v.node, tools: v.tools, key: v.key, at: v.at, notes: { open: id => v.openNote(id), load: () => v.loadNotes() }, V: v, room: name => v.room(name), shown: () => v.loadNotes() } };
      return { ...last.made, ver };
    } },
    changed: { model: ["3d"] }, doc: () => "path:" + F.place.path,   // what its comments are kept under
    compare: { tabs: ["3d"], make: o => { let M = null; const need = import("./compare_model.js").then(m => { M = m; }); return twoUp({ ...o, ground: "solid", diff, load: async rev => { const [r] = await Promise.all([load(rev), need]); return { data: glb(r.data) }; }, mount: (el, data, press) => M.mount(el, data, { onpick: press }) }); } },
  };
}
