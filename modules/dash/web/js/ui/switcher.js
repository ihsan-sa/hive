// Quick switcher (Ctrl+K) and the shortcuts sheet (?). Both are plain dialogs built once per open.
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { href, agentHref, threadHref, postHref } from "../core/router.js";
import { threadTitle, threadKinds, SHOW } from "../core/model.js";
import { simpleOn } from "../core/simple.js";
import { SIMPLE_NAV } from "../core/nav.js";
import { pinned, important } from "./threadmeta.js";
import { button } from "./kit.js";
import { lookA } from "./looka.js";
import { FEEDBACK_KEY } from "./feedback.js";
import { oneKeyOn } from "../core/onekey.js";
import { foci, focusName } from "../core/foci.js";

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || "");
const MOD = MAC ? "⌘" : "Ctrl+";
let views = [], open = null;
const WHAT = () => simpleOn() ? "Find a conversation or page" : "Find a conversation, agent or page";
const typing = e => { const t = e.target; return t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)); };

function dialog(label, ...body) {
  if (open) open.close();
  const dlg = h("dialog", { class: "dlg qs", "aria-label": label }, ...body);
  // Chrome gives the box it came from the focus back but, once the dialog with its own box is gone, no caret: keys typed there went nowhere until a click
  dlg.addEventListener("close", () => { dlg.remove(); if (open === dlg) open = null; const a = document.activeElement; if (a && a.tagName === "TEXTAREA") a.setSelectionRange(a.selectionStart, a.selectionEnd); });
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg); dlg.showModal(); open = dlg;
  return dlg;
}

// Half-remembered words, in any order (74 of 82 searches in the person's own words came back empty while only the exact phrase counted).
const split = s => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const wordsIn = s => { const w = split(s); return w.length < 7 ? w.concat(w.slice(1).map((x, i) => w[i] + x)) : w; };   // "Hi-Fi Lite" is hifi too
const has = (l, w) => l.some(x => x.startsWith(w) || x.length > 3 && w.startsWith(x) && w.length - x.length < 3);
/** How much of the typed words each name holds, 0 to 1. A word few names have counts for more. */
function byWords(all, q) {
  const ws = [...new Set(split(q))]; if (!ws.length) return new Map();
  for (const it of all) it.words ||= wordsIn([it.name, ...(it.alt || [])].join(" "));
  const w = ws.map(x => Math.log(1 + all.length / (1 + all.filter(it => has(it.words, x)).length))), sum = w.reduce((a, b) => a + b, 0);
  return new Map(all.map(it => [it, ws.reduce((n, x, i) => n + (has(it.words, x) ? w[i] : 0), 0) / sum]));
}

/** Everything the box can jump to: pages, agents, conversations. */
function items() {
  const out = [], simple = simpleOn();
  for (const v of views) if (simple && !SIMPLE_NAV.main.includes(v.id)) continue; else if (v.label && v.id !== "agent" && v.id !== "deck" && v.tab !== false && (typeof v.tab !== "function" || v.tab())) out.push({ kind: "Page", name: typeof v.label === "function" ? v.label() : v.label, to: href(v.id) });
  if (!simple) for (const a of S.agents || []) out.push({ kind: "Agent", name: a, to: agentHref(a) });
  // projects by their name now and the names they went by: an old one, renamed or merged away, still finds where its work is (thread 11301616812d)
  const mv = (S.foci && S.foci.moves) || {};
  for (const f of foci()) out.push({ kind: "Project", name: focusName(f), to: href("focus", f.id), alt: (mv.old_names || {})[f.id] || [] });
  for (const [old, m] of Object.entries(mv.merged || {})) if (m.name && foci().some(f => f.id === m.to)) out.push({ kind: "Project", name: m.name, to: href("focus", m.to), was: focusName(m.to) });
  for (const d of S.threads.values()) if (!simple || pinned(d.name) || important(d.name) || (threadKinds(d) & (SHOW.you | SHOW.updates)) && d.posts.some(p => p.from === "person")) out.push({ kind: "Chat", th: d.name, name: threadTitle(d.name) || d.name, to: threadHref(d.name), last: d.last || 0 });
  return out;
}
const score1 = (name, q) => { const n = String(name).toLowerCase(); return !q ? 1 : n.startsWith(q) ? 3 : n.split(/[\s\-_/]+/).some(w => w.startsWith(q)) ? 2 : n.includes(q) ? 1 : 0; };
const score = (it, q) => Math.max(score1(it.name, q), ...(q && it.alt ? it.alt.map(a => score1(a, q) && score1(a, q) - 0.5) : [0]));   // an old name ranks just under a current one

