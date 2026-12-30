// The study call (projects/study-call/DESIGN.md): the Hive watches the person's whiteboard or blackboard through the camera, like a
// tutor beside them in the library. The call itself (the mic, the voice, the events, the call's key) is ui/phone.js
// startCall({study: true}); this draws the study screen over the page: the camera full screen and never mirrored, the tutor's card in
// the band above the picture (its last remark; a tap opens the history; the pill opens the Voice / Card only / Silent menu), and the
// frames it marked sliding into a rail beside the video (right in landscape, under it in portrait; no rail until a frame is marked).
// Frames (DESIGN 3): a small grey copy of the camera is compared every 400 ms. A frame is sent when the board changed and then stayed
// still for 2 s (settled), when the person starts talking after a change (keep: held for their words), on Look now, and once after 90 s
// with no change (stuck). Look now while they talk sends their sentence at once, with the picture from the tap (lookNow, phone.js tapSend). At least 8 s between automatic frames, at most 240 an hour, none in Silent. Frames live in this page's memory
// only (blob URLs, revoked as they leave and when the call ends); Save on an enlarged frame is the only way one outlives the call.
// The tutor's MARK events draw on the frame they name, never on the live video (the board may have moved on: DESIGN 5).
import { tr } from "../core/dom.js";
import { icon } from "./icons.js";
import { ago } from "../core/format.js";
import { startCall, end, onCallEvent, callInfo, callUrl, setMuted, hush, tapSend, lineCame, phoneReady, inCall } from "./phone.js";
import { mathScan } from "../rich/mathscan.js";
import "../rich/math.js";   // registers the "tex" kind of rc-lazy (KaTeX, loaded the first time a formula shows)

// Tuning (DESIGN 3; thresholds from the synthesised test clips, test/drive_study.mjs). Tests may change these through __st.T.
export const T = {
  tick: 400, motion: 18, motionShare: 0.02, change: 14, changeShare: 0.0015, hold: 3, settle: 2000, minGap: 8000, keepGap: 1500, perHour: 240,
  never: 20000, stuck: 90000, moved: 0.15, long: 1280, q: 0.8, keep: 12, rail: 6, frame: 500, lookGap: 4000, tapWait: 6000, sendMs: 15000, again: 2000, sendMax: 20000,
  one: 12, oneN: 3, oneWin: 16, oneShare: 0.8, dot: 28, dotOver: 1.7, dotOff: 8, dotNew: 0.1,   // one changed symbol: see oneSpot
  dark: 60, glare: 250, glareShare: 0.08, blur: 0.03, flat: 150, shake: 0.25, shakeFor: 2000,
};
const MODES = ["voice", "card", "quiet"];
// each mode's word (on the pill and in its menu) and what it does; "quiet" is the mode's name to the call
const MODE_MENU = { voice: ["Voice", "The tutor talks and the card shows it"], card: ["Card only", "Words on the card, no voice"], quiet: ["Silent", "It stops watching until you press Look now"] };
const COL = { green: "#22c55e", red: "#ef4444", blue: "#3b82f6", orange: "#f59e0b" };
const SW = 64, SH = 48;   // the detector's grey copy
const FL = 320;            // the long side of the finer copy that shows one changed symbol
const FW = 320, FH = 240; // the framing check's copy (the blur measure needs this many pixels)
const mem = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

let V = null;   // the open study screen (null when closed)

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, on) => { const b = el("button", cls, text); b.type = "button"; b.addEventListener("click", on); return b; };
const SVGNS = "http://www.w3.org/2000/svg";
const sv = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
// A bar button: its icon, then its label in a span (Mute rewrites only the span). The camera icon is drawn here, on icons.js's 24 grid.
const camIcon = () => { const g = sv("svg", { class: "ic", viewBox: "0 0 24 24", "aria-hidden": "true" }); for (const d of ["M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z", "M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"]) g.append(sv("path", { d })); return g; };
const ibtn = (cls, ic, text, on) => { const b = btn(cls, null, on); b.append(ic, el("span", "st-bl", text)); return b; };

/** A Study call button (the /call/ page, the whiteboard's Write page header). thread: the board thread the call belongs to. */
export function studyButton({ thread = null, cls = "btn", size = null } = {}) {   // size: kit.js's data-size ("s" in a header)
  const b = btn(cls, tr("Study call"), () => startStudy({ thread }));
  b.dataset.study = "1"; if (size) b.dataset.size = size; b.title = tr("Point a camera at your board to show it to the Hive");
  return b;
}

/** Open the study screen: the framing step first, then the call on Start. */
export async function startStudy({ thread = null } = {}) {
  if (V) return;
  build(thread);
  if (!phoneReady()) return fail(tr("The call service isn't running, or this sign-in can't call."));
  if (inCall()) return fail(tr("End the other call first."));
  await camera(mem.get("h2.study.cam"));
}

