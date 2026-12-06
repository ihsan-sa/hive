// The view registry. Adding a view: write views/<name>.js exporting {id, label, tab, render}, then add one line here.
// Order here is the tab order on the developer route. tab: true, false, or a function of what the server allows.
// label and about may be functions of the mode (S.app.app: the app anyone installs).
import { S, can } from "../core/store.js";
import now from "./now.js";
import agent from "./agent.js";
import usage from "./usage.js";
import system from "./system.js";
import jobs from "./jobs.js";
import ledger from "./ledger.js";
import agents from "./agents.js";
import comms from "./comms.js";
import focus from "./focus.js";
import mail from "./mail.js";
import outbox from "./outbox.js";
import inbox from "./inbox.js";
import yours from "./yours.js";
import flow from "./flow.js";
import mesh from "./mesh.js";
import timeline from "./timeline.js";
import start from "./start.js";
import settings from "./settings.js";
import secrets from "./secrets.js";
import { lazyView } from "./lazy.js";
import { lookA } from "../ui/looka.js";
import deck from "./deck.js";
import knowledge from "./knowledge.js";
import kbtime from "./kbtime.js";
import design from "./design.js";
import made from "./made.js";
import docs from "./docs.js";
import progress from "./progress.js";
import modules from "./modules.js";   // look A's one page for what modules add
import page from "./page.js";   // an html file full screen (the file panel's Open on a phone)

// A page only its own route uses loads when it opens (views/lazy.js): its name and tab rule live here, so the bar draws without it.
const orders = lazyView({ id: "orders", label: "Orders", about: "what the Hive has drafted or ordered: shop, items, total, where it stands, and a button to the shop's page", tab: () => !!S.app.orders && can("logins") },
  () => import("./orders.js"));

const files = lazyView({ id: "files", label: "Files", about: "every file the Hive keeps, in four places: projects, notes, attachments and the system's own; open one to read or download it", tab: () => lookA() && can("files") },
  () => import("./files.js"));   // projects/dash-rethink/FILES-SHELL-CONTROL.md part 1

// Registry order is the developer look's tab order (and the Deck's left pads): keep the groups together.
export default [
  now,
  comms,
  yours,
  focus,
  agents,
  timeline,
  mesh,
  ledger,
  progress,
  usage,
  jobs,
  start,
  flow,
  inbox,
  mail,
  outbox,
  made,
  docs,
  secrets,
  orders,
  settings,
  knowledge,
  files,
  kbtime,
  design,
  agent,
  system,
  deck,
  modules,
  page,
];

// Where each view sits in the app's bar: core/nav.js.
export { APP_NAV, APP_NAV_A, RETIRED_A, SIMPLE_NAV } from "../core/nav.js";
