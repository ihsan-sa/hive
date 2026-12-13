// The one-tap call page (/call/): a home-screen app for the phone. The call itself is ui/phone.js (its card has Mute and Hang up);
// this adds the Call button, the recent-calls list from the phone service, and a chat pane on the board thread "phone-chat".
import "./core/lang.js";   // first, as in app.js: without it tr() is a no-op and the call page stays English
import { S, jget, post, loadApp } from "./core/store.js";
import { LOC } from "./core/format.js";
import { tr } from "./core/dom.js";
import { startCall, end, phoneInit, phoneReady, inCall } from "./ui/phone.js";
import { startStudy } from "./ui/study.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const link = s => esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
const open = new Set();

async function boot() {
  await loadApp();
  // call.html is static English: its words go through the same table (the section headings, the buttons, the box's placeholder, the tab title)
  for (const el of document.querySelectorAll("#cp h2, #cp button")) el.textContent = tr(el.textContent);
  $("cp-text").placeholder = tr($("cp-text").placeholder); document.title = tr(document.title);
  phoneInit();
  const b = $("cp-call");
  if (!phoneReady()) { $("cp-msg").textContent = tr(!(S.app && S.app.phone) ? "The call service isn't running, or this sign-in can't call." : "This browser can't use the microphone here."); }
  else { b.disabled = false; $("cp-study").disabled = false; }
  b.onclick = () => { if (!inCall()) startCall({}); };
  $("cp-study").onclick = () => { if (!inCall()) startStudy({}); };   // the camera on a board, the Hive watching with you (ui/study.js)
  recent(); chat(); setInterval(recent, 10000); setInterval(chat, 4000);
  $("cp-send").onsubmit = async e => {
    e.preventDefault(); const t = $("cp-text"), text = t.value.trim(); if (!text) return;
    t.value = "";
    try { await post("/api/post", { text, thread: "phone-chat" }); chat(); } catch (x) { $("cp-msg").textContent = String(x.message || x); t.value = text; }
  };
  $("cp-recent").onclick = e => {
    const a = e.target.closest("[data-call]"), t = e.target.closest("[data-open]");
    if (a) { if (!inCall()) startCall(a.dataset.call && a.dataset.call !== "Hive" && a.dataset.call !== "the Hive" ? { to: a.dataset.call } : {}); }
    else if (t) { open.has(t.dataset.open) ? open.delete(t.dataset.open) : open.add(t.dataset.open); recent(true); }
  };
}
let lastRecent = "";
async function recent(force) {
  if (document.hidden && !force) return;
  try {
    const r = await jget("/api/phone/history"), sig = JSON.stringify(r.calls.map(c => c.id)) + [...open];
    if (sig === lastRecent && !force) return; lastRecent = sig;
    $("cp-recent").innerHTML = r.calls.length ? r.calls.map(c => {
      const when = new Date(c.started * 1000).toLocaleString(LOC, { weekday: "short", hour: "numeric", minute: "2-digit" }), mins = Math.max(1, Math.round((c.ended - c.started) / 60));
      const lines = open.has(c.id) ? `<div class="cp-tr">${esc(c.lines.map(([s, t]) => s === "system" ? `· ${tr(t)}` : `${s === "person" ? tr("You") : s}: ${t}`).join("\n"))}</div>` : "";
      return `<div><div class="cp-row"><div data-open="${esc(c.id)}"><b>${esc(c.agent)}</b><small>${esc(when)} · ${esc(tr(`${mins} min · transcript`))}</small></div><button data-call="${esc(c.agent)}">${esc(tr("Call"))}</button></div>${lines}</div>`;
    }).join("") : `<small>${esc(tr("No calls yet."))}</small>`;
  } catch {}
}
let lastChat = "";
async function chat() {
  if (document.hidden) return;
  try {
    const r = await jget("/api/call-chat"), sig = r.posts.map(p => p.id).join();
    if (sig === lastChat) return; const box = $("cp-chat"), stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30; lastChat = sig;
    box.innerHTML = r.posts.length ? r.posts.map(p => {
      const files = (p.files || []).map(f => { const m = /files\/([0-9a-f]{12})\//.exec(f.path || ""); return m ? `<div><a href="/files/${m[1]}/${encodeURIComponent(f.name)}" target="_blank">${esc(f.name)}</a></div>` : ""; }).join("");
      return `<div class="cp-post${p.from === "person" ? " me" : ""}"><small>${esc(p.from === "person" ? tr("You") : p.from)} · ${esc(new Date(p.at).toLocaleTimeString(LOC, { hour: "numeric", minute: "2-digit" }))}</small>${link(p.text)}${files}</div>`;
    }).join("") : `<small>${esc(tr("Agents can send you links and files here: hive post --thread phone-chat"))}</small>`;
    if (stick) window.scrollTo(0, document.body.scrollHeight);
  } catch {}
}
boot();

// Keep the screen on while the call page is open (a locked phone freezes the page and drops the call).
let wakeLock = null;
const keepAwake = async () => {
  try { if (navigator.wakeLock && !document.hidden && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } } catch (e) { wakeLock = null; }
};
document.addEventListener("visibilitychange", keepAwake);
document.addEventListener("click", keepAwake);
document.addEventListener("touchend", keepAwake);
keepAwake();