// ---- the screen ----
function build(thread) {
  const root = el("div", "st-view"); root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", tr("Study call"));
  const video = el("video", "st-video"); video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute("playsinline", "");
  const stage = el("div", "st-stage"); stage.append(video);
  const guide = el("div", "st-guide"); stage.append(guide);
  const card = el("div", "st-card"); card.setAttribute("aria-live", "polite");
  const dot = el("span", "st-dot"); dot.title = tr("Watching the board");
  const text = el("p", "st-text", tr("Point the camera at your board."));
  text.tabIndex = 0; text.setAttribute("role", "button"); text.setAttribute("aria-label", tr("The tutor's last remark. Open the history"));
  text.addEventListener("click", () => history(true)); text.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); history(true); } });
  const pill = btn("st-pill", "", () => (V.menu.hidden || V.menu.dataset.for !== "mode") ? modeMenu() : closeMenu());
  pill.setAttribute("aria-haspopup", "menu"); pill.setAttribute("aria-expanded", "false");
  const head = el("div", "st-card-h"); head.append(dot, el("b", "st-who", tr("Tutor")), pill);
  const tip = el("p", "st-tip"); tip.hidden = true;   // "a tap sends your question": once in a call (nobody)
  card.append(head, text, tip);
  const rail = el("div", "st-rail"); rail.setAttribute("aria-label", tr("Frames the tutor marked"));
  const bar = el("div", "st-bar");
  const look = ibtn("st-b", icon("eye"), tr("Look now"), () => { if (V.asking || Date.now() - V.lastLook < (V.bare && V.sends ? 1000 : T.lookGap)) return; V.lastLook = Date.now(); lookNow(); });   // a double tap is one look. After a tap that had only the picture to send, they may ask again and tap at once
  // five buttons at 390: "Look now" wrapped onto two lines, so the bar's words sat at different heights; a phone says "Look" (design pass 1218 #9)
  look.setAttribute("aria-label", tr("Look now"));
  const thin = matchMedia("(max-width:420px)"), lookWord = () => { look.lastChild.textContent = thin.matches && tr("Look now") === "Look now" ? tr("Look") : tr("Look now"); const said = tip.dataset.late ? tr("Asked something? Ask again, then tap Look now.") : tr("Asked something? Tap Look now to send it."), shown = said.replace("Look now", look.lastChild.textContent); tip.textContent = shown; };   // "Look" is a noun in the languages' lists (a page's look), so only English shortens
  lookWord(); thin.addEventListener("change", lookWord);
  const mute = ibtn("st-b", icon("mic"), tr("Mute"), () => { const on = !callInfo().muted; setMuted(on); root.toggleAttribute("data-muted", on); mute.setAttribute("aria-pressed", String(on)); mute.lastChild.textContent = on ? tr("Unmute") : tr("Mute"); });
  mute.setAttribute("aria-pressed", "false"); mute.lastChild.classList.add("st-hold"); mute.lastChild.dataset.w = tr("Unmute");   // a phone keeps room for the longer word, so muting moves nothing
  const cam = ibtn("st-b", camIcon(), tr("Camera"), () => (V.menu.hidden || V.menu.dataset.for !== "cam") ? camMenu() : closeMenu());
  cam.setAttribute("aria-haspopup", "menu"); cam.setAttribute("aria-expanded", "false");
  const chat = ibtn("st-b", icon("chat"), tr("Chat"), () => chatOpen(V.hist.hidden, true));   // person, 2026-12-17: bring up the chat to type to the tutor
  chat.setAttribute("aria-pressed", "false");
  const stop = btn("st-b st-end", tr("End"), () => close());
  const pair = el("div", "st-bar-g"), rest = el("div", "st-bar-g"); pair.append(look, mute); rest.append(cam, chat, stop);   // on a phone the bar breaks here, and only here, when a language's words don't fit one row
  bar.append(pair, rest);
  const frame = el("div", "st-frame");   // the framing step: the advice and Cancel / Start, in the bar's row (the board is never covered)
  const advice = el("p", "st-advice"); advice.setAttribute("role", "status");
  const adviceT = el("span", "st-adv-t", tr("Starting the camera…"));
  advice.append(adviceT, el("small", "", tr("Keep the whole board inside the frame")));
  const go = btn("st-go", tr("Start"), () => begin());
  const cancel = btn("st-b", tr("Cancel"), () => close());
  const fr = el("div", "st-frame-b"); fr.append(cancel, go);   // Cancel first: left of Start on screen and in Tab order
  frame.append(advice, fr);
  const hist = el("div", "st-hist"); hist.hidden = true;
  const log = el("div", "st-log"); log.tabIndex = -1; log.setAttribute("role", "log"); log.setAttribute("aria-label", tr("What you and the tutor said"));
  const form = el("form", "st-type"); form.noValidate = true;
  const input = el("input", "st-in"); input.type = "text"; input.enterKeyHint = "send"; input.autocomplete = "off"; input.maxLength = 2000;
  input.placeholder = tr("Type to the tutor"); input.setAttribute("aria-label", tr("Type to the tutor"));
  const send = btn("st-b st-send", tr("Send"), null); send.type = "submit";
  const shut1 = btn("st-b", tr("Close"), () => chatOpen(false)); shut1.type = "button";
  form.append(input, send, shut1);
  form.addEventListener("submit", e => { e.preventDefault(); typed(); });
  hist.append(log, form);
  const big = el("div", "st-big"); big.hidden = true;
  const menu = el("div", "st-menu"); menu.hidden = true; menu.setAttribute("role", "menu");
  menu.addEventListener("keydown", menuKey);
  root.append(stage, rail, card, bar, frame, hist, big, menu);
  document.body.append(root);
  const cv = Object.assign(document.createElement("canvas"), { width: SW, height: SH }), fc = Object.assign(document.createElement("canvas"), { width: FW, height: FH });
  V = { thin, lookWord, root, video, stage, guide, card, dot, text, tip, tipUsed: false, pill, rail, bar, look, mute, cam, chat, frame, advice, adviceT, go, hist, log, input, send, big, menu, menuFrom: null, thread,
    cv, cx: cv.getContext("2d", { willReadFrequently: true }), fc, fx: fc.getContext("2d", { willReadFrequently: true }), ox: document.createElement("canvas").getContext("2d", { willReadFrequently: true }),
    mode: MODES.includes(mem.get("h2.study.mode")) ? mem.get("h2.study.mode") : "voice",
    stream: null, camId: null, phase: "framing", frames: new Map(), order: [], railed: [], n: 0, sent: null, fine: null, one: null, prev: null,
    lastMotion: 0, changeTicks: 0, changeSince: 0, lastAuto: 0, autos: [], lastSent: 0, lastLook: 0, asking: false, newest: null, got: [0, 0, 0], owed: null, again: 0, camSeq: 0, stuckArmed: false, shakeSince: 0,
    lines: [], timers: [], off: null, audio: null, overflow: document.documentElement.style.overflow, ro: null };
  document.documentElement.style.overflow = "hidden";   // the page behind the call stays put (css :has() too; this is for browsers without it)
  // The mode menu hangs from the card's bottom edge, wherever the card's height (the remark's lines, the text size) puts it.
  const cardH = () => { if (V) root.style.setProperty("--card-h", `${Math.round(card.offsetTop + card.offsetHeight)}px`); };
  if (window.ResizeObserver) { V.ro = new ResizeObserver(cardH); V.ro.observe(card); }
  root.addEventListener("pointerdown", e => { if (V && !V.menu.hidden && !V.menu.contains(e.target) && !(V.menuFrom && V.menuFrom.contains(e.target))) closeMenu(false); });
  V.root.dataset.phase = "framing"; drawMode();
  V.off = onCallEvent(onEvent);
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", onVis);
  root.addEventListener("h2back", onBack);
  V.timers.push(setInterval(framing, T.frame), setInterval(ages, 5000));
  wake();
  look.disabled = true; go.focus();
}
// The tutor writes maths as LaTeX between dollars (modules/phone/study.py; the person, 12-13: "the render of what it says isnt in
// latex"): each $...$ is drawn with the chat's KaTeX, its source showing until KaTeX loads or if KaTeX refuses it. No click handler
// on the formula (the chat's copies the LaTeX): a tap on the card opens the history.
function rich(t) {
  const out = []; let at = 0;
  for (const m of mathScan(t)) {
    if (m.from > at) out.push(document.createTextNode(t.slice(at, m.from)));
    const lz = document.createElement("rc-lazy"); lz.dataset.kind = "tex"; lz.dataset.mode = "inline"; lz._tex = m.tex; lz.textContent = t.slice(m.from, m.to);
    out.push(lz); at = m.to;
  }
  if (at < t.length || !out.length) out.push(document.createTextNode(t.slice(at)));
  return out;
}
const setText = (t, cls = "") => { if (!V) return; V.text.replaceChildren(...rich(t)); V.text.dataset.src = t; V.text.className = "st-text" + (cls ? " " + cls : ""); };
function fail(msg) {
  if (!V) return;
  setText(msg, "st-err"); V.root.dataset.phase = "error"; V.root.dataset.good = ""; V.adviceT.textContent = msg; V.go.hidden = true;
}

