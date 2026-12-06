// Things that change the hive. Each is a confirm window; controls appear only where can() allows.
import { h, tr } from "./core/dom.js";
import { S, can, built, post, poll, pollUsage } from "./core/store.js";
import { simpleOn } from "./core/simple.js";
import { short } from "./core/format.js";
import { threadTitle, tierOf, agentLabel, capFirst, ownStep, plainStep } from "./core/model.js";
import { TIERS, tier } from "./core/status.js";
import { confirm } from "./ui/dialog.js";
import { button, input, field, markBad } from "./ui/kit.js";

// ---- Kill: the window is the first step, typing the exact code the second. The server checks the code again. ----
// said: what the view's own row calls this agent, where that isn't agentLabel (look A's Hive page lists agents by code).
export function killButton(n, said) {
  if (!can("stop")) return null;
  // A round stop icon everywhere (the person, 2026-11-04 thread feedback); the confirm that follows still asks for the name.
  if (S.app.app) return stopButton(`Stop ${said || agentLabel(n)}`, e => { e.stopPropagation(); askStop(n, said); }, "ac-kill");
  return stopButton(`Stop ${n}'s run now`, e => { e.stopPropagation(); askKill(n, `Stop ${n}'s run now`); }, "ac-kill");
}
export function stopButton(label, onClick, cls) {
  return button(label, onClick, { kind: "icon", size: "s", icon: "stop", cls: ["btn-stop", cls].filter(Boolean).join(" ") });
}
// said: the words on the button that opened it ("Stop a1's run now"), so the window asks the same thing the button said. The action is the same.
export function askKill(n, said) {
  const L = S.running.get(n), done = said ? "stopped" : "killed", say = { 400: "the code didn't match", 403: "this connection isn't allowed to kill", 409: `${n} isn't running any more` };
  confirm({
    title: said ? said + "?" : `Kill ${n}?`, ok: said || `Kill ${n}`, kind: "danger", typed: S.app.app && said ? null : n, failText: `Nothing was ${done}`,
    body: [
      L && L.doing ? h("p", { class: "meta" }, "Doing now: ", h("span", { "data-content": "" }, short(S.app && S.app.app ? plainStep(L.doing) : L.doing, 160))) : null,
      // The app look says it in the person's words (E203, GAPS row 22: "starter", "nohup" and "pids" read as back-room talk); the developer look keeps the detail.
      ...(S.app && S.app.app ? ["This stops it right away, without letting it save what it was in the middle of. It won't carry on by itself: send a message in the conversation when you want it to."] : [
      "This ends the run and the shells it started, right away, without letting it save its work.",
      "The starter won't resume it, and any wakes queued for it are dropped. A new post that mentions it starts it again. Jobs it detached with nohup keep running, and you'll be told their pids."]),
    ],
    onOk: async code => {
      let d;
      try { d = await post("/api/kill", { name: n, confirm: code || n }); }
      catch (e) { throw Error(say[e.status] || e.message); }
      await poll();
      const stuck = d.stuck || [], det = d.detached || [];
      const left = [stuck.length ? `These didn't die: ${stuck.join(", ")}.` : "", det.length ? `Detached jobs still running: ${det.join(", ")}.` : ""].filter(Boolean).join(" ");
      return left ? `${n} was ${done}. ${left}` : "";
    },
  });
}

