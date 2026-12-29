// The changes of diff_kicad.js in words: what a row of the compare list says, and what is said about the things that have no row.
// Used by compare.js; web/test/test_compare_words.mjs checks each kind.
import { tr } from "../core/dom.js";

const n1 = x => String(+(+x).toFixed(Math.abs(x) < 1 ? 2 : 1)), n3 = x => String(+(+x).toFixed(3)), mm = x => n1(x) + " mm", fine = x => n3(x) + " mm", some = v => v === "" || v == null ? tr("none") : String(v);
const plain = n => String(n || "").replace(/^\/(?=[^/]+$)/, "") || tr("no net");   // KiCad writes a top-sheet net as /NAME
const clip = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s, quote = s => "“" + clip(String(s).replace(/\\n|\s+/g, " ").trim(), 60) + "”";
export const GROUPS = [["board", "Board"], ["sheet", "Sheets"], ["added", "Added"], ["removed", "Removed"], ["changed", "Changed"], ["renamed", "Renamed"], ["net", "Net names"], ["copper", "Tracks and vias"], ["pour", "Copper areas"], ["keep", "Keep-out areas"], ["print", "Print and mask"], ["moved", "Moved"], ["named", "New area names"]];
const n2 = x => String(+(+x).toFixed(2));
const TONE = { added: "add", removed: "del", new: "add", gone: "del" };

// ---------- One part ----------
const SHAPE = { circle: "round", rect: "rectangle", oval: "oval", roundrect: "rounded rectangle", trapezoid: "trapezoid", custom: "its own shape" };
const KIND = { smd: "surface mount", thru_hole: "through-hole", np_thru_hole: "hole without copper", connect: "edge contact" };
const OWN = { clearance: "clearance", solder_mask_margin: "mask margin", solder_paste_margin: "paste margin", solder_paste_ratio: "paste ratio", solder_paste_margin_ratio: "paste ratio", zone_connect: "joined to areas", thermal_width: "spoke width", thermal_gap: "spoke gap" };
const JOINED = { 0: "not joined", 1: "spokes", 2: "solid", 3: "spokes at holes only" };
const SKIP = { exclude_from_bom: "in the parts list", exclude_from_pos_files: "in the placement file" };
const cross = ([a, b]) => Math.abs(a - b) < .0005 ? fine(a) : `${n3(a)} × ${fine(b)}`, bore = d => d[0] ? cross(d) : tr("none");
const shape = ([k, round, cut]) => [tr(SHAPE[k] || k), k === "roundrect" ? n1(round * 100) + "%" : "", cut ? tr("cut corners") : ""].filter(Boolean).join(", ");
/** "pad 3", "pads 1, 2, 3", "every pad". A mounting hole's pad has no name. */
function which(d) {
  const l = [...new Set(d.pins.filter(Boolean))]; if (d.all) return tr(d.pins.length > 1 ? "every pad" : "pad");
  if (!l.length) return tr(d.pins.length > 1 ? "pads without a name" : "pad without a name");
  return l.length === 1 ? tr(`pad ${l[0]}`) : l.length > 5 ? tr(`pads ${l.slice(0, 4).join(", ")} and ${l.length - 4} more`) : tr(`pads ${l.join(", ")}`);
}
function padLine(d) {
  const who = which(d), a = d.was, b = d.is; let left, right;
  switch (d.what) {
    case "size": return [`${who}: ${tr("size")}`, `${n3(a[0])} × ${fine(a[1])}`, `${n3(b[0])} × ${fine(b[1])}`];
    case "shape": left = shape(a); right = shape(b); return left === right ? `${who}: ${tr("other corners cut")}` : [`${who}: ${tr("shape")}`, left, right];
    case "hole": return [`${who}: ${tr("hole")}`, bore(a), bore(b)];
    case "place": return `${who}: ${tr(`moved ${mm(b)}`)}`;
    case "holeplace": return `${who}: ${tr(`hole moved ${mm(b)}`)}`;
    case "turn": return `${who}: ${tr(`turned ${n1(b)}°`)}`;
    case "net": return [who, plain(a), plain(b)];
    case "layers": { const p = a.split(" "), q = b.split(" "), only = (l, o) => l.filter(x => x && !o.includes(x)).map(x => tr(KIND[x] || x)).join(", "); return [who, only(p, q) || tr("none"), only(q, p) || tr("none")]; }   // only what one has and the other hasn't
    case "gone": return `${who}: ${tr("gone")}`;
    case "new": return `${who}: ${tr("added")}`;
    default: return `${who}: ${tr("other settings")}`;
  }
}
const unit = (k, v) => v === "" ? tr("none") : k === "zone_connect" ? tr(JOINED[v] || v) : /ratio/.test(k) ? n1(v * 100) + "%" : fine(v);
function partLines(d) {
  if (d.k === "pads") return [padLine(d)];
  if (d.k === "set") return [[tr(OWN[d.name] || d.name), unit(d.name, d.was), unit(d.name, d.is)]];
  if (d.k === "skip") return [[tr(SKIP[d.name] || d.name), tr(d.was), tr(d.is)]];
  if (d.k === "art") { const on = d.on.filter(l => l !== "zone"); return [on.length ? tr(`its own drawing on ${on.join(", ")}`) : "", on.length < d.on.length ? tr("its own copper area or keep-out") : ""].filter(Boolean); }
  if (d.k === "fitted") return [[tr("fitted"), tr(some(d.was)), tr(some(d.is))]];
  return [[d.k === "prop" ? d.name : tr(d.k), some(d.was), some(d.is)]];
}