// ---- the camera ----
async function camera(want) {
  if (!V) return;
  stopTracks();
  const seq = V.camSeq = (V.camSeq || 0) + 1, stale = () => !V || V.phase === "closed" || V.camSeq !== seq;   // a newer pick, End or Close while asking
  const base = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const tries = [];
  if (want) { const d = (await devices()).find(d => d.label === want || d.deviceId === want); if (d) tries.push({ ...base, deviceId: { exact: d.deviceId } }); }
  else { const d = pickDefault(await devices()); if (d) tries.push({ ...base, deviceId: { exact: d.deviceId } }); }
  tries.push({ ...base, facingMode: { ideal: "environment" } }, true);
  let err = null, stream = null;
  for (const video of tries) {
    if (stale()) return;
    try { stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); break; } catch (e) { err = e; }
  }
  if (stale()) { if (stream) for (const t of stream.getTracks()) t.stop(); return; }   // nobody wants this camera now: let its light go off
  V.stream = stream;
  if (!V.stream) return fail(err && err.name === "NotAllowedError" ? tr("The browser didn't allow the camera.") : tr("No camera found on this device."));
  const track = V.stream.getVideoTracks()[0];
  V.camId = track.getSettings().deviceId || null;
  try { const c = track.getCapabilities ? track.getCapabilities() : {}; if (c.focusMode && c.focusMode.includes("continuous")) await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch {}
  track.addEventListener("ended", () => { if (V && !document.hidden) camera(mem.get("h2.study.cam")); });
  V.video.srcObject = V.stream;
  try { await V.video.play(); } catch {}
}
async function devices() { try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput"); } catch { return []; } }
// The last one picked, else a camera that isn't the laptop's own (an external webcam pointed at the board), else none (facingMode decides).
function pickDefault(list) { return list.length > 1 ? list.find(d => d.label && !/integrated|front|facetime|user/i.test(d.label)) : null; }
function stopTracks() { if (V && V.stream) { for (const t of V.stream.getTracks()) t.stop(); V.stream = null; } }
async function camMenu() {
  const m = V.menu; m.replaceChildren(); m.dataset.for = "cam"; m.setAttribute("aria-label", tr("Camera"));
  const list = await devices();
  if (!V) return;
  for (const d of list) {
    const b = btn("st-mi", d.label || tr("Camera"), () => { closeMenu(); mem.set("h2.study.cam", d.label || d.deviceId); camera(d.label || d.deviceId); });
    b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(d.deviceId === V.camId)); m.append(b);
  }
  const chk = btn("st-mi", tr("Check framing"), () => { closeMenu(false); V.root.dataset.check = "1"; V.frame.hidden = false; V.go.textContent = tr("Done"); V.go.focus(); });
  chk.setAttribute("role", "menuitem"); m.append(chk);
  openMenu(V.cam);
}
/** The mode menu, from the card's pill: Voice / Card only / Silent, each with a line saying what it does. */
function modeMenu() {
  const m = V.menu; m.dataset.for = "mode"; m.setAttribute("aria-label", tr("Mode"));
  m.replaceChildren(...MODES.map(k => {
    const b = btn("st-mi", null, () => { closeMenu(); if (k !== V.mode) setMode(k); });
    b.append(el("span", "", tr(MODE_MENU[k][0])), el("small", "", tr(MODE_MENU[k][1])));
    b.dataset.mode = k; b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(k === V.mode)); return b;
  }));
  openMenu(V.pill);
}
function openMenu(from) {
  if (V.menuFrom && V.menuFrom !== from) V.menuFrom.setAttribute("aria-expanded", "false");
  V.menuFrom = from; from.setAttribute("aria-expanded", "true");
  V.menu.hidden = false; (V.menu.querySelector("[aria-checked=true]") || V.menu.firstChild).focus();
}
/** Close the menu; focus goes back to the button that opened it (not on a tap elsewhere, which keeps its own focus). */
function closeMenu(refocus = true) {
  if (!V || V.menu.hidden) return;
  V.menu.hidden = true;
  const from = V.menuFrom; V.menuFrom = null;
  if (from) { from.setAttribute("aria-expanded", "false"); if (refocus) from.focus(); }
}
function menuKey(e) {   // arrows, Home and End move through the items; Tab leaves and closes (Enter and Space press the item, Escape is onKey)
  const items = [...V.menu.querySelectorAll(".st-mi")], i = items.indexOf(document.activeElement);
  const to = e.key === "ArrowDown" ? (i + 1) % items.length : e.key === "ArrowUp" ? (i - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
  if (to >= 0) { e.preventDefault(); items[to].focus(); }
  else if (e.key === "Tab") closeMenu(false);
}
// The screen stays on while the study screen is open: a locked iPad stops the camera and the call.
async function wake() { try { if (V && !V.lock && !document.hidden && navigator.wakeLock) { V.lock = await navigator.wakeLock.request("screen"); V.lock.addEventListener("release", () => { if (V) V.lock = null; }); } } catch {} }
function onVis() { if (V && !document.hidden) wake(); if (V && !document.hidden && V.stream && V.stream.getVideoTracks().every(t => t.readyState === "ended")) camera(mem.get("h2.study.cam")); }

// ---- the framing step (DESIGN 2) ----
function framing() {
  if (!V || document.hidden || V.video.readyState < 2) return;
  if (V.phase !== "framing" && !V.root.dataset.check) return;
  V.fx.drawImage(V.video, 0, 0, FW, FH);
  const g = grey(V.fx.getImageData(0, 0, FW, FH).data);
  const r = judge(g, V.fprev); V.fprev = g;
  const now = Date.now();
  if (r.shake) { V.shakeSince ||= now; } else V.shakeSince = 0;
  const say = r.dark ? tr("Too dark: turn on a light or move closer")
    : r.glare ? tr("Glare on the board: tilt the camera a little")
    : V.shakeSince && now - V.shakeSince > T.shakeFor ? tr("The camera is moving: prop it up")
    : r.blur ? tr("Blurry: hold still or tap the board to focus") : tr("Looks good");
  if (V.adviceT.textContent !== say) V.adviceT.textContent = say;
  V.root.dataset.good = say === tr("Looks good") ? "1" : "";
}
const grey = d => { const g = new Float32Array(d.length / 4); for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; return g; };
/** The framing checks on a 320x240 grey copy: dark, glare, blur (Laplacian variance over contrast, judged only when there is something on the board), shake. */
export function judge(g, prev) {
  let sum = 0, sq = 0, hot = 0;
  for (const v of g) { sum += v; sq += v * v; if (v > T.glare) hot++; }
  const n = g.length, mean = sum / n, varL = sq / n - mean * mean;
  let ls = 0, lq = 0, ln = 0;
  for (let y = 1; y < FH - 1; y++) for (let x = 1; x < FW - 1; x++) {
    const i = y * FW + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - FW] - g[i + FW]; ls += l; lq += l * l; ln++;
  }
  const lap = lq / ln - (ls / ln) ** 2;
  let moving = 0;
  if (prev) for (let i = 0; i < n; i += 4) if (Math.abs(g[i] - prev[i]) > T.motion) moving++;
  return { mean, varL, lap, dark: mean < T.dark, glare: hot / n > T.glareShare, blur: varL > T.flat && lap / varL < T.blur, shake: !!prev && moving / (n / 4) > T.shake };
}

