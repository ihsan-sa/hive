// The Download drawer of a board's Gerbers tab: everything the board is ordered with, in one zip. For the version that is open and for the
// newest, two of them: the files kept with the board, and the same made from the board by KiCad. What there is comes from gerber.py's order().
import { h, tr } from "../core/dom.js";
import { ago } from "../core/format.js";
import { answered200 } from "../core/store.js";
import { icon } from "../ui/icons.js";
import { roomsOn } from "./placed.js";

const API = "/api/cad/order?";

/** F: the frame (design.js). stage: the element the tab is in. path: the board. stands(): how the newest kept Gerbers and the board compare, [few words, a sentence], or null when that isn't known here. */
export function fabOn(F, stage, path, stands) {
  const { st } = F, body = h("div", { class: "ger-files fab-get dgn-scr" }), room = roomsOn(F, stage)("download", "Download", body), match = h("p", { class: "meta fab-match" });
  const url = (rev, more = {}) => { const p = new URLSearchParams({ path, ...more }); if (F.place.ref) p.set("ref", F.place.ref); if (rev) p.set("rev", rev); return API + p; };
  const ask = async u => { const r = await fetch(u, { cache: "no-store", signal: F.signal }), d = r.ok ? await answered200(r) : await r.json().catch(() => ({})); if (!r.ok) throw Error(d.error || String(r.status)); return d; };
  const save = u => { const a = h("a", { href: u, download: "" }); document.body.append(a); a.click(); a.remove(); };

  /** One of the zips: pressed, it is got ready first, so what is in the way is said here. */
  function row(rev, words, when, args) {
    const said = h("span", { class: "meta" }, when), b = h("button", { type: "button", class: "ger-name" }, h("span", null, words), said, icon("download"));
    b.addEventListener("click", async () => {
      if (b.disabled) return; b.disabled = true; said.textContent = args.now ? tr("Making the files…") : tr("Packing…");
      try { await ask(url(rev, { ...args, ready: "1" })); save(url(rev, { ...args, save: "1" })); } catch (e) { if (e.name !== "AbortError") F.toast(tr("Couldn't make the download"), tr(String(e.message || e))); }
      b.disabled = false; said.textContent = when;
    });
    return b;
  }
  const full = h("p", { class: "meta fab-turn" }, tr("The files made from the board have every part the board file says to fit. The saved ones may leave some out."));   // said once, below both versions, when something saved lists parts
  /** The two for one version. */
  function version(rev, title) {
    const kept = h("div", null, h("p", { class: "meta" }, tr("Looking for saved files…"))), line = t => h("p", { class: "meta" }, t), newest = !rev;
    ask(url(rev)).then(({ saved: s }) => {
      if (!s) return kept.replaceChildren(line(tr("No fab files are saved with this version.")));
      if (s.bad) return kept.replaceChildren(line(tr("The saved files can't be read:") + " " + tr(s.bad)));
      const has = [...s.placing, ...s.parts], no = [s.placing.length ? "" : tr("No placement file is saved with them."), s.parts.length ? "" : tr("No parts list is saved with them.")], left = s.left.length ? tr("Left out, as they may be another board's or another version's:") + " " + s.left.join(", ") : "";
      kept.replaceChildren(...[row(rev, tr("Saved files"), s.t ? ago(s.t * 1000) : "", {}), line([tr("Gerbers and drill files"), ...has].join(", ")), ...no.map(t => t && line(t)), newest && match, s.apart.length && line(tr("Saved at another time than the Gerbers:") + " " + s.apart.map(([n, t]) => `${n} (${ago(t * 1000)})`).join(", ")), left && line(left), !!has.length && (full.hidden = false), s.notes.length ? h("p", { class: "fab-note" }, tr("Read before you order:") + " " + s.notes.join(", ")) : null].filter(x => x && x !== true));
    }).catch(e => { if (e.name !== "AbortError") kept.replaceChildren(line(tr("Couldn't look for saved files:") + " " + tr(String(e.message || e)))); });
    return [h("h3", null, title), kept, row(rev, tr(newest ? "Made from the board now" : "Made from this version"), "", { now: "1" }), line(tr("Gerbers, drill file, placement file and parts list"))];
  }
  function again() { const s = stands(); match.textContent = s ? s[1] : tr("Whether they still match the board isn't checked while an older version is open."); }
  function paint() {
    again(); full.hidden = true;
    const rev = st.rev;
    body.replaceChildren(...(rev ? version(rev, tr("The version you have open") + ": " + st.revName()) : []), ...version("", tr("Newest version")), full,
      h("p", { class: "meta fab-turn" }, tr("KiCad's placement file can count turns another way than the factory. Check how the parts sit in the factory's preview before you order.")));
  }
  room.node.classList.add("ger-room"); room.node._open = paint;
  return Object.assign(room, { again });
}
