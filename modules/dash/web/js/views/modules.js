// Modules (#modules, look A): one page for everything a module adds, so the menu and the sidebar stay short (the person, 11281437aa45:
// "modules could have their own page and then you can go into individual module or connector pages"). Three plain lists, each row a door:
// the pages modules bring (Mail, Phone, Orders…), the connectors that are set up, and the installed modules. Adding and removing stay in
// Settings › Modules and Connectors, which this page links to; it changes nothing itself.
// #modules/tools: one catalog of everything that gives the agents more tools or reaches out for the person, grouped by kind (post
// 120201188aec, the ideas list items 13 and 14): tool servers (MCP), connectors, modules, and the shops and suppliers the Hive buys from.
// Each row says what it is for and its state in the same words as Settings (ui/toolwords.js), and opens the Settings row that acts on it.
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { href } from "../core/router.js";
import { pageHeader, section, list, empty, waiting, statusLabel } from "../ui/kit.js";
import { CONN_STATE, CONN_HINT, SHOP_STATE } from "../ui/toolwords.js";
import { lookA } from "../ui/looka.js";
import { chatPlace } from "./comms.js";
import { MN, onMail } from "../core/mailnew.js";

const M = { mods: null, conns: null, err: null, ctx: null, mcp: null, shops: null, hidden: null, q: "" };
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
  if (ctx.arg !== "tools") return;
  const [u, sh] = await Promise.allSettled([jget("/api/mcp-url"), can("logins") ? jget("/api/shops") : Promise.reject(Error("no"))]);
  M.mcp = u.status === "fulfilled" && u.value && Array.isArray(u.value.servers) ? u.value : null;
  M.shops = sh.status === "fulfilled" && sh.value && Array.isArray(sh.value.rows) ? sh.value.rows : null;
  // What this page can't show from here, said instead of left out: the server list is read only on this computer, the shops only
  // by someone who can see sign-ins (review of post 120201188aec).
  M.hidden = [!M.mcp && "Tool servers can be seen only on the computer the Hive runs on.",
    !M.shops && (can("logins") ? sh.status === "rejected" && `Couldn't read the shops: ${sh.reason.message}` : "Shops and suppliers show only to someone who can see sign-ins.")].filter(Boolean);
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
    if (ctx.arg === "tools") return tools(ctx);
    const conns = M.conns && M.conns.installed ? M.conns.rows.filter(x => SET.includes(x.state)) : [];
    const mods = (M.mods || []).filter(x => x.state === "installed" && x.name !== "dash");
    return h("div", { class: "page mods", "data-width": "narrow", "data-key": "modules" },
      pageHeader({ title: "Modules", actions: can("modules") ? h("a", { class: "mods-all", href: href("modules", "tools"), "data-key": "tools-door" }, "All tools") : null }),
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

// ---- #modules/tools: the catalog ----
// A row's state: [statusLabel key, words, hover]. Rows that work sort first in their group, then the ones that need a look, then the rest.
const RANK = { working: 0, failed: 1, stuck: 1, queued: 2, off: 3 };
const byState = rows => rows.map((r, i) => [r, i]).sort((a, b) => (RANK[a[0].st[0]] ?? 3) - (RANK[b[0].st[0]] ?? 3) || a[1] - b[1]).map(x => x[0]);
const host = u => { try { return new URL(u).host; } catch (e) { return String(u || ""); } };

function groups() {
  const out = [], set = href("settings", "connectors");
  if (M.mcp) {
    const known = (M.mcp.known || []), mine = M.mcp.servers.filter(x => !known.some(k => k.url === x.url && k.added));
    out.push({ key: "servers", title: "Tool servers", note: "MCP servers your agents call for tools", more: { href: set, text: "Add a server" }, rows: [
      ...known.map(k => ({ key: "k:" + k.id, title: k.label, sub: k.line, tag: k.guide ? "needs an app you register" : k.signin ? "needs your account" : "no account needed",
        st: k.added ? ["working", "Added"] : ["off", "Not added"], href: set })),
      ...mine.map(x => ({ key: "u:" + x.name, title: x.name, sub: host(x.url), tag: "added by address", st: ["working", "Added"], href: set }))] });
  }
  if (M.conns) {
    const rows = M.conns.installed ? M.conns.rows.map(x => ({ key: "c:" + x.name, title: x.label, sub: x.line, tag: x.kind === "arm" ? "the agent reads it" : "reaches you",
      st: [...(CONN_STATE[x.state] || CONN_STATE.off), CONN_HINT[x.state]], href: set })) : [];
    out.push({ key: "conns", title: "Connectors", note: "other apps that reach you, or that the agent can read", more: { href: set, text: M.conns.installed ? "Set one up" : "Add the connectors" },
      rows, none: M.conns.installed ? "No connectors in this release." : "None yet: the connectors come as one bundle. Add it in Settings › Connectors." });
  }
  if (M.mods) out.push({ key: "mods", title: "Modules", note: "bundles of tools, skills and pages", more: { href: href("settings", "modules"), text: "Add a module" },
    rows: M.mods.filter(x => x.name !== "dash").map(x => ({ key: "m:" + x.name, title: x.name, sub: firstLine(x.about), tag: x.state !== "installed" && x.recommended ? "recommended" : null,
      st: x.state === "installed" ? ["working", "Installed"] : ["off", "Not added"], href: href("settings", "modules/" + x.name) })) });
  if (M.shops && M.shops.length) out.push({ key: "shops", title: "Shops and suppliers", note: "accounts the Hive buys parts with", more: { href: set, text: "Settings" },
    rows: M.shops.map(x => { const [k, w] = SHOP_STATE[x.state] || SHOP_STATE.unknown; return { key: "s:" + x.id, title: x.label, sub: x.may || x.model, tag: x.local ? "on this computer" : null, st: [k, w], href: set }; }) });
  return out;
}

function tools(ctx) {
  if (!can("modules")) return h("div", { class: "page mods", "data-width": "narrow", "data-key": "tools" }, pageHeader({ title: "Tools" }), empty("Only someone who can add modules sees the tools here."));
  const G = groups(), all = G.reduce((n, g) => n + g.rows.length, 0);
  const words = M.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = r => words.every(w => [r.title, r.sub, r.tag, r.st[1]].some(t => String(t || "").toLowerCase().includes(w)));
  const shown = G.map(g => ({ ...g, rows: byState(g.rows.filter(hit)) })).filter(g => !words.length || g.rows.length);
  return h("div", { class: "page mods tools", "data-width": "narrow", "data-key": "tools" },
    pageHeader({ title: "Tools", lead: "Everything that gives your agents more tools, and the accounts they buy with. Open a row to set it up or change it.",
      actions: h("a", { class: "mods-all", href: href("modules") }, "Modules") }),
    h("input", { class: "input dv-find tl-find", type: "search", "data-key": "find", value: M.q, placeholder: all ? `Search ${all} tools` : "Search tools", "aria-label": "Search the tools",
      oninput: e => { M.q = e.target.value; ctx.update(); } }),
    M.mods == null && M.conns == null ? (M.err ? empty(`Couldn't read the tools: ${M.err}`, { kind: "error" }) : empty("Reading…", { kind: "loading" }))
      : words.length && !shown.length ? empty(`Nothing matches “${M.q.trim()}”.`)
      : shown.map(g => section({ title: g.title, key: g.key, note: g.note, actions: h("a", { class: "mods-all", href: g.more.href }, g.more.text) },
        g.rows.length ? list(g.rows.map(r => ({ key: r.key, href: r.href, title: r.title, sub: r.tag, text: r.sub,
          meta: h("span", { class: "tl-meta" }, statusLabel(r.st[0], r.st[1], { title: r.st[2] })) })))
          : empty(g.none || "Nothing here."))),
    !words.length && M.hidden && M.hidden.length ? h("p", { class: "muted tl-hidden", "data-key": "hidden" }, M.hidden.join(" ")) : null);
}