// ---- the call ----
async function begin() {
  if (!V) return;
  if (V.root.dataset.check) { delete V.root.dataset.check; V.frame.hidden = true; V.go.textContent = tr("Start"); return; }
  V.phase = "starting"; V.root.dataset.phase = "starting"; V.go.disabled = true;
  setText(tr("Calling the tutor…"));
  try { V.audio = new (window.AudioContext || window.webkitAudioContext)(); } catch {}   // unlocked in this tap, for the card's tick
  await startCall({ study: true, thread: V.thread });
}
function live() {
  V.phase = "live"; V.root.dataset.phase = "live"; V.frame.hidden = true; V.look.disabled = false;
  if (!V.hist.hidden) drawSend();
  setText(tr("Watching. Work as usual; I'll speak up when it helps."));
  if (V.mode !== "voice") post("mode", { mode: V.mode });
  V.timers.push(setInterval(detect, T.tick));
  setTimeout(() => sendFrame("settled"), 600);   // the board as it is now
}
const post = (kind, body) => fetch(callUrl(kind), { method: "POST", headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: JSON.stringify(body) }).catch(() => {});

function onEvent(e) {
  if (!V) return;
  const k = e.kind;
  if (k === "started") { if (V.phase === "starting") live(); }
  else if (k === "failed") fail(tr(e.err || "The call didn't start."));   // phone.js hands over English: the screen translates
  else if (k === "ended" || k === "end") { if (V.phase !== "closed") finish(e.err); }
  else if (k === "speech") { if (V.phase === "live" && V.sent && Date.now() - V.lastSent >= T.keepGap && isNew(thumb())) sendFrame("keep"); }
  else if (k === "look") { V.dot.classList.add("st-looking"); }
  else if (k === "thinking") { V.card.classList.toggle("st-thinking", !!e.on); }
  else if (k === "turn_done" || k === "quiet") { V.dot.classList.remove("st-looking"); V.card.classList.remove("st-thinking"); }
  else if (k === "say" && e.more) {}   // the second sound of a line that is on the card already
  else if (k === "say" || k === "card") remark(e.text, k === "card");
  else if (k === "heard") { if (!e.typed) tipGone(); heard(e); }
  else if (k === "nobody") { if (V.phase === "live" && !V.tipUsed) { V.tipUsed = true; V.tip.hidden = false; lineCame(); } }   // phone.js, unmet: someone talked and it didn't find the person
  else if (k === "sends") { V.sends = e.on; if (e.on && !e.stale) delete V.tip.dataset.late; else V.tip.dataset.late = "1"; V.lookWord(); }   // phone.js, canSend: 10 s after a question its sound is gone, and a tap sends only the picture. stale: others have talked on for so long that a tap doesn't reach the question any more
  else if (k === "tapped") { V.tipUsed = true; tipGone(); }   // they sent their words with a tap: they know
  else if (k === "mark") mark(e);
  else if (k === "show") show(e);
  else if (k === "mode") { if (MODES.includes(e.mode)) { V.mode = e.mode; drawMode(); } }
  else if (k === "error") setText(e.text, "st-err");
  else if (k === "unreachable") { V.was = [V.text.dataset.src ?? V.text.textContent, V.text.className.replace(/^st-text ?/, "")]; setText(tr("Can't reach the Hive. Trying again…"), "st-err"); }   // phone.js: no answer for 4 s; the call stays up and keeps trying
  else if (k === "unsent") { setText(tr(e.text), "st-err"); if (V.was) V.was = [tr(e.text), "st-err"]; }   // a question asked out loud didn't get through (phone.js, carry): it stays on the card when the Hive is back
  else if (k === "reachable") { if (V.was) setText(...V.was); V.was = null; }
}
const tipGone = () => { V.tip.hidden = true; };
function remark(t, quietly) {
  V.lines.push({ who: "tutor", text: t }); setText(t); V.card.classList.remove("st-thinking");
  V.card.classList.remove("st-new"); void V.card.offsetWidth; V.card.classList.add("st-new");
  if (quietly && !callInfo().muted && V.audio) tick();
  if (!V.hist.hidden) history(false);
}
function tick() {   // a soft tick for a new card line (Card and Silent modes have no voice to say something came)
  try { const a = V.audio, o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.04, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.12); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.13); } catch {}
}
function setMode(m) {
  V.mode = m; mem.set("h2.study.mode", m); drawMode();
  if (m === "quiet") hush();
  if (V.phase === "live") post("mode", { mode: m });
}
function drawMode() {
  const w = tr(MODE_MENU[V.mode][0]);
  V.pill.textContent = w; V.pill.setAttribute("aria-label", `${tr("Mode")}: ${w}`);
  for (const b of V.menu.querySelectorAll(".st-mi[data-mode]")) b.setAttribute("aria-checked", String(b.dataset.mode === V.mode));
  V.root.dataset.mode = V.mode;
  V.dot.title = V.mode === "quiet" ? tr("Not watching (Silent): press Look now") : tr("Watching the board");
}
/** The chat: what was said both ways, and a box to type to the tutor. The tapped remark opens it too (history(true)). */
function history(toggle) {
  if (toggle) return chatOpen(V.hist.hidden);   // the remark is for reading: no keyboard over the history (design pass 1218 #7)
  if (V.hist.hidden) return;
  const end = V.log.scrollHeight - V.log.scrollTop - V.log.clientHeight < 40;   // keep the newest line in view unless the person scrolled up
  V.log.replaceChildren(...(V.lines.length ? V.lines.map(l => { const p = el("p", l.who === "you" ? "st-h-you" : "st-h-tutor"); if (l.sending) p.classList.add("st-sending"); if (l.failed) p.classList.add("st-failed"); p.append(el("b", "", l.who === "you" ? tr("You") : tr("Tutor")), document.createTextNode(" "), ...rich(l.text)); if (l.failed) p.append(el("span", "st-nosend", " " + tr("Not sent"))); return p; }) : [el("p", "", tr("Nothing said yet."))]));
  if (end) V.log.scrollTop = V.log.scrollHeight;
}
function chatOpen(on, type) {   // type: the Chat button, there to type, so the box takes the focus
  V.hist.hidden = !on; V.chat.setAttribute("aria-pressed", String(on));
  if (on) { history(false); V.log.scrollTop = V.log.scrollHeight; drawSend(); (type ? V.input : V.log).focus({ preventScroll: true }); }
  else V.text.focus();
}
function drawSend() { const ok = V.phase === "live"; V.input.disabled = !ok; V.send.disabled = !ok; V.input.placeholder = ok ? tr("Type to the tutor") : tr("The call isn't on yet"); }
/** Send what the person typed: it shows at once (greyed until the server's "heard" comes back) and the box stays open for the next line. */
function typed() {
  const t = V.input.value.trim();
  if (!t || V.phase !== "live") return;
  V.input.value = ""; V.input.focus({ preventScroll: true });
  const line = { who: "you", text: t, sending: true };
  V.lines.push(line); history(false);
  // a send that hangs turns into "Not sent" after T.sendMs, not grey for ever (design pass 1218 #6)
  fetch(callUrl("text"), { method: "POST", headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: JSON.stringify({ text: t }), signal: AbortSignal.timeout(T.sendMs) })
    .then(r => { if (!r.ok) throw new Error(String(r.status)); })
    .catch(() => {   // not sent: say so on the line and put the words back in the box to try again
      if (!V || !line.sending) return;
      line.sending = false; line.failed = true;
      if (!V.input.value) V.input.value = t;
      history(false);
    });
}
function heard(e) {
  const mine = e.typed && V.lines.find(l => l.sending && l.text === e.text);
  if (mine) mine.sending = false; else V.lines.push({ who: "you", text: e.text });
  history(false);
}

