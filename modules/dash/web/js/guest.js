// A live chat link's page (guest.html, dash.py live()): one conversation, polled from api/posts and written to with api/post, both
// under this link's address. Each message is the app's own message() (ui/message.js) in its guest mode (S.app.guest): the same bubble,
// head, body, files row and ⋯ tools as the chat, less what acts on the owner's side. DOM through h() only. guest-fence.js, imported
// first, refuses any request outside this link, so nothing the app's modules do reaches the app's /api/.
import "./guest-fence.js";
import { h, delegate, tr } from "./core/dom.js";
import { S, timed, answered200 } from "./core/store.js";
import { dayName } from "./core/format.js";
import { message } from "./ui/message.js";
import { kbApiAt, cadApiAt } from "./ui/kbapi.js";
import { openFiles } from "./ui/preview.js";

delegate(document);   // buttons inside posts (a chart's Fit, a page's Open, Copy) keep their handlers on the node, as in app.js
const $ = (id) => document.getElementById(id);
const list = $("g-list"), col = $("g-col"), form = $("g-form"), box = $("g-text"), send = $("g-send"), say = $("g-say");
const live = $("g-live"), jump = $("g-jump"), count = $("g-count"), meEl = $("g-me");
const MAX = 4000, GAP = 10 * 60e3;   // the chat groups a sender's messages within ten minutes (comms.js GROUP)
const touch = matchMedia("(hover:none) and (pointer:coarse)").matches;
const posts = new Map();   // id -> post, in order
let reread = false, last = "", me = "", owner = false, ver = null, busy = false, waiting = false, first = true, off = false, fails = 0;
const pend = [];           // your messages drawn before the conversation has them: { text, el, id } (id once api/post answers)
let stuck = true;          // the reader is at the bottom: new posts and late-drawn charts keep them there

const svg = (paths) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("class", "ic"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
  for (const d of paths) { const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); s.append(p); }
  return s;
};
const IC = {
  info: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v5", "M12 8h.01"],
};

// who wrote a post: "owner", an agent's code, or a guest's "guest-name-tag"
const isAgent = (f) => /^[a-z][0-9a-f]{4,}$/.test(f || "");
function kind(p) {
  if (me && p.from === me) return "me";
  if (p.from === "owner") return owner ? "me" : "owner";
  if (isAgent(p.from)) return "agent";
  return "guest";
}
function guestName(f) {
  const m = /^guest-(.+?)(?:-[a-z0-9]{3})?$/.exec(f || "");
  const n = (m ? m[1] : f || "Guest").replace(/[-_]+/g, " ");
  return n.charAt(0).toUpperCase() + n.slice(1);
}
// message() in guest mode: a plain read view of one conversation, named and marked as this page names people
S.app.app = true; S.app.pending = false; S.app.can = ["read"];
$("g-files").onclick = () => openFiles();   // the project folders this link may read, in the panel a file opens in (preview/files.js)
const nameOf = (n) => (n === "person" ? "You" : n === "owner" ? "Owner" : isAgent(n) ? "Agent" : guestName(n));
S.app.guest = { name: nameOf, mark: (n) => (n === "owner" ? "O" : isAgent(n) ? "" : nameOf(n).charAt(0).toUpperCase()) };
// a post as the chat's model has it: yours is the person's (the right-hand bubble); a file is its name, and where this link reads it if it may (p.open)
const asApp = (p) => ({ id: p.id, th: "guest", from: kind(p) === "me" ? "person" : p.from, men: [], tags: [], t: t(p.at), at: p.at, text: p.text || "",
  files: (p.files || []).map((f) => ({ name: String(f).split("/").pop(), kb: (p.open || []).includes(f) ? `files/${p.id}/${f}` : null })) });

const t = (at) => Date.parse(at) || 0;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

