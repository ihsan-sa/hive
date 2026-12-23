// "Ask about this": quote a piece of the post above the composer of its thread (a chip with ×, composer.js quoteRef).
// The box stays the person's own; the quote goes in front of their words when they press Send.
import { h } from "../core/dom.js";
import { S, can } from "../core/store.js";
import { clock } from "../core/format.js";
import { btwParent } from "../core/model.js";
import { quoteRef } from "../ui/composer.js";
import { icon } from "../ui/kit.js";

const postOf = el => { const m = el.closest("article.msg"); return m ? S.byId[m.dataset.key] : null; };

/** Quote `text` from the post holding el. `where` is a short label, such as "line 12". */
export function askQuote(el, text, where, prose = false) {
  const p = postOf(el);
  if (!p || !can("post")) return false;
  quoteRef(p.th, { post: p.id, who: p.from === "person" ? "you" : p.from, where, text, code: !prose && !text.startsWith("$$") });
  return true;
}

/** A small Ask button; hidden by CSS outside a chat message, where there is no thread to ask in. */
export const askButton = (getText, label, where) => h("button", {
  type: "button", class: "rc-t rc-ask", "aria-label": label, onclick: (e, b) => askQuote(b, getText(b), where),
}, "Ask");

// ---- Ask on selected text: a small button beside a selection inside one chat message ----
const BLOCK = /^(P|LI|PRE|TR|DIV|H[1-6]|BLOCKQUOTE|TABLE|UL|OL)$/;
/** What a selection says: maths as its LaTeX, and without the tool rows the selection ran across. */
export function textOf(n) {
  let out = "";
  for (const c of n.childNodes) {
    if (c.nodeType === 3) { out += c.nodeValue; continue; }
    if (c.nodeType !== 1 || c.matches("button,input,.rc-bar,.rc-tools,.rc-fig-note,svg")) continue;
    if (c.matches(".katex")) {
      const tex = c.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      out += tex ? (c.closest(".katex-display") ? `$$${tex}$$` : `$${tex}$`) : c.textContent;
      continue;
    }
    out += textOf(c);
    if (BLOCK.test(c.tagName) && !out.endsWith("\n")) out += "\n";
  }
  return out;
}

let pop = null, pointerDown = false, timer = 0;
const selEl = n => (n?.nodeType === 1 ? n : n?.parentElement);
/** The selection as words of one message's body: {r, m, text}, or null. A drag that overshoots into the space, name or time
 *  around the body is cut back to the body (the person, 11301438e229: nothing came up). Words from two bodies: null. */
export function selected() {
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const all = s.getRangeAt(0), near = selEl(all.commonAncestorContainer);
  if (!near) return null;
  const inside = near.closest(".md");
  const bodies = inside ? [inside] : [...near.querySelectorAll("article.msg .md")].filter(b => !b.parentElement.closest(".md"));
  const hits = [];
  for (const b of bodies) {
    if (!all.intersectsNode(b)) continue;
    const r = all.cloneRange(), whole = document.createRange();
    whole.selectNodeContents(b);
    if (r.compareBoundaryPoints(Range.START_TO_START, whole) < 0) r.setStart(whole.startContainer, whole.startOffset);
    if (r.compareBoundaryPoints(Range.END_TO_END, whole) > 0) r.setEnd(whole.endContainer, whole.endOffset);
    const text = textOf(r.cloneContents()).replace(/\n{3,}/g, "\n\n").trim();
    if (text) hits.push({ r, m: b.closest("article.msg"), text });
  }
  return hits.length === 1 && hits[0].m ? hits[0] : null;
}
function place() {
  const sel = pop && selected();
  if (!sel) return hide();
  const rs = sel.r.getClientRects(), first = rs[0], last = rs[rs.length - 1];
  if (!first) return hide();
  // Above the start of the selection; below its end on touch, where the phone's own menu sits above.
  const below = matchMedia("(pointer:coarse)").matches || first.top < 60;
  const y = below ? last.bottom + 6 : first.top - pop.offsetHeight - 6;
  if (y < 0 || y > innerHeight) { pop.style.visibility = "hidden"; return; }
  pop.style.visibility = "";
  pop.style.top = y + "px";
  pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, below ? last.right : first.left)) + "px";
}
function hide() {
  if (!pop) return;
  pop.remove(); pop = null;
  removeEventListener("scroll", place, true); removeEventListener("resize", place); removeEventListener("keydown", onKey);
}
const onKey = e => { if (e.key === "Escape") hide(); };
function show() {
  const sel = selected(), p = sel && S.byId[sel.m.dataset.key];
  if (!p || !can("post")) return hide();
  if (!pop) {
    // The same items, icons and words as the right-click menu (ui/sidechat.js openMenu; the person, 11291600cf57: one style, not two)
    const b = h("button", { type: "button", class: "menu-i" }, icon("reply"), h("span", null, "Ask about this"));
    // A press here must not clear the selection it is about.
    b.addEventListener("pointerdown", e => e.preventDefault());
    b.addEventListener("mousedown", e => e.preventDefault());
    b.addEventListener("click", () => {
      const now = selected(); if (!now) return hide();
      const post = S.byId[now.m.dataset.key];
      askQuote(now.m, now.text, post?.at ? clock(post.at) : "", true);
      getSelection().removeAllRanges(); hide();
    });
    // Side chat: ask about the words in the side panel, with them kept highlighted (ui/sidechat.js). Not inside a side chat itself.
    const th = p.th, side = S.app && S.app.app && !btwParent(th) ? h("button", { type: "button", class: "menu-i rc-side" }, icon("chat"), h("span", null, "Side chat")) : null;
    if (side) {
      side.addEventListener("pointerdown", e => e.preventDefault());
      side.addEventListener("mousedown", e => e.preventDefault());
      side.addEventListener("click", () => {
        const now = selected(); if (!now) return hide();
        const thr = S.byId[now.m.dataset.key]?.th || th;
        if (btwParent(thr)) return hide();
        import("../ui/sidechat.js").then(m => { m.newSideChat(thr, m.anchorFromRange(now.r, now.m, "text")); getSelection().removeAllRanges(); hide(); });
      });
    }
    pop = h("div", { class: "rc-sel" }, b, side);
    document.body.append(pop);
    addEventListener("scroll", place, { capture: true, passive: true }); addEventListener("resize", place); addEventListener("keydown", onKey);
  }
  place();
}
const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!pointerDown) show(); }, 260); };
document.addEventListener("pointerdown", e => { if (!e.target.closest?.(".rc-sel,dialog.fb")) pointerDown = true; });
document.addEventListener("pointerup", e => { pointerDown = false; if (!e.target.closest?.("dialog.fb")) later(); });   // a press on the feedback card leaves the marked words, and this, as they were (ui/held.js)
document.addEventListener("pointercancel", () => { pointerDown = false; });
document.addEventListener("selectionchange", later);