// ---- the change detector (DESIGN 3) ----
function thumb() {
  if (!V || V.video.readyState < 2) return null;
  V.cx.drawImage(V.video, 0, 0, SW, SH);
  const g = grey(V.cx.getImageData(0, 0, SW, SH).data);
  let m = 0; for (const v of g) m += v; m /= g.length;
  for (let i = 0; i < g.length; i++) g[i] -= m;   // a light coming on or the auto-exposure moving isn't a change
  return g;
}
/** The share of cells that moved by more than lim between two grey copies (1 when either is missing). */
export const diff = (a, b, lim) => { if (!a || !b) return 1; let c = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > lim) c++; return c / a.length; };
/** The finer grey copy, its long side FL cells: { g, w, h }. */
function fine() {
  if (!V || V.video.readyState < 2) return null;
  const vw = V.video.videoWidth, vh = V.video.videoHeight, s = FL / Math.max(vw, vh), w = Math.round(vw * s), h = Math.round(vh * s), c = V.ox.canvas;
  // drawn k times bigger, then averaged here: shrunk in one go the browser skips pixels, Safari's most, and a small decimal point with them
  let k = 1; while (w * k * 2 < vw) k *= 2;
  const W = w * k, H = h * k; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  V.ox.drawImage(V.video, 0, 0, W, H);
  const d = V.ox.getImageData(0, 0, W, H).data, g = new Float32Array(w * h), n = 1 / (k * k);
  for (let y = 0, i = 0; y < H; y++) { const r = Math.floor(y / k) * w; for (let x = 0; x < W; x++, i += 4) g[r + Math.floor(x / k)] += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * n; }
  return { g, w, h };
}
/** One symbol rubbed out, added or written over: too small for the coarse copy (a minus made a plus moves none of its cells). True when the cells that
 *  changed against their own neighbourhood (so light and shadow drop out) sit together in one place. A nudged camera changes ink all over: not this. */
export function oneSpot(a, b) {
  if (!a || !b || a.w !== b.w || a.h !== b.h) return false;
  const { w, h } = a, W = w + 1, R = 3, A = new Float64Array(W * (h + 1)), B = new Float64Array(W * (h + 1)), M = new Int32Array(W * (h + 1)), D = new Float64Array(W * (h + 1)); let all = 0, most = 0;
  for (let y = 0; y < h; y++) for (let x = 0, r = 0, q = 0; x < w; x++) { r += a.g[y * w + x]; q += b.g[y * w + x]; A[(y + 1) * W + x + 1] = A[y * W + x + 1] + r; B[(y + 1) * W + x + 1] = B[y * W + x + 1] + q; }
  const box = (S, x0, y0, x1, y1) => S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
  for (let y = 0; y < h; y++) for (let x = 0, r = 0, q = 0; x < w; x++) {
    const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    const lit = box(B, x0, y0, x1, y1) / Math.max(1, box(A, x0, y0, x1, y1)), i = y * w + x;   // how much brighter it is around here than it was
    const by = b.g[i] - a.g[i] * lit; q += by;
    if (Math.abs(by) > T.one) { r++; all++; }
    M[(y + 1) * W + x + 1] = M[y * W + x + 1] + r; D[(y + 1) * W + x + 1] = D[y * W + x + 1] + q;
  }
  if (all < T.oneN) return oneDot(D, a, b);
  for (let y = T.oneWin; y <= h; y++) for (let x = T.oneWin; x <= w; x++) most = Math.max(most, M[y * W + x] - M[(y - T.oneWin) * W + x] - M[y * W + x - T.oneWin] + M[(y - T.oneWin) * W + x - T.oneWin]);
  return most >= T.oneN && most >= T.oneShare * all || oneDot(D, a, b);
}
/** A decimal point fills one cell or less, too few for the count above. Its change adds up over 3x3 cells, and nothing else on the board changed nearly as much:
 *  grain cancels out, and a nudged camera or a new focus changes many places alike. A lamp that moves can change one stroke most: there the ink is in both
 *  pictures, so a tenth of the ink at the spot has to be new or gone. D: the running sum of every cell's change. */
function oneDot(D, a, b) {
  const { w, h } = a, W = w + 1, sum = (x, y) => Math.abs(D[(y + 2) * W + x + 2] - D[(y - 1) * W + x + 2] - D[(y + 2) * W + x - 1] + D[(y - 1) * W + x - 1]); let top = 0, tx = 0, ty = 0, next = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const s = sum(x, y); if (s > top) { top = s; tx = x; ty = y; } }
  if (top < T.dot) return false;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (Math.abs(x - tx) > T.dotOff || Math.abs(y - ty) > T.dotOff) next = Math.max(next, sum(x, y));
  if (top < T.dotOver * next) return false;
  const ink = g => { const v = []; for (let y = Math.max(0, ty - 4); y <= Math.min(h - 1, ty + 4); y++) for (let x = Math.max(0, tx - 4); x <= Math.min(w - 1, tx + 4); x++) v.push(g[y * w + x]);
    const paper = v.sort((p, q) => p - q)[Math.floor(v.length * 0.75)]; let s = 0; for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) s += Math.max(0, paper - g[y * w + x]); return s; };
  const p = ink(a.g), q = ink(b.g); return Math.abs(p - q) >= T.dotNew * Math.max(p, q);
}
/** Is the board different from the last picture sent? g is the coarse copy. */
const isNew = g => diff(g, V.sent, T.change) > T.changeShare || oneSpot(V.fine, fine());
/** One changed symbol that has stayed as it is for T.settle: a pen still writing, or a hand moving in one place, starts the wait again. */
function oneStill(now) {
  const f = fine(); if (!oneSpot(V.fine, f)) { V.one = null; return false; }
  if (!V.one || oneSpot(V.one.f, f)) V.one = { f, at: now };
  return now - V.one.at >= T.settle;
}
function detect() {
  if (!V || V.phase !== "live" || document.hidden) return;
  const now = Date.now(), g = thumb(); if (!g) return;
  const moving = diff(g, V.prev, T.motion) > T.motionShare; V.prev = g;
  if (moving) V.lastMotion = now;
  const much = diff(g, V.sent, T.change) > T.changeShare, one = !much && !moving && oneStill(now) && now - V.lastMotion >= T.settle, changed = much || one;
  V.changeTicks = much ? V.changeTicks + 1 : 0;
  if (V.changeTicks === 1) V.changeSince = now;
  for (const n of V.railed) { const f = V.frames.get(n), mv = diff(g, f.thumb, T.change) > T.moved; if (mv !== f.moved) { f.moved = mv; f.fig.classList.toggle("st-moved", mv); ages(); } }
  V.autos = V.autos.filter(t => now - t < 3600000);
  const room = V.mode !== "quiet" && now - V.lastAuto >= T.minGap && V.autos.length < T.perHour;
  if (room && (one || V.changeTicks >= T.hold && (now - V.lastMotion >= T.settle || now - V.changeSince >= T.never))) return sendFrame("settled");
  if (V.stuckArmed && room && !changed && now - V.lastSent >= T.stuck) { V.stuckArmed = false; return sendFrame("stuck"); }
}