// ---- Stop: the plain way to stop an agent, from the conversation. Not built yet on the server (POST /api/stop). ----
// "After this step" lets it finish what it's doing and save, then end; a message wakes it again. Kill stays the hard stop
// with its typed code, one click further.
export function askStop(n, said = agentLabel(n)) {
  if (!can("stop")) return;
  if (simpleOn()) return confirm({
    title: "Stop this work?", ok: "Stop", kind: "danger", failText: "It didn't stop",
    body: ["This stops it right away. Anything it hasn't saved yet may be lost. Send a message here when you want it to carry on."],
    onOk: async () => { await post("/api/kill", { name: n, confirm: n }); await poll(); },
  });
  if (!built("stop")) return askKill(n, `Stop ${said} now`);
  const L = S.running.get(n);
  const dlg = confirm({
    title: `Stop ${said}?`, ok: "Stop after this step", failText: "It wasn't stopped",
    body: [
      L && L.doing && !(S.app && S.app.app && ownStep(L.doing)) ? h("p", { class: "meta" }, "Doing now: ", h("span", { "data-content": "" }, short(S.app && S.app.app ? plainStep(L.doing) : L.doing, 160))) : null,
      `${said === n ? n : capFirst(said)} finishes the step it's on, saves what it has, and stops. Nothing is lost, and a message in its conversation wakes it again.`,
      h("p", { class: "meta" }, "Need it to stop this second? ", h("button", { type: "button", class: "linkbtn", onclick: () => { dlg.close(); askKill(n); } }, "Kill it instead"), ", which ends it at once without saving."),
    ],
    onOk: async () => { await post("/api/stop", { name: n, when: "after-step" }); await poll(); },
  });
}

// E203e (GAPS row 22, the E203c reader): the conversation's own Stop is one click, as in Claude.ai and ChatGPT: it stops the run at once, and a
// message there carries on with the same agent and model. Nothing to confirm; the stopped mark under the reply says what happened. If the
// stop fails, the window opens instead so its error shows. The Agents pages keep their window.
export async function stopNow(n) {
  if (!can("stop")) return;
  try { await post("/api/kill", { name: n, confirm: n }); } catch (e) { return askStop(n); }
  await poll();
}

// ---- Pause or resume a login ----
export function askPause(U, l) {
  const on = !l.paused, others = (U.logins || []).filter(x => x !== l && !x.paused), i = (U.logins || []).indexOf(l);
  confirm({
    title: (on ? "Pause " : "Resume ") + l.name + "?", ok: on ? "Pause account" : "Resume account",
    body: on ? [`The starter gives ${l.name} no new runs, and resumes none on it. Its usage keeps being read and shown here.`,
      "Agents already running on it finish their runs. Runs stopped on a limit move to another account.",
      null,
      !others.length ? "This is the last account not paused. Nothing can start until you resume one, not even runs you ask for." : null]
      : [`The starter can use ${l.name} again. New runs go to whichever account has the most weekly room.`],
    onOk: async () => { await post("/api/login-pause", { name: l.name, paused: on }); await pollUsage(true); },
  });
}

const pctInput = (v, ph) => input({ type: "number", min: 0, max: 100, step: 1, value: v ?? "", placeholder: ph, style: "width:7rem" });
// A bad number is marked on its box with the reason beside it (WCAG 3.3.1), as well as in the dialog's "Nothing changed" line.
const val = (i, hi, lo = 0) => { const v = i.value.trim(); markBad(i);
  if (i.validity && i.validity.badInput) { markBad(i, `That isn't a number: type one from ${lo} to ${hi}, or leave it empty.`); throw Error("that isn't a number"); }   // letters read as empty
  if (v === "") return null; const n = Number(v); if (!isFinite(n) || n < lo || n > hi) { const why = `${v} isn't a number from ${lo} to ${hi}`; markBad(i, why + "."); throw Error(why); } return n; };

// ---- A login's stop lines: weekly and 5-hour. Empty means the default. ----
export function askLimits(U, l) {
  const st = l.stop || {}, g = st.global ?? U.stop_pct;
  const w = pctInput(st.weekly, String(g)), f = pctInput(st.five_hour, "none");
  confirm({
    title: "Stop lines for " + l.name, ok: "Save",
    body: [`The starter stops giving ${l.name} new runs once it passes either line. Runs already on it finish. Your own posts still start runs past the lines, up to the real limit.`,
      field("Weekly, %", w, `Empty: the global line, ${g}%.`),
      l.no_five_hour ? null : field("5-hour, %", f, "Empty: no 5-hour stop. Running sessions report it every turn; the usage API is read every 30 s at best, slower when it rate-limits.")],
    onOk: async () => { await post("/api/login-limit", { name: l.name, weekly: val(w, 100), five_hour: l.no_five_hour ? st.five_hour ?? null : val(f, 100) }); await pollUsage(true); },
  });
}

