// Files and links: the files and links agents gave in conversations someone started or wrote in, newest first. Read from the board: no endpoint of its own.
import { h, lit, tr, join } from "../core/dom.js";
import { S, SYS, OUTSIDE } from "../core/store.js";
import { threadTitle, displayText } from "../core/model.js";
import { ago } from "../core/format.js";
import { pageHeader, empty, icon, waiting, button } from "../ui/kit.js";
import { fileUrl, pageUrl, PAGE, fsize } from "../ui/message.js";
import { openPreview, remember, kindOf, whatIs, previewKey, isDesign, maybeDesign, verKey } from "../ui/preview.js";
import { designMeta } from "../ui/designmeta.js";
import { kindIcon } from "../ui/filekind.js";
import { inChatPlace, chatEscape, chatLeave } from "./comms.js";
import { lookA } from "../ui/looka.js";

// An address inside a command or a code block is something the agent runs, not a link it gives. `https://…` alone between code marks still counts.
const CODE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))|`[^`\n]*\s[^`\n]*`/gm;
const LINK = /https:\/\/[^\s<>()\[\]"'`]+/g;
const host = u => { try { return new URL(u).host.replace(/^www\./, ""); } catch (e) { return null; } };
// Two links to one site each say their page too ("mcmaster.com/9056K75"), not the same site name twice (a11y: one name, two places). The whole address: the row cuts it in the middle when it must (nameOf)
const hostPage = u => { try { const x = new URL(u), p = (x.pathname + x.search).replace(/\/$/, ""); return host(u) + p; } catch (e) { return null; } };

/** [{key, name, url, kind, th, t, id, size, from}], newest first. A link given twice counts once, at its latest. */
// Kept until the board changes: it walks every post, and a page re-renders on each poll (about 190 ms on a big board). Callers only read the list.
let madeMemo = null;
export function madeThings() {
  let n = 0; for (const d of S.threads.values()) n += d.posts.length;
  const key = S.ver + ":" + S.threads.size + ":" + n;
  if (madeMemo && madeMemo.key === key) return madeMemo.out;
  const out = madeList();
  madeMemo = { key, out };
  return out;
}
function madeList() {
  const out = [], seen = new Set();
  for (const d of S.threads.values()) {
    if (!d.posts.some(p => p.from === "person")) continue;
    const vers = new Map();   // a file changed in a conversation is one line, its newest copy; the older ones are behind the panel's arrows
    for (let i = d.posts.length - 1; i >= 0; i--) {
      const p = d.posts[i];
      if (OUTSIDE.has(p.from) || SYS.has(p.from)) continue;
      for (const f of p.files || []) {
        const vk = verKey({ id: p.id, name: f.name, from: p.from }), had = vk && vers.get(vk); if (had) { had.vers++; continue; }
        out.push({ key: p.id + "/" + f.name, name: f.name, url: PAGE.test(f.name) ? pageUrl(p, f) : fileUrl(p, f), kind: PAGE.test(f.name) ? "page" : "file", th: d.name, t: p.t, id: p.id, size: f.size, from: p.from, vers: 1 });
        if (vk) vers.set(vk, out[out.length - 1]);
      }
      for (const m of displayText(p).replace(CODE, " ").match(LINK) || []) {
        const url = m.replace(/[.,;:!?*_]+$/, ""), at = host(url);
        if (!at || seen.has(url)) continue;
        seen.add(url);
        out.push({ key: url, name: at, url, kind: "link", th: d.name, t: p.t });
      }
    }
  }
  const n = {};
  for (const t of out) if (t.kind === "link") n[t.name] = (n[t.name] || 0) + 1;
  for (const t of out) if (t.kind === "link" && n[t.name] > 1) t.name = hostPage(t.url) || t.name;
  out.sort((a, b) => b.t - a.t);
  // one picture or file posted in two conversations at the same minute is one row: same name and size, given within ten minutes
  const at = new Map();
  return out.filter(t => { if (t.kind === "link" || !t.size) return true; const k = t.name + "/" + t.size, was = at.get(k); if (was && was - t.t < 6e5) return false; at.set(k, t.t); return true; });
}

// A long address keeps its end, the part that tells two links to one site apart: the start gives way to it when the row is narrow.
const TAIL = 14;
const nameOf = s => (s.length > 2 * TAIL ? h("span", { class: "mf-u" }, h("span", null, lit(s.slice(0, -TAIL))), h("span", null, lit(s.slice(-TAIL)))) : h("span", null, lit(s)));
const PICTURE = /\.(png|jpe?g|webp|gif)$/i, PIC_MAX = 3e6;   // a picture is its own small picture; a very big one keeps the drawing, so a list isn't a long download
const noPic = new Set();   // pictures that didn't load: they keep the drawing
if (typeof document !== "undefined") document.addEventListener("error", e => { const i = e.target; if (i && i.matches && i.matches(".mf-i img")) { noPic.add(i.getAttribute("src")); i.hidden = true; } }, true);   // an error doesn't bubble, so it is caught on the way down

// A row as in the design (HANDOFF "Inbox/Files"): the drawing of its kind or a picture of it, the name, when, and "What it is · size · from the conversation". A file opens in the preview pane, as a
// file in a conversation does (review M2: it used to open in a raw new tab); a link opens its page in a new tab.
function row(t, files) {
  const sub = (...xs) => h("span", { class: "lr-s" }, join(xs.filter(Boolean), " \u00b7 "));
  if (t.kind === "link") return h("a", { class: "lr mf-row", "data-key": t.key, "data-kind": "link", href: t.url, target: "_blank", rel: "noopener noreferrer", title: t.url },
    h("span", { class: "mf-i", "aria-hidden": "true" }, icon("link")), h("span", { class: "lr-t" }, nameOf(t.name)), h("span", { class: "lr-x" }, ago(t.t)),
    sub("Link", "from " + threadTitle(t.th)));
  const i = files.indexOf(t), dsg = maybeDesign(t), k = kindOf(t.name) === "other" && dsg && isDesign(t) ? "gerbers" : kindOf(t.name), m = dsg ? designMeta(t.key, t.th) : null, what = whatIs(t);   // a board, a part, a chip or a trace: a picture of it, and which revision it is
  return h("button", { type: "button", class: "lr mf-row", "data-key": t.key, "data-kind": k, "data-pv-key": t.key, "data-pv-on": previewKey() === t.key ? "" : null, "data-dsg": dsg ? "" : null, title: "Open " + t.name + " beside the list",
    onclick: () => openPreview(files.map(f => remember({ id: f.id, name: f.name, size: f.size, from: f.from, t: f.t })), i) },
    h("span", { class: "mf-i", "aria-hidden": "true" }, m && m.pic ? h("img", { src: m.pic, alt: "", draggable: "false" })
      : t.kind === "file" && PICTURE.test(t.name) && t.size < PIC_MAX ? noPic.has(t.url) ? kindIcon(what) : h("img", { src: t.url, alt: "", loading: "lazy", decoding: "async", draggable: "false" }) : kindIcon(what)), h("span", { class: "lr-t" }, h("span", null, lit(t.name))), h("span", { class: "lr-x" }, ago(t.t)),
    sub(what.word, m && m.rev, fsize(t.size), t.vers > 1 && tr(`${t.vers} versions`), "from " + threadTitle(t.th)));
}

// The list shows the newest rows and "Show more" adds STEP. A phone starts with fewer, so the page stays under 5,000 px at 390 (R88).
const STEP = 100, FIRST = matchMedia("(max-width: 640px)").matches ? 50 : STEP;
let added = 0;   // rows "Show more" has added, until the page is left

export default {
  id: "made", label: () => lookA() ? "Outputs" : "Files and links", about: "files and links from your conversations",
  tab: () => !!S.app.app,
  leave() { added = 0; chatLeave(); }, escape: chatEscape,
  render(ctx) {
    if (!S.live) return h("div", { class: "page" }, waiting(S.failed, "Reading…", "your files and links"));
    const things = madeThings(), files = things.filter(t => t.kind !== "link"), shown = things.slice(0, FIRST + added);   // files: all of them, for the preview's previous and next
    // In Chat's own layout (comms.js inChatPlace), the way the design shows it: the rail beside it with Files lit in its foot.
    return inChatPlace(ctx, "made", h("div", { class: "page", "data-key": "made" },
      // Look A calls it Made (the person, k3401: "understandable… without outright calling it artifacts"); the classic look keeps its name.
      lookA() ? pageHeader({ title: "Outputs", lead: "Files agents made and links they gave you, newest first. To change one, say so in its conversation." })
        : pageHeader({ title: "Files and links", lead: "Files and links from your conversations, newest first. To change one, say so in its conversation." }),
      things.length ? h("div", { class: "list mf-list" }, shown.map(t => row(t, files)))
        : empty("When your Hive gives you a file or a link, you'll find it here too.", { title: "No files or links yet" }),
      things.length > shown.length ? h("div", { class: "lr-more", "data-key": "more" }, button("Show more", () => { added += STEP; ctx.update(); }, { kind: "quiet", size: "s" })) : null));
  },
};
