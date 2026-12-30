// Phone: voice calls with the Hive (modules/phone). The call screen lives outside the rendered tree, on document.body,
// so a re-render never interrupts audio. On an ordinary call (C.live) the mic streams to the machine as 16 kHz PCM, a small piece every
// 160 ms (/api/phone/call/<id>/mic), and the machine does all the listening: when the person talks, what they say, whose voice it is, when
// they are done (modules/phone/talk.py). It answers in the event stream: `partial` (their words so far), `duck`/`unduck` (someone talks
// over the voice: play it softly, or go on), `stop` (it was the person: be quiet), and `say`, the agent's sentences as wav, which play in order.
// A study call, or a service without the live models, still finds speech here in the browser (a level gate with a noise floor) and sends
// whole turns to /turn, and the speech so far to /partial every ~1.2 s so the words show as they are said.
// Hold music is synthesised here, so it needs no file. Agents ring with `phone ring`: rings show as a banner on every page.
// Every page polls /calls, so a call placed on one device shows live on the others: in its thread's strip (callFor, used by
// the comms view), as "On a call" on the agent, and as a card here, where any of them can hang it up.
// A study call (study.js) runs on this same audio path: it starts with {study:true}, every route of it carries the call's key (?k=),
// its events also go to the listeners registered with onCallEvent, and this card stays hidden while study.js draws its own screen.
import { S, jget, post, emit } from "../core/store.js";
import { fix } from "../core/format.js";
import { tr } from "../core/dom.js";

const API = "/api/phone";
const LISTEN = new Set();   // study.js: every call event, and {kind:"speech"} when the person starts talking
/** A route of the current call, with its key on a study call. */
export const callUrl = (kind, q = "") => `${API}/call/${C.id}/${kind}?${C.key ? `k=${encodeURIComponent(C.key)}&` : ""}${q}`;
const fire = e => { for (const f of LISTEN) { try { f(e); } catch (x) { console.error(x); } } };
/** Listen to the call's events; returns the unsubscribe. */
export function onCallEvent(f) { LISTEN.add(f); return () => LISTEN.delete(f); }
const C = { id: null, n: 0, line: null, ctx: null, mic: null, proc: null, src: null, playing: [], cur: null, hold: null, muted: false,
  seg: null, partial: "", segAt: 0, inflight: false, known: false, kept: null, turn: null, heardAt: 0, over: false, noisy: false, still: 0, from: 0, ownEnd: null, ownAt: 0, wordsAt: 0, whereAt: 0, finding: false, whereOff: false, cropped: false, saidAt: -9, unmet: 0, sends: false, stale: false, talkAt: 0, talkTo: 0, loudAt: 0, lineAt: 0, holdT: null, pre: [], voiced: 0, quiet: 0, floor: 0.004, agent: "", state: "", lines: [], el: null, ended: true, thinking: false,
  live: false, up: null, soft: false, hearing: false, plain: null };
const V = 2;   // how this page calls; the machine refuses an older copy of it, whose sound it can't use (phone.py PAGE_V)

// ---- audio out ----
function ctx() {
  if (!C.ctx || C.ctx.state === "closed") C.ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (C.ctx.state !== "running") Promise.resolve(C.ctx.resume()).catch(() => {});   // "suspended", and iOS's "interrupted"
  return C.ctx;
}
// A browser that holds the sound back lets it go at a click, a tap or a key.
for (const t of ["pointerdown", "pointerup", "keydown"]) addEventListener(t, () => { if (!C.ended && C.ctx && C.ctx.state !== "running") ctx(); }, true);
// Speech plays one chunk at a time so the speed slider can act on what is already playing: each chunk carries the speed it
// was synthesised at, and plays at playbackRate = slider / that speed. An <audio> element keeps the pitch while the rate
// changes (preservesPitch); moving the slider retunes the running chunk, and queued ones take the live rate when they start.
// An element can be refused where Web Audio isn't (a page policy, a browser's autoplay rule, and the hold music still plays): a refused
// chunk plays through the AudioContext instead, with the pitch following the rate, and the service hears about it so a person needn't.
let SLIDER = 1.05;
const rate = c => Math.min(4, Math.max(0.25, SLIDER / (c.spd || SLIDER)));
const isPlaying = () => !!C.cur || C.playing.length > 0;
const left = c => Math.max(0, (c.a.duration || c.dur || 0) - (c.a.currentTime || 0)) / rate(c);
const remaining = () => (C.cur ? left(C.cur) : 0) + C.playing.reduce((t, c) => t + (c.dur || 0) / rate(c), 0);
const wavSeconds = b => (b.length - 44) / (new DataView(b.buffer).getUint32(28, true) || 1);
async function play(b64, spd) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const a = new Audio(URL.createObjectURL(new Blob([bytes], { type: "audio/wav" })));
  a.preservesPitch = a.mozPreservesPitch = a.webkitPreservesPitch = true;
  C.playing.push({ a, spd, bytes, dur: wavSeconds(bytes) }); if (!C.cur) next(); draw();
}
function next() {
  const c = C.playing.shift(); if (!c) { C.cur = null; draw(); return; }
  C.cur = c; c.a.playbackRate = rate(c); c.a.volume = C.soft ? SOFT : 1;
  c.a.onended = () => { URL.revokeObjectURL(c.a.src); if (C.cur === c) next(); };
  c.a.onerror = () => playBuffer(c, "element error " + (c.a.error ? c.a.error.code : ""));
  c.a.play().catch(e => playBuffer(c, e.name));
}
function reportPlayback(why) {
  if (C.playbackSaid || !C.id) return; C.playbackSaid = true;
  post(callUrl("playback"), { why }).catch(() => {});
}
async function playBuffer(c, why) {
  if (C.cur !== c || c.buffered) return; c.buffered = true;
  const el = c.a, url = el.src, at = el.currentTime || 0; el.onended = el.onerror = null; el.removeAttribute("src"); el.load(); URL.revokeObjectURL(url);
  const ac = ctx(); reportPlayback(why + ", audio context " + ac.state);
  let buf;
  try { buf = await ac.decodeAudioData(c.bytes.buffer.slice(0)); } catch (e) { reportPlayback("no voice: " + e.name); }
  if (C.cur !== c) return;
  if (!buf) return next();
  const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate(c); s.connect(ac.destination);
  let pos = at < buf.duration ? at : 0, t0 = ac.currentTime;   // from where the element stopped, not the start again
  const was = () => pos + (ac.currentTime - t0) * s.playbackRate.value;
  c.a = {   // what the rest of this file asks of an element
    src: "", onended: null, duration: buf.duration,
    get currentTime() { return was(); },
    get playbackRate() { return s.playbackRate.value; },
    set playbackRate(r) { pos = was(); t0 = ac.currentTime; s.playbackRate.value = r; },
    pause() { s.onended = null; try { s.stop(); } catch {} },
  };
  s.onended = () => { if (C.cur === c) next(); };
  s.start(0, pos);
}
export function setLiveSpeed(v) { SLIDER = +v; if (C.cur) C.cur.a.playbackRate = rate(C.cur); }   // the slider moved
// Someone talks over the voice: it goes on softly while the machine works out whether it is the person saying something. If not, it comes back up.
const SOFT = 0.25;
function soften(on) { C.soft = on; if (C.cur && !C.cur.buffered) C.cur.a.volume = on ? SOFT : 1; }
function stopPlayback() { const c = C.cur; C.cur = null; for (const q of C.playing) URL.revokeObjectURL(q.a.src); C.playing = []; if (c) { c.a.onended = c.a.onerror = null; c.a.pause(); URL.revokeObjectURL(c.a.src); } }
const W = { iv: null, key: "", say: "" };
export const __t = { play, remaining, cur: () => C.cur, events, C, W };   // for test/drive_phone_speed.mjs

