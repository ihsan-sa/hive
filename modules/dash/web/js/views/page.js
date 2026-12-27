// A page (an html file) open full screen inside the app: #page/<its view address>. On a phone the file panel's Open lands here
// instead of a new tab, which a phone or an installed app shows with no way back (E56a). A slim bar on top has Back, the file's
// name and "New tab"; the page runs below it in the same sandbox as the panel's frame (preview/render.js), so it can't reach
// the dashboard. Only the dashboard's own page addresses are framed: anything else shows a note and Back.
// The panel's "Open in new tab" lands here too, with the conversation after the address (#page/<address>#thread=<id>): the page
// gets the panel's comment mode and notes bar (preview/markup.js), the notes kept and sent to that conversation as from the panel
// (the person, 112514142c42: "make comments, boxes, etc work also when the html page side panel is opened in other tab").
import { h, tr } from "../core/dom.js";
import { button } from "../ui/kit.js";
import { closePreview, keyOf } from "../ui/preview.js";

// A page in a message opens here too when it saves what a person puts in (post/<post>/<number>, rich/artifact.js openTab): it finds its entries.
const OK = /^\/(api\/kb\/raw\?|files\/)/, POST = /^post\/([0-9a-f]{12,13})\/(\d{1,3})$/;
let fresh = true; setTimeout(() => { fresh = false; });   // the first route() runs as the app loads: a page opened from a link outside the app has nothing behind it to go back to
let fromApp = false;
const TITLES = new Map();   // a message's page: its title, once read
const KEPT = new Set();     // files that got their entries here
const LOST = new Set();     // files that save entries but can't keep them here (rich/keepfile.js): the page says so, as the file panel does
const lost = () => h("p", { class: "pgv-lost meta", "data-key": "lost" }, tr("What you tick and type is gone when you close it."));
const nameOf = src => {
  if (POST.test(src)) return TITLES.get(src) || "Page";
  try {
    const u = new URL(src, location.origin), p = u.pathname.startsWith("/api/kb/raw") ? u.searchParams.get("path") || "" : decodeURIComponent(u.pathname);
    return p.split("/").filter(Boolean).pop() || "Page";
  } catch (e) { return "Page"; }
};
const back = () => { if (fromApp) history.back(); else location.hash = ""; };   // nothing behind it: the app's first page
// The address and the conversation: "/files/x/a.html#thread=1124..." → { src, thread }. A file's own # is %23 in its address.
const split = arg => { const i = arg.indexOf("#"); return i < 0 ? { src: arg, thread: null } : { src: arg.slice(0, i), thread: new URLSearchParams(arg.slice(i + 1)).get("thread") }; };
// The file as the panel names it, so the notes are the same ones (keyOf): a library file by its path, a post's file by id and name.
const itemOf = src => {
  const u = new URL(src, location.origin);
  if (u.pathname.startsWith("/api/kb/raw")) { const kb = u.searchParams.get("path") || ""; return { kb, name: kb.split("/").pop() || "Page" }; }
  const ps = u.pathname.split("/").slice(2).map(decodeURIComponent);
  return { id: ps.slice(0, -1).join("/"), name: ps[ps.length - 1] || "Page" };
};
let mk = null;   // the markup on the page shown, with the holder it is in
const unmark = () => { if (mk) { mk.stop(); mk = null; } };
function marks(src, thread) {
  const host = document.querySelector(".pgv-b");
  if (mk && mk.host === host) { if (mk.refresh) mk.refresh(); return; }   // the board came in: "Send to" names the conversation's agent
  if (!host || !thread || POST.test(src)) return;
  unmark();
  const it = itemOf(src), mine = mk = { host, stop() {} };
  import("../preview/markup.js").then(m => {
    if (mk !== mine || !host.isConnected) return;
    const where = it.kb ? it.kb : it.id ? "attached to post " + it.id : it.name;
    mk = Object.assign(m.markup(it, thread, { root: host, body: host, key: keyOf(it), where }), { host });
    host.append(mk.bar);
  });
}

// The page goes in once its frame is on the screen; a later draw of this view leaves the frame alone.
async function fill(src) {
  const fr = document.querySelector(".pgv-b>.pgv-frame"); if (!fr || fr._for === src) return;
  fr._for = src;
  const m = await import("../rich/keepfile.js"), at = POST.exec(src);
  if (!at) {
    const how = await m.fillFile(fr, itemOf(src), src); if (!fr.isConnected) return;
    if (how === "lost") { LOST.add(src); if (!document.querySelector(".pgv-lost")) document.querySelector(".pgv-bar")?.after(lost()); }
    if (how !== "kept") return;
    KEPT.add(src); document.querySelector(".pgv-bar a.btn")?.remove(); return;   // the bare address behind "New tab" has nowhere to keep entries
  }
  const t = await m.fillPost(fr, at[1], +at[2]); if (!fr.isConnected) return;
  if (t == null) return fr.replaceWith(h("p", { class: "pgv-none meta" }, "This page can't be opened here."));
  if (!t) return;
  TITLES.set(src, t); const n = document.querySelector(".pgv-n"); if (n) n.textContent = n.title = t; fr.title = document.title = t;
}

export default {
  id: "page",
  label: "Page",
  tab: false,
  title: arg => (arg ? nameOf(arg) : "Page"),
  enter() { fromApp = !fresh; closePreview(); },   // the file panel it was opened from would sit over it; Back shows the conversation
  leave() { unmark(); },
  render(ctx) {
    const { src, thread } = split(ctx.arg || ""), post = POST.test(src), ok = post || OK.test(src), name = ok ? nameOf(src) : "Page", sig = src + "#" + (thread || "");
    if (ok) setTimeout(() => { fill(src); marks(src, thread); });
    return h("div", { class: "pgv", "data-key": "pgv" },
      h("div", { class: "pgv-bar", "data-key": "bar" },
        button("Back", back, { kind: "quiet", size: "s", icon: "chevron-left", cls: "pgv-back" }),
        h("h1", { class: "pgv-n", title: name }, name),
        ok ? button("Print", async e => { const b = e.currentTarget, fr = document.querySelector(".pgv-b>.pgv-frame"); if (fr) (await import("../rich/keepfile.js")).printFrame(b, fr); }, { size: "s", kind: "quiet", cls: "pgv-print", title: "Print this page" }) : null,
        ok && !post && !KEPT.has(src) ? h("a", { class: "btn", "data-size": "s", "data-kind": "quiet", href: src, target: "_blank", rel: "noopener noreferrer", title: "Open in a new tab" }, "New tab") : null),
      LOST.has(src) ? lost() : null,
      ok ? h("div", { class: "pgv-b", "data-key": "b:" + sig, "data-own": "", "data-sig": sig },   // its own children: the notes bar and card markup.js adds stay
        h("iframe", { class: "pgv-frame", title: name, sandbox: "allow-scripts allow-forms allow-modals allow-pointer-lock", referrerpolicy: "no-referrer" }))
        : h("p", { class: "pgv-none meta", "data-key": "none" }, "This page can't be opened here."));
  },
};
