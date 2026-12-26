// The consumer app's setup parts: accounts, data sharing, power and the sandbox. The first-run walkthrough and Settings show the
// same parts, so they can't say different things. Only on a Hive with settings.json (S.app.settings); facts come from /api/settings.
import { h } from "../core/dom.js";
import { confirm } from "./dialog.js";
import { S, can, jget, post, loadApp } from "../core/store.js";
import { ago } from "../core/format.js";
import { button, empty, field, input, seg, statusLabel, copyPress } from "./kit.js";
import { act, begin, finish, isBusy } from "./activity.js";

// What's being typed lives here, so a poll never loses it. A key is held only until it's sent.
const P = { page: null, asked: false, err: "", keyKind: "anthropic", key: "", keySay: null, codexSay: "", ticking: false, codexSeen: null, seq: 0, saving: {}, saved: null, want: [], heard: new Set(), sent: 0, got: 0 };
const BARE = "Without the sandbox, an agent can do everything the computer account your Hive runs in can do: read the credentials there, change its files, and reach every service on this machine and network. If that's your own account, that includes your files and sign-ins.";
const ALWAYS = ["spending money", "credentials", "opening this machine to the network", "anything sent off this machine with your accounts or keys (git push, gh, publishing, mail, posting)", "publishing private details", "deleting repos, commits or history"];
/** What the sandbox is, and what the levels are for: setup's step 3 and Settings say it in the same words. */
const BOXED = "Agents run in a sandbox: a closed-off space away from your own files, your other sign-ins and your local network. They can still use the internet, so they can send out anything they can read. Sometimes an agent needs to run a script outside the sandbox, for example to set up a program. That script can reach everything in the computer account your Hive runs in. If that's your own account, that includes your files. Choose who says yes to it.";
/** What each level does while the sandbox works. With the sandbox off no script has to ask, so no level does anything and the page shows the names alone. */
export const POWER = [
  [1, "Ask me first", "The agent asks you before it runs a script outside the sandbox, and waits for your answer. Inside the sandbox it works on its own."],
  [2, "A warden decides", "A warden is another agent whose only job is checking these scripts. It says yes, says no, or passes the script to you. If the script is hard to undo, a second warden has to say yes too. If the script looks like it touches money, passwords or your accounts, the warden's yes isn't enough: you're asked too. You're also asked if a warden doesn't answer. Otherwise you don't hear about it, whether it ran or was refused."],
  [3, "A warden decides, I hear afterwards", "One warden decides, even when the script is hard to undo. You're asked in the same cases as in 2. You get a message after a script has run, but none if it's refused."],
];

export const MODELS = [
  ["opus", "Opus", "For hard work. It uses up a plan's limits faster than Sonnet."],
  ["sonnet", "Sonnet", "Uses a plan's limits more slowly. For everyday work."],
  ["haiku", "Haiku", "The lightest. For small chores."],
  ["fable", "Fable", "Another Claude model. Your plan may not include it."],
];

export const local = () => S.app.route === "local";
const sayMsg = (text, tone) => text ? h("p", { class: "fmsg", "data-tone": tone || null, role: "status" }, text) : null;
/** Under every step of the first-run setup: somewhere to ask when it won't go on (12-02: an outside Mac's Hive ran but its setup was never finished). */
export const stuckLine = () => h("p", { class: "field-h", "data-key": "stuck" }, "Stuck? Ask in ",
  h("a", { href: "https://github.com/ihsan-sa/hive/discussions", target: "_blank", rel: "noopener" }, "GitHub Discussions"), ".");
const localOnly = () => local() ? null : h("p", { class: "field-h" }, "This can only be changed on this computer.");

export async function loadPage(update) {
  P.asked = true;
  try { P.page = await jget("/api/settings"); P.err = ""; } catch (e) { P.err = e.message; }
  update();
}
/** The page as it should look: what the Hive last said, plus any choice still on its way there. A re-render during a save would otherwise put the old choice back. */
function shown() {
  if (!P.want.length || !P.page || !P.page.settings) return P.page;
  const settings = P.want.reduce((v, d) => ({ ...v, ...d, share: { ...v.share, ...d.share } }), P.page.settings);
  return { ...P.page, settings };
}
export function pageData(update) {
  if (!P.asked && can("config")) loadPage(update);
  return P.page && P.page.settings ? shown() : null;
}
/** Just the accounts, on a Hive with no settings file (or for someone without config rights): from /api/accounts, which needs only logins and works from outside, where /api/settings is refused. */
export function accountsData(update) {
  if (!P.asked && can("logins")) { P.asked = true; loadAccounts(update); }
  return P.page && P.page.accounts ? P.page.accounts : null;
}
async function loadAccounts(update) {
  try { const accounts = await jget("/api/accounts"); P.page = { ...(P.page || { settings: null }), accounts }; P.err = ""; } catch (e) { P.err = e.message; }
  update();
}
/** After an account changes: the whole page where there is one, else just the accounts. */
const reloadAccounts = update => P.page && P.page.settings && can("config") ? loadPage(update) : loadAccounts(update);
/** A key or remove answer: the settings page, or {settings: null, accounts}. */
const takeAnswer = v => { if (v && v.settings) P.page = v; else if (v && v.accounts) P.page = { ...(P.page || { settings: null }), accounts: v.accounts }; };
export const reading = () => P.err ? sayMsg(P.err, "bad") : empty("Reading…", { kind: "loading" });
export const forget = () => { P.asked = false; P.key = ""; P.keyUrl = ""; P.keySay = null; P.codexSay = ""; P.saved = null; P.replacing = null; P.repKey = ""; };