// Soft hold music: a slow electric-piano arpeggio over a quiet pad, I–vi–IV–V in C, looping until pickup.
function holdStart() {
  if (C.hold) return;
  const a = ctx(), out = a.createGain(); out.gain.value = 0.0; out.gain.linearRampToValueAtTime(0.09, a.currentTime + 1.5);
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2400; lp.connect(out); out.connect(a.destination);
  const chords = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]], hz = m => 440 * 2 ** ((m - 69) / 12);
  const note = (m, t, len, v, type = "sine") => {
    const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = hz(m);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g); g.connect(lp); o.start(t); o.stop(t + len + 0.05);
  };
  let bar = 0, t = a.currentTime + 0.2;
  const tick = () => {
    while (t < a.currentTime + 1.5) {
      const ch = chords[bar % 4], beat = 0.42;
      note(ch[0] - 12, t, beat * 8, 0.18, "triangle"); for (const m of ch) note(m, t, beat * 8, 0.035, "triangle");
      const pat = [0, 1, 2, 3, 2, 1, 2, 3];
      pat.forEach((k, i) => { note(ch[k] + 12, t + i * beat, 1.6, 0.16); note(ch[k] + 24, t + i * beat, 0.6, 0.025); });
      t += beat * 8; bar++;
    }
  };
  tick(); C.hold = { out, iv: setInterval(tick, 400) };
}
function holdStop() {
  if (!C.hold) return;
  const { out, iv } = C.hold, a = ctx(); clearInterval(iv); C.hold = null;
  out.gain.cancelScheduledValues(a.currentTime); out.gain.setValueAtTime(out.gain.value, a.currentTime); out.gain.linearRampToValueAtTime(0, a.currentTime + 0.6);
  setTimeout(() => out.disconnect(), 800);
}
function chime(n = 2) {
  const a = ctx(); [0, 0.18].slice(0, n).forEach((d, i) => {
    const o = a.createOscillator(), g = a.createGain(); o.type = "sine"; o.frequency.value = i ? 784 : 659;
    const t = a.currentTime + d; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 1);
  });
}

// ---- audio in: find speech, send each utterance ----
const OWN_FIN = /[^.][.?!]["')]?$/, UNFIN = /\b(uh|um|so|and|but|like|or|the|a|to)\W*$/i;
function cutIn() {
  if (isPlaying() || C.line) { C.line = null; stopPlayback(); post(callUrl("interrupt"), {}).catch(() => {}); }   // C.line: between a line's two sounds
  fire({ kind: "speech" });
}
// Where the person's own voice was in the sound just sent, from the voice lock: null = it can't tell (no lock: the quiet rule alone),
// [] = speech, none of it theirs, [from, to] = seconds into that sound. `at` and `end` are the turn's seconds at that sound's two ends.
// Nothing is dropped from the turn: C.from only says where the next look starts. It moves only once the lock has matched the person in
// this call, so a lock that doesn't fit them changes nothing.
function ownVoice(own, text, at, end, frameS) {
  if (!Array.isArray(own)) { if (text && C.noisy) { C.noisy = false; cutIn(); } return; }
  if (own.length) { if (end <= C.ownAt) return; const first = C.ownEnd === null; C.known = true; C.ownEnd = at + own[1]; C.ownAt = end; if (first && C.noisy) cutIn(); return; }
  if (!C.known || C.ownEnd !== null || end - at <= 4) return;
  C.noisy = true; C.from = Math.max(C.from, Math.floor((end - 2) / frameS));  // only other people so far: look at the last 2 s from here on
}
// The mic of a live call, sent on as it comes in. One request at a time: what gathers while one is under way goes with the next, so a slow
// network makes the pieces bigger, never out of order. `at` is a piece's first sample's place in the call; a piece sent again counts once.
// ---- is the sound getting there? ----
// The person talked through a whole call and nothing reached the machine, while the card said "Go ahead, I'm listening" (2026-12-25, call 6ca47c3602).
// So on an ordinary call the page looks twice a second at every step from the mic to the machine, says on the card which one is stuck, tries it again
// itself, and tells the machine what it saw (~/.hive/phone-trouble.jsonl). A study call has its own screen and isn't watched.
const SOUND = 2e-5;   // under this a mic gives nothing at all: muted by its own switch or the system. A silent room is well above it.
const watching = () => !C.ended && !C.study;
function watch() {
  clearInterval(W.iv);
  Object.assign(W, { key: "", say: "", since: 0, told: false, askAt: 0, openAt: 0, idAt: 0, frames: 0, frameAt: 0, soundAt: 0, peak: 0, offAt: 0, mutedAt: 0, sentAt: 0, okAt: 0, failAt: 0, failWhy: "", againAt: 0, drawnAt: 0 });
  W.iv = setInterval(look, 500);
}
const micTrack = () => C.mic && C.mic.getTracks()[0];
/** What is stuck now: [a word for the log, what the card says], or null. */
function stuck(now) {
  const over = (t, ms) => !!t && now - t > ms, t = micTrack();
  W.offAt = C.ctx && C.ctx.state !== "running" ? W.offAt || now : 0;
  W.mutedAt = t && t.muted ? W.mutedAt || now : 0;
  if (!W.openAt) return over(W.askAt, 2000) ? ["asking", "Waiting for your microphone. If the browser asks, choose Allow."] : null;
  if (over(W.offAt, 1500)) return ["paused", "Your browser is holding the sound back. Click or tap anywhere to turn it on."];
  if (W.frameAt < W.openAt ? over(W.openAt, 4500) : over(W.frameAt, 2500)) return ["no frames", "Nothing is coming from your microphone. Trying it again…"];
  if (C.muted) return null;
  if (over(W.mutedAt, 1500) || (W.soundAt < W.openAt && over(W.openAt, 5000))) return ["silent", `No sound from your microphone (${(t && t.label) || "?"}). Is it muted?`];
  if (C.live && (over(W.failAt, 3000) || over(W.sentAt, 3000) || (!W.okAt && over(W.idAt, 4000)))) return ["not sent", "Your sound isn't getting through. Trying again…"];
  return null;
}
function look() {
  if (!watching()) { clearInterval(W.iv); return; }
  const now = Date.now(), [key, say] = stuck(now) || ["", ""];
  if (key !== W.key) {
    if (W.told) tell(`${W.key}: over after ${Math.round((now - W.since) / 1000)} s`);
    Object.assign(W, { key, say, since: now, told: false }); draw();
  }
  if (key && !W.told && (key !== "asking" || now - W.since > 8000)) { W.told = true; tell(`${key}: ${micState()}`); }
  if (key === "no frames" && now - W.againAt > 8000) { W.againAt = now; micAgain(true); }
}
/** For the log: numbers and states only, no device's name. */
function micState() {
  const a = C.ctx, t = micTrack(), now = Date.now(), ago = x => (x ? `${((now - x) / 1000).toFixed(1)} s ago` : "never");
  return `audio ${a ? `${a.state} at ${a.sampleRate} Hz` : "none"}, mic ${t ? `${t.readyState}${t.muted ? " muted" : ""}` : "none"}, open ${ago(W.openAt)}, ${W.frames} frames, last ${ago(W.frameAt)}, loudest ${W.peak.toFixed(5)}, got through ${ago(W.okAt)}${W.failWhy ? `, last failure ${W.failWhy}` : ""}, page ${document.visibilityState}`;
}
const TELLS = []; let telling = false;
/** Tells the machine what went wrong, for its log. Kept and sent again while the network is gone, after the call too. */
async function tell(why) {
  TELLS.push({ why: String(why).slice(0, 400), call: C.id || "", at: Date.now() }); if (TELLS.length > 10) TELLS.shift();
  if (telling) return; telling = true;
  for (let i = 0; TELLS.length && i < 40; i++) {
    const x = TELLS[0];
    try { await post(`${API}/trouble`, { why: x.why, call: x.call, ago: Math.round((Date.now() - x.at) / 1000) }); if (TELLS[0] === x) TELLS.shift(); }
    catch { await new Promise(f => setTimeout(f, 3000)); }
  }
  telling = false;
}
function sawFrame(x) {
  let p = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v; }
  const now = W.frameAt = Date.now(); W.frames++; if (p > W.peak) W.peak = p; if (p > SOUND) W.soundAt = now;
  if (now - W.drawnAt > 90) { W.drawnAt = now; micBar(C.muted ? 0 : p); }
}