// ---------- Areas, the edge and the board's own settings ----------
const RULE = { name: "area name", clearance: "clearance", min: "least width", priority: "priority", connect: "joins pads by", thermal_gap: "spoke gap", thermal_bridge_width: "spoke width", smoothing: "corners", radius: "corner radius", mode: "filled", island_removal_mode: "loose islands", island_area_min: "smallest island", keepout: "keeps out" };
const SAYS = { connect: { thermal: "spokes", yes: "solid", no: "not joined", thru_hole_only: "spokes at holes only" }, island_removal_mode: { 0: "removed", 1: "kept", 2: "small ones removed" }, mode: { hatch: "hatched", hatched: "hatched", "": "solid" }, smoothing: { "": "as drawn", chamfer: "cut", fillet: "rounded" } };
const KEEPS = { tracks: "tracks", vias: "vias", pads: "pads", copperpour: "copper areas", footprints: "parts" };
const LONG = new Set(["clearance", "min", "thermal_gap", "thermal_bridge_width", "radius", "hatch_thickness", "hatch_gap"]);
function rule([k, a, b]) {
  const say = v => k === "keepout" ? v ? v.split(" ").map(w => tr(KEEPS[w] || w)).join(", ") : tr("nothing") : SAYS[k] && SAYS[k][v] ? tr(SAYS[k][v]) : v === "" ? tr("none") : LONG.has(k) ? fine(v) : k === "island_area_min" ? n3(v) + " mm²" : String(v);
  return [tr(RULE[k] || k.replace(/_/g, " ")), say(a), say(b)];
}
const SETUP = { pad_to_mask_clearance: "mask margin", solder_mask_min_width: "least mask width", pad_to_paste_clearance: "paste margin", pad_to_paste_clearance_ratio: "paste ratio", allow_soldermask_bridges_in_footprints: "mask bridges inside parts", tenting: "vias under mask", covering: "vias covered", plugging: "vias plugged", capping: "vias capped", filling: "vias filled" };
const setting = ([k, a, b]) => { const say = v => v === "" ? tr("none") : /ratio$/.test(k) ? n1(v * 100) + "%" : /clearance|width/.test(k) ? fine(v) : String(v).replace(/[()]/g, ""); return [tr(SETUP[k] || k.replace(/_/g, " ")), say(a), say(b)]; };
const cutSize = c => c.round ? tr(`${n1(c.size[0])} mm round`) : `${n1(c.size[0])} × ${mm(c.size[1])}`;
function boardWords(r) {
  if (r.what === "layers") return [tr("Copper layers"), [[tr("count"), String(r.from), String(r.to)]]];
  if (r.what === "edge") return [tr("Board edge"), [tr("another outline")]];
  if (r.what === "thick") return [tr("Thickness"), [["", fine(r.from), fine(r.to)]]];
  if (r.what === "stack") return [tr("Layer stack"), !r.from || !r.to ? [tr(r.to ? "now set" : "no longer set")] : r.diffs.map(([n, a, b]) => [n === "finish" ? tr("finish") : n, some(a), some(b)])];
  if (r.what === "setup") return [tr("Mask and paste rules"), r.diffs.map(setting)];
  if (r.what === "cut") {
    const a = r.from && cutSize(r.from), b = r.to && cutSize(r.to);
    return [tr("Cut-out"), [r.how ? `${tr(r.how === "new" ? "added" : "gone")}, ${b || a}` : r.far ? tr(`moved ${mm(r.far)}`) : a !== b ? [tr("size"), a, b] : tr("another shape")]];
  }
  return [tr("Size"), [[tr("outline"), `${n1(r.from[0])} × ${mm(r.from[1])}`, `${n1(r.to[0])} × ${mm(r.to[1])}`]]];
}