// Which part of the page a save belongs to, and how the log words it.
function saying(d) {
  if (d.setup_done) return ["finish", "Finishing setup", "Setup finished"];
  if (d.share) { const [k, on] = Object.entries(d.share)[0], n = (SHARES.find(s => s[0] === k) || [k, k])[1]; return ["share", `Turning ${on ? "on" : "off"}: ${n}`, `${n}: ${on ? "on" : "off"}`]; }
  if (d.power) { const n = (POWER.find(x => x[0] === d.power) || [0, d.power])[1]; return ["power", `Setting the power level to ${n}`, `Power level: ${n}`]; }
  if (d.model) { const n = (MODELS.find(x => x[0] === d.model) || [0, d.model])[1]; return ["model", `Setting the model to ${n}`, `Model: ${n}`]; }
  if (d.setup_checkin === false) return ["checkin", "Turning off the setup check-in", "Setup check-in: off"];
  if (d.scripts) return ["scripts", d.scripts === "models" ? "Letting models allow scripts" : "Sending every script to you", d.scripts === "models" ? "Models may allow scripts" : "Every script comes to you"];
  if (d.sandbox) return ["sandbox", d.sandbox === "bare" ? "Turning the sandbox off" : "Turning the sandbox on", d.sandbox === "bare" ? "Sandbox off" : "Sandbox on"];
  return ["other", "Saving", "Done"];
}
/** A save was answered. It stops covering the page once every save before it is answered too: an older choice still on its way must not show over a newer one that is in. */
function heard(d) {
  P.heard.add(d);
  while (P.want.length && P.heard.has(P.want[0])) P.heard.delete(P.want.shift());
}
/** Save settings; the answer is the whole page. Returns false if it was refused. */
export async function saveSettings(d, update) {
  const [part, doing, done] = saying(d);
  P.saved = null; P.saving[part] = (P.saving[part] || 0) + 1; P.want.push(d);
  const nth = ++P.sent;
  try {
    if (await act(part === "finish" ? part : "save" + ++P.seq, doing, async () => {
      let page = await post("/api/settings", d);
      if (nth < P.got) { const at = P.sent; page = await jget("/api/settings").catch(() => null); if (at !== P.sent) page = null; }  // a newer save was answered first, so this answer may be out of date: ask again
      if (page) { P.got = Math.max(P.got, nth); P.page = page; }
      P.err = ""; heard(d); await loadApp();
    }, update, done) === false) return false;
    P.saved = part;
    const n = P.seq; setTimeout(() => { if (P.saved === part && P.seq === n) { P.saved = null; update(); } }, 4000);  // "Saved." is news, not a state
    return true;
  }
  catch (e) { P.err = e.message; return false; }
  finally {
    if (P.want.includes(d) && !P.heard.has(d)) { P.want.splice(P.want.indexOf(d), 1); heard(d); P.heard.delete(d); }  // refused: its choice comes off at once
    P.saving[part]--; update();
  }
}
const saveErr = () => P.err ? sayMsg(P.err, "bad") : null;
/** Under a choice that saves as you click: says it's going, then that it went. */
const saveLine = part => P.saving[part] ? sayMsg("Saving…") : P.saved === part ? sayMsg("Saved.", "good") : null;
export const finishing = () => isBusy("finish");

/** Whether an account other than a Claude login can run agents, as this page knows it. */
export const anyAccount = () => { const a = P.page && P.page.accounts, s = S.app.setup || {}; return !!(s.signed_in || s.api_key || s.other || (a && ((a.keys || []).length || a.codex.signed_in || (a.codex.logins || []).some(l => l.signed_in)))); };

