// The card of a board, a part, a chip or a trace in a chat (ui/message.js attachment) and its row on the Files page (views/made.js): which
// revision of its design the file is, and a small picture of it. designMeta(key, th) is synchronous, as docmeta.js: it returns what is known,
// { line, pic, rev }, and the page draws again when more is. Only what is on the screen is asked for, all of it in one question, and again
// every 20 s while it is there, for the design goes on. A zip is asked about too: the answer says whether it is a set of Gerbers. key: "<post id>/<file name>"; the element that shows it carries data-dsg and data-pv-key.
import { S, emit, can } from "../core/store.js";
import { ago } from "../core/format.js";
import { cardLine, savedOf } from "../preview/sent.js";
import { isSet, isZip, told } from "./gerbersets.js";

const API = "/api/cad/", AGAIN = 20e3, REST = 300e3, PICS = 400;
const itemOf = key => ({ id: key.slice(0, key.lastIndexOf("/")), name: key.slice(key.lastIndexOf("/") + 1) });
const M = new Map();   // key -> { th, s, at, line, rev, pic, seen, next, n }: s undefined until it is known; rev: line without its age, for a row that has an age of its own; pic: its picture; seen: when it was last on the screen; next: when a picture may be asked for (again), n: how often one was being drawn, 0 when there is none to be had
let timer = 0, due = 0, busy = false, again = false, rest = 0, waits = 0;

export function designMeta(key, th) {
  if (!can("files")) return null;
  let m = M.get(key); if (!m) { if (!M.size) follow(); M.set(key, m = { s: undefined, at: 0, line: "", rev: "", pic: "", seen: 0, next: 0, n: 0 }); }
  m.th = th || ""; wake(300); return m;
}
const lineNow = s => { const l = s ? cardLine(s) : "", t = s ? savedOf(s) : 0; return [l, t ? ago(t * 1000) : ""].filter(Boolean).join(" · "); };
/** Only so many pictures are kept: the ones longest out of sight go, and are asked for again when they are back. */
function trim() {
  const ps = [...M.values()].filter(m => m.pic); if (ps.length <= PICS) return;
  for (const m of ps.sort((a, b) => a.seen - b.seen).slice(0, ps.length - PICS)) { URL.revokeObjectURL(m.pic); m.pic = ""; }
}
function follow() {
  document.addEventListener("scroll", () => wake(250), { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(100); });
}
function wake(ms) { const at = Math.max(Date.now() + ms, rest); if (timer && due <= at) return; clearTimeout(timer); due = at; timer = setTimeout(look, at - Date.now()); }

async function look() {
  timer = 0; if (busy) { again = true; return; } if (document.hidden) return; busy = true;
  const seen = new Set(), now = Date.now(), by = new Map(); let changed = false, open = false;
  for (const e of document.querySelectorAll("[data-dsg]")) { const r = e.getBoundingClientRect(), m = M.get(e.dataset.pvKey); if (m && r.width && r.bottom > -200 && r.top < innerHeight + 200) { seen.add(e.dataset.pvKey); m.seen = now; } }
  for (const k of seen) { const m = M.get(k); if (m.s === undefined || now - m.at > AGAIN - 500) by.set(m.th, [...(by.get(m.th) || []), k]); }
  const ask = async (th, ks) => {
    const r = await fetch(API + "designs?" + new URLSearchParams({ brief: 1, paths: ks.map(k => "files/" + k).join("\n"), ...(th ? { thread: th } : {}) }), { cache: "no-store" });
    if ([400, 403, 404].includes(r.status)) { rest = Date.now() + (r.status === 403 ? REST : 60e3); return; }   // not for this sign-in, or not now
    if (!r.ok) return; const got = (await r.json()).files; if (!got) { rest = Date.now() + 60e3; return; }   // a server from before this
    ks.forEach((k, i) => { const m = M.get(k), a = got[i]; if (!a) return; if (a.sent === undefined) { open = true; return; } m.s = a.sent; m.at = Date.now(); if (isZip(itemOf(k)) && told(k, !!a.set)) { changed = true; open ||= !!a.set; } });   // a set's card has other words, and a picture to come
  };
  const draw = async k => {
    const m = M.get(k), it = itemOf(k); if (m.pic || isZip(it) && !isSet(it)) return; if (m.next > now) { if (m.n) open = true; return; }
    const r = await fetch(API + "thumb?" + new URLSearchParams({ path: "files/" + k }));
    if (r.status === 202) { m.next = Date.now() + Math.min(1200 * 1.6 ** m.n++, 15000); open = true; } else if (r.ok || r.status === 404 || r.status === 400) {
      const b = r.ok ? await r.blob() : null; if (b && !/^(text|application)\//.test(b.type)) { m.pic = URL.createObjectURL(b); changed = true; } else { m.next = Date.now() + REST; m.n = 0; }   // a sign-in page is an answer too, and no picture
    }
  };
  const jobs = []; for (const [th, ks] of by) for (let i = 0; i < ks.length; i += 30) jobs.push(ask(th, ks.slice(i, i + 30)));
  await Promise.allSettled([...jobs, ...[...seen].map(draw)]); busy = false; trim();
  for (const k of seen) { const m = M.get(k), l = lineNow(m.s); if (l !== m.line) { m.line = l; m.rev = m.s ? cardLine(m.s) : ""; changed = true; } }
  if (changed) { S.ver++; emit({ names: true }); }
  waits = open ? waits + 1 : 0; if (again) { again = false; wake(100); } else if (seen.size) wake(open ? Math.min(700 * 1.4 ** waits, 8000) : AGAIN);
}