// ---------- Copper and print ----------
const place = x => x.at.length ? x.at.slice(0, 2).map(p => `${p.ref} ${tr(`pad ${p.pin}`)}`).join(" – ") : x.layers.join(", ");
/** The new tracks of a net, or those gone, a line each: { text, tone }. None for a net with one, whose row says it. Lengths only where they are the whole difference. */
export const runsOf = r => r.k !== "copper" || !r.runs || r.pure && r.runs.length < 2 ? [] : r.runs.map(x => ({ tone: x.gone ? "del" : "add", text: `${r.pure ? "" : tr(x.gone ? "track gone" : "new track") + ", "}${place(x)}${r.pure ? ", " + n2(x.mm) + " mm" : ""}` }));
function copperLines(r) {
  const [a, b] = r.mm, [v, w] = r.vias, V = r.via || {}, off = r.how === "new" ? 1 : 0;
  if (r.how) return [`${tr(r.how === "new" ? "newly routed" : "no longer routed")}, ${r.mm[off] || !r.vias[off] ? mm(r.mm[off]) : tr(r.vias[off] === 1 ? "1 via" : `${r.vias[off]} vias`)}`];
  const runs = r.runs || [], drawn = r.pure ? [`${tr(runs[0].gone ? runs.length === 1 ? "1 track gone" : `${runs.length} tracks gone` : runs.length === 1 ? "1 new track" : `${runs.length} new tracks`)}, ${b < a ? "−" : "+"}${mm(Math.abs(b - a))}`, ...(runs.length === 1 && runs[0].at.length ? [place(runs[0])] : [])] : null;
  const out = [...((r.from || []).length ? [tr(`was on ${r.from.map(plain).join(", ")}`)] : []), ...(drawn || (mm(a) !== mm(b) ? [[tr("length"), mm(a), mm(b)]] : [])), ...(v !== w ? [[tr("vias"), String(v), String(w)]] : []),
    ...(r.width || []).map(([p, q]) => [tr("track width"), fine(p), fine(q)]), ...(r.open || []).map(([p, q]) => p != null && q != null ? [tr("mask opening past the track"), fine(p), fine(q)] : [tr("mask over the track"), tr(p == null ? "yes" : "no"), tr(q == null ? "yes" : "no")]),
    ...(V.size || []).map(([p, q]) => [tr("via size"), fine(p), fine(q)]), ...(V.hole || []).map(([p, q]) => [tr("via hole"), fine(p), fine(q)]), ...(V.layers || []).map(([p, q]) => [tr("via from and to"), p, q]), ...(V.more ? [tr("other via settings")] : [])];
  return out.length ? out : [tr("takes another path")];
}
const MADE = { Cu: ["new copper", "copper gone"], Mask: ["new opening", "opening gone"], Paste: ["new opening", "opening gone"], SilkS: ["new drawing", "drawing gone"] };
const layerName = id => id.replace(/SilkS$/, "Silkscreen");
function printLine(r) {
  const m = MADE[r.on.split(".").pop()] || MADE.SilkS; if (!r.words && !r.from) return r.how ? tr(m[r.how === "new" ? 0 : 1]) : r.far ? tr(`moved ${mm(r.far)}`) : tr("drawn differently");
  return r.how ? `${tr(r.how === "new" ? "new text" : "text gone")} ${quote(r.words)}` : r.from !== r.words ? ["", quote(r.from), quote(r.words)] : `${quote(r.words)} ${r.far >= .005 ? tr(`moved ${mm(r.far)}`) : tr("drawn differently")}`;
}

