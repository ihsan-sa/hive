// Signing in to Claude with no terminal. One sign-in at a time; its state lives here so the page can re-render freely.
// The code the person pastes is held only until it is sent: it is never logged, stored or shown back.
import { h } from "../core/dom.js";
import { S, jget, post, loadApp } from "../core/store.js";
import { simpleOn } from "../core/simple.js";
import { button, input, field, copyPress } from "./kit.js";
import { act, begin, finish, isBusy, note } from "./activity.js";

const LOST = "Can't reach the Hive to follow the sign-in. It keeps trying.";
const REFUSED = "Claude didn't take that code. Open the sign-in page again and paste the new code.";
const SI = { key: null, v: null, err: "", code: "", note: "", gen: 0 };
let stopping = null;   // a stop on its way to the Hive: a sign-in begun before it lands would be the one it stops
const stop = () => { const p = post("/api/signin/cancel", {}); stopping = p.catch(() => {}); return p; };

/** Begin a sign-in for a place on the page (key), a login name or null, and API billing (console); onDone(v) runs once when it has signed in.
 * year: Claude's sign-in that lasts a year, for a Pro or Max login Claude turned down (dash.py SignIn.watch_year).
 * own: a login folder of their own for the agents (SignIn.start_own). It has no name, and what comes after the code is watched the same way. */
export function startSignin(key, name, api, update, onDone, year, own) {
  const gen = ++SI.gen;
  Object.assign(SI, { key, v: null, err: "", code: "", note: "", name: name || null, seen: null, got: false, year: !!year, own: !!own, refused: null });
  begin("signin", "Starting the sign-in" + (name ? " for " + name : ""), update);
  let misses = 0;
  const tick = async () => {
    if (SI.gen !== gen) return;
    let v; try { v = await jget("/api/signin"); } catch (e) {
      if (++misses === 4 && !SI.err) { SI.err = LOST; update(); }   // about 6 s without an answer: say so instead of "Starting..." for ever
      return setTimeout(tick, 1500);
    }
    if (SI.gen !== gen) return;
    misses = 0; if (SI.err === LOST) SI.err = "";
    SI.v = v;
    if (v.state === "waiting" && SI.note === "Checking…") {
      const m = (v.out || "").match(/[^\r\n]*(invalid|error|failed|expired)[^\r\n]*/ig);
      if (m) { if (!SI.err) note("bad", "Claude didn't accept that code", update); SI.err = m[m.length - 1].trim(); }
    }
    if (SI.refused === null) SI.refused = v.refused || 0;
    if (v.refused > SI.refused) { SI.refused = v.refused; SI.note = ""; SI.err = REFUSED; note("bad", "Claude didn't accept that code", update); }
    tell(v, update);
    update();
    if (v.state === "done") { if (onDone) onDone(v); loadApp(); return; }
    if (v.state === "failed" || v.state === "cancelled") return;
    setTimeout(tick, 1500);
  };
  const ask = tries => (own ? post("/api/own-login", { do: "move" }) : post("/api/signin", { name: name || null, console: !!api, ...(year ? { year: true } : {}) })).then(tick).catch(e => {
    if (SI.gen !== gen) return;
    if (/under way/.test(e.message)) return tries ? setTimeout(() => SI.gen === gen && ask(tries - 1), 1000) : join();   // the one just stopped takes a moment to end
    SI.err = e.message; SI.v = { state: "failed", why: e.message }; tell(SI.v, update); update();
  });
  // One is under way already: follow it, here or on another device. One for the same login the other way (a year, or the usual) is stopped first.
  // One that was stopped and is still ending is waited for: following it would only say "Cancelled."
  let swapped = false, waited = false;
  const join = async () => {
    const v = await jget("/api/signin").catch(() => null);
    if (SI.gen !== gen) return;
    if (v && v.state === "cancelled" && !waited) { waited = true; return ask(6); }
    if (swapped || !v || !name || v.name !== name || !!v.year === !!year || !["starting", "waiting"].includes(v.state)) return tick();
    swapped = true; await stop().catch(() => {});
    if (SI.gen === gen) ask(6);
  };
  Promise.resolve(stopping).then(() => SI.gen === gen && ask(0));
}
// The log follows the state and nothing else: v.out is raw terminal output and stays out of it.
function tell(v, update) {
  if (v.state === SI.seen) return;
  SI.seen = v.state;
  if (v.state === "waiting") {
    if (!SI.got) { SI.got = true; finish("signin", "ok", "Got the sign-in page from Claude", update); }
    begin("signin", "Waiting for you to sign in", update);
  }
  else if (v.state === "checking") begin("signin", "Checking that it worked", update);
  else if (v.state === "done") finish("signin", "ok", "Signed in" + (v.name ? " as " + v.name : ""), update);
  else if (v.state === "failed") finish("signin", "bad", "Sign-in failed: " + (v.why || "no reason given"), update);
  else if (v.state === "cancelled") finish("signin", "info", "Sign-in cancelled", update);
}
export const signingIn = () => isBusy("signin");
/** Settings opens the address accounts/signin once per visit. again: its button was pressed with that page already open, so it starts once more (views/settings.js). */
export const LINK = { again: false };

