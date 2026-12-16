// Confirm dialog: the one window for every action that changes something. Built once per open, never morphed.
import { h, tr } from "../core/dom.js";
import { button } from "./kit.js";

/**
 * confirm({title, body:[nodes|strings], ok, kind:"primary"|"danger", typed, onOk})
 * typed: a code that must be typed exactly before OK enables (Kill). Tab completes it from its first letters.
 * busyText: shown under the text, with a spinner on OK, while onOk runs (for jobs that take a while).
 * notice: a window that only tells (Share with nothing to share): its one button is OK, with no Cancel that does the same thing (design pass 12-13 #17).
 * onOk: async; throw to show "Nothing changed: <reason>." and keep the window open. Return a string to show it and keep open.
 *   Throw an Error with .whole set to show its message as it is, in the error colour, with only Close left.
 */
export function confirm({ title, body = [], ok = "OK", kind = "primary", typed, failText = "Nothing changed", busyText, notice, onOk }) {
  const err = h("div", { class: "dlg-err", role: "status" });
  const code = typed ? h("input", { class: "input", autocomplete: "off", spellcheck: "false", placeholder: typed, "aria-label": `Type ${typed} to confirm` }) : null;
  const yes = button(ok, null, { kind, type: "submit" });
  const no = button("Cancel", () => dlg.close(), {});
  // novalidate: the browser's own bubble fades and marks nothing; onOk says what is wrong beside the box and in the line above the buttons (WCAG 3.3.1).
  const form = h("form", { method: "dialog", novalidate: "" },
    h("h2", null, title),
    body.filter(Boolean).map(b => (typeof b === "string" ? h("p", null, b) : b)),
    code ? h("label", { class: "field" }, h("span", { class: "field-l" }, "Type ", h("b", null, typed), " to confirm, or its first letters and Tab"), code) : null,
    err, h("div", { class: "dlg-a" }, notice ? null : no, yes));
  const dlg = h("dialog", { class: "dlg", "aria-label": title }, form);
  const ready = () => { yes.disabled = !!code && code.value !== typed; };
  if (code) code.addEventListener("input", ready);
  // Tab finishes a code once it's been started. Empty, it moves on as usual, so one key alone can't arm a kill.
  if (code) code.addEventListener("keydown", e => {
    const v = code.value.toLowerCase();
    if (e.key !== "Tab" || e.shiftKey || !v || code.value === typed || !typed.toLowerCase().startsWith(v)) return;
    e.preventDefault(); code.value = typed; ready();
  });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (yes.disabled || yes.dataset.busy) return;
    // Spinner on the button, and busyText (when given) under the text, so a slow job doesn't look like a dead click.
    yes.dataset.busy = "1"; yes.setAttribute("aria-busy", "true"); yes.disabled = true; err.removeAttribute("data-ok");
    if (busyText) { err.textContent = tr(busyText); err.setAttribute("data-ok", ""); } else err.textContent = "";
    try {
      const msg = await onOk(code ? code.value : undefined);
      if (typeof msg === "string" && msg) { err.textContent = tr(msg); err.setAttribute("data-ok", ""); yes.remove(); no.textContent = tr("Close"); if (code) code.disabled = true; }
      else dlg.close();
    } catch (x) {
      err.removeAttribute("data-ok");   // the waiting line's plain colour (busyText) must not stay on a failure
      // x.whole: the caller's own whole sentence, already in the chosen language, and the end of this window (kbwipe.js: a put back that couldn't move everything, or whose answer didn't arrive)
      if (x.whole) { err.textContent = x.message; yes.remove(); no.textContent = tr("Close"); if (code) code.disabled = true; }
      else err.textContent = `${tr(failText)}: ${tr(x.message)}.`;   // each piece in the chosen language (tr)
    }
    finally { delete yes.dataset.busy; yes.removeAttribute("aria-busy"); ready(); }
  });
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg); ready(); dlg.showModal(); (code || (kind === "danger" && !notice ? no : yes)).focus({ preventScroll: true });   // opens at its top: focusing OK scrolled a tall dialog (Share at 390) 141 px down past its title (design pass 12-13 #2)
  // A red (danger) window opens on Cancel, so a stray Enter can't delete (design pass 12-15 #16); a typed code still takes the focus first.
  return dlg;
}