/** Grab the board, keep it in memory and send it to the tutor. why: settled / keep / look / stuck. Resolves to the picture {n, blob}, before it has arrived. */
async function sendFrame(why) {
  if (!V || V.phase !== "live" || V.video.readyState < 2) return;
  const vw = V.video.videoWidth, vh = V.video.videoHeight, s = Math.min(1, T.long / Math.max(vw, vh)), w = Math.round(vw * s), h = Math.round(vh * s);
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  c.getContext("2d").drawImage(V.video, 0, 0, w, h);
  const g = thumb(), now = Date.now(), n = ++V.n;
  V.sent = g; V.fine = fine(); V.one = null; V.changeTicks = 0; V.lastSent = now; V.stuckArmed = why !== "stuck";
  if (why === "settled" || why === "stuck") { V.lastAuto = now; V.autos.push(now); }
  const blob = await new Promise(f => c.toBlob(f, "image/jpeg", T.q));
  if (!V || V.phase !== "live" || !blob) return;   // the call ended while encoding: keep nothing, send nothing
  V.frames.set(n, { n, url: URL.createObjectURL(blob), w, h, thumb: g, at: now, marks: [], why, fig: null, moved: false });
  V.order.push(n); prune();
  V.dot.classList.add("st-sent"); setTimeout(() => V && V.dot.classList.remove("st-sent"), 500);
  postFrame(n, why, blob);
  return { n, blob };
}
/** Send a picture. One that doesn't get through (the Wi-Fi dropped, the Hive restarting) is sent again until it does: the board counts as sent
 *  from the moment the picture is taken, so nothing else would send it. What goes again is the newest picture, with the strongest reason still owed. */
const RANK = { keep: 0, settled: 1, stuck: 1, look: 2 };
async function postFrame(n, why, blob) {
  const v = V, r = RANK[why]; if (!v) return;
  if (!v.newest || n >= v.newest.n) v.newest = { n, blob };
  let st = 0; const stop = new AbortController(), slow = setTimeout(() => stop.abort(), T.sendMax);   // a dead Wi-Fi can leave a request hanging
  try { st = (await fetch(callUrl("frame", `n=${n}&why=${why}&b=${blob.size}`), { method: "POST", signal: stop.signal, headers: { "Content-Type": "image/jpeg", "X-Hive-Dash": "1" }, body: blob })).status; } catch {} finally { clearTimeout(slow); }
  if (V !== v || v.phase !== "live") return;
  if (st && st < 500) { for (let i = 0; i <= r; i++) v.got[i] = Math.max(v.got[i], n); return; }   // a 4xx is an answer: the same picture would get it again
  if (!v.owed || r > RANK[v.owed.why]) v.owed = { why, n }; else if (r === RANK[v.owed.why]) v.owed.n = Math.max(v.owed.n, n);
  v.again ||= setTimeout(() => { v.again = 0; const o = v.owed; v.owed = null; if (V === v && v.phase === "live" && o && v.got[RANK[o.why]] < o.n) postFrame(v.newest.n, o.why, v.newest.blob); }, T.again);
}

/** Look now: the picture is taken at the tap. If the person was saying something, or just had, their words go with it and the tutor answers those.
 *  With no words, or none within T.tapWait, it looks at the same picture unasked. Words that come after that still go in, as an ordinary question. */
async function lookNow() {
  const said = tapSend(T.tapWait);   // null: nothing was said, or the mic is off
  V.bare = !said; if (!said) return sendFrame("look");
  const v = V, pic = sendFrame("keep"); v.asking = true;
  const heard = await Promise.race([said, new Promise(f => setTimeout(f, T.tapWait, false))]);
  v.asking = false; if (heard) return;
  const p = await pic; if (!p || V !== v || V.phase !== "live") return;
  V.lastLook = Date.now(); postFrame(p.n, "look", p.blob);
}
function prune() {   // keep the newest T.keep frames and every frame in the rail; the rest are freed
  const keep = new Set([...V.order.slice(-T.keep), ...V.railed]);
  for (const n of V.order) if (!keep.has(n)) { const f = V.frames.get(n); if (f) URL.revokeObjectURL(f.url); V.frames.delete(n); }
  V.order = V.order.filter(n => keep.has(n));
}