export function openSwitcher() {
  const all = items(); let sel = 0, shown = [], more = [], looking = false, timer = 0;
  const box = h("input", { class: "input", type: "search", autocomplete: "off", spellcheck: "false", placeholder: WHAT(), "aria-label": WHAT(), role: "combobox", "aria-expanded": "true", "aria-controls": "qs-list" });
  const list = h("div", { class: "qs-list", id: "qs-list", role: "listbox" });
  const dlg = dialog("Quick switcher", h("div", { class: "qs-in" }, box), list);
  const go = it => { dlg.close(); if (it) location.hash = it.to; };
  const draw = () => {
    const q = box.value.trim().toLowerCase();
    const part = byWords(all, q), rank = least => all.map(it => [it, score(it, q) || (part.get(it) >= least ? part.get(it) - 1 : -1)]).filter(x => x[1] > -1).sort((a, b) => b[1] - a[1] || (b[0].last || 0) - (a[0].last || 0));
    const names = (l => l.length || more.length || looking ? l : rank(0.5))(rank(0.7)).slice(0, !q ? 12 : /\s/.test(q) ? 6 : 8).map(x => x[0]);
    shown = [...names, ...more.filter(m => !names.some(n => n.to === m.to || n.th && n.th === m.th))].slice(0, 12);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length ? shown.map((it, i) => h("button", { type: "button", id: `qs-o-${i}`, class: "qs-i", role: "option", "aria-selected": String(i === sel), onclick: () => go(it) }, h("b", null, it.name), h("span", null, it.was ? `Now in ${it.was}` : it.alt && it.alt.length && q && !score1(it.name, q) ? `Project, was ${it.alt.find(a => score1(a, q))}` : it.kind)))
      : [h("p", { class: "qs-none" }, looking ? "Searching…" : "Nothing matches.")]));
    if (shown.length) box.setAttribute("aria-activedescendant", `qs-o-${sel}`); else box.removeAttribute("aria-activedescendant");
  };
  // Under the names: the chats and files that hold the words, from the search the Memory page uses. They only fill the room left, so no row moves under your finger.
  const look = () => {
    clearTimeout(timer); more = []; const q = box.value.trim(); looking = q.length > 2 && can("files"); if (!looking) return;
    timer = setTimeout(async () => {
      let r = {}; try { r = await jget("/api/kb/search?part=fast&q=" + encodeURIComponent(q)); } catch (e) { /* the names stand alone */ }
      if (open !== dlg || box.value.trim() !== q) return;
      looking = false;
      const chats = new Map(all.filter(it => it.th).map(it => [it.th, it])), seen = new Set();
      for (const x of (r.ranked && r.ranked.passages) || []) {
        const key = x.thread || x.path, c = chats.get(x.thread); if (seen.has(key) || x.thread && !c || !x.thread && simpleOn()) continue; seen.add(key);
        more.push(c ? { kind: "Chat", th: x.thread, name: c.name, to: postHref(x.thread, x.post) } : { kind: "File", name: x.title || x.path.split("/").pop(), to: href("knowledge", x.line ? `${x.path}::${x.line}` : x.path) });
      }
      draw();
    }, 200);
  };
  box.addEventListener("input", () => { sel = 0; look(); draw(); });
  box.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % (shown.length || 1); draw(); list.children[sel]?.scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter") { e.preventDefault(); if (shown[sel]) go(shown[sel]); }
  });
  draw(); box.focus();
}

export function openShortcuts() {
  const rows = [
    [MOD + "K", WHAT()], ["?", "This list"], [FEEDBACK_KEY, "Send feedback"],
    ["F", "Full screen"], ["D", "Pen on or off in a chat: draw on the messages"], [MOD + "\\", "Hide or show the conversation list in Chat"], simpleOn() ? ["↑", "Edit your last message, from the empty box"] : ["Tab, ↑", "Complete an @name in the box; ↑ edits your last message"],
    [MOD + "B / I / E / K", "In the message box: bold, italic, code, link"], ["Esc", "Close what is open"],
  ];
  const dlg = dialog("Keyboard shortcuts", h("h2", null, "Keyboard shortcuts"),
    h("dl", { class: "qs-keys" }, rows.map(([k, t]) => [h("dt", null, h("kbd", null, k)), h("dd", null, t)])),
    h("p", { class: "field-h" }, "?, F and / work on one key press. Turn them off in ", h("a", { href: "#settings/this-device", onclick: () => dlg.close() }, "Settings", " › ", lookA() ? "Devices and sign-in" : "This device"), "."),
    h("div", { class: "dlg-a" }, button("Close", () => dlg.close(), { kind: "primary" })));
}

export function initSwitcher(v) {
  views = v;
  addEventListener("keydown", e => {
    if (e.defaultPrevented || e.altKey || document.querySelector("dialog[open]:not(.qs)")) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "k" && !(e.target.value && e.target.closest?.(".cp"))) { e.preventDefault(); open && open.classList.contains("qs") && open.getAttribute("aria-label") === "Quick switcher" ? open.close() : openSwitcher(); }
    else if (e.key === "?" && !e.ctrlKey && !e.metaKey && !typing(e) && oneKeyOn()) { e.preventDefault(); openShortcuts(); }
  });
}
