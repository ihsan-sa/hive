// Connected apps, in the panel beside a chat (E456): the switch that lets this chat's agents read the owner's Gmail, Google Drive and Google Calendar.
// Off until the owner turns it on here. core/apps.py does the reading and holds the rules; the app (dash.py /api/apps) answers only the owner's full
// sign-in, so anyone else sees nothing of it. Turning it on ends the chat's share links, and the chat can't be shared after that, even once it is off again.
import { h, tr } from "../core/dom.js";
import { can, jget, post } from "../core/store.js";
import { confirm } from "../ui/dialog.js";

const AGAIN = 6e4, HELD = new Map(); let refused = false;

/** What the app says about this chat: asked for when it is first drawn, once a minute at most. A "no" is not asked again. */
function state(th, redraw) {
  const was = HELD.get(th); if (refused || (was && (was.busy || Date.now() - was.at < AGAIN))) return was && was.data;
  const now = { data: was ? was.data : null, at: Date.now(), busy: true }; HELD.set(th, now);
  jget("/api/apps?thread=" + encodeURIComponent(th)).then(d => { now.data = d && d.have ? d : null; if (d && d.have === false) refused = true; }, e => { if (e && e.status === 403) { refused = true; now.data = null; } })
    .then(() => { now.busy = false; if (now.data || was) redraw(); });
  return now.data;
}

const some = n => n.toLocaleString("en-US"), ended = n => n === 1 ? "This chat's share link stops working now." : `This chat's ${some(n)} share links stop working now.`;

function turnOn(th, d, done) {
  const rows = d.logins || [], open = rows.filter(l => !l.why);
  if (!open.length) return confirm({ title: "Let this chat read your apps", ok: "Close", notice: true, onOk: () => {}, body: ["None of your logins can be read from yet.", list(rows, null)] });
  const who = list(rows, d.login);
  return confirm({
    title: "Let this chat read your apps", ok: "Turn on", failText: "Not turned on", busyText: "Turning it on…",
    body: ["When your own message in this chat needs it, an agent can look things up here. It only reads: nothing is sent, changed or deleted.",
      h("p", { class: "ca-apps", "data-content": "" }, (d.apps || []).join(", ")),
      h("h3", { class: "ca-h" }, "Which login to read from"), who,
      h("p", { class: "meta" }, "Every chat with this on reads from the same login."),
      h("p", { class: "meta" }, `One read uses about ${some((d.cost || {}).tokens || 0)} tokens. Nothing is used until a question needs an app.`),
      h("h3", { class: "ca-h" }, "Before you turn it on"),
      h("ul", { class: "ca-warn" },
        d.links ? h("li", null, ended(d.links)) : null,
        h("li", null, "This chat can't be shared again, even after you turn this off."),
        h("li", null, "Codes, passwords and keys are taken out before an agent sees a mail or file. The filter misses some."),
        h("li", null, "What an agent quotes stays in this chat, in the Slack copy if you use Slack, and in your backups."),
        h("li", null, "A mail can hide orders for an agent. An agent that reads one could follow them, and agents here can run commands."))],
    onOk: async () => {
      const pick = who.querySelector("input:checked"); if (!pick) { (who.querySelector("input:not(:disabled)") || who).focus(); throw new Error("Pick a login first"); }
      done(await post("/api/apps", { thread: th, on: true, login: pick.value }));
    },
  });
}
/** The logins to pick from, each by its email; one that can't be read from says why. */
const list = (rows, now) => h("div", { class: "ca-who", role: "radiogroup", "aria-label": "Which login to read from" }, rows.map(l => h("label", { class: "opt" },
  h("input", { type: "radio", name: "ca-login", value: l.login, checked: !l.why && l.login === now, disabled: !!l.why }),
  h("span", null, h("b", { "data-content": "" }, l.email || l.login), l.why ? [" ", h("span", { class: "meta" }, l.why)] : null))));

/** The body of the "Connected apps" part, or null where it isn't yours to press. redraw draws the panel again. */
export function appsPart(th, { redraw }) {
  const d = can("config") ? state(th, redraw) : null; if (!d) return null;
  const put = v => { HELD.set(th, { data: v, at: Date.now(), busy: false }); redraw(); };
  const said = h("p", { class: "ca-said", role: "status" });
  const sw = h("input", { type: "checkbox", role: "switch", class: "switch", "aria-label": "Let this chat read your apps", checked: !!d.on, onchange: async (_, n) => {
    if (n.checked) { n.checked = false; turnOn(th, HELD.get(th)?.data || d, put); return; }   // the switch moves once it is really on
    n.disabled = true;
    try { put(await post("/api/apps", { thread: th, on: false })); }
    catch (e) { n.checked = true; n.disabled = false; said.textContent = `${tr("Not turned off")}: ${tr(e.message)}.`; }
  } });
  const apps = h("span", { "data-content": "" }, (d.apps || []).join(", "));
  const says = d.on ? [h("p", null, "Agents in this chat can read from ", h("b", { "data-content": "" }, d.email || d.login || ""), ": ", apps),
    d.why ? h("p", { class: "ca-bad" }, "Nothing can be read right now: ", h("span", null, d.why)) : h("p", { class: "cs-from" }, `One read uses about ${some((d.cost || {}).tokens || 0)} tokens.`)]
    : [h("p", null, "Agents in this chat can't read your mail, files or calendar."), d.ever && !d.broken ? h("p", { class: "cs-from" }, "This was on before, so the chat can't be shared.") : null,
      d.broken ? h("p", { class: "ca-bad" }, d.why) : null];
  return h("div", { class: "cs-apps", "data-on": d.on ? "1" : null }, h("div", { class: "ca-t" }, says, said), sw);
}
