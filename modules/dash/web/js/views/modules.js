// Modules (#modules, look A): one page for everything a module adds, so the menu and the sidebar stay short (the person, 11281437aa45:
// "modules could have their own page and then you can go into individual module or connector pages"). Three plain lists, each row a door:
// the pages modules bring (Mail, Phone, Orders…), the connectors that are set up, and the installed modules. Adding and removing stay in
// Settings › Modules and Connectors, which this page links to; it changes nothing itself.
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { href } from "../core/router.js";
import { pageHeader, section, list, empty, waiting } from "../ui/kit.js";
import { lookA } from "../ui/looka.js";
import { chatPlace } from "./comms.js";
import { MN, onMail } from "../core/mailnew.js";

const M = { mods: null, conns: null, err: null, ctx: null };
onMail(() => M.ctx && location.hash.startsWith("#modules") && M.ctx.update());
// One line under each page's name. A module page this list doesn't know shows its name alone.
const ABOUT = { "#mail": "Every address and folder", "/call/": "Talk to your Hive by voice", "#orders": "What the Hive drafted or ordered",
  "#dev/boards": "The boards on the bench", "#design": "Drawings and layouts", "#deck": "The deck controller" };
const SET = ["on", "usable", "ready"];   // a connector worth a row: running, ready to use, or set up and ready to turn on
const WORD = { on: "Running", usable: "Ready to use", ready: "Ready to turn on" };

async function load(ctx) {
  if (!can("modules")) return;
  const [m, c] = await Promise.allSettled([jget("/api/modules"), jget("/api/connectors")]);
  M.mods = m.status === "fulfilled" ? m.value : M.mods; M.conns = c.status === "fulfilled" ? c.value : M.conns;
  M.err = m.status === "rejected" ? m.reason.message : null;
  ctx.update();
}

function pages() {
  const own = (S.app.pages || []).map(p => ({ key: p.href, href: p.href, title: p.label, sub: ABOUT[p.href], meta: p.href === "#mail" && MN.n ? `${MN.n} new` : null }));
  const built = [S.app.serial && ["Boards", href("dev", "boards"), "#dev/boards"], S.app.app && can("logins") && ["Design", href("design"), "#design"], ["Deck", href("deck"), "#deck"]]
    .filter(Boolean).map(([title, to, k]) => ({ key: k, href: to, title, sub: ABOUT[k] }));
  return [...own, ...built];
}

// In the chat's frame, as Mail and Documents are, so the sidebar stays beside it.
export default chatPlace("modules", {
  id: "modules", label: "Modules", about: "every page, connector and module a module adds", tab: () => lookA(),
  enter(ctx) { M.ctx = ctx; load(ctx); },
  back(ctx) { load(ctx); },
  render(ctx) {
    if (S.app.can == null) return h("div", { class: "page", "data-width": "narrow" }, waiting(S.failed));
    const conns = M.conns && M.conns.installed ? M.conns.rows.filter(x => SET.includes(x.state)) : [];
    const mods = (M.mods || []).filter(x => x.state === "installed" && x.name !== "dash");
    return h("div", { class: "page mods", "data-width": "narrow", "data-key": "modules" },
      pageHeader({ title: "Modules" }),
      section({ title: "Pages", key: "pages" }, list(pages(), { empty: "No module brings a page yet." })),
      can("modules") ? section({ title: "Connectors", key: "conns", actions: h("a", { class: "mods-all", href: href("settings", "connectors") }, conns.length ? "All connectors" : "Connect an app") },
        M.conns == null ? null : conns.length ? list(conns.map(x => ({ key: x.name, href: href("settings", "connectors"), title: x.label, sub: WORD[x.state] }))) : empty("None set up yet.")) : null,
      can("modules") ? section({ title: "Installed", key: "installed", actions: h("a", { class: "mods-all", href: href("settings", "modules") }, "Add a module") },
        M.mods == null ? (M.err ? empty(`Couldn't read the modules: ${M.err}`, { kind: "error" }) : null)
          : list(mods.map(x => ({ key: x.name, href: href("settings", "modules/" + x.name), title: x.name, sub: firstLine(x.about) })), { empty: "None installed yet." })) : null);
  },
});

// A module's about is a paragraph; the row shows its first sentence, without code marks.
const firstLine = t => { const s = String(t || "").replace(/`/g, ""); const m = s.match(/^.*?[.!?](?=\s|$)/); return (m ? m[0] : s).slice(0, 110); };
