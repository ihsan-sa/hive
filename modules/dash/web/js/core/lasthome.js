// The start page's lists as they last stood, kept on this device beside the old board parts. They can't be drawn before the whole history is in
// (needs.js needsKnown), 20 s on a slow phone, so until then the page shows this copy and says from when it is (views/comms.js homePane).
// Same rules as oldparts.js: only for a sign-in that may keep files, deleted at sign-out and when somebody else signs in.
// It is a tree of tags, attributes and words, built again with h() and s(): no handlers, pictures or boxes, and only links within the app.
import { h, s } from "./dom.js";
import { openParts } from "./oldparts.js";
import { now, DAY } from "./format.js";

const KEY = "old-parts/home", OLD = 3 * DAY, EVERY = 30000, MOST = 400000;   // ms, ms, characters
const TAGS = new Set('div section header footer article nav h1 h3 h4 p span b i em strong small ul ol li dl dt dd a details summary button time code kbd mark del sub sup br wbr table thead tbody tr th td h2'.split(" "));
const SHAPES = new Set('svg g path circle rect line polyline polygon ellipse text tspan'.split(" "));
const ATTR = /^(class|style|title|role|lang|dir|open|hidden|datetime|colspan|rowspan|aria-(?!controls|labelledby|describedby|owns|activedescendant|live)[a-z]+|data-(?!own$|sig$|ext$|keep$)[\w-]+)$/;
const SHAPE_ATTR = /^(class|style|role|aria-hidden|aria-label|viewBox|width|height|d|x|y|x1|y1|x2|y2|dx|dy|cx|cy|r|rx|ry|points|transform|fill|fill-opacity|fill-rule|stroke|stroke-[a-z]+|opacity|text-anchor|preserveAspectRatio|pathLength)$/;
const fine = (svg, k, v) => (svg ? SHAPE_ATTR : ATTR).test(k) && !/url\(/i.test(v) || (!svg && k === "href" && v[0] === "#");

/** An element as [tag, attributes, children], or null for one that isn't kept. */
function pack(e) {
  const svg = e.namespaceURI === "http://www.w3.org/2000/svg", tag = e.localName;
  if (!(svg ? SHAPES : TAGS).has(tag)) return null;
  const at = {}; for (const { name, value } of e.attributes) if (fine(svg, name, value)) at[name] = value;
  const kids = []; for (const c of e.childNodes) { const v = c.nodeType === 3 ? c.nodeValue : c.nodeType === 1 ? pack(c) : null; if (v) kids.push(v); }
  return [tag, at, kids];
}
// Checked again on the way back: what is on the device is data. A fold the person opens stays open through the next draw.
function build(n, key) {
  if (typeof n === "string") return document.createTextNode(n);
  const [tag, at, kids] = n, svg = SHAPES.has(tag); if (!svg && !TAGS.has(tag)) return null;
  const p = {}; for (const k in at) if (fine(svg, k, String(at[k]))) p[k] = String(at[k]);
  if (key !== undefined) p["data-key"] = "old:" + key;
  if (tag === "button") p.disabled = "";
  if (tag === "details") p.ontoggle = (e, d) => { if (e.target === d) { if (d.open) at.open = ""; else delete at.open; } };
  return (svg ? s : h)(tag, p, ...kids.map(c => build(c)));
}

let had, asked = false, last = 0, lastText = "", due = false;
/** The copy from the last visit, {at, nodes}, or null. kind: the look and language it must have been drawn in. ready() runs once it has been read. */
export function lastHome(kind, may, ready) {
  if (!asked) { asked = true;
    (async () => { try { const c = await openParts(may), r = c && await c.match(KEY), v = r && await r.json(); if (v && Array.isArray(v.tree) && Math.abs(now() - v.at) < OLD) { had = v; ready(); } } catch (e) {} })(); }
  if (!had || had.kind !== kind) return null;
  try { const nodes = had.tree.map((n, i) => build(n, i)).filter(Boolean); return nodes.length ? { at: had.at, nodes } : null; } catch (e) { had = null; return null; }
}
/** Keep what the page shows now: called after a draw with everything in. still(): whether that is what it shows when the browser has a moment. */
export function keepHome(kind, may, still) {
  had = null; asked = true;
  if (due || now() - last < EVERY) return; due = true;
  const write = async () => { due = false;
    const home = document.querySelector(".cm-home"); if (!home || !still() || home.querySelector("[role=status][data-key$=held]")) return;
    last = now();
    try {
      const tree = [...home.children].filter(e => !e.matches(".cm-new,.fmsg")).map(pack).filter(Boolean), text = JSON.stringify(tree);
      if (!tree.length || text === lastText || text.length > MOST) return;
      const c = await openParts(may); if (!c || !still()) return;
      await c.put(KEY, new Response(JSON.stringify({ at: last, kind, tree }), { headers: { "content-type": "application/json" } })); lastText = text;
    } catch (e) {}   // a full device: the next visit shows the grey blocks
  };
  (window.requestIdleCallback || (f => setTimeout(f, 2000)))(write, { timeout: 10000 });
}
