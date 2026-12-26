// Problems found on a CAD file, shown on the part: PART.marks.json (modules/mech/mech/marks.py says what a row holds).
// marks({ host, rows, find, place, goTo, press }) puts a numbered pin on each spot and gives back { list, n, destroy }:
// list is the same rows as text, for the panel beside the view. Press either one to go to the part.
//   find(name) -> the part's full name or null; "" is the file's only part
//   place(el, name, [x, y, z]) -> keeps el on that spot of the part, gives back a remover or null
//   goTo(name, [x, y, z]) -> picks the part and turns the camera to that spot of it
//   press(name, [x, y, z]) -> optional: what a pin does when it is pressed, in place of goTo, for a view that shows the list then
import { h, tr } from "../core/dom.js";

const num = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
// CAD: millimetres, Z up. The view: metres, Y up.
export const toView = ([x, y, z]) => [x / 1000, z / 1000, -y / 1000];
// The rows that can be shown, the ones that stop a print first. Anything else in the file is left out.
export function readMarks(json) {
  const rows = Array.isArray(json?.rows) ? json.rows : [];
  return rows.filter(r => r && num(r.at) && typeof r.what === "string" && r.what)
    .map(r => ({ part: String(r.part ?? ""), at: r.at, what: r.what, value: String(r.value ?? ""), limit: String(r.limit ?? ""), stop: r.level === "stop" }))
    .sort((a, b) => b.stop - a.stop);
}

export function marks({ host, rows, find, place, goTo, press = null }) {
  const away = [], list = h("ol", { class: "m3d-list mk-list" }); let n = 0, on = null;
  const pick = (go, pin, row) => {
    on?.forEach(e => e.classList.remove("on")); on = [pin, row].filter(Boolean); on.forEach(e => e.classList.add("on"));
    go(); row.scrollIntoView?.({ block: "nearest" });
  };
  for (const r of rows) {
    const name = find(r.part); if (name == null) continue;   // the part has gone from the file since the check ran
    const no = String(++n), kind = r.stop ? "stop" : "look", said = [tr(r.what), tr(r.value)].filter(Boolean).join(", "), at = toView(r.at), go = () => goTo(name, at), hit = press ? () => press(name, at) : go;
    const row = h("button", { type: "button", class: "mk-row " + kind },
      h("span", { class: "mk-no" }, no),
      h("span", { class: "mk-t" }, h("b", {}, r.what), r.value && h("span", {}, r.value), r.limit && h("small", {}, /\d/.test(r.limit) ? tr("Limit") + " " + tr(r.limit) : r.limit)));
    const pin = h("button", { type: "button", class: "m3d-pin mk-pin " + kind, title: said, "aria-label": `${no}. ${said}` }, no);
    host.append(pin); const off = place(pin, name, at);
    if (!off) pin.remove();
    pin.onclick = e => { e.stopPropagation(); pick(hit, pin, row); }; row.onclick = () => pick(go, off && pin, row);
    away.push(() => { off?.(); pin.remove(); }); list.append(h("li", {}, row));
  }
  return { list, n, destroy() { away.splice(0).forEach(f => f()); list.remove(); } };
}