/** One change in words: { head, lines, tone }. lines: strings, or [name, before, after]; the name may be empty. */
export function tell(r) {
  const move = m => [m.far ? tr(`moved ${mm(m.far)}`) : "", m.rot ? tr(`turned ${n1(m.rot)}°`) : "", m.side ? tr(m.side === "B" ? "now on the back" : "now on the front") : ""].filter(Boolean).join(", ");
  const nets = l => (l || []).map(n => [tr(`pin ${n.pin}`), n.was ? plain(n.was) : tr("not connected"), n.is ? plain(n.is) : tr("not connected")]);
  const tone = TONE[r.how] || TONE[r.k] || (r.k === "moved" ? "mov" : "chg"), short = f => String(f || "").split(":").pop();
  if (r.k === "added" || r.k === "removed") return { head: r.ref, lines: [[r.val, short(r.fp)].filter(Boolean).join(", ")].filter(Boolean), tone };
  if (r.k === "renamed") return { head: r.ref, lines: [tr(`was ${r.from}`), ...nets(r.nets)], tone };
  if (r.k === "moved") return { head: r.ref, lines: [move(r.move) || tr("moved")], tone };
  if (r.k === "changed") return { head: r.ref, tone, lines: [...r.diffs.flatMap(partLines), ...nets(r.nets), ...(r.move ? [move(r.move)] : []), ...(r.over ? [[tr("sheet"), some(r.over[0]), some(r.over[1])]] : [])] };
  if (r.k === "net") return { head: plain(r.net), lines: [tr(`was ${plain(r.from)}`)], tone };
  if (r.k === "copper") return { head: plain(r.net), lines: copperLines(r), tone };
  if (r.k === "pour" || r.k === "keep") {
    const how = r.how ? tr(r.keep ? r.how === "new" ? "new keep-out" : "keep-out gone" : r.how === "new" ? "new area" : "area gone") : r.outline ? tr("new outline") : "", more = [...(r.from != null ? [tr(`was on ${plain(r.from)}`)] : []), ...(r.rules || []).map(rule)];
    return { head: r.keep ? r.title || tr("Keep-out") : plain(r.net), lines: how ? [how + ", " + r.on, ...more] : [...more, r.on], tone };
  }
  if (r.k === "named") { const [, a] = r.rules[0]; return { head: r.title || (r.keep ? tr("Keep-out") : plain(r.net)), lines: [a ? tr(`was ${a}`) : tr("had no name"), r.title && !r.keep ? plain(r.net) + ", " + r.on : r.on], tone }; }
  if (r.k === "print") return { head: layerName(r.on), lines: [printLine(r)], tone };
  if (r.k === "sheet") return { head: r.name, lines: [tr(r.how === "new" ? "new sheet" : "sheet gone")], tone };
  const [head, lines] = boardWords(r); return { head, lines, tone };
}

// ---------- What has no row ----------
const REST = { setup: "other board settings", plot: "plot settings", page: "the page and its title block", drawing: "notes and drawings that aren't printed", layers: "layer names", model: "3D models", footprint: "notes and outlines inside parts" };
/** What a comparison leaves out of its list, a sentence each: other things that differ, a board moved on its page, and what couldn't be compared.
 *  D: from diffBoards or diffSheets. A, B: the two versions. alone: the list is empty, so these are all there is to read. */
export function notesOf(kind, D, A, B, alone) {
  const out = [];
  if (kind === "board") {
    const far = Math.hypot(...D.shift), other = [...new Set((D.other || []).map(k => tr(REST[k] || "other data in the file")))];
    if (alone && D.exact && !other.length && !far) return [tr("The board is the same in both. The file was only saved again.")];
    if (alone) out.push(tr("No part, net, track, hole or print differs."));
    if (far) out.push(tr(`The whole board moved ${mm(far)} on its page. Here the two are lined up.`));
    if (other.length) out.push(tr("Also changed:") + " " + other.join(", ") + ".");
    if (!D.exact) out.push(tr("The two were saved by different versions of KiCad, so not all of it can be compared: notes, 3D models, plot settings, and some settings of pads, vias and areas."));
    return out;
  }
  const lost = [...new Map([...A.sheets, ...B.sheets].filter(s => !s.file).map(s => [s.path, s.name])).values()], more = Math.max(A.more || 0, B.more || 0);
  if (lost.length) out.push(tr(lost.length === 1 ? "This sheet can't be read, so it isn't compared:" : "These sheets can't be read, so they aren't compared:") + " " + lost.join(", ") + ".");
  if (more) out.push(tr(more === 1 ? "1 more sheet isn't compared." : `${more} more sheets aren't compared.`));
  return out;
}