const send = async update => {
  const code = SI.code; SI.code = ""; SI.err = ""; SI.note = "Checking…"; update();
  try { await act("signin-code", "Sending your code to Claude", () => post("/api/signin/code", { code }), update, "Sent your code to Claude"); } catch (e) { SI.err = e.message; SI.note = ""; }
  update();
};
// The box says so at once: until the next look, 1.5 s on, it would show the old link, and a Sign in pressed elsewhere on the page would count as already going.
const cancel = async update => {
  const gen = SI.gen;
  try {
    await act("signin-cancel", "Cancelling the sign-in", stop, update, "Asked the sign-in to stop");
    const v = await jget("/api/signin").catch(() => null);
    if (SI.gen === gen && v && v.state === "cancelled") { SI.v = v; tell(v, update); }
  } catch (e) { SI.err = e.message; }
  update();
};

/** Forget a sign-in that has finished, so an old result doesn't sit on the page. One still under way stays. */
export function clearSignin() {
  if (SI.key && SI.v && ["done", "failed", "cancelled"].includes(SI.v.state)) { SI.gen++; SI.key = null; SI.v = null; }
}

/** The sign-in box for one place on the page; null when this place isn't the one signing in. */
export function signinBox(key, update) {
  if (SI.key !== key) return null;
  const v = SI.v, say = (text, tone) => h("p", { class: "fmsg", "data-tone": tone || null, role: "status" }, text);
  const way = hostWay(), fallback = !(v && v.command) ? null
    : way ? h("div", { class: "field-h", "data-key": "host-route" }, h("p", null, way[0] + " ", h("code", null, "hive shell")), h("p", null, "Then, in that window: ", h("code", null, v.command)))
    : !simpleOn() ? h("p", { class: "field-h" }, "Doesn't work here? In a terminal, as this account: ", h("code", null, v.command)) : null;
  let body;
  if (!v || v.state === "idle" || !v.state) body = say("Starting Claude's sign-in…");
  else if (v.state !== "idle" && !!v.own !== !!SI.own || v.name && SI.name && (v.name !== SI.name || !!v.year !== !!SI.year)) body = say("Another sign-in is under way. Finish or cancel it first.", "warn");
  else if (v.state === "waiting") body = [
    h("ol", { class: "steps" },
      h("li", null, /^https:\/\//.test(v.url) ? h("a", { href: v.url, target: "_blank", rel: "noreferrer noopener" }, "Open the sign-in page") : "The sign-in page didn't give a usable link.", " and sign in.",
        /^https:\/\//.test(v.url) ? [" ", button("Copy link", (e, b) => copyPress(b, v.url), { kind: "quiet", size: "s", icon: "copy", title: "Copy the link, to open it in another browser" })] : null),
      h("li", null, "If it shows a code, paste it here.")),
    h("form", { class: "frow", onsubmit: e => { e.preventDefault(); if (SI.code.trim()) send(update); } },
      h("div", { style: "flex:1;min-width:12rem" }, field("Code", input({ placeholder: "Paste the code here", autocomplete: "off", spellcheck: "false", value: SI.code, oninput: (e, n) => { SI.code = n.value; } }))),
      button("Send", null, { kind: "primary", type: "submit", busy: isBusy("signin-code") }), button("Cancel", () => cancel(update), { kind: "quiet", busy: isBusy("signin-cancel") })),
    SI.err ? say(SI.err, "bad") : SI.note ? say(SI.note) : null, fallback];
  // After the code: Claude Code finishes, then a new account is added and makes one short test run (dash.py SignIn.watch, up to
  // 5 minutes). Before, this fell to "Starting Claude's sign-in…" and read as stuck (consumer feedback, 2026-11-08).
  else if (v.state === "checking") body = say(v.own ? "Now trying the sign-in with one short run. This can take up to three minutes." : v.year ? "Claude took the code. Now trying the sign-in with one short run; this can take up to three minutes." : SI.key === "login-new" ? "Claude took the code. Now adding the account and making one short test run; this can take a minute or two." : "Claude took the code. Checking that the sign-in worked…");
  else if (v.state === "done") body = say(v.own ? v.said : simpleOn() ? "Signed in. Your Hive is ready." : `Signed in${v.name ? " as login " + v.name : ""}.${v.said ? " " + v.said : ""}`, "good");
  else if (v.state === "failed") body = [say(v.why || "That didn't work.", "bad"), fallback];
  else if (v.state === "cancelled") body = say("Cancelled.");
  else body = say("Starting Claude's sign-in…");
  const over = v && ["done", "failed", "cancelled"].includes(v.state);
  return h("div", { class: "signin", "data-key": "signin-" + key }, body, over ? h("div", { class: "frow" }, button("Close", () => { clearSignin(); update(); }, { size: "s", kind: "quiet" })) : null);
}

/** A Hive in a VM on a Mac or a Windows PC (~/.hive-host, setup's host) has no terminal of its own on screen: the installer's
 * `hive shell` opens one in here from that computer. [fallback line, terminal-route line] then, else null. */
const HOST_WAY = {
  mac: ["Doesn't work here? On your Mac, open the Terminal app and type:", "Or on your Mac, open the Terminal app and type:"],
  windows: ["Doesn't work here? On your PC, open PowerShell and type:", "Or on your PC, open PowerShell and type:"],
};
function hostWay() { return HOST_WAY[(S.app.setup || {}).host] || null; }

/** A login holding another account's sign-in than the one it was set up with (dash.py login_changed; only with the sandbox on, where an agent may have put it in). Core won't use it until someone signs in again. */
export const CHANGED = "Another Claude account is signed in here than the one this was set up with, so your Hive isn't using it. Sign in again with the account you want. If you didn't change it, an agent may have.";
export const changedLine = logins => (logins || []).some(l => l.changed) ? h("p", { class: "field-h", "data-tone": "bad", "data-key": "login-changed" }, CHANGED) : null;

/** The same sign-in by hand: Claude Code's own `claude auth login`, in the Hive's account (its own login folder when it has one). */
export function terminalRoute(logins) {
  if (simpleOn()) return null;   // simple view has no terminal
  const first = (logins || []).find(l => l.changed) || (logins || [])[0] || {}, path = first.path, boxed = S.app.setup && S.app.setup.boxed && first.name;   // boxed: agents write in the login folder, so Claude Code isn't started on it
  const home = /^\/home\/[^/]+\/\.claude$/.test(path || "") || !path;
  const cmd = h("code", null, boxed ? "hive login signin " + first.name : (home ? "" : "CLAUDE_CONFIG_DIR=" + path + " ") + "claude auth login"), way = hostWay();
  if (way) return h("div", { class: "field-h", "data-key": "terminal-route" }, h("p", null, way[1] + " ", h("code", null, "hive shell")), h("p", null, "Then, in that window: ", cmd));
  return h("p", { class: "field-h", "data-key": "terminal-route" }, "Or in a terminal, as this account: ", cmd);
}