const pcm16 = v => Math.max(-1, Math.min(1, v)) * 32767;
const PIECE = 2560, KEEP = 20 * 16000;   // 160 ms at 16 kHz; what is kept while the network is gone
class Uplink {
  constructor(rate) { Object.assign(this, { step: rate / 16000, pos: 0, n: 0, sum: 0, cnt: 0, out: [], psum: 0, pout: [], at: 0, busy: false, end: false }); }
  /** Down to 16 kHz without a seam between frames: each output sample is the average of the input samples in its span. */
  add(x, plain) {
    const y = plain || x;   // `pout` runs beside `out`, sample for sample; without a plain copy the usual one stands in
    for (let i = 0; i < x.length; i++) {
      this.sum += x[i]; this.psum += y[i]; this.cnt++; this.n++;
      if (this.n >= this.pos + this.step) { this.out.push(pcm16(this.sum / this.cnt)); this.pout.push(pcm16(this.psum / this.cnt)); this.sum = this.psum = this.cnt = 0; this.pos += this.step; }
    }
    if (this.out.length > KEEP) this.drop(this.out.length - KEEP);
    if (this.out.length >= PIECE) this.send();
  }
  drop(k) { this.out.splice(0, k); this.pout.splice(0, k); this.at += k; }
  /** Muted: what was said so far counts, nothing after it is sent. */
  stop() { if (!this.end) { this.end = true; this.send(); } }
  async send() {
    if (this.busy || C.ended || !C.id || C.up !== this) return;
    this.busy = true; const end = this.end, n = this.out.length, two = !!C.plain, at = this.at, pcm = Int16Array.from(two ? this.out.concat(this.pout) : this.out);
    let ok = false, why = ""; W.sentAt = Date.now();
    try {
      const r = await fetch(callUrl("mic", `at=${at}&play=${(remaining() || 0).toFixed(2)}${end ? "&end=1" : ""}${two ? "&plain=1" : ""}`), { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Hive-Dash": "1" }, body: pcm.buffer, signal: AbortSignal.timeout(8000) });
      ok = r.ok; if (!ok) why = `status ${r.status}`; if (r.status === 409) C.live = false;
      if (ok && two && (await r.json()).plain === false && C.up === this) plainStop();
    } catch (e) { why = e.name || "error"; }
    W.sentAt = 0; if (ok) { if (!W.okAt) { W.okAt = Date.now(); draw(); } W.okAt = Date.now(); W.failAt = 0; } else { W.failAt ||= Date.now(); W.failWhy = why; }
    if (ok) { const k = at + n - this.at; if (k > 0) this.drop(k); }
    else await new Promise(f => setTimeout(f, 400));
    this.busy = false;
    if (this.out.length >= PIECE || (this.end && !(ok && end))) this.send();
  }
}
function frameLive(x, rate, plain) {
  if (!C.id) return;
  if (!C.up) C.up = new Uplink(rate);
  if (C.up.step !== rate / 16000) Object.assign(C.up, { step: rate / 16000, pos: 0, n: 0, sum: 0, cnt: 0 });   // another mic, at another rate
  if (C.muted) { C.up.stop(); return; }
  C.up.end = false; C.up.add(x, plain);
}
// The mic's frames come from an audio worklet, which the page's own work can't make skip a beat; a browser without one uses the old processor node.
const TAP = new URL("./mic-tap.js", import.meta.url).href;
async function tap(a, src, onFrame) {
  if (!C.study && a.audioWorklet) {
    try {
      if (!a.tapped) { await Promise.race([a.audioWorklet.addModule(TAP), new Promise((_, no) => setTimeout(no, 3000, Error("its file took over 3 s")))]); a.tapped = true; }
      const n = new AudioWorkletNode(a, "mic-tap", { numberOfInputs: 2, numberOfOutputs: 1 }); n.port.onmessage = e => onFrame(e.data.x, e.data.plain); return n;
    } catch (e) { console.warn("phone: no audio worklet", e); }
  }
  const n = a.createScriptProcessor(2048, 1, 1); n.onaudioprocess = e => onFrame(new Float32Array(e.inputBuffer.getChannelData(0))); return n;
}
// Chrome's echo remover takes the person's words away too when the agent has just begun to speak. So the first seconds of a call on a computer
// send a second copy of the mic that hasn't been through it. The machine uses it when the agent's voice isn't in it (headphones), and says when it
// has no more use for it. Chrome on a computer only: other browsers may give both copies the same treatment, or stop the first.
async function plainStart(mic) {
  const ua = navigator.userAgentData, here = () => !C.ended && C.mic === mic && C.proc && C.proc.port;
  if (!ua || ua.mobile || C.study) return;
  let s = null;
  try {
    s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ec = m => m.getAudioTracks()[0].getSettings().echoCancellation;
    if (!here() || ec(s) !== false || ec(mic) === false) throw Error("not used");
    const src = ctx().createMediaStreamSource(s); src.connect(C.proc, 0, 1); C.plain = { s, src };
  } catch { if (s) s.getTracks().forEach(t => t.stop()); }
}
function plainStop() { const p = C.plain; C.plain = null; if (p) { try { p.src.disconnect(); } catch {} p.s.getTracks().forEach(t => t.stop()); } }
async function micStart(first = false) {
  const a = ctx(), no = C.no; W.askAt = Date.now(); W.openAt = 0;
  const got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  if (C.ended || C.no !== no) { got.getTracks().forEach(t => t.stop()); return; }   // hung up while the browser was asking
  C.mic = got; W.openAt = Date.now();
  C.src = a.createMediaStreamSource(C.mic);
  const mic = C.mic, one = mic.getTracks()[0]; if (one) one.onended = () => { if (!C.ended && C.mic === mic) micAgain(); };   // unplugged, or the headset went away
  const frameS = 2048 / a.sampleRate;
  const onFrame = (x, plain) => {
    if (C.ended) return;
    if (!C.study) sawFrame(x);
    if (C.live) return frameLive(x, a.sampleRate, plain);
    let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    const rms = Math.sqrt(s / x.length);
    C.level = rms;
    if (C.study && (C.sends !== canSend() || C.stale !== tooLong())) { C.sends = canSend(); C.stale = tooLong(); fire({ kind: "sends", on: C.sends, stale: C.stale }); }   // the line about Look now says what a tap does at this moment (study.js, tip)
    if (C.muted || C.state === "hold") {  // muting mid-sentence sends what was said so far; it never drops it or touches the call
      C.pre = []; C.voiced = 0;
      if (C.seg) { const seg = C.seg, len = seg.length * frameS; C.seg = null; if (C.muted && len - C.quiet > 0.6) sendTurn(seg, a.sampleRate); else C.partial = ""; draw(); }
      return;
    }
    if (!C.seg) C.floor = rms < C.floor ? C.floor * 0.9 + rms * 0.1 : C.floor * 0.995 + rms * 0.005;
    const gate = Math.max(0.012, C.floor * 3.2) * (isPlaying() ? 2.6 : 1);  // the voice's own echo needs a higher bar
    const loud = rms > gate;
    if (isPlaying()) C.saidAt = a.currentTime;
    C.still = loud ? 0 : C.still + frameS; if (!C.seg && C.still >= 1.5) C.noisy = false;  // the others have stopped
    if (!C.seg) {
      C.pre.push(x); if (C.pre.length > Math.ceil(0.45 / frameS)) C.pre.shift();
      C.voiced = loud ? C.voiced + 1 : 0;
      // On a study call, while the voice plays, a cut-in needs 0.35 s of voice, not 0.12: a short burst of the tutor's own echo used to stop it mid-line,
      // so it said the line again (person, 2026-12-17: "keeps repeating"). The 0.45 s lead-in keeps the person's first word.
      if (C.voiced >= Math.ceil((C.study && (isPlaying() || C.line) ? 0.35 : 0.12) / frameS)) {
        if (Date.now() - C.loudAt > 1000) C.talkAt = Date.now();   // a turn can end while the others talk on (its length, `own`): that is still the same talk
        C.seg = [...C.pre]; C.quiet = 0; C.pre = []; C.partial = ""; C.segAt = a.currentTime; C.from = 0; C.cropped = false; C.ownEnd = null; C.ownAt = C.wordsAt = C.whereAt = C.unmet = 0; C.over = isPlaying() || !!C.line;
        if (!C.noisy) cutIn();  // with other people talking nearby, wait until it is known to be the person (ownVoice)
        draw();
      }
      return;
    }
    C.seg.push(x);
    C.talkTo = Date.now(); if (loud) C.loudAt = C.talkTo;
    C.quiet = rms > gate * 0.6 ? 0 : C.quiet + frameS;  // hysteresis: a softer trailing word still counts as speech, so a pause isn't taken for the end
    const len = C.seg.length * frameS;
    // End of turn: a shorter pause after a finished sentence (the live transcript ends in . ? !, not "..." or a filler like
    // "uh" or "so") or a short reply, a longer one mid-thought, so a pause to think doesn't cut the person off. Whisper
    // puts a full stop on most fragments, so even "finished" waits over a second (the person: "please stretch that").
    const p = (C.partial || "").trim(), fin = OWN_FIN.test(p) && !UNFIN.test(p), done = len < 1.6 || (fin && !C.cropped);
    // Other people's talk keeps the mic loud, so quiet alone never ends a turn there. When the service has found the person's own
    // voice in the sound (ownVoice), their own silence ends it too. Its waits are longer than the quiet rule's: the service sees them start again about 1 s late.
    const own = C.ownEnd !== null && C.ownAt - C.ownEnd >= (fin && C.wordsAt >= C.ownEnd - 0.3 ? 2.1 : 3.2);  // "finished" counts only if the words reach the end of their voice
    if (C.quiet >= (done ? 1.5 : 2.6) || len > 120 || own) { const seg = C.seg; C.seg = null; C.voiced = 0; C.noisy = own; if (len - C.quiet > 0.25) sendTurn(own ? seg.slice(C.from) : seg, a.sampleRate, own); else C.partial = ""; draw(); return; }
    if (!C.inflight && a.currentTime - C.segAt >= 1.2 && len > 0.6) { C.segAt = a.currentTime; sendPartial(C.seg, a.sampleRate, frameS, C.quiet < 0.5); }
    else if (C.inflight && !C.finding && !C.whereOff && C.quiet < 0.5 && a.currentTime - Math.max(C.segAt, C.whereAt) >= Math.max(1.2, (C.seg.length - C.from) * frameS / 20)) { C.whereAt = a.currentTime; sendWhere(C.seg, a.sampleRate, frameS); }
  };
  const hook = tap(a, C.src, onFrame).then(proc => {
    if (C.ended || C.mic !== mic) { mic.getTracks().forEach(t => t.stop()); return; }
    C.proc = proc; const mute = a.createGain(); mute.gain.value = 0;
    C.src.connect(C.proc); C.proc.connect(mute); mute.connect(a.destination);
    if (first) plainStart(mic);
  });
  // A live call is placed without waiting for the tap, so a slow connection to its file doesn't hold up the hello.
  if (C.study) await hook; else hook.catch(e => { if (!C.ended && C.mic === mic) { C.err = String(e.message || e); end(); } });
}
/** The mic went away in the middle of a call: take the one the computer has now. */
async function micAgain(fresh = false) {
  const no = C.no, gone = () => C.ended || C.no !== no;
  if (C.reopening === no) return; C.reopening = no;
  micStop();
  if (fresh && !(C.cur && C.cur.buffered)) {   // the sound engine itself may be what's stuck: a new one, with the hold music carried over
    const old = C.ctx, held = !!C.hold; holdStop(); C.ctx = null; setTimeout(() => { try { Promise.resolve(old.close()).catch(() => {}); } catch {} }, 900); if (held) holdStart();
  }
  for (let i = 0; i < 5 && !gone(); i++) {
    try { await micStart(); if (C.reopening === no) C.reopening = null; return; } catch { await new Promise(f => setTimeout(f, 1000)); }
  }
  if (!gone()) { C.reopening = null; C.err = "No microphone found on this device."; tell("the mic went away and didn't come back"); end(); }
}
function micStop() {
  plainStop();
  try { C.proc && (C.proc.port ? C.proc.port.onmessage = null : C.proc.onaudioprocess = null, C.proc.disconnect()); C.src && C.src.disconnect(); } catch {}
  if (C.mic) C.mic.getTracks().forEach(t => t.stop());
  C.mic = C.proc = C.src = null;
}
function toPcm(frames, rate) {
  const n = frames.reduce((k, f) => k + f.length, 0), all = new Float32Array(n);
  let o = 0; for (const f of frames) { all.set(f, o); o += f.length; }
  const ratio = rate / 16000, m = Math.floor(n / ratio), pcm = new Int16Array(m);
  for (let i = 0; i < m; i++) {  // average over each output sample's span: a cheap low-pass before decimating
    const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio)); let s = 0;
    for (let j = a; j < b; j++) s += all[j];
    pcm[i] = Math.max(-1, Math.min(1, s / (b - a))) * 32767;
  }
  return pcm;
}
const sendPcm = (kind, pcm, q = "", signal = undefined) => fetch(callUrl(kind, q), { method: "POST", signal, headers: { "Content-Type": "application/octet-stream", "X-Hive-Dash": "1" }, body: pcm.buffer }).then(r => r.json()).catch(() => ({}));
// The service writes down only the person's own stretch when 1 s or more of other sound follows it (phone.py, `cut`). That sound may be
// the person starting again, not recognised yet, so such a text says nothing about whether they have finished (C.cropped).
async function sendPartial(frames, rate, frameS, loud) {  // cut=1: the mic is still loud, so if the person has stopped, others are talking: write down only the person's stretch
  const seg = frames, at = C.from * frameS, end = seg.length * frameS, clear = C.ctx.currentTime - C.saidAt >= Math.min(3, end - at + 0.3); C.inflight = true;
  try { const j = await sendPcm("partial", toPcm(frames.slice(C.from), rate), loud ? "own=1&cut=1" : "own=1", AbortSignal.timeout(20000)); if (C.seg === seg) { unmet(j, loud, clear); if (j.text) { C.partial = j.text; C.wordsAt = end; C.cropped = loud && Array.isArray(j.own) && j.own.length > 0 && end - at - j.own[1] >= 1; } ownVoice(j.own, j.text, at, end, frameS); if (j.text) draw(); } }
  finally { C.inflight = false; }
}
// Someone talks and the voice lock doesn't find the person: that is other people, or a short question of theirs it missed (about half of the one-second
// ones over other talk). Only they know which, so the study screen says once in a call that a tap on Look now sends it (study.js, `nobody`). A look
// counts only with the tutor's own voice out of its sound (`clear`), and it takes two in a row, or one and a turn that came back empty (sendTurn).
function unmet(j, loud, clear) {
  if (!C.study || j.text == null) return;   // no answer: the service was busy, or the network was
  C.unmet = Array.isArray(j.own) && !j.own.length && clear ? C.unmet + 1 : 0;
  if (C.unmet >= 2 && loud) fire({ kind: "nobody" });
}
// On a busy machine the words of a look take seconds, and with other people talking the turn can't end before it knows where the person's
// voice stops. That alone takes a fraction of a second, so while the words are still out, ask for it by itself. Every such look sends the
// whole turn again: the longer the turn, the rarer they get. A service that doesn't know the question answers with words: stop asking.
async function sendWhere(seg, rate, frameS) {
  const at = C.from * frameS, end = seg.length * frameS; C.finding = true;
  try { const j = await sendPcm("partial", toPcm(seg.slice(C.from), rate), "where=1", AbortSignal.timeout(8000)); if ("text" in j) C.whereOff = true; else if (C.seg === seg && Array.isArray(j.own) && j.own.length) ownVoice(j.own, "", at, end, frameS); }
  finally { C.finding = false; }
}
// The person's words are not to be lost when the network drops or the Hive restarts. A turn that gets no answer is sent again, with its number and how
// long ago it ended, until the service has it: the service hears a number once (phone.py /turn). Later turns wait for it, so they arrive in order.
// After SEND_FOR_MS without an answer the call's screen says that it didn't get through. A service that can't count (no `again`) gets it once.
const UNSENT = "That question didn't get through. Please ask it again.", SEND_FOR_MS = 60000, TURN_MS = 10000, AGAIN_MS = 1500;
async function carry(pcm, q, id, end) {   // resolves to the service's answer, or { lost: true }
  const me = { no: ++C.sent, bad: false }, off = () => C.ended || C.id !== id, rest = ms => new Promise(f => setTimeout(f, ms)); let since = 0, tries = 0;
  C.unsent.push(me); const all = C.unsent;
  try {
    for (;;) {
      while (all.some(t => t.bad && t.no < me.no) && !off()) await rest(200);
      if (off()) return {};
      const late = tries++ || Date.now() - end > 1000 ? `&late=${((Date.now() - end) / 1000).toFixed(2)}` : "", stop = new AbortController(), slow = C.again ? setTimeout(() => stop.abort(), TURN_MS + pcm.byteLength / 25) : 0;
      try {
        const r = await fetch(callUrl("turn", C.again ? `${q}${q ? "&" : ""}id=${me.no}&b=${pcm.byteLength}${late}` : q), { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/octet-stream", "X-Hive-Dash": "1" }, body: pcm.buffer });
        if (r.ok) { const j = await r.json(); if (!j.busy) return j; since = 0; me.bad = false; await rest(500); continue; }   // busy: the service has it and is still writing it down
        if (r.status < 500) return { lost: true };
      } catch { if (stop.signal.aborted && C.poll) C.poll.abort(); }   // no answer at all: the events poll is likely on the same dead connection
      finally { clearTimeout(slow); }
      if (off()) return {};
      since ||= Date.now(); me.bad = true;
      if (!C.again || Date.now() - since >= SEND_FOR_MS) return { lost: true };
      await rest(AGAIN_MS);
    }
  } finally { all.splice(all.indexOf(me), 1); }
}
function sendTurn(frames, rate, own = false, tap = "") {   // resolves to true when words were heard in it
  const pcm = toPcm(frames, rate), id = C.id, end = Date.now(), over = C.over, missed = C.unmet > 0; C.unmet = 0;
  C.thinking = true; draw();
  const p = (async () => {
    const j = await carry(pcm, tap ? "own=1" + tap : own ? "own=1" : "", id, end);
    if (j.text) { if (C.id === id) { C.kept = null; C.heardAt = Date.now(); } return true; }
    if (C.id !== id) return false;
    if (j.lost && !C.ended) { C.thinking = false; C.partial = ""; C.lines.push({ who: "", text: tr(UNSENT) }); draw(); fire({ kind: "unsent", text: UNSENT }); return false; }
    C.thinking = false; C.partial = ""; draw();   // nothing heard (noise, a cough): back to listening
    if (C.study && !tap && !over && j.why !== "echo" && C.heardAt <= end) { const f = frames.slice(-Math.ceil(KEEP_S * rate / 2048)); C.kept = { frames: f, rate, at: Date.now(), from: end - secs(f, rate) * 1000 }; if (missed) fire({ kind: "nobody" }); }   // begun over the tutor's voice, it may be that voice; with words heard since, it is an old question
    return false;
  })();
  C.turn = p; p.then(() => { if (C.turn === p) C.turn = null; });
  return p;
}

// ---- Look now ----
// With other people talking, the voice lock misses about a third of one-second questions, and then the page can't tell that the turn is over
// or the service drops it as someone else's. A tap on "Look now" says that the person did ask something. It ends the open sentence, or takes
// the last one that came back empty, and the service looks for their voice in it with a lower bar (phone.py, `tap`). The mic stays on.
const KEEP_S = 15, KEPT_MS = 10000, TAIL_MS = 500;   // the service looks back 12 s (speaker.py TAP_BACK)
const secs = (frames, rate) => frames.length * 2048 / rate;
const fresh = () => C.kept && Date.now() - C.kept.at < KEPT_MS;
const openTurn = () => C.seg && (C.seg.length * 2048 / C.ctx.sampleRate) - C.quiet > 0.25;
const canSend = () => !C.muted && C.state !== "hold" && !!(openTurn() || C.turn || fresh());   // a tap now would send sound, not only the picture
// While others talk on without a break there is always sound to send, but the service looks for the person only in its last 12 s (TAP_BACK). The line comes
// after two looks, so what they asked began less than about 4 s before it: count from there, or from the start of this talk if that is later.
const REACH_MS = 12000, tooLong = () => !!C.lineAt && C.talkTo - Math.max(C.talkAt, C.lineAt - 4000) > REACH_MS;
/** The line about Look now is on the screen from now on. */
export const lineCame = () => { C.lineAt = Date.now(); };
function tapTurn(frames, rate, k) {   // k: the kept part the sound starts with. The service is told how long ago that began and how long it is.
  C.kept = null; C.unmet = 0; fire({ kind: "tapped" });   // the tutor's voice stays on until the service has found words (phone.py /turn)
  return sendTurn(frames, rate, true, "&tap=1" + (k ? "&kept=" + ((Date.now() - k.from) / 1000).toFixed(2) + ":" + secs(k.frames, rate).toFixed(2) : ""));
}
/** null = there is nothing to send; otherwise a promise: true when the tutor has the person's words. Nothing new is sent once `within` ms have gone by. */
export function tapSend(within = Infinity) {
  if (C.ended || !C.id || !C.study || !canSend()) return null;
  return tapGo(C.id, within);
}
async function tapGo(id, within) {
  const t0 = Date.now(), out = C.turn ? [C.turn] : [], off = () => C.ended || C.id !== id || C.muted || C.state === "hold";
  if (C.seg && C.quiet < 0.3) await new Promise(f => setTimeout(f, TAIL_MS));   // the tap often comes on the last word
  if (C.id === id && C.turn && !out.includes(C.turn)) out.push(C.turn);   // sent in that half second: by its own end, or by Mute
  if (!off() && openTurn()) {
    const seg = C.seg, rate = C.ctx.sampleRate, max = Math.ceil(KEEP_S * rate / 2048);
    // The lock knows them: the last 15 s are all the service looks at, and more only if they were found further back. Else the whole sentence.
    const part = C.known ? seg.slice(Math.max(0, C.ownEnd !== null ? Math.min(C.from, seg.length - max) : seg.length - max)) : seg;
    const k = C.ownEnd === null && fresh() && C.kept.rate === rate ? C.kept : null;
    C.seg = null; C.voiced = 0; C.noisy = true;   // the others are still talking: that is no cut-in
    out.push(tapTurn(k ? [...k.frames, ...part] : part, rate, k));
  }
  if (out.length && await new Promise(f => { let left = out.length; for (const p of out) p.then(ok => { if (ok || !--left) f(ok); }); })) return true;
  if (C.id === id && C.heardAt >= t0) return true;   // sent and answered within that half second
  if (off() || !fresh() || Date.now() - t0 >= within) return false;
  return tapTurn(C.kept.frames, C.kept.rate, C.kept);
}

// ---- the call ----
export async function startCall({ to = null, ring = null, quiet = false, thread = null, study = false } = {}) {
  if (!C.ended) return;
  Object.assign(C, { seg: null, line: null, partial: "", inflight: false, finding: false, whereOff: false, ended: false, known: false, kept: null, turn: null, heardAt: 0, over: false, noisy: false, still: 0, saidAt: -9, unmet: 0, sends: false, stale: false, talkAt: 0, talkTo: 0, loudAt: 0, lineAt: 0, n: 0, lines: [], state: "connecting", agent: study ? "Tutor" : to || (thread ? "a new agent" : "the Hive"), muted: false, err: "", lost: false, playbackSaid: false, study, key: null, id: null, live: false, up: null, soft: false, hearing: false, old: false });
  const me = C.no = (C.no || 0) + 1, gone = () => C.ended || C.no !== me;   // a second call placed while the first still waits for the mic is the one that counts
  plainStop();
  if (!study) watch();
  draw(); ctx(); chime(1);
  try {
    await micStart(true);
    if (gone()) return;   // hung up (End, Cancel) while the mic was being asked for: micStart let it go
    const r = await post(`${API}/call`, study ? { study: true, parts: true, quiet, thread } : { v: V, to, ring, quiet, thread });
    if (r.error) { C.old = !!r.old; throw new Error(C.old ? "This page is an old copy and calls don't work on it any more. Reload it, then call again." : r.error); }
    if (gone()) {   // hung up while the service was starting it: end the call it made, so no tutor runs for nobody
      if (C.no === me) micStop(); if (r.id) post(`${API}/call/${r.id}/end?${r.key ? `k=${encodeURIComponent(r.key)}` : ""}`, {}).catch(() => {}); return;
    }
    C.id = r.id; C.agent = r.agent; C.key = r.key || null; C.live = !!r.live; C.again = !!r.again; C.sent = 0; C.unsent = []; C.seg = null; W.idAt = Date.now();
    events(r.id);
  } catch (e) { if (gone()) return; if (!study) tell(`couldn't start: ${e.name} ${e.message}, ${micState()}`); C.err = e.name === "NotAllowedError" ? "The browser didn't allow the microphone." : e.name === "NotFoundError" ? "No microphone found on this device." : String(e.message || e); end(false); }
  draw(); fire({ kind: C.ended ? "failed" : "started", id: C.id, err: C.err });
}
const LOST_MS = 4000, POLL_MS = 40000;   // the service answers a poll within 25 s; one that takes longer is on a dead connection
async function events(id) {
  let since = 0;   // when the Hive stopped answering (no network, the dash restarting, a 5xx): after LOST_MS the call's screen says so, and clears it when an answer comes
  while (!C.ended && C.id === id) {
    let r;
    const poll = C.poll = new AbortController(), slow = setTimeout(() => poll.abort(), POLL_MS);
    try { r = await jget(callUrl("events", `after=${C.n}`), { signal: poll.signal }); }
    catch (e) {
      if (C.ended || C.id !== id) return;
      if (e.status === 404 || e.status === 410) { C.err = "The call ended on our side."; end(false); return; }   // the service restarted or reaped it: say so, don't poll for good
      if (!since) since = Date.now();
      if (!C.lost && Date.now() - since >= LOST_MS) { C.lost = true; draw(); fire({ kind: "unreachable" }); }
      await new Promise(f => setTimeout(f, 1500)); continue;
    } finally { clearTimeout(slow); }
    if (C.id !== id) return;   // a late answer of the last call: its lines and its end are not the new call's
    since = 0;
    if (C.lost) { C.lost = false; draw(); fire({ kind: "reachable" }); }
    for (const e of r.events || []) {
      C.n = e.n + 1;
      if (e.kind === "say" && e.more) { if (C.line === e.line) { C.line = null; if (e.audio) play(e.audio, e.speed); } }   // the rest of a line whose first sentence is playing: no caption of its own, and none of it once the line was cut
      else if (e.kind === "say") { C.thinking = false; C.line = e.line || null; C.lines.push({ who: e.agent, text: e.text }); if (e.audio) play(e.audio, e.speed); }
      else if (e.kind === "heard") { C.lines.push({ who: "you", text: e.text }); C.kept = null; C.heardAt = Date.now(); if (!C.seg) C.partial = ""; C.hearing = false; if (C.soft) soften(false); }
      else if (e.kind === "partial") { C.partial = e.text; C.hearing = !!e.text; }
      else if (e.kind === "duck") soften(true);
      else if (e.kind === "unduck") soften(false);
      else if (e.kind === "stop") { C.line = null; stopPlayback(); soften(false); }
      else if (e.kind === "connected") { C.state = "talking"; C.agent = e.agent; }
      else if (e.kind === "hold") {   // let the last voice finish its sentence, then the music
        C.state = "hold"; C.holdFor = e.agent; clearTimeout(C.holdT);
        C.holdT = setTimeout(() => { if (C.state === "hold") holdStart(); }, remaining() * 1000 + 300);
      }
      else if (e.kind === "pickup") { C.state = "talking"; C.agent = e.agent; clearTimeout(C.holdT); holdStop(); }
      else if (e.kind === "thinking") C.thinking = e.on;
      else if (e.kind === "turn_done") C.thinking = false;
      else if (e.kind === "error") C.lines.push({ who: "", text: e.text });
      else if (e.kind === "end") { fire(e); end(false); return; }
      if (C.study && e.kind === "card") { C.thinking = false; C.lines.push({ who: e.agent, text: e.text }); }
      fire(e);
    }
    draw();
  }
}
// A study call left by closing or navigating away ends at once (fetch keepalive outlives the page and carries the header the server wants; sendBeacon can't).
addEventListener("pagehide", e => {
  if (e.persisted || C.ended || !C.id || !C.study) return;
  try { fetch(callUrl("end"), { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: "{}" }); } catch {}
});
export function end(tell = true) {
  if (tell && C.id && !C.ended) post(callUrl("end"), {}).catch(() => {});
  const was = !C.ended; C.ended = true; C.state = "ended"; C.partial = ""; clearTimeout(C.holdT); holdStop(); micStop();
  // Left alone the card goes by itself (round 18: it sat over the ⋯ menu for good), but an error is read first: its Close, or 20 s (WCAG 2.2.1).
  if (was) LISTEN.forEach(f => { try { f({ kind: "ended", err: C.err }); } catch {} });
  const err = C.err, n = C.endN = (C.endN || 0) + 1; setTimeout(() => { if (C.ended && C.endN === n) { C.err = ""; C.id = null; draw(); } }, err ? 20000 : 2500);
  draw();
}

// ---- the screen ----
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Every draw rebuilds the card, which would put the transcript back at its top: it stays on the newest words unless the person has scrolled up to reread.
// The reading-speed slider (saved on the server, applies live, to the sentence being spoken too). One element kept across redraws, so a drag isn't cut off.
let SPEED = null;
export function speedControl() {
  if (SPEED) return SPEED;
  SPEED = document.createElement("label"); SPEED.className = "ph-speed";
  SPEED.innerHTML = `<span>${esc(tr("Voice speed"))} <b></b></span><input type="range" min="0.6" max="1.6" step="0.05" value="1.05" aria-label="${esc(tr("Voice speed"))}">`;
  const inp = SPEED.querySelector("input"), b = SPEED.querySelector("b"), show = () => { b.textContent = `${fix((+inp.value), 2)}×`; };
  let t = null;
  inp.oninput = () => { show(); setLiveSpeed(inp.value); clearTimeout(t); t = setTimeout(() => post(`${API}/settings`, { speed: +inp.value }).catch(() => {}), 250); };
  jget(`${API}/settings`).then(r => { inp.min = r.min; inp.max = r.max; inp.value = r.speed; SLIDER = +r.speed; show(); }).catch(() => {}); show();
  return SPEED;
}
// How loud the mic is, so the person sees that they're heard. One element kept across redraws, as the slider is.
let MIC = null;
function micMeter() {
  if (MIC) return MIC;
  MIC = document.createElement("div"); MIC.className = "ph-mic"; MIC.innerHTML = `<span>${esc(tr("Your microphone"))}</span><span class="ph-mic-bar" aria-hidden="true"><i></i></span>`;
  return MIC;
}
function micBar(p) { if (MIC && MIC.isConnected) MIC.querySelector("i").style.transform = `scaleX(${Math.max(0, Math.min(1, (20 * Math.log10(p + 1e-6) + 54) / 48)).toFixed(3)})`; }
function fill(html) {
  const was = C.el.querySelector(".ph-lines"), back = was && was.scrollTop + was.clientHeight < was.scrollHeight - 24 ? was.scrollTop : null;
  C.el.innerHTML = html;
  const slot = C.el.querySelector(".ph-speed-slot"); if (slot) slot.replaceWith(micMeter(), speedControl());
  const box = C.el.querySelector(".ph-lines"); box.scrollTop = back == null ? box.scrollHeight : back;
}
function draw() {
  if (!C.el) { C.el = document.createElement("div"); C.el.className = "ph-call"; C.el.setAttribute("role", "dialog"); C.el.setAttribute("aria-label", tr("Voice call")); document.body.append(C.el); C.el.addEventListener("click", onClick); }
  if (C.study && (!C.ended || C.id || C.err)) { C.el.hidden = true; return; }   // study.js draws the study call's screen (its end, too)
  if (C.study) C.study = false;   // the study call is over: ring cards and other calls draw again
  const show = !C.ended || C.id || C.err;
  const other = !show && LIVE.calls.find(c => c.id !== C.id && !LIVE.hidden.has(c.id));
  C.el.hidden = !show && !other; if (other) return drawOther(other); if (!show) return;
  const who = C.agent === "the Hive" ? tr("the Hive") : C.agent;
  const st = esc(tr(C.err ? C.err : C.lost && !C.ended ? "Can't reach the Hive. Trying again…" : W.say && !C.ended ? W.say : C.state === "connecting" ? "Connecting…" : C.state === "hold" ? `On hold: putting you through to ${C.holdFor || ""}` :
    C.state === "ended" ? "Call ended" : C.muted ? "Muted" : C.seg || C.hearing ? "Listening…" : C.thinking ? "" : isPlaying() ? "Speaking" : C.live && !W.okAt ? "Connecting your microphone…" : "Go ahead, I'm listening"));
  let prev = null;   // a name shows once per run of lines by the same speaker
  const lines = C.lines.slice(C.partial ? -3 : -4).map(l => { const same = l.who === prev; prev = l.who; return `<div class="ph-line${l.who === "you" ? " ph-you" : ""}">${same ? "" : `<b>${esc(l.who === "you" ? tr("You") : l.who || "")}</b> `}${esc(l.text)}</div>`; }).join("")
    + (C.partial ? `<div class="ph-line ph-you ph-partial">${prev === "you" ? "" : `<b>${esc(tr("You"))}</b> `}<i>${esc(C.partial)}…</i></div>` : "");
  fill(`<div class="ph-top"><span class="ph-dot ${C.state}${C.seg || C.hearing ? " live" : ""}"></span><div><div class="ph-who">${esc(who)}</div><div class="ph-st" aria-live="polite">${st}</div></div></div>
    <div class="ph-lines">${lines}</div>
    ${C.ended ? "" : `<div class="ph-speed-slot"></div>`}
    <div class="ph-btns">${C.ended ? (C.err ? `${C.old ? `<button class="btn" data-a="reload">${esc(tr("Reload"))}</button>` : ""}<button class="btn" data-a="close">${esc(tr("Close"))}</button>` : "") : `<button class="btn ph-mute" data-a="mute" aria-pressed="${C.muted}">${esc(tr(C.muted ? "Unmute" : "Mute"))}</button><button class="btn ph-end" data-a="end">${esc(tr("Hang up"))}</button>`}</div>`);
}
function onClick(e) {
  const a = e.target.closest("[data-a]"); if (!a) return;
  if (a.dataset.a === "end") end();
  else if (a.dataset.a === "reload") location.reload();
  else if (a.dataset.a === "close") { C.err = ""; C.id = null; draw(); }
  else if (a.dataset.a === "hangup") hangUp(a.dataset.call);
  else if (a.dataset.a === "mute") { C.muted = !C.muted; post(callUrl("mute"), { muted: C.muted }).catch(() => {}); draw(); }
  else if (a.dataset.a === "hide") { LIVE.hidden.add(a.dataset.call); draw(); }
  else if (a.dataset.a === "answer") { const id = a.dataset.ring; RINGS.seen.add(id); RINGS.list = []; drawRings(); startCall({ ring: id }); }
  else if (a.dataset.a === "decline") { const id = a.dataset.ring; RINGS.seen.add(id); post(`${API}/ring/${id}/decline`, {}).catch(() => {}); RINGS.list = RINGS.list.filter(r => r.id !== id); drawRings(); }
}

// ---- rings from agents ----
const RINGS = { list: [], seen: new Set(), el: null, iv: null };
function drawRings() {
  if (!RINGS.el) { RINGS.el = document.createElement("div"); RINGS.el.className = "ph-rings"; RINGS.el.setAttribute("aria-live", "assertive"); document.body.append(RINGS.el); RINGS.el.addEventListener("click", onClick); }
  const rs = C.ended ? RINGS.list.filter(r => !RINGS.seen.has(r.id)) : [];
  RINGS.el.hidden = !rs.length;
  RINGS.el.innerHTML = rs.map(r => `<div class="ph-ring"><span class="ph-dot ringing"></span><div><b>${esc(tr(`${r.from} is calling`))}</b><div class="ph-st">${esc(r.why || "")}</div></div>
    <button class="btn ph-answer" data-a="answer" data-ring="${esc(r.id)}">${esc(tr("Answer"))}</button><button class="btn" data-a="decline" data-ring="${esc(r.id)}">${esc(tr("Decline"))}</button></div>`).join("");
}
async function pollRings() {
  if (!(S.app && S.app.phone) || document.hidden) return;
  try {
    const r = await jget(`${API}/rings`), was = new Set(RINGS.list.map(x => x.id));
    RINGS.list = r.rings || [];
    if (RINGS.list.some(x => !was.has(x.id) && !RINGS.seen.has(x.id)) && C.ended) { try { chime(2); } catch {} }
    drawRings();
  } catch {}
}
export function phoneInit() {
  if (!RINGS.iv) { RINGS.iv = setInterval(pollRings, 8000); setTimeout(pollRings, 1500); }
  if (!LIVE.iv) { LIVE.iv = setInterval(pollCalls, 2000); setTimeout(pollCalls, 1200); }
}
export const phoneReady = () => !!(S.app && S.app.phone && navigator.mediaDevices);
export const inCall = () => !C.ended;
/** The current call, for study.js: {id, key, study, state, muted, thinking, speaking, partial, listening, lines}. */
export const callInfo = () => ({ id: C.id, key: C.key, study: !!C.study, state: C.state, ended: C.ended, muted: C.muted, thinking: C.thinking, speaking: isPlaying(), partial: C.partial, listening: !!C.seg, err: C.err, lines: C.lines });
export function setMuted(on) { if (C.ended || !C.id) return; C.muted = !!on; post(callUrl("mute"), { muted: C.muted }).catch(() => {}); draw(); }
/** Stop the voice now (the person tapped the card or pressed Quiet). */
export function hush() { if (isPlaying() || C.line) { C.line = null; stopPlayback(); if (C.id) post(callUrl("interrupt"), {}).catch(() => {}); } }

// ---- calls in progress anywhere (another device, another tab) ----
const LIVE = { calls: [], sig: "", hidden: new Set(), ending: new Set(), failed: null, iv: null };
/** Live calls, each {id, agent, thread, state, started, partial, lines: [[speaker, text]]}. */
export const liveCalls = () => LIVE.calls;
export const callFor = th => (th ? LIVE.calls.find(c => c.thread === th) : null);
export const onCallWith = name => LIVE.calls.find(c => c.agent === name);
/** End a call from this window, wherever it was placed. The device on the call hears "end" in its event stream and stops its mic. */
export function hangUp(id) {
  if (id === C.id && !C.ended) return end();
  LIVE.ending.add(id); LIVE.failed = null; LIVE.calls = LIVE.calls.filter(c => c.id !== id); draw(); emit({ calls: true });
  post(`${API}/call/${id}/end`, {}).catch(() => { LIVE.ending.delete(id); LIVE.hidden.delete(id); LIVE.failed = id; LIVE.sig = ""; pollCalls(); });
}
function drawOther(c) {
  let prev = null;
  const lines = c.lines.filter(([w]) => w !== "system").slice(c.partial ? -3 : -4).map(([w, t]) => { const same = w === prev; prev = w; return `<div class="ph-line${w === "person" ? " ph-you" : ""}">${same ? "" : `<b>${esc(w === "person" ? tr("You") : w)}</b> `}${esc(t)}</div>`; }).join("")
    + (c.partial ? `<div class="ph-line ph-you ph-partial">${prev === "person" ? "" : `<b>${esc(tr("You"))}</b> `}<i>${esc(c.partial)}…</i></div>` : "");
  const st = esc(tr(LIVE.failed === c.id ? "Couldn't hang up. Try again." : c.state === "hold" ? "On hold" : `On a call, ${Math.max(1, Math.round((Date.now() / 1000 - c.started) / 60))} min · on another device`));
  fill(`<div class="ph-top"><span class="ph-dot ${esc(c.state)}"></span><div><div class="ph-who">${esc(c.agent)}</div><div class="ph-st">${st}</div></div></div>
    <div class="ph-lines" aria-live="polite">${lines}</div>
    <div class="ph-btns"><button class="btn" data-a="hide" data-call="${esc(c.id)}">${esc(tr("Hide"))}</button><button class="btn ph-end" data-a="hangup" data-call="${esc(c.id)}">${esc(tr("Hang up"))}</button></div>`);
}
async function pollCalls() {
  if (!(S.app && S.app.phone) || document.hidden) return;
  try {
    const r = await jget(`${API}/calls${window.H2_PHONE_ALL ? "?all=1" : ""}`), calls = (r.calls || []).filter(c => !LIVE.ending.has(c.id));
    const sig = JSON.stringify(calls.map(c => [c.id, c.agent, c.thread, c.state, c.partial, c.lines.length]));
    LIVE.calls = calls;
    if (sig !== LIVE.sig) { LIVE.sig = sig; draw(); emit({ calls: true }); }
  } catch {}
}
