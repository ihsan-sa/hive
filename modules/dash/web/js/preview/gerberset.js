// A set of Gerbers by itself in the side panel: a zip sent in a post or kept in a project, or one Gerber file with the ones beside it. The frame is
// every design's (design.js) and the drawing the board's Gerbers tab (gerbers.js). A zip with several sets in it, a folder each, has a tab for each
// one. gerber.py alone() reads them. A comment is kept with the file; its sheet is the folder of the set it is on.
import { designView } from "./design.js";
import { gerberPane, keptOf } from "./gerbers.js";

export const gerberSetView = (it, opts = {}) => designView(it, { ...opts, domain: gerberSet });

const tab = i => "set" + i, WAIT = "Reading the Gerbers…";
function gerberSet(F) {
  const { it, st } = F, kept = new Map(); let sets = [];   // sets: [{ in: a folder in the zip, name }], none for one file
  const D = { first: tab(0), tabs: () => sets.length > 1 ? sets.map((s, i) => [tab(i), s.name]) : [[tab(0), "Gerbers"]], panes: {}, wait: {}, every: {}, doc: () => "path:" + F.place.path };
  const room = i => { const k = tab(i); D.panes[k] ||= was => pane(i, was); D.wait[k] = WAIT; D.every[k] = 10000; };
  /** The folder of the set a comment is on, null when the zip hasn't got it any more. */
  const on = n => n.sheet && !sets.some(s => s.in === n.sheet) ? null : n.sheet || (sets.some(s => s.in === "") || !sets.length ? "" : sets[0].in);
  /** Where a file of the set is to be had: one beside this one, never one inside a zip, and only as it is now. */
  const href = name => sets.length || st.rev || F.place.ref ? "" : it.kb ? "/api/kb/download?path=" + encodeURIComponent(F.place.path.replace(/[^/]*$/, "") + name) : `/files/${String(it.id).split("/").map(encodeURIComponent).join("/")}/${encodeURIComponent(name)}`;
  function pane(i, was) {
    const ger = kept.get(i) || keptOf(); kept.set(i, ger);
    return gerberPane(F, was, { tab: tab(i), ger, args: i && sets[i] ? { in: sets[i].in } : {}, on, href, part: n => sets.length > 1 ? (sets.find(s => s.in === on(n)) || {}).name || "" : "", got: d => { sets = d.from.sets || []; sets.forEach((s, i) => room(i)); },
      turn: async n => { const j = sets.findIndex(s => s.in === on(n)); if (j < 0) return; await F.go(tab(j)); return st.panes[tab(j)].notes?.open(n.id); } });
  }
  room(0); return D;
}