// ---- accounts ----
function tellCodex(v, update) {
  if (v.state === P.codexSeen) return;
  const was = P.codexSeen; P.codexSeen = v.state;
  if (v.state === "starting") begin("codex", "Starting Codex's sign-in", update);
  else if (v.state === "waiting") { finish("codex", "ok", "Got a sign-in link and code from Codex", update); begin("codex", "Waiting for you to sign in to Codex", update); }
  else if (!was) return;  // an old result the page loaded with, not something happening now
  else if (v.state === "done") finish("codex", "ok", "Signed in to Codex", update);
  else if (v.state === "failed") finish("codex", "bad", "Codex's sign-in failed: " + (v.error || "no reason given"), update);
  else finish("codex", "info", "Codex's sign-in stopped", update);
}
function tickCodex(update) {
  if (P.ticking) return;
  P.ticking = true;
  const tick = async () => {
    let v; try { v = await jget("/api/signin-codex"); } catch (e) { return setTimeout(tick, 1500); }
    if (P.page && P.page.accounts) P.page.accounts.codex = v;
    tellCodex(v, update);
    update();
    if (v.state === "starting" || v.state === "waiting") return setTimeout(tick, 1500);
    P.ticking = false;
    await loadApp(); await reloadAccounts(update);
  };
  tick();
}
const codexName = n => n === "codex" ? "Codex" : "Codex " + n.slice(6);
export function codexPart(update) {
  const a = P.page.accounts, c = a.codex;
  const busy = c.state === "starting" || c.state === "waiting", here = c.login || "codex";
  const go = async body => {
    P.codexSay = ""; P.codexSeen = "starting"; begin("codex", body.add ? "Adding a Codex login" : "Starting Codex's sign-in", update);
    try { const v = await post("/api/signin-codex", body); a.codex = v; tellCodex(v, update); tickCodex(update); }
    catch (e) { P.codexSay = e.message; P.codexSeen = null; finish("codex", "bad", "Codex's sign-in didn't start: " + e.message, update); }
    update();
  };
  const stop = async () => { try { a.codex = await act("codex-stop", "Cancelling Codex's sign-in", () => post("/api/signin-codex", { cancel: true }), update, "Asked Codex's sign-in to stop"); tellCodex(a.codex, update); } catch (e) { P.codexSay = e.message; } update(); };
  const remove = n => confirm({ title: `Remove the login ${n}?`, body: ["It signs out of that ChatGPT account here; runs move to the other Codex logins."], ok: "Remove", kind: "danger", onOk: async () => {
    try { const v = await act("codex-rm-" + n, "Removing " + n, () => post("/api/signin-codex", { remove: n }), update, "Removed " + n); a.codex = v; await reloadAccounts(update); }
    catch (e) { P.codexSay = e.message; }
    update();
  } });
  if (busy) tickCodex(update);
  const logins = c.logins && c.logins.length ? c.logins : [{ name: "codex", signed_in: c.signed_in }];
  if (busy && !logins.some(l => l.name === here)) logins.push({ name: here, signed_in: false, extra: true });
  // What to know before the sign-in, once, under the login it is for: OpenAI's code sign-in is off until the owner turns it on, and its free plan makes no pictures
  const unsigned = logins.find(l => !l.signed_in), told = !c.installed || !can("logins") ? null : busy ? here : unsigned && unsigned.name;
  const row = l => {
    const mine = l.name === here, on = l.signed_in;
    return h("div", { class: "signin", "data-key": l.name },
      h("div", { class: "frow fsplit" }, h("b", null, codexName(l.name)), l.name === "codex" ? h("span", { class: "muted" }, "with a ChatGPT login") : h("span", { class: "muted mono" }, l.name),
        c.installed ? statusLabel(on ? "working" : "ended", on ? "signed in" : "not signed in") : statusLabel("ended", "not installed"),
        c.installed && can("logins") && !busy ? h("span", { class: "frow-end" },
          button(on ? "Sign in again" : "Sign in", () => go({ login: l.name }), { size: "s", busy: isBusy("codex") && mine }),
          l.name !== "codex" ? button("Remove", () => remove(l.name), { size: "s", kind: "quiet", busy: isBusy("codex-rm-" + l.name) }) : null) : null),
      l.name !== told ? null : h("ul", { class: "steps", "data-key": "codex-needs" },
        h("li", null, "Before you sign in, turn on device code login in ChatGPT's security settings. On a work account, its admin turns it on."),
        h("li", null, "Pictures need a paid ChatGPT plan. On the free one, Codex can't make them.")),
      !mine ? null : [
        c.state === "starting" ? sayMsg("Starting Codex's sign-in…") : null,
        c.state === "waiting" ? [
          h("ol", { class: "steps" },
            h("li", null, /^https:\/\//.test(c.url) ? h("a", { href: c.url, target: "_blank", rel: "noreferrer noopener" }, "Open the sign-in page") : "Codex didn't give a usable link.", " in any browser, and sign in", l.name === "codex" ? "." : " with the ChatGPT account for this login.",
              /^https:\/\//.test(c.url) ? [" ", button("Copy link", (e, b) => copyPress(b, c.url), { kind: "quiet", size: "s", icon: "copy", title: "Copy the link, to open it in another browser" })] : null),
            h("li", null, "Enter this code: ", h("b", { class: "mono", "data-key": "code" }, c.code), " ", button("Copy", (e, b) => copyPress(b, c.code), { kind: "quiet", size: "s", icon: "copy", title: "Copy the code" }), " ", h("span", { class: "field-h" }, "It lasts 15 minutes."))),
          h("div", { class: "frow" }, button("Cancel", stop, { kind: "quiet", size: "s", busy: isBusy("codex-stop") }), h("span", { class: "meta" }, "Waiting for you to finish…"))] : null,
        c.state === "failed" ? sayMsg(c.error || "That didn't work.", "bad") : null,
        c.state === "done" ? sayMsg("Signed in to Codex.", "good") : null]);
  };
  const first = logins.find(l => l.name === "codex");
  return h("div", { class: "codex-logins" },
    logins.map(row),
    c.installed ? null : h("p", { class: "field-h" }, "To use it, install it in a terminal as this account: ", h("code", null, "npm install -g @openai/codex"), ". Then come back here."),
    c.installed && can("logins") && !busy && first && first.signed_in ? h("div", { class: "frow" },
      button("Add another Codex login", () => go({ add: true }), { size: "s", kind: "quiet" }),
      h("span", { class: "field-h" }, "Another ChatGPT account. When one runs out, runs move to the next with room.")) : null,
    sayMsg(P.codexSay, "bad"));
}
export function keysPart(update) {
  const a = P.page.accounts, kinds = a.kinds && a.kinds.length ? a.kinds : [{ kind: "anthropic", label: "Anthropic API key" }, { kind: "openrouter", label: "OpenRouter API key" }];
  if (!kinds.some(k => k.kind === P.keyKind)) P.keyKind = kinds[0].kind;
  const kind = kinds.find(k => k.kind === P.keyKind);
  const send = async (body, doing, done, say) => {
    P.keySay = null;
    try { await act("key", doing, async () => { takeAnswer(await post("/api/account-key", body)); await loadApp(); }, update, done); P.keySay = { text: say, tone: "good" }; return true; }
    catch (e) { P.keySay = { text: e.message, tone: "bad" }; return false; }
    finally { update(); }
  };
  const save = async () => {
    const value = P.key; P.key = "";  // gone from the page before the answer, whatever it is
    const body = { kind: P.keyKind, value }; if (kind.own_url) body.base_url = (P.keyUrl || "").trim();
    if (await send(body, "Saving the API key", "API key saved", "Saved. It can't be shown again, and it isn't checked until an agent uses it.")) P.keyUrl = "";
  };
  const replace = async k => { const value = P.repKey; P.repKey = ""; if (await send({ name: k.name, value }, "Replacing " + k.name, "Replaced " + k.name, "Replaced. The old key is gone.")) P.replacing = null; };
  const remove = k => confirm({ title: `Remove ${k.name} (${k.label})?`, ok: "Remove", kind: "danger", onOk: () => send({ name: k.name, delete: true }, "Removing " + k.name, "Removed " + k.name, "Removed.") });
  const keys = a.keys || [];
  const hint = a.settings_file
    ? "Used only when no Claude or Codex login has room. Every run costs money on that key, so set a spending limit with the provider. An OpenRouter key must have a limit on it, or Hive won't use it."
    : "A key starts nothing on its own: an agent uses it when a post names it, as --model NAME:MODEL. Every run costs money on that key, so set a spending limit with the provider.";
  return h("div", { class: "signin", "data-key": "keys" },
    h("div", { class: "frow fsplit" }, h("b", null, "API keys"), h("span", { class: "muted" }, "charged per use")),
    keys.length ? h("ul", { class: "list" }, keys.map(k => h("li", { class: "lr", "data-key": k.name },
      h("div", { class: "lr-in frow fsplit" }, h("b", { class: "mono" }, k.name), h("span", { class: "muted" }, k.label),
        h("span", { class: "meta" }, (k.ends ? "ends " + k.ends + ", " : "") + "saved " + ago(k.at * 1000)),
        can("logins") ? h("span", { class: "frow-end" },
          button("Replace", () => { P.replacing = P.replacing === k.name ? null : k.name; P.repKey = ""; update(); }, { size: "s", kind: "quiet" }),
          button("Remove", () => remove(k), { size: "s", kind: "quiet" })) : null),
      P.replacing === k.name ? h("form", { class: "frow", onsubmit: e => { e.preventDefault(); if (P.repKey.trim()) replace(k); } },
        h("div", { class: "frow-grow" }, field("New key for " + k.name, input({ type: "password", autocomplete: "new-password", spellcheck: "false", "data-key": "replace-key", value: P.repKey, oninput: (e, n) => { P.repKey = n.value; } }))),
        button("Save", null, { type: "submit", size: "s", busy: isBusy("key") })) : null))) : null,
    a.by_hand && a.by_hand.length ? h("p", { class: "field-h" }, "Also set up by hand in config.json: ", a.by_hand.map(b => b.name + (b.paused ? " (paused)" : "")).join(", "), ".") : null,
    can("logins") && S.app.secrets_on === false ? h("p", { class: "field-h" }, "Saving API keys is off on this name, as secrets are. Whoever runs the Hive can turn it on with secrets_on in web.json, on the machine.") :
    can("logins") ? [
      h("p", { class: "field-h" }, hint),
      seg(kinds.map(k => [k.kind, k.own_url ? "Other API" : k.label.replace(/ API key$/, "")]), P.keyKind, v => { P.keyKind = v; update(); }, { label: "Which provider" }),
      kind.own_url ? field("API address", input({ type: "url", placeholder: "https://api.example.com", spellcheck: "false", "data-key": "account-url", value: P.keyUrl || "", oninput: (e, n) => { P.keyUrl = n.value; } }), "An Anthropic-compatible address, such as https://api.deepseek.com/anthropic. The key is named after its site.") : null,
      h("form", { class: "frow", onsubmit: e => { e.preventDefault(); if (P.key.trim()) save(); } },
        h("div", { class: "frow-grow" }, field("Key", input({ type: "password", autocomplete: "new-password", spellcheck: "false", "data-key": "account-key", value: P.key, oninput: (e, n) => { P.key = n.value; } }))),
        button(keys.length ? "Add key" : "Save key", null, { type: "submit", busy: isBusy("key") }))] : null,
    P.keySay ? sayMsg(P.keySay.text, P.keySay.tone) : null);
}
export const rootNote = () => P.page.accounts.root ? h("p", { class: "fmsg", "data-tone": "warn" }, "This computer account can use sudo without a password, so the Hive won't run Codex or API-key models on it: an outside model must not share an account with root. Claude logins still work. Give the Hive an account without sudo to use the others.") : null;

// ---- data sharing ----
export const SHARES = [
  ["failures", "Failure reports and a daily check-in", "What failed, when and why, and one small message a day saying this Hive is running and whether an agent has been started yet (yes or no)."],
  ["usage", "Usage reports", "Counts of runs, restarts and limit hits."],
  ["everything", "Everything, when I say so", "Separate from the reports above: a scrubbed copy of recent logs and of the board, and that includes your chats. Send everything adds every project folder and the files attached to posts. Ticking this sends nothing: it goes only when you press Send a copy now or Send everything, and each one is kept in reports/bundles in your Hive folder."],
  ["github", "Open GitHub issues about failures from my GitHub login. I'll review each fix before it's sent.", "Off by default. Failures go to the Hive project as public issues from your own GitHub account, at most 3 a day, one per kind of failure. When an agent drafts a fix it waits here: nothing of it goes until you read it and press Send."],
];
const GH_INSTALL = [["Linux (Debian, Ubuntu)", "sudo apt install gh"], ["Mac", "brew install gh"], ["Windows", "winget install --id GitHub.cli"]];
/** How to install gh on the machine the Hive runs on, then sign in. The Hive can't install it itself: it needs the machine's admin. */
const ghInstall = () => h("div", { class: "field-h", "data-key": "gh-install" },
  h("p", null, "To install it, run one of these in a terminal on the computer the Hive runs on, then run gh auth login there and reload this page. Other systems: ",
    h("a", { href: "https://cli.github.com", target: "_blank", rel: "noopener" }, "cli.github.com"), "."),
  h("ul", { class: "list" }, GH_INSTALL.map(([os, cmd]) => h("li", null, os + ": ", h("code", null, cmd), " ", button("Copy", (e, b) => copyPress(b, cmd), { kind: "quiet", size: "s", icon: "copy", title: "Copy the command" })))));
/** Where GitHub issues stand here: no gh, not signed in, or ready. Null when the report module can't say. */
function ghLine(g) {
  if (!g) return null;
  if (!g.gh) return [sayMsg("GitHub's command line tool, gh, isn't installed, so failures go to the makers' receiver instead.", "warn"), ghInstall()];
  if (!g.ready) return sayMsg("gh isn't signed in to GitHub, so failures go to the makers' receiver instead. Run gh auth login in a terminal to sign in.", "warn");
  return sayMsg("gh is signed in. Issues go to " + (g.repo || "the Hive project") + ".", "good");
}
function draftDo(id, act, update) {
  if (act !== "send") return confirm({ title: "Discard this fix?", body: ["It's deleted and nothing is sent."], ok: "Discard", kind: "danger", onOk: () => draftRun(id, act, update) });
  confirm({ title: "Send this fix to GitHub?", body: ["It goes from your account, exactly as shown, and it will be public."], ok: "Send", onOk: () => draftRun(id, act, update) });
}
async function draftRun(id, act, update) {
  P.draftBusy = id; P.draftSay = null; update();
  try { P.page = await post("/api/draft", { id, do: act }); const r = P.page; P.draftSay = { text: act === "send" ? (/once gh/.test(r.said || "") ? "Approved. It waits until gh is installed and signed in on the computer the Hive runs on: without it nothing goes to GitHub." : "Approved. It goes on the next report run, within a few hours.") : "Discarded. Nothing was sent.", tone: act === "send" && /once gh/.test(r.said || "") ? "warn" : "good" }; }
  catch (e) { P.draftSay = { text: e.message, tone: "warn" }; }
  finally { P.draftBusy = null; update(); }
}
/** Every fix an agent drafted, exactly as it would go: title, text and diff. Only Send here approves one. */
function draftsPart(g, update) {
  const ds = (g && g.drafts) || [];
  if (!ds.length) return null;
  return h("div", { class: "drafts", "data-key": "drafts" },
    h("p", null, ds.length === 1 ? "An agent drafted a fix. Read it: this is exactly what would go." : `Agents drafted ${ds.length} fixes. Read each: this is exactly what would go.`),
    ds.map(d => h("div", { class: "card draft", "data-key": "draft-" + d.id },
      h("p", null, h("b", null, d.title)),
      h("p", { class: "field-h" }, (d.how === "pull request" ? "Goes as a pull request from your fork" : "Goes as an issue" + (d.patch ? " with the patch" : "")) + (d.repo ? " on " + d.repo : "") + (d.at ? " · drafted " + d.at : "") + (d.approved ? " · approved, waiting to go" : "")),
      h("pre", { class: "draft-text" }, d.text),
      d.patch ? h("pre", { class: "draft-diff" }, d.patch) : null,
      local() ? h("div", { class: "frow" },
        d.approved ? null : button("Send", () => draftDo(d.id, "send", update), { size: "s", busy: P.draftBusy === d.id, disabled: !shown().settings.share.github }),
        button("Discard", () => draftDo(d.id, "discard", update), { kind: "quiet", size: "s" })) : null)));
}
function sendCopy(update) {
  confirm({ title: "Send the makers a copy?", body: ["A scrubbed copy of your recent logs and board, chats included. They keep it for 30 days."], ok: "Send", busyText: "Scrubbing and sending the copy. This can take a minute.", onOk: () => sendCopyRun(update) });
}
async function sendCopyRun(update) {
  P.copyBusy = true; P.copySay = null; update();
  try { await post("/api/share-copy", {}); P.copySay = { text: "Sent. A copy of what went is in reports/bundles in your Hive folder.", tone: "good" }; }
  catch (e) { P.copySay = { text: e.message, tone: "warn" }; }
  finally { P.copyBusy = false; update(); }
}
function sendAll(update) {
  confirm({ title: "Send the makers everything?", body: ["One zip of your whole board and log (chats included), every project folder, the files attached to posts and your notes. Text is scrubbed of keys, emails and your names; pictures and other files go as they are. Left out: .git folders, build caches, key files, any file over 50 MB and anything past 100 MB in all. They keep it for 3 days. One a day."], ok: "Send everything", busyText: "Packing and sending the zip. With big project folders this can take several minutes: keep this page open.", onOk: () => sendAllRun(update) });
}
async function sendAllRun(update) {
  P.allBusy = true; P.copySay = null; update();
  try { const r = await post("/api/share-pack", {}); P.copySay = { text: "Sent" + (r.said ? ": " + r.said : "") + ". The zip that went is in reports/bundles in your Hive folder.", tone: "good" }; }
  catch (e) { P.copySay = { text: e.message, tone: "warn" }; }
  finally { P.allBusy = false; update(); }
}
export function sharePart(update, inSettings = false) {
  const pg = shown(), on = pg.settings.share;
  return [
    pg.share_text ? h("div", { class: "share-text", "data-key": "share-text" }, pg.share_text.split(/\n+/).map(t => h("p", null, t)))
      : h("p", { "data-key": "share-text" }, "The report module isn't installed here, so nothing can be sent, whatever is ticked."),
    h("div", { class: "checks cards", role: "group", "aria-label": "What to share" }, SHARES.map(([k, label, hint]) => h("label", { class: "check", "data-key": k },
      h("input", { type: "checkbox", checked: on[k], disabled: !local(), onchange: (e, n) => saveSettings({ share: { [k]: n.checked } }, update) }),
      h("span", null, label, h("span", { class: "field-h" }, hint))))),
    on.everything && local() ? h("div", { class: "frow", "data-key": "send-copy" }, button("Send a copy now", () => sendCopy(update), { kind: "quiet", size: "s", busy: P.copyBusy }),
      button("Send everything", () => sendAll(update), { kind: "quiet", size: "s", busy: P.allBusy, disabled: P.copyBusy })) : null,
    P.copySay ? sayMsg(P.copySay.text, P.copySay.tone) : null,
    on.github ? ghLine(pg.github) : null,
    draftsPart(pg.github, update),
    P.draftSay ? sayMsg(P.draftSay.text, P.draftSay.tone) : null,
    inSettings ? null : h("p", { class: "field-h" }, "Nothing is sent until you finish setup. You can change any of this in Settings at any time."),
    saveLine("share"), localOnly(), saveErr()];
}

// ---- the model ----
// B32: its own route (/api/default-model), which a full sign-in from outside may use too: the warden's ruling, thread b32-default-model.
// view: /api/config's default_model, {model, models, saved_in}. Works on a Hive with or without settings.json.
const WHERE = { "settings.json": "this Hive's settings file (settings.json)", "core/config.json": "this Hive's core/config.json, as spawn_model" };
// When it takes effect follows the starter: with config.json spawn_model a new agent records the model it started on; with settings.json it
// records none, so every agent nobody chose a model for takes the current choice on its next wake (reviewer, b32-default-model).
const WHEN = { "core/config.json": "It applies to agents started after you change it: an agent that has already run keeps its own model, which you can change in its panel.",
  "settings.json": "It applies to new agents, and to agents nobody chose a model for the next time they wake. An agent given a model of its own, in a message or its panel, keeps it." };
export function modelPart(update, view) {
  const cur = P.wantModel || view.model, choices = MODELS.filter(([m]) => !view.models || view.models.includes(m));
  return [
    h("p", null, "The Claude model a new agent starts on, unless you ask for another in a message by writing --model and its name, like --model sonnet."),
    h("div", { class: "checks cards", role: "radiogroup", "aria-label": "Which model new agents use" }, choices.map(([m, label, hint]) => h("label", { class: "check", "data-key": "model-" + m },
      h("input", { type: "radio", name: "model", checked: cur === m, disabled: !can("config"), onchange: () => saveModel(m, view, update) }),
      h("span", null, label, h("span", { class: "field-h" }, hint))))),
    h("p", { class: "field-h", "data-key": "model-where" }, `Saved in ${WHERE[view.saved_in] || view.saved_in}. ${WHEN[view.saved_in] || WHEN["core/config.json"]} If agents fail to start after a change, your plan may not include that model, so choose another.`),
    saveLine("model"), saveErr()];
}
async function saveModel(m, view, update) {
  const n = (MODELS.find(x => x[0] === m) || [0, m])[1];
  P.saved = null; P.saving.model = (P.saving.model || 0) + 1; P.wantModel = m;
  try {
    if (await act("save" + ++P.seq, `Setting the model to ${n}`, async () => { Object.assign(view, await post("/api/default-model", { model: m })); P.err = ""; }, update, `Model: ${n}`) === false) return;
    P.saved = "model";
    const k = P.seq; setTimeout(() => { if (P.saved === "model" && P.seq === k) { P.saved = null; update(); } }, 4000);
  }
  catch (e) { P.err = e.message; }
  finally { if (P.wantModel === m) P.wantModel = null; P.saving.model--; update(); }
}

// ---- power and the sandbox ----
/** "enforced": the sandbox is on and its own check says it works here. Anything else, the levels are not a limit and the page says so. */
const enforced = pg => pg.settings.sandbox === "on" && pg.sandbox_check.state === "works";
const isBare = pg => pg.settings.sandbox === "bare";
/** What "stays your call" rests on at levels 2 and 3: the broker's word list is a first filter, the warden is the check (broker.py ALWAYS_PERSON). */
export const CANMISS = "With 2 and 3, a warden is told to pass these to you, but it can miss one.";
/** Above the levels: what they decide here, or that they decide nothing. */
export const powerIntro = pg => enforced(pg) ? BOXED
  : isBare(pg) ? "These levels only work with the sandbox, and it's off. Whichever you pick, nothing makes an agent ask a warden or you."
  : pg.sandbox_check.state === "broken" ? "These levels count once the sandbox works. A script outside the sandbox can reach everything in the computer account your Hive runs in."
  : "These levels count only if the sandbox works, and this app couldn't find out whether it does here. A script outside the sandbox can reach everything in the computer account your Hive runs in.";
export const powerHint = (pg, hint) => isBare(pg) ? null : hint;
/** With no Claude login there's no warden, so every script comes to the owner. Off the sandbox nothing comes to anyone, and powerIntro says so. */
export const noWarden = pg => isBare(pg) || pg.accounts.claude.some(l => l.signed_in) ? null
  : h("p", { class: "fmsg", "data-tone": "warn", "data-key": "no-warden" }, "Wardens run on Claude, and this Hive has no Claude login signed in. So there's no warden: you're asked every time, whichever level is set.");
/** Where this Hive can sign in to the board factory, or keeps a sign-in: every script outside the sandbox is the owner's to allow, unless they give the
 *  factory sign-in up. Nothing on a Hive without one (dash.py scripts_view). */
function scriptsPart(pg, update) {
  const v = pg.scripts;
  if (!v) return null;
  const busy = P.saving.scripts > 0;
  const ask = () => confirm({ title: "Let models allow scripts?", body: ["This deletes the sign-ins to JLCPCB and its sister sites (LCSC, EasyEDA) kept on this machine. This Hive can't sign in there again until you change this back.", "After that, the level you picked decides who allows a script."],
    ok: "Delete it and let models allow", kind: "danger", onOk: () => saveSettings({ scripts: "models" }, update) });
  const btn = (label, on) => local() ? h("div", { class: "frow" }, button(label, on, { kind: "quiet", size: "s", busy })) : null;
  return h("div", { "data-key": "scripts", "data-state": v.owner_only ? "owner" : "models" }, v.owner_only
    ? [h("p", null, "This Hive can sign in to JLCPCB, or keeps a sign-in there, and a script outside the sandbox could use it. So every script comes to you, whichever level is set."), btn("Let models allow scripts", ask)]
    : [h("p", null, "You let models allow scripts, so this Hive keeps no JLCPCB sign-in."), btn("Send every script to me", () => saveSettings({ scripts: "owner" }, update))],
    saveLine("scripts"));
}
export function powerPart(update) {
  const pg = shown(), cur = pg.settings.power;
  return [
    h("p", null, powerIntro(pg)),
    noWarden(pg),
    h("div", { class: "checks cards", role: "radiogroup", "aria-label": "How much power the Hive has" }, POWER.map(([n, label, hint]) => h("label", { class: "check", "data-key": "power-" + n },
      h("input", { type: "radio", name: "power", checked: cur === n, disabled: !local(), onchange: () => saveSettings({ power: n }, update) }),
      h("span", null, `${n}. ${label}`, powerHint(pg, hint) ? h("span", { class: "field-h" }, hint) : null)))),
    saveLine("power"),
    scriptsPart(pg, update),
    h("p", { "data-key": "always" }, h("b", null, enforced(pg) ? "At every level, these stay your call: " : isBare(pg) ? "Agents are told to leave these to you, but nothing on this machine makes them: " : "When the sandbox works, these stay your call at every level: "), ALWAYS.join(", ") + ".", isBare(pg) ? null : [" ", CANMISS]),
    isBare(pg) ? null : h("p", { "data-key": "approve-word" }, "A script that waits for you is in the chat of the agent that wants to run it, with Approve and Deny under it. Read all of it first. Approve works once, for that exact script. If you don't answer within a day, it won't run. If you see no buttons, open this app on the computer your Hive runs on."),
    localOnly(), saveErr()];
}
export function sandboxPart(update) {
  const pg = shown(), c = pg.sandbox_check, bare = isBare(pg);
  const leave = () => confirm({ title: "Run without the sandbox?", body: [BARE, "The power level you picked does nothing without it.", "Other browsers and phones signed in to this app may have to sign in again."], ok: "Run without it", kind: "danger", onOk: () => saveSettings({ sandbox: "bare" }, update) });
  const back = () => saveSettings({ sandbox: "on" }, update);
  const leaveBtn = () => local() ? h("div", { class: "frow" }, button("Run without the sandbox", leave, { kind: "quiet", size: "s", busy: P.saving.sandbox > 0 })) : null;
  let body;
  if (bare) body = [h("p", null, statusLabel("limited", "Off: you chose to run without the sandbox.")), h("p", null, BARE), h("p", null, "The levels above do nothing while the sandbox is off."),
    local() ? h("div", { class: "frow" }, button("Turn the sandbox back on", back, { size: "s", busy: P.saving.sandbox > 0 })) : null];
  else if (c.state === "works") body = [h("p", null, statusLabel("working", "The sandbox works on this machine.")),
    h("p", null, "Each agent runs shut in: no machine services, private network, other logins or ~/.ssh. It reads only the sign-in of its own login."),
    leaveBtn()];
  else if (c.state === "broken") body = [h("p", null, statusLabel("failed", "The sandbox doesn't work on this machine.")), c.why ? h("p", null, c.why) : null, c.fix ? h("p", null, h("b", null, "What you can do: "), c.fix) : null,
    h("p", null, "Agents won't start until it works, or until you choose to run without it. Without it, the levels above do nothing."), leaveBtn()];
  else body = [h("p", null, statusLabel("ended", "This app couldn't find out whether the sandbox works here.")),
    h("p", null, "If it doesn't, agents won't start."), leaveBtn()];
  return [h("div", { "data-key": "sandbox", "data-state": bare ? "bare" : c.state }, body), saveLine("sandbox"), localOnly(), saveErr()];
}
/** What the Secrets box can truthfully say about who reads the file, given the sandbox. */
export function secretsReach() {
  const pg = shown();
  if (!pg || !pg.settings || pg.settings.sandbox === "bare") return "Every agent on this account can read the file, so use tokens you can rotate.";
  return "An agent in the sandbox can't open the file. A step that runs outside the sandbox can, and that step goes through the power level you set. Use tokens you can rotate.";
}
