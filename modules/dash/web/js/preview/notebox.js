// The comment box of the design viewers: a KiCad board or schematic (cad.js) and a 3D model (model3d.js). The keys are those of every
// other file's comment box (markup.js): Enter adds, Ctrl+Enter (⌘Enter) adds and sends, Shift+Enter starts a new line, Esc cancels.
import { h, tr } from "../core/dom.js";

/** A finger, not a mouse: the hints then name what to tap, since a phone has no Esc, Ctrl or C. */
export const touch = () => matchMedia("(pointer:coarse)").matches;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const button = (label, fn, extra = {}) => { const b = h("button", { type: "button", class: "m3d-b", title: label, ...extra }, label); if (fn) b.addEventListener("click", fn); return b; };

// Words not added yet outlive the panel, in this browser tab: its X in the middle of a comment used to lose them (review 1223, fault 10).
const KEPT = "h2-note-draft:";
/** What was being written under this key when its box went away without Add or Cancel: { words, …what the view kept with them }, or null. */
export const draftOf = key => { try { return JSON.parse(sessionStorage.getItem(KEPT + key)); } catch { return null; } };
const keepDraft = (key, d) => { try { d ? sessionStorage.setItem(KEPT + key, JSON.stringify(d)) : sessionStorage.removeItem(KEPT + key); } catch {} };

/** A comment box → the form, for the caller to place and then focus(). save(text) keeps the comment and takes the box away; when it
 *  rejects, the reason shows in the box and the words stay for another try. send() sends what is kept: after save on Ctrl+Enter, or alone
 *  on an empty box. cancel() takes the box away. yes: the button's word; edit: the small box inside the list, "new" for a reply.
 *  kept: { key, at } holds the words while they are written, with what the view needs to open the box there again (draftOf). */
export function noteBox({ title = "", place = "Comment", text = "", yes = "Add", edit = false, save, send = null, cancel: gone, kept = null }) {
  const hold = words => kept && keepDraft(kept.key, words.trim() ? { ...kept.at, words } : null), cancel = () => { hold(""); gone(); };
  const ta = h("textarea", { class: "m3d-ta", rows: "3", placeholder: place }); ta.value = text; if (text) hold(text);
  ta.addEventListener("input", () => hold(ta.value));
  const go = h("button", { type: "submit", class: "m3d-b m3d-go" }, yes);
  const line = h("p", { class: "meta m3d-keys" }, tr(`Enter ${edit === true ? "saves" : "adds"}, ${isMac ? "⌘Enter" : "Ctrl+Enter"} sends, Esc cancels`));
  line.hidden = touch();   // Add and Cancel below say it all there; the line still shows a save that failed
  const f = h("form", { class: edit ? "m3d-edit" : "m3d-ask" }, title ? h("b", {}, title) : null, ta, line, h("span", { class: "m3d-card-b" }, go, button("Cancel", () => cancel())));
  let busy = false;
  async function done(andSend) {
    const t = ta.value.trim(); if (busy) return;
    if (!t) { if (andSend && send && !edit) { cancel(); send(); } return; }
    busy = true; go.disabled = true; ta.readOnly = true;   // a second Enter while it saves must not add it twice
    try { await save(t); }
    catch (e) {
      busy = false; go.disabled = false; ta.readOnly = false;
      line.hidden = false; line.className = "meta m3d-sent bad"; line.setAttribute("role", "alert"); line.textContent = tr("That didn't save:") + " " + tr(e.message || String(e)); ta.focus(); return;
    }
    hold(""); if (andSend && send) send();
  }
  f.addEventListener("submit", e => { e.preventDefault(); done(false); });
  f.addEventListener("keydown", e => {
    e.stopPropagation();   // the viewers' own keys (F fits, H hides) stay out of the box
    if (e.key === "Escape") { e.preventDefault(); cancel(); return; }
    if (e.target !== ta || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault(); done(e.ctrlKey || e.metaKey);
  });
  f.focus = () => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); };
  f.words = () => ta.value;
  f._shut = () => cancel();   // the panel's Escape (ui/preview.js) takes the box away, not the panel
  return f;
}

/** Puts an open comment box beside what it is about, on the side nearer the edge (it covers less of the drawing there), else on the other
 *  side. With no room beside it (a phone, a large part): at its usual place, else above it, else below it. f: the box, in stage; mark: what it
 *  is about, [left, top, right, bottom] in the stage's px (a pin's own height counted in). With room for none of these the box goes to the top → [from, to], the strip below it that the drawing can be brought into; null when nothing has to move. */
export function placeBox(f, stage, mark) {
  const gap = 10, DOCK = 64, W = stage.clientWidth, H = stage.clientHeight, fw = f.offsetWidth, fh = f.offsetHeight; f.style.top = f.style.left = "";
  const x0 = f.offsetLeft - fw / 2, usual = f.offsetTop, lid = usual > 40 ? usual : gap, [l, t, r, b] = mark;   // the revision bar, when up, keeps the top (lid)
  const left = l - gap - fw >= gap, right = r + gap + fw <= W - gap, low = H - DOCK - fh;   // the buttons along the bottom keep their row (DOCK)
  if ((left || right) && low >= lid && b > 0 && t < H) {
    f.style.left = (left && (!right || l + r < W) ? l - gap - fw / 2 : r + gap + fw / 2) + "px"; f.style.top = Math.max(lid, Math.min(low, (t + b - fh) / 2)) + "px"; return null;
  }
  if (r < x0 || l > x0 + f.offsetWidth || t >= usual + fh + gap || b <= usual - gap) return null;
  if (t - gap - fh >= lid) { f.style.top = t - gap - fh + "px"; return null; }
  if (b + gap + fh <= H - gap) { f.style.top = b + gap + "px"; return null; }
  const from = lid + fh + gap; if (H - gap - from < 40) return null;   // no strip worth looking at
  f.style.top = lid + "px"; return [from, H - gap];
}

/** Delete, in two presses on the button itself: the first asks, the second within 4 s deletes. Not confirm(): a page that frames this
 *  app without allow-modals blocks it without a word, and Delete then does nothing. */
export function deleteButton(id, fn) {
  let t = 0; const b = button("Delete", null, { title: "Delete comment " + id });
  const off = () => { clearTimeout(t); t = 0; b.textContent = tr("Delete"); };
  b.addEventListener("click", () => { if (t) { off(); fn(); return; } b.textContent = tr("Delete?"); t = setTimeout(off, 4000); });
  b.addEventListener("blur", off);
  return b;
}
