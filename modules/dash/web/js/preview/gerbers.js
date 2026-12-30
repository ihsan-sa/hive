// A board's Gerbers beside its layout: the files the factory gets, drawn as the finished board from either side or as layers over each
// other, and whether they are still what the board gives today. gerber.py finds the set kept with the board (or plots one) and compares;
// gerberdraw.js draws it in the chip viewer's canvas. Comments are the board's own, at the same places as on the Board tab.
// A set by itself (gerberset.js: a zip, or one file) is drawn here too: it has no board to be checked against, and its places are the files' own.
import { h, tr, copyText } from "../core/dom.js";
import { viewOnly } from "../core/store.js";
import { ago } from "../core/format.js";
import { icon } from "../ui/icons.js";
import { mount } from "./chipview.js";
import { gerberRecipe } from "./gerberdraw.js";
import { notesOn, roomsOn } from "./placed.js";
import { rulerOn } from "./ruler.js";
import { fabOn } from "./fabget.js";
import { pickCard, act, link, findRoom, findKey } from "./card.js";
import { follow } from "./notelist.js";
import { pack } from "./chip.js";
import { COL, alphaOf, rank, BOARD_BG } from "./cad.js";

const num = v => String(+(v / 1000).toFixed(3)), mm = v => num(v) + " mm", size = b => `${num(b[2] - b[0])} × ${num(b[3] - b[1])} mm`;
const short = id => id.replace("Silkscreen", "SilkS").replace("Adhesive", "Adhes").replace("Courtyard", "CrtYd"), nat = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const USUAL = l => l.role !== "mask" && l.role !== "paste";
const KIND = { add: "add", del: "del", mod: "chg" };
const base = p => String(p || "").split("/").pop();

/** What a pressed shape is, as a person at the board calls it. */
function called(p) {
  const role = p.role, w = p.what || "";
  if (role === "drill") return p.shape === "line" ? "Slot" : "Hole"; if (role === "mask") return "Opening in the solder mask"; if (role === "paste") return "Solder paste"; if (role === "silk") return "Silkscreen"; if (role === "edge") return "Board edge";
  return /ViaPad/.test(w) ? "Via" : p.pad || /Pad/.test(w) ? "Pad" : p.shape === "area" ? "Copper area" : p.shape === "line" ? "Track" : "Pad";
}

/** What a tab keeps from one version to the next: how it is looked at, the layers switched by hand, and what it has heard. */
export const keptOf = () => ({ mode: "top", now: false, layers: new Map(), heard: null, turn: 0, shift: [0, 0], of: "", begun: false });

/** The Gerbers tab. was: the tab as it stands, when another version takes its place. own: for a set by itself { tab, ger (keptOf), args, got(data): the
 *  answer is in, on(note): the folder of the set a comment is on, null when that set is gone, turn(note): goes there, href(name): where a file is to
 *  be had, or "" }. → what design.js puts in it, its version (ver) too. */
export async function gerberPane(F, was, own = null) {
  const { st } = F, ger = own ? own.ger : st.ger ||= keptOf();   // heard: the kept set's new mark, once it is asked for; turn: how often it was, so an answer from before isn't used again
  const args = own ? own.args : { path: st.pcbPath, ...(ger.turn && !st.rev ? { turn: String(ger.turn) } : {}) }, r = await F.load("gerbers", { ...args, ...(ger.now ? { now: "1" } : {}) }), data = r.data; if (own) own.got(data);
  if (was && was.keep && was.keep(data, args)) return { ...was.made(), ver: r.ver };
  const made = await layout(F, data, args, was, ger, own); return { ...made, ver: r.ver };
}