// ---- The line every account stops at unless it has its own. ----
export function askStopLine(U) {
  const i = pctInput(U.stop_pct, "100");
  confirm({
    title: "Where new agents stop", ok: "Save",
    body: ["Past this share of its weekly limit, an account gets no new agents unless you ask for them. An account with its own line uses that instead. At 100, agents run right up to the account's real limit, which leaves no reserve for your own messages once every account is out. Subscriptions only.",
      field("Weekly, %", i)],
    onOk: async () => { const v = val(i, 100, 1); if (v == null) { markBad(i, "Give a number from 1 to 100."); throw Error("Give a number from 1 to 100"); } await post("/api/config", { usage_stop_pct: v }); await pollUsage(true); },
  });
}

// ---- A provider's line: Codex's stop percent, OpenRouter's monthly dollars. Empty: back to config.json. ----
export function askProviderLine(name, p) {
  const cx = p.kind === "codex", cur = cx ? p.stop_pct : p.monthly_cap;
  const i = input({ type: "number", min: 0, max: cx ? 100 : 1000, step: cx ? 1 : 0.5, value: cur ?? "", placeholder: cx ? "95" : "10", style: "width:7rem" });
  confirm({
    title: (cx ? "Stop line for " : "Monthly limit for ") + name, ok: "Save",
    body: [cx ? `The starter sends no new runs to ${name} once any of its windows (5-hour, weekly) passes this line. Runs already on it finish.`
      : `The starter sends no new runs to ${name} once this month's cost (UTC) reaches this many dollars. It is real money: raising it lets the hive spend more.`,
      field(cx ? "Stop at, %" : "Limit, $", i, "Empty: back to the value in config.json.")],
    onOk: async () => { await post("/api/provider-limit", { name, key: cx ? "stop_pct" : "monthly_usd", value: val(i, cx ? 100 : 1000) }); setTimeout(() => pollUsage(true), 2500); },
  });
}

// ---- A thread's tier. Writes kb/priorities.md, the file the keeper follows. ----
export function askTier(th) {
  const P = (S.live && S.live.priorities) || {}, was = tierOf(th), setNow = (P.set || {})[th]; let pick = was;
  const desc = { tier1: "goes first; its jobs use the heavy fast lane", tier2: "next", held: "the keeper starts no rounds on it; Pause stops new starts at once", other: "after tier 2" };
  const warn = h("p", { class: "meta", style: "color:var(--warn-ink)" });
  const opt = (k, l, d, onPick) => h("label", { class: "opt" }, h("input", { type: "radio", name: "tierpick", value: k, checked: k === was || null, onchange: onPick }), h("b", null, l), h("span", { class: "meta" }, d));
  confirm({
    title: "Tier for " + threadTitle(th), ok: "Save",
    body: [h("p", { class: "meta" }, `Now: ${tier(was).label}${setNow ? ", set here on the dashboard" : ", from the list in kb/priorities.md"}. Your choice is saved there, in its own section, and beats the list for this thread.`),
      ...TIERS.map(t => opt(t.key, t.key === "other" ? "Not in the order" : t.label, desc[t.key], () => { pick = t.key; warn.textContent = tr(was === "held" && pick !== "held" ? "This takes it off hold. The keeper may start work on it again." : ""); })),
      setNow ? opt("", "Back to the list", "remove your dashboard setting", () => { pick = null; warn.textContent = tr("This goes back to what the list in kb/priorities.md says."); }) : null,
      warn],
    onOk: async () => { if (pick === was && setNow) return; await post("/api/tier", { thread: th, tier: pick }); await poll(); },
  });
}
