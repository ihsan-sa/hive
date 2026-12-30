// What an agent got ready for a "do this" row, shown on the row itself (12250307cc28): the message to send with a Copy button, or the order to pay for with the
// button its card has on the Orders page. quick.js decideBar draws it over the row's own buttons, so every page has the same card. It only shows and copies:
// nothing here sends, pays or answers. When it isn't sure which message or order a row means, it shows none, and the row reads as before.
import { h, tr } from "../core/dom.js";
import { S, can, jget, emit } from "../core/store.js";
import { button, copyPress } from "./kit.js";
import { orderLink, eachOwn, canOpen, BUY } from "./orderlink.js";
import { lookA } from "./looka.js";
import { openPreview } from "./preview.js";

const EVERY = 60e3;   // a file or the orders are read at most once a minute, and only while a row asks for them
const redraw = () => emit({ foci: true, needs: true });
const ADDR = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, addrs = s => new Set((String(s || "").match(ADDR) || []).map(a => a.toLowerCase()));

// ---- the message to send
const SEND = /\b(?:send|e-?mail|mail|paste|submit|post)\b/i;
const CUE = /\b(?:send|paste|submit|draft)\b|^\W*(?:to|subject)\W*:/im, THEIRS = /\b(?:wrote|replied|said|answered|asked|quoted?)\b[^.]*$/i;
// a command to paste in a terminal is no message: joining its lines would break it
const CMD = /(?:^|\s)--?[a-z][\w-]*(?:\s|=|$)|\$[\w({]|&&|[{}\\]|;\s*\S+\s+-|^\s*(?:sudo|cd|git|h2|npm|python3?|curl|ssh)\s/m;
const HEAD = /^\W*(to|subject)[^\w:]*:[\s*_]*([^\s*_](?:.*[^\s*_])?)[\s*_]*$/i;
const bare = s => /^(?:<[^<>]*>|`[^`]*`|"[^"]*"|“[^“”]*”)$/.test(s) ? s.slice(1, -1).trim() : s;   // "<ana@example.com>" is the address, "`Re: the order`" the subject
/** Lines wrapped by hand become one paragraph again, as a mail program wants them; a short line (a greeting, a name) and a list keep their break. */
function unwrap(lines) {
  const out = []; let last = "";
  for (const l of lines) { const t = l.trimEnd();
    if (out.length && last.length >= 60 && t && !/^\s*(?:[-*•]|\d+[.)])\s/.test(t)) out[out.length - 1] += " " + t.trim(); else out.push(t);
    last = t; }
  return out.join("\n").trim();
}
/** The messages written out in a text, as quoted lines or a fenced block, each with a line before it that says to send it: [{to, subject, body, addr}]. */
export function draftsIn(text) {
  const L = String(text || "").split(/\r?\n/), out = []; let from = 0;
  for (let i = 0; i < L.length; i++) {
    const fence = /^\s*```\s*(?:text|txt|email|markdown|md)?\s*$/.test(L[i]), quote = /^\s*>/.test(L[i]);
    if (!fence && !quote) { if (/^\s*```/.test(L[i])) { while (++i < L.length && !/^\s*```/.test(L[i])); from = i + 1; } continue; }
    let j = i, body = [];
    if (fence) { for (j = i + 1; j < L.length && !/^\s*```/.test(L[j]); j++) body.push(L[j]); if (j >= L.length) break; }
    else { for (; j < L.length && /^\s*>/.test(L[j]); j++) body.push(L[j].replace(/^\s*> ?/, "")); j--; }
    const before = L.slice(from, i).filter(l => l.trim()).slice(-4), cut = before.findLastIndex(l => /^#{1,6}\s/.test(l)), intro = before.slice(cut + 1);
    from = j + 1; i = j;
    const d = { to: "", subject: "" }, head = l => { const m = HEAD.exec(l); if (m) d[m[1].toLowerCase()] ||= bare(m[2]); return m; };
    while (body.length && (!body[0].trim() || head(body[0]))) body.shift();
    intro.forEach(head);
    const say = intro.join("\n"), near = intro[intro.length - 1] || "", addr = addrs(d.to || say);
    if (!d.to && addr.size === 1) d.to = [...addr][0];
    d.body = unwrap(body);
    if (d.body.length >= 40 && (d.to || d.subject || !CMD.test(body.join("\n"))) && (d.subject || d.to || CUE.test(near)) && !THEIRS.test(near.replace(/[:*\s]+$/, ""))) out.push({ ...d, addr });
  }
  return out;
}
const FILES = new Map();   // path -> {text, at, busy}
function fileText(path) {
  const f = FILES.get(path) || { text: "", at: 0, busy: false }; FILES.set(path, f);
  if (!f.busy && Date.now() - f.at >= EVERY) { f.busy = true; f.at = Date.now();
    jget("/api/kb/open?path=" + encodeURIComponent(path)).then(d => { const t = (d && typeof d.text === "string" && d.text) || ""; if (t !== f.text) { f.text = t; redraw(); } }, () => {}).finally(() => { f.busy = false; }); }
  return f.text;
}
const one = (list, want) => { const fit = want.size ? list.filter(d => !d.addr.size || [...d.addr].some(a => want.has(a))) : list, named = want.size ? fit.filter(d => d.addr.size) : [];
  return named.length === 1 ? named[0] : fit.length === 1 ? fit[0] : null; };
/** The one message row w asks the person to send, or null. words: the row's own words; p: the post that asks. The post itself, then a file it names, then what
 *  the same agent posted just before it in the conversation (only when that one is to the address the row names, or the row says it is above). */
export function draftFor(w, words, p) {
  if (!SEND.test(words) || words.includes("?")) return null;
  const want = addrs(words), here = p ? draftsIn(p.text) : [];
  if (here.length) return one(here, want);
  if (can("files")) {
    const paths = [...new Set(((words + "\n" + ((p && p.text) || "")).match(/\b(?:projects|kb)\/[\w./-]+\.(?:md|txt)\b/g) || []))].filter(x => !x.includes("..")).slice(0, 2);
    const inFiles = paths.flatMap(x => draftsIn(fileText(x)));
    if (inFiles.length) return one(inFiles, want);
  }
  if (!p || !(want.size || /\b(?:above|draft)\b/i.test(words))) return null;
  for (let i = S.posts.length - 1, n = 0; i >= 0 && n < 3; i--) { const q = S.posts[i];
    if (q.th !== p.th || q.from !== p.from || q.id === p.id || q.t > p.t) continue;
    if (p.t - q.t > 864e5) break;
    n++; const ds = draftsIn(q.text), d = one(ds, want);
    if (ds.length) return d && (!want.size || d.addr.size || ds.length === 1) ? d : null; }
  return null;
}

/** The draft files a "send the drafts" row is about, when no single message fits: up to 4 paths. Files with "draft" in their path named by the row, by the post that
 *  asks, then by the same agent's 40 messages before it in that conversation, newest first; and before them a README named there from the same folder, which says who each one goes to. */
export function draftFiles(words, p) {
  if (!can("files") || !SEND.test(words) || !/\bdraft/i.test(words) || words.includes("?")) return [];
  const named = new Set(), add = t => { for (const x of String(t || "").split(/[\s`"'()<>[\],;]/)) { const f = x.replace(/[.:]$/, ""); if (/^(?:projects|kb)\//.test(f) && /\.(?:md|txt)$/.test(f) && !f.includes("..")) named.add(f); } };
  add(words); if (p) { add(p.text); for (const q of S.posts.filter(q => q.th === p.th && q.from === p.from && q.t <= p.t).slice(-40).reverse()) add(q.text); }
  const dir = f => f.slice(0, f.lastIndexOf("/")), all = [...named], drafts = all.filter(f => /draft/i.test(f)), first = drafts.length ? dir(drafts[0]) : "";
  return [...all.filter(f => first && f === first + "/README.md"), ...drafts.filter(f => dir(f) === first)].slice(0, 4);
}

// ---- the order to pay for
const PAY = /\b(?:orders?|buy|pay|cart|check ?out|purchase)\b/i;
const O = { list: [], at: 0, busy: false };
function orders() {
  if (!O.busy && Date.now() - O.at >= EVERY) { O.busy = true; O.at = Date.now();
    jget("/api/orders").then(v => { const was = JSON.stringify(O.list); O.list = ((v && v.orders) || []).filter(o => BUY.has(o.state) && canOpen(o)); if (JSON.stringify(O.list) !== was) redraw(); }, () => {}).finally(() => { O.busy = false; }); }
  return O.list;
}
const site = host => String(host || "").toLowerCase().split(".").slice(-2).join(".");
/** The one open order row w asks the person to pay for, or null: from the same conversation, and the shop the words name when they name one. */
export function orderFor(w, words, text, ths) {
  if (!PAY.test(words) || words.includes("?") || !S.app.orders || !can("logins")) return null;
  const mine = orders().filter(o => o.thread && ths.includes(o.thread)); if (!mine.length) return null;
  const low = text.toLowerCase(), links = (text.match(/https:\/\/[^\s)>\]"'`]+/g) || []);
  const exact = mine.filter(o => links.includes(o.url)); if (exact.length === 1) return exact[0];
  const named = mine.filter(o => (o.shop && o.shop.length > 2 && low.includes(o.shop.toLowerCase())) || low.includes(site(o.host)));
  const sum = named.filter(o => { const n = /\d[\d,]*\.\d\d/.exec(o.total || ""); return n && text.includes(n[0]); });
  if (named.length) return named.length === 1 ? named[0] : sum.length === 1 ? sum[0] : null;
  const elsewhere = links.some(u => { try { return !mine.some(o => site(o.host) === site(new URL(u).host)); } catch { return true; } });
  return mine.length === 1 && !elsewhere ? mine[0] : null;
}

// ---- drawn
const FULL = new Set();   // messages opened past their first lines
const still = e => { if (e) e.stopPropagation(); };   // a press in it (to select the words) isn't a press on the row
const copyBtn = (label, t, o) => button(label, (e, n) => { still(e); copyPress(n, t); }, { size: "s", icon: "copy", ...o });
function draftCard(d) {
  const k = d.to + "\n" + d.subject + "\n" + d.body, full = FULL.has(k), long = d.body.length > 220 || d.body.split("\n").length > 4;
  const line = (label, v, copy) => v ? h("div", { class: "rdy-l" }, h("span", { class: "meta" }, tr(label)), h("span", { class: "rdy-v" }, v), copyBtn(copy, v, { kind: "icon" })) : null;
  return h("div", { class: "rdy", "data-kind": "draft", role: "group", "aria-label": tr("Message to send"), onclick: still },
    line("To", d.to, "Copy the address"), line("Subject", d.subject, "Copy the subject"),
    h("p", { class: "rdy-t", "data-long": long && !full ? "" : null }, d.body),
    h("div", { class: "rdy-b" }, copyBtn("Copy", d.body, { title: tr("Copy the message") }),
      long ? button(full ? "Show less" : "Show all", e => { still(e); full ? FULL.delete(k) : FULL.add(k); redraw(); }, { size: "s", kind: "quiet" }) : null));
}
const orderCard = o => h("div", { class: "rdy", "data-kind": "order", role: "group", "aria-label": o.shop || tr("Order"), onclick: still },
  h("div", { class: "rdy-l" }, h("b", { class: "rdy-v" }, o.shop || tr("Order")), o.total ? h("span", null, o.total) : null), h("div", { class: "rdy-b" }, eachOwn(o) ? h("a", { class: "btn", "data-kind": "primary", "data-size": "s", href: "#orders" }, "Open the order") : orderLink(o)));

const filesCard = fs => h("div", { class: "rdy", "data-kind": "files", role: "group", "aria-label": tr("Message to send"), onclick: still }, fs.map(f => h("div", { class: "rdy-l" },
  h("a", { class: "ref rdy-v", href: "#knowledge/" + encodeURIComponent(f), title: "Open " + f, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); openPreview([{ kb: f, name: f.split("/").pop() }]); } }, f.split("/").slice(-2).join("/")))));

/** What is ready for row w, drawn, or null. look A only; words: the row's own; p: the post that asks; ths: the conversations it stands in. */
export function readyFor(w, words, p, ths) {
  if (!lookA()) return null;
  const text = words + "\n" + ((p && p.text) || ""), o = orderFor(w, words, text, ths); if (o) return orderCard(o);
  const d = draftFor(w, words, p); if (d) return draftCard(d);
  const fs = draftFiles(words, p); return fs.length ? filesCard(fs) : null;
}