async function layout(F, data, args, was, ger, own) {
  const { st, root } = F, el = h("div", { class: "ev-view" }), by = new Map(data.layers.map(l => [l.id, l])), nameOf = l => short(l.name || l.id);
  let from = data.from || {}, sum = null, bad = "", P = null, hit = null, light = null, run = 0, late = false;   // sum: what the check answered; P: the board file's parts; light: the net or the part that stands out; late: the files changed, and a comment is being written over the old ones
  const old = was && was.at && was.at(), mark = d => [d.key, !!d.from.stored, d.from.where || "", d.from.in || ""].join(" "), drawn = data.layers.filter(l => l.role !== "board");
  if (ger.of !== mark(data) || !from.stored) { ger.shift = [0, 0]; ger.of = mark(data); }
  for (const l of data.layers) { l.color = COL[short(l.id)] || (l.role === "drill" ? "#C2C200" : "#99AAAA"); l.alpha = alphaOf(short(l.id), data.layers.map(x => short(x.id)), .8); }
  const MODES = [["top", "Top", "The finished board from above"], ["bottom", "Bottom", "The finished board from below"], ["layers", "Layers", "The files over each other"]].filter(([k]) => !own || k === "layers" || drawn.some(l => l.side === k && ["copper", "silk", "mask"].includes(l.role)));   // a zip may hold one side, or only the drill
  if (own && from.file && !ger.begun) { ger.mode = "layers"; for (const l of drawn) ger.layers.set(l.id, l.file === from.file || l.role === "edge"); }   // one file: itself, within the board's edge
  ger.begun = true; if (!MODES.some(([k]) => k === ger.mode)) ger.mode = MODES[0][0];

  const card = pickCard({ onClose: () => letGo(), onShow: () => { if (!root.hasAttribute("data-wide")) st.room.shut(); } });
  const R = rulerOn({ V: () => V, len: mm, num, turned: on => { if (on && notes.aiming()) notes.stop(); if (on && (hit || light)) letGo(); stage.toggleAttribute("data-aim", on || notes.aiming()); held(); } });
  const pill = h("button", { type: "button", class: "ger-pill", title: "What these files are" }), stage = h("div", { class: "ev-stage ev-dark" }, el, pill, R.node, card.node);
  const recipe = gerberRecipe({ data, mode: () => ger.mode, lit: () => light, ground: BOARD_BG });
  const V = mount(el, { data, load: pack, onpick: press, onview: () => R.draw(), onpoint: at => R.over(at), low: F.low, covered: F.covered, recipe });

  // ---- places: the canvas is in the files' own um with y up, a comment in the board's mm with y down, as KiCad shows it. A set by itself keeps the files' own.
  const board = ([x, y]) => own ? [+(x / 1000).toFixed(3), +(y / 1000).toFixed(3)] : [+(x / 1000 + ger.shift[0]).toFixed(3), +(-y / 1000 - ger.shift[1]).toFixed(3)], here = ([x, y]) => own ? [x * 1000, y * 1000] : [(x - ger.shift[0]) * 1000, (-y - ger.shift[1]) * 1000];
  const partAt = ref => { const f = P && P.fps.find(f => f.ref === ref); return f ? [f.at[0], f.at[1], f.at[2] || 0, String(f.side || "").slice(0, 1)] : null; };

  // ---- which way it is looked at
  const room = roomsOn(F, stage), rows = h("div", { class: "ev-rows dgn-scr" }), listed = [...drawn].sort((a, b) => rank(short(b.id)) - rank(short(a.id)));
  const on = l => ger.layers.get(l.id) ?? USUAL(l), set = (l, is) => { ger.layers.set(l.id, is); V.setLayer(l.id, is); };
  for (const l of data.layers) V.setLayer(l.id, on(l));
  const paintLayers = () => rows.replaceChildren(...listed.map(l => { const b = h("button", { type: "button", class: "cad-lrow", "aria-pressed": String(on(l)), title: l.file }, h("i", { style: `background:${l.color}` }), h("span", null, nameOf(l))); b.addEventListener("click", () => { set(l, !on(l)); paintLayers(); }); return b; }));
  const only = f => { for (const l of listed) set(l, f(l)); paintLayers(); }, quick = (label, f) => act(label, () => only(f));
  const L = room("layers", "Layers", h("div", { class: "dgn-acts" }, quick("Usual", USUAL), quick("Front", l => l.side !== "bottom" && l.side !== "inner" && USUAL(l)), quick("Back", l => l.side !== "top" && l.side !== "inner" && USUAL(l)), quick("Copper", l => l.role === "copper"), quick("All", () => true)), rows);
  paintLayers();
  const seg = h("div", { class: "seg ger-seg", role: "group", "aria-label": "View" });
  seg.append(...MODES.map(([k, label, title]) => { const b = h("button", { type: "button", "data-k": k, title }, label); b.addEventListener("click", () => { if (k !== "layers") return turn(k); const open = ger.mode === k && !L.node.hidden; turn(k); L.show(!open); }); return b; }));
  const paintMode = () => { for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.k === ger.mode)); stage.dataset.mode = ger.mode; };
  function turn(k) { if (k !== "layers") L.show(false); if (ger.mode === k) return; ger.mode = k; paintMode(); if (hit) letGo(); V.again(); R.draw(); notes.paint(); }
  /** What a net or a part has can be seen from here: the side it is on is turned up, unless this one has some of it. */
  function seen(want) {
    if (ger.mode === "layers") return; const at = s => recipe.reach(V.scene, want, l => l.side === s && (l.role === "copper" || l.role === "silk"));
    const other = ger.mode === "top" ? "bottom" : "top"; if (!at(ger.mode) && at(other)) turn(other);
  }

  // ---- a press: what is there, a point of the ruler, or a comment's place
  const mine = own && from.in || "", away = n => !!own && own.on(n) !== null && own.on(n) !== mine;   // mine: the folder of this set in its zip, kept as a comment's sheet
  const about = p => { const t = p.part ? p.part : p.net ? "net " + p.net : ""; return { target: t, title: t || tr("This place"), at: board(p.at), place: p.part ? partAt(p.part) : null, sheet: mine }; };
  const notes = notesOn(F, { view: "board", tab: own ? own.tab : "gerbers", doc: own ? "" : "path:" + String(st.pcbPath).replace(/^\/+/, ""), away, part: own ? own.part : undefined, turn: n => own.turn(n), stage, V: () => V, what: "Comment on the board (C)",
    pin: n => n.at && (!own || own.on(n) === mine) && here(n.place ? follow(n.at, n.place, partAt(n.target)) : n.at), gone: n => own ? own.on(n) === null : !!P && !!n.place && !partAt(n.target), about,
    empty: finger => finger ? "No comments yet. Press + Comment, then tap the board." : "No comments yet. Press + Comment (or C), then click the board.", aimed: finger => finger ? "Tap the board. Press + Comment again to stop." : "Click the board. Esc stops.",
    card: is => { if (is) { hit = null; V.clear(true); held(); card.hide(); R.set(false); } } });
  function press(p, blank) {
    if (notes.pick(p)) return;
    if (R.on()) return R.press(p ? p.at : blank);
    const l = p && p.layer && by.get(p.layer.id); hit = p ? { ...p, role: l ? l.role : "" } : null;
    lit(hit && hit.net && called(hit) !== "Pad" && hit.role !== "drill" ? { net: hit.net } : null); paintCard();
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function lit(want) { if (same(light, want)) return; light = want; V.again(); }
  const held = () => stage.toggleAttribute("data-sel", !!hit || !!light || R.on());   // Escape is this view's until they are let go (preview.js)
  const letGo = () => { hit = null; lit(null); V.clear(); paintCard(); };
  /** A net or a part by name: lit, brought into view, with its card. */
  function look(want) {
    const box = (seen(want), recipe.reach(V.scene, want, l => ger.mode === "layers" ? on(l) : l.role === "copper" && l.side === ger.mode || l.role === "silk" && l.side === ger.mode && !!want.part)) || recipe.reach(V.scene, want);
    if (!box) return F.toast(tr(want.net ? `Net ${want.net} isn't in these files` : `${want.part} isn't in these files`)); hit = null; V.clear(); lit(want); V.show({ box }); paintCard();
  }
  const toBoard = want => act("Show on board", async () => { await F.go("board"); const q = st.panes.board; want.net ? q?.net?.(want.net) : q?.focus?.([want.part]); });
  function paintCard() {
    held(); const p = hit; if (!p && !light) return card.hide();
    const dl = (k, v) => v ? [h("dt", null, k), h("dd", null, v)] : [], part = p ? p.part : light.part, net = p ? p.net : light.net, f = part && P && P.fps.find(f => f.ref === part), what = p ? called(p) : "", pad = p && p.pad ? p.pad.split(",")[0] : "";
    const l = p && p.layer, on_ = l ? nameOf(by.get(l.id)) : "", want = part ? { part } : net ? { net } : null, words = what && tr(what), dot = l ? h("i", { class: "ev-dot", style: `background:${l.color}` }) : null;
    const title = part ? pad ? `${part} ${tr("pad")} ${pad}` : part : net && what !== "Hole" ? net : words || tr("Net");
    const nets = part && !net ? [...new Set(data.tags.filter(t => t[1] === part && t[0]).map(t => t[0]))].sort(nat) : [];
    card.show({ title: [dot, title], meta: [f && f.val, title === words ? "" : words, on_ && title !== on_ ? on_ : ""].filter(Boolean).join(", ") || null,
      details: [h("dl", null, part && net ? [h("dt", null, "Net"), h("dd", null, link(net, () => look({ net })))] : null, dl("Size", p && p.shape === "flash" && p.form ? p.form : p && p.box && what !== "Copper area" ? size(p.box) : ""),
        nets.length ? [h("dt", null, "Nets"), h("dd", null, ...nets.slice(0, 12).flatMap((n, i) => [i ? ", " : "", link(n, () => look({ net: n }))]), nets.length > 12 ? " " + tr(`and ${nets.length - 12} more`) : "")] : null,
        p ? dl("Here", board(p.at).map(v => +v.toFixed(2)).join(", ") + " mm") : null, dl("Under it", p && p.of > 1 ? tr(`${p.i + 1} of ${p.of}, press again for the next`) : ""))],
      acts: [p && !viewOnly() ? act("Comment", () => { const a = about(p); letGo(); notes.ask(a); }) : null, want && !own ? toBoard(want) : null, p && net ? act("Zoom to net", () => look({ net })) : null,
        l && ger.mode === "layers" ? act("Only this layer", () => { only(x => x.id === l.id); L.show(true); }) : null, want ? act("Copy name", () => copyText(part || net)) : null] });
  }

  // ---- finding a part or a net
  const findB = h("button", { type: "button", class: "m3d-b", title: "Find a part or a net (/)", "aria-label": "Find", "aria-pressed": "false" }, "Find");
  const find = findRoom({ st, button: findB, what: "Part, value or net", none: "No part or net by that name", after: () => { if (!root.hasAttribute("data-wide")) stage.querySelector("canvas")?.focus({ preventScroll: true }); },
    items: () => {
      const parts = new Map(), nets = new Map(); for (const [net, part, pad] of data.tags) { if (part) parts.set(part, (parts.get(part) || 0) + (pad ? 1 : 0)); if (net) nets.set(net, (nets.get(net) || new Set()).add(part)); }
      return [...[...parts.keys()].sort(nat).map(ref => { const f = P && P.fps.find(f => f.ref === ref); return { name: ref, note: f ? f.val || "" : "", go: () => look({ part: ref }) }; }),
        ...[...nets].sort((a, b) => nat(a[0], b[0])).map(([net, on]) => { on.delete(""); return { name: net, note: on.size ? tr(on.size === 1 ? "net, 1 part" : `net, ${on.size} parts`) : tr("net"), go: () => look({ net }) }; })];
    } });
  const named = !own || data.tags.some(t => t[0] || t[1]);   // older Gerbers name no nets and no parts
  stage.append(find.node);

  // ---- what these files are, and whether the board has moved on
  const files = h("div", { class: "ger-files dgn-scr" }), G = room("files", "Files", files); G.node.classList.add("ger-room"); G.node._open = () => paintFiles();
  const D = own ? null : fabOn(F, stage, st.pcbPath, () => !st.rev && from.has ? state().slice(1, 3) : null);
  pill.addEventListener("click", () => G.show(G.node.hidden));
  const n = () => sum ? sum.count || 0 : 0, some = k => sum && sum[k] || [], both = xs => xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1), times = v => v ? ago(v * 1000) : "";
  const broken = () => own ? data.cut || [] : some("cut"), cutOff = f => `${f} stops before its end, so part of it may be missing.`;   // it was drawn as far as it goes
  const dot = t => tr(t).replace(/[^.!?…]$/, "$&.");   // what the server says of the files comes without its full stop
  /** [tone, the few words on the pill, the sentence in the drawer]. */
  function state() {
    if (own) {
      const n = names().length, lost = data.unread || [], cut = broken().length, one = from.file && drawn.find(l => l.file === from.file);
      return [lost.length || cut ? "bad" : "", tr(lost.length === 1 ? "1 file can't be read" : lost.length ? `${lost.length} files can't be read` : cut === 1 ? "1 file is cut off" : cut ? `${cut} files are cut off` : one && n > 1 ? `${nameOf(one)}, 1 of ${n} files` : one ? nameOf(one) : n === 1 ? "1 file" : `${n} files`),
        tr(!from.file ? "These are the files in the zip. They haven't been checked against a board." : n > 1 ? "This file and the ones beside it. They haven't been checked against a board." : "This file on its own. It hasn't been checked against a board.")];
    }
    if (late) return ["chg", tr("The saved files changed"), tr("The saved files changed. Send or cancel your comment to see the new ones.")];
    if (from.bad) return ["bad", tr("The saved files don't open"), tr("The saved files can't be read:") + " " + dot(from.bad) + " " + tr("This is what KiCad plots from the board now.")];
    if (!from.has) return ["", tr("Plotted from the board"), tr("No Gerbers are saved with this board. This is what KiCad plots from it now.")];
    if (bad) return ["bad", tr("Couldn't check these files"), tr("The files couldn't be checked against the board:") + " " + dot(bad)];
    if (!sum || sum.none) return ["busy", tr("Checking against the board…"), tr("KiCad is plotting the board again, to see if these files still match it.")];
    const zip = some("zips").length, gone = some("unread").length;
    if (n()) return ["chg", tr(zip ? n() === 1 ? "1 difference, and the zip is different" : `${n()} differences, and the zip is different` : n() === 1 ? "1 difference from the board" : `${n()} differences from the board`), tr("The saved files and the board differ. Plot new files before you order.")];
    if (gone) return ["bad", tr(gone === 1 ? "1 file can't be read" : `${gone} files can't be read`), tr(gone === 1 ? "One file can't be read, so it wasn't checked. The others match the board." : `${gone} files can't be read, so they weren't checked. The others match the board.`)];
    if (broken().length) return ["bad", tr(broken().length === 1 ? "1 file is cut off" : `${broken().length} files are cut off`), tr("What the saved files have matches the board. Plot new files before you order.")];
    if (zip) return ["chg", tr("The zip is different"), tr("The saved files match the board, but a zip beside them has other files in it.")];
    return ["ok", tr(some("without").length ? "Matches the board, without paste" : "Matches the board"), tr("The saved files are what the board gives today.")];
  }
  /** What goes under that sentence, a line each. */
  function more() {
    const ends = broken().map(f => tr(cutOff(f))); if (own) return [...(data.unread || []).map(dot), ...ends];
    const none = some("without").map(short), extra = some("extra").map(short);
    return [...some("zips"), ...some("unread"), none.length === 1 ? `There is no ${none[0]} file, so a stencil can't be made from this set` : none.length ? `There are no ${both(none)} files, so a stencil can't be made from this set` : "",
      extra.length ? `The saved files also have ${both(extra)}, which the board doesn't give` : ""].filter(Boolean).map(dot).concat(ends);
  }
  const lag = on => { if (on === late) return; late = on; paintPill(); notes.tell(on ? tr("The saved files changed") : ""); };   // the pill is out of the way while a comment is written, so the line over the box says it
  function paintPill() { const [tone, words] = state(); pill.dataset.t = tone; pill.replaceChildren(h("i", { "aria-hidden": "true" }), h("span", null, words)); if (!G.node.hidden) paintFiles(); if (D) D.again(); }
  /** One difference on the drawing. nth: which of its places, or none for all of them at once. */
  const flyTo = (c, nth) => { const s = from.stored ? ger.shift : [0, 0], bs = c.boxes && c.boxes.length ? c.boxes : [c.where], l = from.stored ? by.get(c.layer) || by.get(c.board) : by.get(c.board) || by.get(c.layer);
    if (hit || light) letGo(); if (l && ger.mode !== "layers" && (l.side === "inner" || !["copper", "silk", "mask"].includes(l.role))) turn("layers"); else if (l && ger.mode !== "layers" && l.side && l.side !== ger.mode) turn(l.side); if (l && ger.mode === "layers" && !on(l)) { set(l, true); paintLayers(); }
    V.show({ boxes: (nth == null ? bs : [bs[nth]]).map(([x0, y0, x1, y1]) => [x0 - s[0] * 1000, y0 - s[1] * 1000, x1 - s[0] * 1000, y1 - s[1] * 1000]) }); };
  async function swap(now) { if (ger.now === now) return; ger.now = now; if (!await F.redo("gerbers")) { ger.now = !now; paintFiles(); } }
  function changes() {
    const xs = sum && sum.changes || []; if (!xs.length) return null;
    return [h("h3", null, "What differs"), h("div", { class: "ev-rows" }, ...xs.map(c => { const on = [...(c.parts || []).slice(0, 4), ...(c.nets || []).slice(0, 3)], about = on.join(", ") + ((c.parts || []).length > 4 || (c.nets || []).length > 3 ? " …" : ""), b = h("button", { type: "button", class: "cmp-row", "data-t": KIND[c.kind] || "chg" }, h("b", null, short(c.what)), h("span", null, [String(c.note || "").split("; ").map(t => tr(t)).join("; "), about].filter(Boolean).join(": "))); let nth = null; const many = c.boxes && c.boxes.length > 1 ? c.boxes.length : 0, where = many ? h("span", { class: "meta" }, tr(`${many} places`)) : null; if (where) b.append(where); b._rest = () => { nth = null; if (where) where.textContent = tr(`${many} places`); };
      b.addEventListener("click", () => { nth = !many || b.getAttribute("aria-current") !== "true" ? null : nth == null ? 0 : nth + 1 < many ? nth + 1 : null; if (where) where.textContent = tr(nth == null ? `${many} places, press again to see each` : `Place ${nth + 1} of ${many}`); flyTo(c, nth); for (const e of files.querySelectorAll(".cmp-row")) { e.setAttribute("aria-current", String(e === b)); if (e !== b) e._rest(); } }); return b; })), sum.more ? h("p", { class: "meta" }, tr(`and ${sum.more} more`)) : null];
  }
  const names = () => from.names && from.names.length ? from.names : own ? [...new Set([...drawn.map(l => l.file), ...(data.lost || [])])].filter(Boolean).sort(nat) : [];
  const down = path => "/api/kb/download?path=" + encodeURIComponent(path), onDisk = () => from.stored && !st.rev && !F.place.ref;   // an older revision's files are only in its history
  function fileRows() {
    const all = names(); if (!all.length || !own && !from.stored) return null;
    const of = new Map(drawn.map(l => [l.file, l])), where = own ? mine : from.where || "", link = name => own ? own.href(name) : onDisk() ? down((where ? where + "/" : "") + name) : "";
    return [h("h3", null, all.length === 1 ? tr("1 file") : tr(`${all.length} files`)), where || from.t ? h("p", { class: "meta" }, where, from.t ? ", " : null, from.t ? h("span", null, times(from.t)) : null) : null,
      h("ul", { class: "ger-list" }, ...all.map(name => { const l = of.get(name), href = link(name), words = [h("span", null, name), h("span", { class: "meta" }, l ? nameOf(l) : (data.lost || []).includes(name) ? tr("can't be read") : "")];
        return h("li", null, h("i", { class: "ev-dot", style: `background:${l ? l.color : "transparent"}` }), href ? h("a", { class: "ger-name", href, download: name, title: tr("Download") + " " + name }, ...words, icon("download")) : h("span", { class: "ger-name" }, ...words)); }))];
  }
  function facts() {
    const j = data.job || {}, holes = (data.holes || []).reduce((s, x) => s + x.n, 0), least = Math.min(...(data.holes || []).map(x => x.d)), dl = (k, v) => v ? [h("dt", null, k), h("dd", null, v)] : [];
    return [h("h3", null, "The board"), h("dl", null, dl("Size", data.size && `${data.size[0]} × ${data.size[1]} mm`), dl("Thickness", j.BoardThickness && j.BoardThickness + " mm"), dl("Copper layers", data.copper && String(data.copper)), dl("Surface finish", j.Finish), dl("Holes", holes && tr(`${holes.toLocaleString()}, smallest ${least} mm`)), dl("Plotted", data.made && times(Date.parse(data.made) / 1000)), dl("With", data.by)),
      data.holes && data.holes.length ? h("details", null, h("summary", null, "Holes by size"), h("table", { class: "ger-holes" }, h("tbody", null, ...data.holes.map(x => h("tr", null, h("td", null, x.d + " mm"), h("td", null, "×" + x.n.toLocaleString()), h("td", null, [x.plated === false ? tr("no copper") : "", x.slots ? tr(x.slots === 1 ? "1 slot" : `${x.slots} slots`) : ""].filter(Boolean).join(", "))))))) : null];
  }
  function paintFiles() {
    const [tone, , words] = state(), top = files.scrollTop, two = from.has && !from.bad, under = late ? [] : more(), b = (label, now) => { const e = h("button", { type: "button", "aria-pressed": String(ger.now === now) }, label); e.addEventListener("click", () => swap(now)); return e; };
    files.replaceChildren(...[h("p", { class: "ger-said", "data-t": tone }, words), ...under.map(t => h("p", { class: "meta" }, t)), two ? h("div", { class: "seg", role: "group", "aria-label": "Which files" }, b("Saved files", false), b("Today's board", true)) : null,
      changes(), fileRows(), facts(), ...[...new Set([...(data.notes || []), ...some("notes")])].filter(t => !(own ? data.unread || [] : some("unread")).includes(t) && !(own && names().length < 2 && /^There is no /.test(t))).map(t => h("p", { class: "meta" }, dot(t)))].flat().filter(Boolean)); files.scrollTop = top;
  }
  /** Asks whether the kept set is what the board gives now. args: which version. */
  async function check(args) {
    const my = ++run; sum = null; bad = ""; paintPill(); if (!from.has || from.bad) return;
    try { const r = await F.load("gercheck", args); if (my !== run) return; sum = r.data; if (from.stored && !sum.none && sum.shift) { ger.shift = sum.shift.map(v => v / 1000); notes.paint(); } } catch (e) { if (e.name === "AbortError" || my !== run) return; bad = String(e.message || e); }
    paintPill();
  }
  const parts = () => own ? 0 : F.load("pcb", { path: st.pcbPath }).then(r => { P = r.data; notes.paint(); find.again(); if (hit || light) paintCard(); }).catch(() => {});   // the values, and where the parts stand now: the drawing doesn't wait for them

  paintMode(); paintPill(); await V.ready;
  if (old) {   // another version in place of this one: what was looked at stays, at the same place on the board
    const k = [(old.shift[0] - ger.shift[0]) * 1000, (old.shift[1] - ger.shift[1]) * 1000]; V.setView({ ...old.view, x: old.view.x + k[0], y: old.view.y + k[1] });
    if (old.ruler) R.put(old.ruler); else if (old.light) { light = old.light; V.again(); paintCard(); } else if (old.hit) V.press([old.hit.at[0] + k[0], old.hit.at[1] + k[1]], old.hit.i);
  }
  check(args); parts();
  const pane = {
    node: stage, tools: [seg, named && findB, G.button, D && D.button, R.button, ...notes.tools], zoom: { in: () => V.zoom(1.5), out: () => V.zoom(1 / 1.5), fit: () => V.fit() }, notes: { open: notes.open, load: notes.load },
    at: () => ({ view: V.view(), hit, light, ruler: R.at(), shift: ger.shift }), room: name => name === "comments" ? notes.toggle(true) : name === "find" ? find.show(true) : { layers: L, files: G, download: D }[name]?.show(true, true),
    V, shown: () => { V.resize(); held(); R.draw(); notes.shown(); }, moved: () => V.settle(), net: net => look({ net }), focus: refs => look({ part: refs[0] }),
    /** The poll's word of the files beside the board: other ones than are drawn here are read in, once, and after a comment that is being written. */
    heard(s) {
      if (st.rev || s.fab === undefined) return; const other = s.fab !== (from.sig || ""), wait = other && !F.free("gerbers", true);
      lag(wait); if (!other) ger.heard = null; if (!other || wait || s.fab === ger.heard) return;
      ger.heard = s.fab; ger.turn++; F.redo("gerbers");
    },
    /** The same drawing serves the new version too: only the check and the parts are asked for again. */
    keep(d, args) { if (mark(d) !== mark(data) || d.from.bad !== from.bad) return false; from = d.from; lag(false); check(args); parts(); return true; }, made: () => pane,
    key(e) {
      if (notes.key(e)) return true; const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (named && findKey(e)) { e.preventDefault(); e.stopPropagation(); find.show(true); return true; }
      if (plain && (e.key === "m" || e.key === "M")) { e.preventDefault(); R.set(!R.on()); return true; }
      if (e.key === "Escape" && (R.on() || hit || light)) { e.preventDefault(); e.stopPropagation(); R.on() ? R.back() : letGo(); return true; }
      return false;
    },
  };
  return pane;
}