// ---- the rail and the marks (DESIGN 5) ----
function toRail(f) {
  if (!f.fig) {
    const fig = el("figure", "st-f st-in"); fig.tabIndex = 0; fig.setAttribute("role", "button");
    const box = el("div", "st-fbox"), img = el("img"); img.src = f.url; img.alt = tr("Your board"); img.draggable = false; box.style.setProperty("--ar", (f.w / f.h).toFixed(4));
    const svg = sv("svg", { viewBox: `0 0 ${f.w} ${f.h}`, class: "st-marks", "aria-hidden": "true" });
    const cap = el("figcaption", "st-cap");
    const z = el("div", "st-z"); z.append(img, svg); box.append(z); fig.append(box, cap);
    fig.addEventListener("click", () => tapFrame(f)); fig.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tapFrame(f); } });
    Object.assign(f, { fig, box: z, svg, cap, capTags: null });
    setTimeout(() => fig.classList.remove("st-in"), 320);
  }
  V.railed = [f.n, ...V.railed.filter(n => n !== f.n)];
  const out = V.railed.slice(T.rail); V.railed = V.railed.slice(0, T.rail);
  for (const n of out) { const o = V.frames.get(n); if (o && o.fig) { o.fig.remove(); o.fig = null; } }
  V.rail.prepend(f.fig);
  prune(); ages();
  if (matchMedia("(max-width: 699px)").matches && V.big.hidden) { enlarge(f); V.bigT = setTimeout(() => { if (V && V.bigN === f.n) shut(); }, 3000); }
}
function mark(m) {
  const f = V.frames.get(m.f); if (!f || f.marks.length >= 3) return;
  f.marks.push(m);
  if (!f.fig || V.railed[0] !== f.n) toRail(f);
  const i = f.marks.length - 1;
  for (const svg of [f.svg, V.bigN === f.n ? V.bigSvg : null]) if (svg) svg.append(markEl(m, f, i, true));
  if (m.k === "label") ages();   // its words go in the caption too
}
/** One mark as SVG: a hand-drawn stroke in frame pixels (pathLength 1 so CSS can draw it in), or a label tag. */
function markEl(m, f, i, anim) {
  const col = COL[m.c] || COL.orange, sw = strokeOf(m, f);
  if (m.k === "label") {
    const g = sv("g", { class: "st-label" + (anim ? " st-draw" : "") }), fs = 0.045 * Math.min(f.w, f.h), x = m.x * f.w, y = m.y * f.h;
    const t = sv("text", { x: x + fs * 0.4, y: y + fs * 0.35, "font-size": fs, fill: "#fff", "font-weight": "600" }); t.textContent = m.t;
    const w = fs * 0.58 * m.t.length + fs * 0.8;
    g.append(sv("rect", { x, y: y - fs * 0.75, width: w, height: fs * 1.5, rx: fs * 0.4, fill: col, opacity: 0.92 }), t);
    if (anim) g.style.animationDelay = `${i * 400}ms`;
    return g;
  }
  const p = sv("path", { d: pathFor(m, f, f.n * 7 + i), stroke: col, "stroke-width": sw, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0.9, pathLength: 1, class: anim ? "st-draw" : "" });
  if (anim) p.style.animationDelay = `${i * 400}ms`;
  return p;
}
const rnd = seed => () => { seed = (seed * 16807 + 11) % 2147483647; return (seed % 1000) / 1000 - 0.5; };
/** How thick a mark's stroke is, in frame pixels. A ring or box is thinner: it goes round the writing (pathFor), which has to stay readable. */
export function strokeOf(m, f) {
  return (m.k === "circle" || m.k === "box" ? 0.012 : 0.03) * Math.min(f.w, f.h);
}
/** The path for a mark: an ellipse that overshoots its start, a slightly crooked box, two strokes for a tick or cross, an arrow with a head. */
export function pathFor(m, f, seed) {
  const r = rnd(seed + 1), W = f.w, H = f.h, cx = m.x * W, cy = m.y * H, rx = (m.w || 0.08) * W / 2, ry = (m.h || 0.06) * H / 2, j = v => (v + r() * 0.06 * Math.min(W, H) * 0.1).toFixed(1);
  // the middle of a ring's or box's stroke runs this far outside the writing's box, so the stroke's inner edge stays clear of it
  const out = 0.013 * Math.min(W, H);
  if (m.k === "circle") {
    const pts = [], a0 = -2.2 + r() * 0.4, rx2 = rx + out, ry2 = ry + out;
    for (let k = 0; k <= 26; k++) { const a = a0 + k / 24 * Math.PI * 2 * 1.05, s = 1 + r() * 0.06; pts.push(`${(cx + Math.cos(a) * rx2 * s).toFixed(1)} ${(cy + Math.sin(a) * ry2 * s).toFixed(1)}`); }
    return "M" + pts.join(" L");
  }
  if (m.k === "box") { const x0 = cx - rx - out, x1 = cx + rx + out, y0 = cy - ry - out, y1 = cy + ry + out; return `M${j(x0)} ${j(y0)} L${j(x1)} ${j(y0)} L${j(x1)} ${j(y1)} L${j(x0)} ${j(y1)} L${j(x0)} ${j(y0 - ry * 0.1)}`; }
  if (m.k === "tick") return `M${j(cx - rx)} ${j(cy)} L${j(cx - rx * 0.25)} ${j(cy + ry)} L${j(cx + rx)} ${j(cy - ry)}`;
  if (m.k === "cross") return `M${j(cx - rx)} ${j(cy - ry)} L${j(cx + rx)} ${j(cy + ry)} M${j(cx + rx)} ${j(cy - ry)} L${j(cx - rx)} ${j(cy + ry)}`;
  if (m.k === "underline") {   // a: the server's tilt in degrees (snap_underline: it follows writing that slopes in the camera), turned about the line's lower end
    // the line is 1/cos longer along its tilt so it spans the writing across (design pass 1220 #5: 3.4% short at 15°), from the same end
    const t = (+m.a || 0) * Math.PI / 180, px = t > 0 ? cx + rx : cx - rx, py = cy + ry, c = Math.cos(t), s = Math.sin(t), L = rx / (c || 1), x0 = px - (t > 0 ? 2 * L : 0);
    const p = (x, y) => `${j(px + (x - px) * c - (y - py) * s)} ${j(py + (x - px) * s + (y - py) * c)}`;
    return `M${p(x0, cy + ry)} Q${p(x0 + L, cy + ry * 1.3)} ${p(x0 + 2 * L, cy + ry * 0.9)}`;
  }
  if (m.k === "arrow") {
    const x2 = m.x2 * W, y2 = m.y2 * H, a = Math.atan2(y2 - cy, x2 - cx), hl = 0.05 * Math.min(W, H);
    const h1 = [x2 - hl * Math.cos(a - 0.45), y2 - hl * Math.sin(a - 0.45)], h2 = [x2 - hl * Math.cos(a + 0.45), y2 - hl * Math.sin(a + 0.45)];
    return `M${j(cx)} ${j(cy)} Q${j((cx + x2) / 2 + r() * 20)} ${j((cy + y2) / 2 + r() * 20)} ${x2.toFixed(1)} ${y2.toFixed(1)} M${h1[0].toFixed(1)} ${h1[1].toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} L${h2[0].toFixed(1)} ${h2[1].toFixed(1)}`;
  }
  return "";
}
function show(e) {
  const f = V.frames.get(e.f); if (!f) return;
  toRail(f);
  f.fig.classList.remove("st-pulse"); void f.fig.offsetWidth; f.fig.classList.add("st-pulse");
  if (e.w > 0 && e.h > 0) zoom(f, e); else zoom(f, null);
}
function zoom(f, z) {
  f.zoom = z;
  const set = box => { if (!box) return; if (!z) { box.style.transform = ""; return; }
    const s = Math.min(4, 1 / Math.max(z.w, z.h, 0.05)), x = Math.max(0, Math.min(1 - 1 / s, z.x + z.w / 2 - 0.5 / s)), y = Math.max(0, Math.min(1 - 1 / s, z.y + z.h / 2 - 0.5 / s));
    box.style.transform = `scale(${s.toFixed(3)}) translate(${(-x * 100).toFixed(2)}%, ${(-y * 100).toFixed(2)}%)`; };
  set(f.box); if (V.bigN === f.n) set(V.bigBox);
}
function tapFrame(f) { if (f.zoom) return zoom(f, null); enlarge(f); }
function enlarge(f) {
  clearTimeout(V.bigT);
  const box = el("div", "st-fbox"), img = el("img"); img.src = f.url; img.alt = tr("Your board, enlarged"); box.style.setProperty("--ar", (f.w / f.h).toFixed(4));
  const svg = sv("svg", { viewBox: `0 0 ${f.w} ${f.h}`, class: "st-marks", "aria-hidden": "true" });
  f.marks.forEach((m, i) => svg.append(markEl(m, f, i, false)));
  const z = el("div", "st-z"); z.append(img, svg); box.append(z); box.addEventListener("click", () => shut());
  const bar = el("div", "st-big-b");
  bar.append(btn("st-b", tr("Save"), () => save(f)), btn("st-b", tr("Close"), () => shut()));
  V.big.replaceChildren(box, bar); V.big.hidden = false; V.bigN = f.n; V.bigSvg = svg; V.bigBox = z;
  if (f.zoom) zoom(f, f.zoom);
  V.big.setAttribute("aria-label", tr("Frame, enlarged")); bar.lastChild.focus();
}
function shut() { if (!V) return; V.big.hidden = true; V.big.replaceChildren(); const f = V.frames.get(V.bigN); V.bigN = null; V.bigSvg = V.bigBox = null; if (f && f.fig) f.fig.focus(); }
/** Save an enlarged frame as a PNG with its marks (the only way a frame outlives the call). */
async function save(f) {
  const c = Object.assign(document.createElement("canvas"), { width: f.w, height: f.h }), x = c.getContext("2d");
  const img = new Image(); img.src = f.url; await img.decode().catch(() => {});
  x.drawImage(img, 0, 0, f.w, f.h);
  x.lineCap = x.lineJoin = "round"; x.globalAlpha = 0.9;
  for (const [i, m] of f.marks.entries()) {
    const col = COL[m.c] || COL.orange;
    if (m.k === "label") {
      const fs = 0.045 * Math.min(f.w, f.h), px = m.x * f.w, py = m.y * f.h, w = fs * 0.58 * m.t.length + fs * 0.8;
      x.fillStyle = col; x.beginPath(); x.roundRect ? x.roundRect(px, py - fs * 0.75, w, fs * 1.5, fs * 0.4) : x.rect(px, py - fs * 0.75, w, fs * 1.5); x.fill();
      x.fillStyle = "#fff"; x.font = `600 ${fs}px system-ui, sans-serif`; x.fillText(m.t, px + fs * 0.4, py + fs * 0.35);
    } else { x.strokeStyle = col; x.lineWidth = strokeOf(m, f); x.stroke(new Path2D(pathFor(m, f, f.n * 7 + i))); }
  }
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  const a = el("a"), u = URL.createObjectURL(blob); a.href = u; a.download = `board-${new Date(f.at).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.png`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
function ages() {   // each railed frame's caption: the words of its label marks (KaTeX for maths), how old it is, "board moved" when the board no longer matches
  if (!V) return;
  for (const n of V.railed) {
    const f = V.frames.get(n); if (!f || !f.cap) continue;
    const tags = f.marks.filter(m => m.k === "label" && m.t).map(m => m.t), key = tags.join("\n");
    if (f.capTags !== key) {
      f.capTags = key;
      f.cap.replaceChildren(...tags.map(t => { const s = el("span", "st-tag"); s.style.setProperty("--c", COL[f.marks.find(m => m.t === t).c] || COL.orange); s.append(...rich(t)); return s; }), f.time = el("time"));
    }
    const age = tr(ago(f.at));
    const when = f.moved ? `${age} · ${tr("board moved")}` : age;
    f.time.dateTime = new Date(f.at).toISOString();
    if (f.time.textContent !== when) f.time.textContent = when;
  }
}

// ---- keys, ending ----
function onKey(e) {
  if (!V || e.key !== "Escape") return;
  if (!V.menu.hidden) closeMenu();
  else if (!V.big.hidden) shut();
  else if (!V.hist.hidden) chatOpen(false);
  else return;
  e.preventDefault(); e.stopPropagation();
}
/** The browser's Back (backclose.js): the camera menu, the enlarged frame or the history closes first, as Escape closes them; on the bare
 *  screen Back is End (Cancel while framing), so the camera never stays on behind a page the person went back to. */
function onBack(e) {
  if (!V) return;
  e.preventDefault();
  if (!V.menu.hidden) closeMenu();
  else if (!V.big.hidden) shut();
  else if (!V.hist.hidden) chatOpen(false);
  else close();
}
/** End (the button, Cancel): hang up if a call is on, then take the screen down. */
function close() {
  if (!V) return;
  if (V.phase === "live" || V.phase === "starting") { if (inCall()) end(true); else finish(); }   // end() fires "ended", which runs finish
  else finish();
  if (V && V.phase !== "error") teardown();
}
/** The call ended (the tutor or the service ended it, or End): stop the camera, free every frame, say so, then go. An error stays with Close. */
function finish(err) {
  if (!V || V.phase === "closed") return;
  const was = V.phase; V.phase = "closed"; V.root.dataset.phase = "ended";
  stopTracks(); for (const t of V.timers) clearInterval(t); V.timers = []; clearTimeout(V.again);
  for (const f of V.frames.values()) URL.revokeObjectURL(f.url);
  V.frames.clear(); V.order = []; V.railed = []; V.rail.replaceChildren(); shut();
  // the framing row hides the bar (study.css :has): a call that fails while starting must take it down, or its Close is never seen
  if (err) { V.frame.hidden = true; setText(tr(err), "st-err"); V.bar.replaceChildren(btn("st-b", tr("Close"), () => teardown())); V.bar.firstChild.focus(); return; }
  setText(tr("Call ended."));
  const v = V; if (was !== "framing") setTimeout(() => { if (V === v) teardown(); }, 1200); else teardown();   // a new call may be open by then: its screen stays
}
function teardown() {
  if (!V) return;
  if (V.phase !== "closed") finish();
  if (!V) return;
  if (V.off) V.off();
  if (V.ro) V.ro.disconnect();
  V.thin.removeEventListener("change", V.lookWord);
  document.documentElement.style.overflow = V.overflow;
  document.removeEventListener("keydown", onKey); document.removeEventListener("visibilitychange", onVis);
  try { V.audio && V.audio.close(); } catch {}
  try { V.lock && V.lock.release(); } catch {}
  V.root.remove(); V = null;
}

/** For test/drive_study.mjs: the screen's state, the tuning, and a hand on the clock. */
export const __st = { T, open: () => !!V, state: () => V && { phase: V.phase, mode: V.mode, sent: V.n, frames: V.frames.size, railed: [...V.railed], marks: V.railed.map(n => V.frames.get(n).marks.length), lines: V.lines.length, text: V.text.dataset.src ?? V.text.textContent, advice: V.adviceT.textContent, blobs: [...V.frames.values()].map(f => f.url) }, judge, diff, oneSpot, pathFor, sendFrame: w => sendFrame(w) };