// the app's message for a post, less what only the app can serve (an attachment's download link and any link into the app)
function msgEl(p, cont) {
  const el = message(asApp(p), { cont, showThread: false });
  el.dataset.id = p.id || ""; if (!p.id) el.removeAttribute("data-id");
  el.dataset.from = p.from || "";
  for (const a of el.querySelectorAll(".msg-b .md-att-dl, .msg-b a[href^='/'], .msg-h a[href^='/']")) a.classList.contains("md-att-dl") ? a.remove() : a.removeAttribute("href");
  return el;
}
const dayEl = (ms) => h("div", { class: "cm-day", role: "separator" }, h("span", {}, dayName(ms)));

// draw everything from posts; cheap enough for a conversation, and keeps days and grouping right after an edit
function redraw() {
  const anchor = stuck ? null : topVisible();
  list.setAttribute("aria-busy", "true");
  const nodes = [];
  let prev = null;
  for (const p of posts.values()) {
    const ms = t(p.at);
    if (ms && (!prev || !sameDay(t(prev.at), ms))) nodes.push(dayEl(ms));
    const cont = prev && prev.from === p.from && ms && t(prev.at) && ms - t(prev.at) < GAP && sameDay(t(prev.at), ms);
    nodes.push(msgEl(p, cont)); prev = p;
  }
  if (!posts.size && !pend.length) nodes.push(h("div", { class: "g-empty" }, h("b", {}, "No messages yet"), owner ? "Messages will show here as they come in." : "Say hello. An agent will answer here."));
  for (const q of pend) nodes.push(q.el);
  if (waiting) nodes.push(writingEl());
  col.replaceChildren(...nodes);
  if (anchor) { const el = col.querySelector(`[data-id="${CSS.escape(anchor.id)}"]`); if (el) list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.off; }
  list.removeAttribute("aria-busy");
}
// the first message in view and how far below the list's top it sits, so a full redraw can put the reader back where they were
function topVisible() {
  const top = list.getBoundingClientRect().top;
  for (const el of col.querySelectorAll(".msg[data-id]")) { const r = el.getBoundingClientRect(); if (r.bottom > top) return { id: el.dataset.id, off: r.top - top }; }
  return null;
}
// append new posts without rebuilding the column, so an open page (iframe) in an older post keeps running
function append(p) {
  const prev = [...posts.values()].at(-2);
  col.querySelector(".g-empty")?.remove();
  const ms = t(p.at);
  const tail = col.querySelector(".g-writing");
  const at = pend.find((q) => q.el.isConnected)?.el || tail;
  const put = (n) => at ? col.insertBefore(n, at) : col.append(n);
  if (ms && (!prev || !sameDay(t(prev.at), ms))) put(dayEl(ms));
  const cont = prev && prev.from === p.from && ms && t(prev.at) && ms - t(prev.at) < GAP && sameDay(t(prev.at), ms);
  put(msgEl(p, cont));
}
function writingEl() {
  return h("article", { class: "msg g-writing", "data-who": "agent", "aria-label": "Agent is writing" },
    h("span", { class: "av", "aria-hidden": "true" }),
    h("div", { class: "msg-c" },
      h("div", { class: "msg-h" }, h("b", {}, "Agent")),
      h("div", { class: "msg-b" }, h("span", { class: "g-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), "Writing…")));
}
function setWriting(on) {
  waiting = on;
  const el = col.querySelector(".g-writing");
  if (on && !el) col.append(writingEl());
  if (!on && el) el.remove();
}

// scroll: follow the bottom only when the reader is there
const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 80;
const toBottom = (smooth) => { stuck = true; list.scrollTo({ top: list.scrollHeight, behavior: smooth ? "smooth" : "auto" }); jump.hidden = true; };
let lastTop = 0;
list.addEventListener("scroll", () => {   // only a move up lets go of the bottom; a smooth scroll on its way down keeps hold
  const top = list.scrollTop;
  if (nearBottom()) { stuck = true; jump.hidden = true; } else if (top < lastTop) stuck = false;
  lastTop = top;
}, { passive: true });
new ResizeObserver(() => { if (stuck) list.scrollTop = list.scrollHeight; }).observe(col);   // a chart or formula drawn late
new ResizeObserver(() => { if (stuck) list.scrollTop = list.scrollHeight; }).observe(list);  // the box grew, or the keyboard came up
jump.addEventListener("click", () => toBottom(true));

// the inline note above the composer
function note(text, tone, opts = {}) {
  if (!text) { say.hidden = true; say.replaceChildren(); delete say.dataset.tone; delete say.dataset.key; return; }
  const sr = $(tone === "warn" ? "g-alert" : "g-status");   // two regions always in the page, so screen readers hear every change
  sr.textContent = ""; requestAnimationFrame(() => { sr.textContent = text; });
  say.dataset.tone = tone || "info"; say.dataset.key = opts.key || "";
  say.replaceChildren(svg(IC.info), h("span", {}, text),
    ...(opts.close === false ? [] : [h("button", { type: "button", class: "g-say-x", "aria-label": "Dismiss", onclick: () => note("") }, "×")]));   // replaceChildren writes a null as the word
  say.hidden = false;
}
function kindly(status, err) {
  const e = String(err || "");
  if (status === 429) {
    if (/day|daily|today/i.test(e)) return "That's the most messages this link takes today. Please come back tomorrow, or ask the person who shared it.";
    const n = /(\d+)\s*second/.exec(e);
    return n ? `Just a moment: one message every ${n[1]} seconds. Your text is still in the box; send it again shortly.` : (e || "That was quick. Please wait a few seconds and send again.");
  }
  if (status === 413 || /too long/i.test(e)) return `That message is too long. Please keep it under ${MAX.toLocaleString()} characters.`;
  if (status === 404) return "This link was turned off, so messages can't be sent any more.";
  if (status === 403) return e ? cap(e) : "This link can't send messages from here.";
  if (!status) return "Couldn't send: the connection dropped. Your text is still in the box; try again.";
  return (e ? cap(e).replace(/\.?$/, ". ") : "Something went wrong on our side. ") + "Your text is still in the box; try again.";
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function setLive(state, text) { live.dataset.state = state; live.textContent = text; }
function linkOff() {
  off = true; form.hidden = true; setWriting(false); setLive("off", "Link turned off");
  note("This link was turned off. You can still read what's here, but no new messages will come in.", "off", { key: "off", close: false });
}

// the door's own answers, before the link's: a sign-in that ran out is sent to another site to sign in (or gets a 401), and an email
// that was taken off the link gets a 403. Neither comes right by waiting, so the page says what to do. It keeps asking: a sign-in in another tab brings it back.
function shut(kind) {
  setLive("down", "Signed out");
  if (say.dataset.key !== kind) note(kind === "signin" ? "Your sign-in has run out. Copy anything you haven't sent, then reload this page to sign in again."
    : "Your email can't open this conversation any more. Ask the person who shared it with you.", "warn", { key: kind, close: false });
}
const signedOut = (r) => r.type === "opaqueredirect" || r.status === 401;

async function poll() {
  if (off) return;
  const t0 = Date.now();
  try {
    const r = await timed("api/posts" + (last ? "?after=" + encodeURIComponent(last) : ""), { credentials: "same-origin", cache: "no-store", redirect: "manual" });
    if (r.status === 404) return linkOff();
    if (signedOut(r) || r.status === 403) throw Object.assign(new Error(r.status), { shut: r.status === 403 ? "other" : "signin" });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    if (ver !== null && d.ver !== ver && last) { ver = d.ver; last = ""; reread = true; return setTimeout(poll, 0); }   // a message was edited: read it all again
    const full = !last;
    if (full && reread) posts.clear();
    ver = d.ver ?? null;
    const wasOwner = owner;
    me = d.me || ""; owner = !!d.owner;
    // the projects this link may open files from (web.json live_files; none by default): the preview panel reads them under this link
    const kb = Array.isArray(d.files) ? d.files.filter((n) => typeof n === "string") : [];
    if (kb.join("/") !== (S.app.guest.kb || []).join("/") || !!d.attached !== !!S.app.guest.attached) {
      S.app.guest.kb = kb; S.app.guest.attached = !!d.attached;   // attached: the files on its messages open too (web.json live_attached)
      $("g-files").hidden = !kb.length; kbApiAt(new URL("api/kb/", location.href).pathname); cadApiAt(new URL("api/cad/", location.href).pathname);
      if (!first && last) { last = ""; reread = true; return setTimeout(poll, 0); }   // project paths and files already drawn change: draw them again
    }
    const title = d.title || tr("Shared conversation");
    $("g-title").textContent = title; document.title = title;
    if (first || wasOwner !== owner) header();
    const near = stuck || nearBottom(), seen = new Set(posts.keys());
    let fresh = 0, mine = false;
    if (full && reread) seen.clear();
    for (const p of d.posts || []) {
      const had = seen.has(p.id) || (reread && full);
      posts.set(p.id, p); last = p.id;
      if (!had) { fresh++; if (kind(p) === "me") mine = true; }
      if (kind(p) === "me" && (!had || pend.some((q) => q.id === p.id))) settle(p);
    }
    reread = false;
    if (full || first) { waiting = !!d.waiting; redraw(); }
    else {
      for (const p of (d.posts || [])) if (!col.querySelector(`[data-id="${CSS.escape(p.id)}"]`)) append(p);
      setWriting(!!d.waiting);
    }
    if (first || (near && fresh) || mine) toBottom(false);
    else if (fresh) jump.hidden = false;
    first = false; fails = 0;
    setLive("ok", owner ? "Live · read only" : "Live");
    if (["net", "signin", "other"].includes(say.dataset.key)) note("");
  } catch (e) {
    fails++;
    if (e.shut) shut(e.shut);
    else setLive("down", "Reconnecting…");
    if (!e.shut && (fails >= 3 || Date.now() - t0 > 15e3) && say.dataset.key !== "net") note("Can't reach the conversation right now. Trying again…", "info", { key: "net", close: false });
  }
  clearTimeout(timer);
  timer = setTimeout(poll, document.hidden ? 15000 : fails ? Math.min(3000 * 2 ** (fails - 1), 30000) : 3000);
}
let timer = 0;
// a post of yours has come in: the placeholder it answers goes (by id once api/post has said it; before that, by its text)
function settle(p) {
  const i = pend.findIndex((q) => q.id ? q.id === p.id : q.text === (p.text || "").trim());
  if (i < 0) return;
  const q = pend[i];
  if (q.id || !busy) { q.el.remove(); pend.splice(i, 1); } else q.landed = p.id;   // still in flight: api/post's answer removes it
}

function header() {
  if (owner) {
    meEl.replaceChildren(h("span", { class: "g-me-t" }, h("span", { class: "g-me-l" }, "You own this, "), h("b", {}, "read only")), h("span", { class: "av", "data-me": "", "aria-hidden": "true" }, "O"));
    meEl.title = tr("You shared this link. Guests write here, and you read it in the app.");
    form.hidden = true;
  } else if (me) {
    const n = guestName(me);
    meEl.replaceChildren(h("span", { class: "g-me-t" }, h("span", { class: "g-me-l" }, "You're "), h("b", {}, n)), h("span", { class: "av", "data-me": "", "aria-hidden": "true" }, n.charAt(0).toUpperCase()));
    meEl.title = tr("You write as ") + n;
    form.hidden = off;
    if (!touch && document.activeElement === document.body) box.focus({ preventScroll: true });
  } else { meEl.replaceChildren(); form.hidden = true; }
  meEl.hidden = !meEl.firstChild;
}

// composer
function fit() {
  box.style.height = "auto";
  box.style.height = Math.min(box.scrollHeight, Math.max(120, Math.min(innerHeight * 0.4, 320))) + "px";
}
function sync() {
  const n = box.value.length;
  send.disabled = busy || !box.value.trim();
  count.hidden = n < MAX - 500;
  count.textContent = `${n.toLocaleString()} / ${MAX.toLocaleString()}`;
  count.dataset.tone = n >= MAX ? "bad" : "";
}
box.addEventListener("input", () => { fit(); sync(); if (say.dataset.tone === "warn") note(""); });
// Enter sends and Shift+Enter is a new line; an input method mid-word keeps Enter for itself. On a touch screen the keyboard's Return
// is a new line and the round button sends, as in phone messengers, since a phone keyboard has no Shift+Enter.
if (touch) box.setAttribute("enterkeyhint", "enter");
box.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !touch && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); form.requestSubmit(); }
});
addEventListener("resize", fit);
// iOS doesn't shrink the page for its keyboard: size the page to what is visible, so the composer sits on the keyboard
const vv = window.visualViewport;
if (vv && touch) {
  const size = () => { document.body.style.height = vv.height + "px"; if (vv.offsetTop) scrollTo(0, 0); };
  vv.addEventListener("resize", size); vv.addEventListener("scroll", size);
}
box.addEventListener("focus", () => document.body.classList.toggle("g-typing", touch));
box.addEventListener("blur", () => document.body.classList.remove("g-typing"));

form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const text = box.value.trim();
  if (!text || busy || off) return;
  busy = true; send.setAttribute("aria-busy", "true"); send.setAttribute("aria-label", tr("Sending")); sync();
  note("");
  const tmp = { id: "", at: new Date().toISOString(), from: me || "me", text, files: [] };
  const el = msgEl(tmp, false); el.dataset.state = "sending"; el.removeAttribute("data-id");
  el.querySelector(".msg-c").append(h("div", { class: "msg-st" }, "Sending…"));
  const q = { text, el, id: "" };
  pend.push(q);
  col.querySelector(".g-empty")?.remove();
  const w = col.querySelector(".g-writing");
  w ? col.insertBefore(el, w) : col.append(el);
  box.value = ""; fit(); sync(); toBottom(true);
  let ok = false, id = "";
  const ac = new AbortController(), late = setTimeout(() => ac.abort(), 75e3);   // dash.py gives a send 60 s
  try {
    const r = await fetch("api/post", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: JSON.stringify({ text }), signal: ac.signal, redirect: "manual" });
    const d = r.ok ? await answered200(r) : await r.json().catch(() => ({}));
    if (r.status === 404 || (r.status === 429 && /link is off/i.test(d.error || ""))) { linkOff(); }
    else if (signedOut(r)) shut("signin");
    else if (!r.ok) note(kindly(r.status, d.error), "warn");
    else { ok = true; id = typeof d.id === "string" ? d.id : ""; }
  } catch (e) {
    // An answer that can't be read isn't a yes: the chat itself says whether it came in.
    if (e.garbled) { poll(); for (let n = 0; n < 40 && !q.landed && !off; n++) await new Promise(go => setTimeout(go, 200)); }
    if (q.landed) ok = true;   // it's in the chat: only the answer was lost
    else if (e.garbled) note("The answer came back broken, so this may not have been sent. Your text is still in the box. Send it again if it doesn't show up in the chat.", "warn");
    else note(ac.signal.aborted ? "No answer after a minute, so this may not have been sent. Your text is still in the box. Send it again if it doesn't show up in the chat." : kindly(0), "warn");
  }
  clearTimeout(late);
  if (ok) {
    delete el.dataset.state; el.querySelector(".msg-st")?.remove();
    q.id = id;
    if (q.landed || (id && posts.has(id))) { el.remove(); pend.splice(pend.indexOf(q), 1); }   // the poll brought it in first
    if (!touch) box.focus({ preventScroll: true });
  } else {
    if (pend.includes(q)) { el.remove(); pend.splice(pend.indexOf(q), 1); }
    if (!box.value) { box.value = text; fit(); }
    if (!off) box.focus({ preventScroll: true });
  }
  busy = false; send.removeAttribute("aria-busy"); send.setAttribute("aria-label", tr("Send")); sync();
});

document.addEventListener("visibilitychange", () => { if (!document.hidden && !off) poll(); });   // back to the tab: catch up now
fit(); sync();
poll();
