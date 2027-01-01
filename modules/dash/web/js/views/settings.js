// Settings: Everyday, Accounts, Buying, Power and sandbox, Data sharing, Secrets, This device, Set once, Connectors, Modules, Access from outside (R7). Shown only where can() allows each part.
import { status as st } from "../core/status.js";
import { h, s, tr, copyText, titled } from "../core/dom.js";
import { S, can, built, jget, needsAccount, post, loadApp, loadProjects, said, fullEnded, FULL_KEPT, unreached, kept, keep, KEPT_NOTE, unread, answered200 } from "../core/store.js";
import { simpleOn, setSimple } from "../core/simple.js";
import { stillOn, setStill } from "../core/still.js";
import { oneKeyOn, setOneKey } from "../core/onekey.js";
import { canInstall, installApp, notifyBlocked, notifyOn, notifySupported, notifyTest, onInstallChange, pushOn, pushSupported, setNotify, setPush, standalone } from "../core/notify.js";
import { DEFAULT_NAME, brandLogo, brandName } from "../core/brand.js";
import { form } from "../templates.js";
import { LANGS, chooseLang, getLang } from "../core/lang.js";
import { THEMES, getTheme, setTheme } from "../core/theme.js";
import { laPhone, lookA, SUBS, getSub, setSub } from "../ui/looka.js";
import { loginRow } from "./usage.js";
import { askPause, askStopLine } from "../actions.js";
import { backBeside, pageHeader, section, block, blocks, button, cmd, field, fieldErr, infoButton, input, invalid, empty, meter, statusLabel, staleNote, statusDot, waiting } from "../ui/kit.js";
import { act, isBusy } from "../ui/activity.js";
import { confirm } from "../ui/dialog.js";
import { tiersSection, loadTiers, pausedTiers } from "../ui/worktiers.js";
import { planChoice, planUse } from "../ui/plans.js";
import { CHANGED, LINK, changedLine, startSignin, signinBox, clearSignin } from "../ui/signin.js";
import { ago, dur, now, plural, fix, LOC } from "../core/format.js";
import { accountUse, endingLogin, endsSoon, threadTitle, plainFact } from "../core/model.js";
import { href, threadHref } from "../core/router.js";
import { copyButton } from "../ui/refs.js";
import { MODELS, POWER, accountsData, codexPart, forget, keysPart, loadPage, modelPart, pageData, powerPart, reading, rootNote, sandboxPart, sharePart } from "../ui/setup.js";
import { forgetSecrets, secretParts, secretsLost } from "./secrets.js";
import { kbWipeSection } from "../ui/kbwipe.js";
import { uploadFile } from "../core/upload.js";
import { icon } from "../ui/icons.js";
import { tryBlock, loadTry, forgetTry } from "../ui/mcptry.js";
import { CONN_STATE, CONN_HINT, SHOP_STATE } from "../ui/toolwords.js";
import { HERE_NOTE, NAMED_NOTE, okBase, linkUrl, updateLink, isHere, addressLink, toAddress } from "../ui/share.js";

// Everything the person is typing lives here, so a poll never loses it.
// T: words typed here and not saved yet (the style, the Hive name). enter() clears F; T lasts the session, so coming back to Settings shows them
// again instead of asking for them a second time (WCAG 3.3.7). A value the Hive now holds drops out of T when the page is built.
const T = {};
const F = { bad: {}, badIn: {}, cfg: null, ed: null, mods: null, say: {}, newLogin: "", url: "", busy: {}, access: null, saved: null, flash: {}, was: {}, lost: false, kept: {} };
// A switch that saved says so beside it for 1.5 s.
const flash = (k, update) => { F.flash[k] = Date.now(); setTimeout(() => { if (Date.now() - (F.flash[k] || 0) >= 1400) { delete F.flash[k]; update(); } }, 1500); };
const savedMark = k => F.flash[k] ? h("span", { class: "blk-saved field-ok", role: "status" }, "✓ Saved") : null;
const say = (k, text, tone) => { F.say[k] = text ? { text, tone } : null; };
// Beside a box that came back with what was typed before the sign-in: it saves when the box is left, as any change does.
const keptNote = k => F.kept[k] && !F.bad[k] ? h("p", { class: "field-h kept-note", role: "status", "data-key": "kept-" + k }, KEPT_NOTE + " Click in the box, then leave it, to save.") : null;
// keyed, so Look A can move a section's message into the fold that holds its controls (a refused logo said why only inside the shut Models fold)
const msg = k => F.say[k] ? h("p", { class: "fmsg", "data-key": "msg-" + k, "data-tone": F.say[k].tone || null, role: "status" }, F.say[k].text, F.say[k].tone === "bad" ? back() : null) : null;
// " Sign in again", after a message that says full mode has ended
const back = () => { const b = backBeside(); return b ? [" ", b] : null; };
// a number box's reason; the way back is outside the alert, so it isn't read out with it
const boxErr = k => [fieldErr("err-" + k, F.bad[k]), F.bad[k] && backBeside() ? h("p", { class: "fmsg", "data-key": "back-" + k }, backBeside()) : null];
const CAPTEXT = { read: "Read everything", files: "Read files: notes, modules, scripts, projects", post: "Post as you, which starts agents", stop: "Kill agents", tier: "Change work tiers: pause, move, stop points", limits: "Pause logins and change stop lines", logins: "Sign in and add logins", config: "Change settings", modules: "Add and remove modules", plans: "Edit project plans", secrets: "Store secrets" };

async function loadCfg(ctx) {
  if (!can("config")) return;
  try { F.cfg = await jget("/api/config"); F.cfgErr = null; F.cfgRead = true; if (F.say.hive && F.say.hive.held) say("hive", ""); }
  catch (e) {
    F.cfg = F.cfg || {}; F.cfgErr = e.message;
    // No defaults on a failed read: a toggle would save them over the real values. Values read earlier this session are real, so the
    // page keeps showing them (the Hive went away mid-session), and says they couldn't be refreshed.
    if (!F.cfgRead) { ctx.update(); return; }
    F.say.hive = { text: `Couldn't refresh the settings (${e.message}). These are from the last read.`, tone: "bad", held: true };
  }
  const fresh = !F.ed;
  F.ed ||= { max: F.cfg.max_agents ?? "", kpe: F.cfg.keeper_every_s || 10800, au: F.cfg.auto_update !== false, bud: F.cfg.max_budget_usd ?? "", day: F.cfg.max_daily_usd ?? "", style: F.cfg.answer_style || "" };
  F.saved ||= { max: F.ed.max, bud: F.ed.bud, day: F.ed.day, style: F.ed.style };
  // What was typed when full mode ended comes back after the sign-in, in its box and marked not saved (store.js keep).
  if (fresh && T.style != null) { if (T.style.trim() !== String(F.saved.style).trim()) F.ed.style = T.style; else delete T.style; }
  if (fresh && can("config")) for (const k of ["max", "bud", "day", "style"]) { const v = kept("set." + k); if (v == null) continue; if (String(v).trim() !== String(F.saved[k]).trim()) { F.ed[k] = v; F.kept[k] = true; } else keep("set." + k, null); }
  ctx.update();
}
let upTimer = null;
/** Keeps the Version block current while Settings is open: a release found or installed in the background shows without a reload. */
function watchUpdate(ctx) {
  clearInterval(upTimer);
  upTimer = setInterval(() => { if (!isBusy("up-check") && !isBusy("up-install")) loadUpdate(ctx); else ctx.update(); }, 20e3);
}
async function loadUpdate(ctx) {
  if (!can("config")) return;
  try { F.up = await jget("/api/update"); } catch (e) { if (!F.up && F.upLast) { F.up = F.upLast; ctx.update(); } return false; }   // an update restarts the app, so a poll can miss; a failed first read on coming back shows the last one (the Hive went away mid-session)
  ctx.update(); return true;
}
/** How often the keeper round runs (keeper_every_s): the person asked to set it, 2026-11-04. */
const PACE = [[3600, "Every hour"], [7200, "Every 2 hours"], [10800, "Every 3 hours"], [21600, "Every 6 hours"], [43200, "Every 12 hours"], [86400, "Once a day"]];
const paceOpts = v => PACE.some(o => o[0] === v) ? PACE : [...PACE, [v, `Every ${dur(v * 1000)}`]].sort((a, b) => a[0] - b[0]);
const paceSay = v => (paceOpts(v).find(o => o[0] === v) || [, "Every 3 hours"])[1];
const EVERY = [[300, "Every 5 minutes"], [900, "Every 15 minutes"], [3600, "Every hour"], [21600, "Every 6 hours"], [86400, "Every day"], [604800, "Every week"]];
const pause = ms => new Promise(r => setTimeout(r, ms));
async function checkNow(ctx) {
  say("up", "");
  try { await act("up-check", "Looking for a release", async () => { F.up = await post("/api/update", { do: "check" }); }, ctx.update); }
  catch (e) { say("up", e.message, "bad"); }
  ctx.update();
}
/** Update now: it runs in its own service, and restarts this app on the way, so wait it out by asking until it says it's over. */
async function updateNow(ctx) {
  const from = F.up.tag;
  say("up", "Updating. This can take a few minutes, and this page may reconnect.");
  try {
    await act("up-install", "Updating", async () => {
      F.up = await post("/api/update", { do: "install" });
      let began = F.up.running;
      for (const t0 = Date.now(); Date.now() - t0 < 30 * 60e3; await pause(2000)) {
        const read = await loadUpdate(ctx);
        if (read && F.up.running) began = true;
        if (read && !F.up.running && (began || Date.now() - t0 > 20e3)) break;   // not begun 20 s on: whatever it left behind says why
      }
    }, ctx.update);
    if (F.up.error) say("up", "It didn't update: " + F.up.error, "bad");
    else say("up", F.up.tag !== from ? `Updated to ${F.up.tag}.` : "It's still running in the background, or it found nothing to do.", F.up.tag !== from ? "good" : null);
  } catch (e) { say("up", e.message, "bad"); }
  ctx.update();
}
/** The installed release, Check now, Update now, and how often to look. Only a Hive installed from a release has these. */
function versionBlocks(ctx, save) {
  const U = F.up;
  if (!U || !U.installed) return null;
  const busy = isBusy("up-check") || isBusy("up-install");
  const seen = U.checked ? `Looked for a release ${ago(U.checked * 1000)}.` : "It hasn't looked for a release yet.";
  const news = U.running ? "Updating now." : U.newest ? `${U.newest} is available.${U.update_pace === "daily" && U.auto_update ? " It installs automatically 12 hours after its release, at most one a day." : ""}` : U.checked && !U.failed.length ? "This is the newest." : "";
  const every = U.update_every_s, opts = EVERY.some(o => o[0] === every) ? EVERY : [...EVERY, [every, `Every ${plural(Math.round(every / 60), "minute")}`]];
  return [
    block({ key: "version", title: "Version", sub: `${seen} ${news}`, state: h("b", { "data-up": "tag" }, U.tag || "before the first release"),
      actions: [button("Check now", () => checkNow(ctx), { size: "s", busy: isBusy("up-check"), disabled: busy || U.running }),
        U.newest ? button("Update now", () => updateNow(ctx), { size: "s", kind: "primary", busy: isBusy("up-install"), disabled: busy || U.running }) : null] },
      U.failed.length ? h("p", { class: "meta" }, `Skipped because updating to it failed: ${U.failed.join(", ")}.`) : null,
      U.error && !F.say.up ? h("p", { class: "fmsg", "data-tone": "bad" }, "Last try: " + U.error) : null,
      msg("up"),
      h("p", { class: "meta", "data-key": "repo-link" }, "Code, issues and updates are on ", h("a", { href: "https://github.com/ihsan-sa/hive", target: "_blank", rel: "noreferrer noopener" }, "GitHub"), ". A star there helps others find it.")),
    block({ key: "up-look", title: "Look for new releases", sub: "How often this Hive looks. It installs what it finds if Update by itself is on.",
      actions: h("select", { class: "input", value: every, "aria-label": "Look for new releases", title: "Look for new releases", onchange: e => { const was = U.update_every_s, v = +e.target.value; U.update_every_s = v; save({ update_every_s: v }, () => { U.update_every_s = was; }); } },
        opts.map(([v, label]) => h("option", { value: v }, label))) }),
    block({ key: "up-pace", title: "How often to update", sub: "Every release installs each as it comes out. About once a day installs at most one a day, 12 hours after it's out.",
      actions: h("select", { class: "input", value: U.update_pace, "aria-label": "How often to update", title: "How often to update", onchange: e => { const was = U.update_pace, v = e.target.value; U.update_pace = v; save({ update_pace: v }, () => { U.update_pace = was; }); } },
        [["every", "Every release"], ["daily", "About once a day"]].map(([v, label]) => h("option", { value: v }, label))) }),
  ];
}
async function loadMods(ctx) {
  if (!can("modules")) return;
  try { F.mods = await jget("/api/modules"); F.modsErr = null; } catch (e) { F.modsErr = e.message; }
  ctx.update();
}

/** Once, at a section's foot: whether its changes need a Save. */
const foot = text => h("p", { class: "field-h set-foot", "data-key": "saves" }, text);
const check = (label, on, onChange, hint) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: on, onchange: (e, n) => onChange(n.checked) }), h("span", null, label, hint ? h("span", { class: "field-h" }, hint) : null));

// Kept in this browser, like the theme: another person signed in elsewhere keeps theirs.
function viewSection(ctx) {
  const on = simpleOn();
  return section({ title: "This device", note: "this browser only", level: 1 },
    blocks(block({ title: "Simple view", key: "simple", sub: on ? "On: you see a chat, and your Hive talks to you in plain words." : "Off: every tab, and what the agents say to each other.",
      actions: button(on ? "Show everything" : "Turn on simple view", () => { setSimple(!on); ctx.update(); }, { size: "s" }) }),
    block({ title: "Still screen", key: "still", sub: stillOn() ? "On: nothing moves by itself." : "Off: live dots, Map rings and loading shimmer move.",
      actions: button(stillOn() ? "Let things move" : "Stop all motion", () => { setStill(!stillOn()); ctx.update(); }, { size: "s" }) }),
    lookA() ? themeBlock(ctx) : null, lookBlock(ctx), langBlock(), keysBlock(ctx), voiceBlock(ctx), installBlock(ctx), phoneLinkBlock(ctx), notifyBlock(ctx), pushBlock(ctx), phoneBlock(ctx)));
}
// Voice calls and memos: where they stand on this install (dash.py voice_view, projects/everyday/VOICE.md V1). The build runs in the
// background after install, so this says Setting up, Didn't finish (with Try again) or Not on this install (with why) instead of a Call
// button that is simply missing. Shown with the modules cap, which Try again needs: it starts a multi-GB build.
let voiceTimer = null;
async function loadVoice(ctx) {
  if (!can("modules")) return;
  try { F.voice = await jget("/api/voice"); } catch (e) { F.voice = { failed: e.message }; }
  clearTimeout(voiceTimer); voiceTimer = null;
  if (["building", "starting"].includes(F.voice.state)) voiceTimer = setTimeout(() => loadVoice(ctx), 5000);
  ctx.update();
}
async function voiceRetry(ctx) {
  F.busy.voice = true; ctx.update();
  try { await post("/api/voice", { do: "retry" }); say("voice", "Started. It takes a few minutes; this line follows it.", "good"); }
  catch (e) { say("voice", e.message, "bad"); }
  F.busy.voice = false; await loadVoice(ctx);
}
const VOICE_WHY = {
  "own-account": "your Hive is installed in your own account, and the speech software takes several GB. Ask an agent to set up voice calls if you want them.",
  wsl: "Windows (WSL) can't run the call service yet.",
  "not-linux": "voice calls need Linux.",
  "no-service": "this Hive was installed without its background service, which runs the calls.",
  off: "it was turned off when this Hive was installed.",
  older: "this Hive was installed before voice came with new installs.",
  removed: "the voice modules were removed.",
  "failed-add": "the voice modules didn't install.",
};
function voiceBlock(ctx) {
  const V = F.voice;
  if (!can("modules") || !V) return null;
  const again = label => button(label, () => voiceRetry(ctx), { size: "s", disabled: !!F.busy.voice });
  const mic = window.isSecureContext ? null : h("p", { class: "field-h", "data-key": "voice-mic" }, "On this address the browser won't lend the page a microphone: that needs https, or opening your Hive on the computer it runs on (localhost).");
  const log = V.log ? h("pre", { class: "voice-log", "data-key": "voice-log" }, V.log) : null;
  const since = V.since ? ago(V.since * 1000) : "";
  let state, sub, actions = null, body = [];
  if (V.failed) { state = "Unknown"; sub = `Couldn't read whether voice calls are set up: ${V.failed}.`; actions = button("Try again", () => loadVoice(ctx), { size: "s" }); }
  else if (V.state === "ready") {
    state = "Ready";
    sub = V.memos ? "Voice call and Voice memo are in any chat's + menu. Speech becomes text on this machine and never leaves it."
      : `Voice call is in the + menu of any chat. Voice memos aren't ready yet${V.ffmpeg ? "" : ": they need ffmpeg installed on the machine"}.`;
  } else if (V.state === "building") {
    state = "Setting up";
    sub = `Building speech recognition and a voice on this machine${since ? `, started ${since}` : ""}. It takes a few minutes; Voice call shows in the + menu when it's done.`;
    body = [log];
  } else if (V.state === "starting") { state = "Setting up"; sub = "Built. The call service is starting."; }
  else if (V.state === "failed" || V.state === "stopped") {
    state = "Didn't finish";
    sub = V.state === "stopped" ? "It was built, but the call service isn't answering." : V.rc ? "The build stopped with an error. The last lines of its log:" : "The build stopped before it finished (the machine restarted, or it was stopped). The last lines of its log:";
    actions = again("Try again"); body = [log];
  } else if (V.state === "unset") { state = "Not set up"; sub = "The voice modules are here, but speech recognition and the voice aren't built yet."; actions = again("Set up voice"); }
  else {
    state = "Not on this install";
    const why = V.why === "small" ? `this machine had too little room: it needs ${V.need_gb} GB of free disk and 3 GB of memory, and had ${V.free_gb} GB and ${V.mem_gb} GB.` : VOICE_WHY[V.why] || "it wasn't set up.";
    sub = "Voice calls aren't on this install: " + why;
    if (V.can_retry) actions = again("Set up voice");
  }
  const chip = h("span", { class: "chip", "data-key": "voice-state", "data-state": V.state || "failed", "data-tone": { ready: "good", building: "warn", starting: "warn", failed: "bad", stopped: "bad" }[V.state] || null }, state);
  return block({ title: "Voice calls", key: "voice", sub, live: !!V.failed, ...(actions ? { actions: [chip, actions] } : { state: chip }) },   // the head grid has one column for both
    ...body, mic, msg("voice"));
}
// The interface language (core/lang.js): the app's own words; agents already answer in whatever language you write.
// Look A keeps the theme and the way back to the classic look here, not in its short menu (the person, 11281433b5ef: the menu "looks cluttered").
function themeBlock(ctx) {
  const cur = getTheme();
  return block({ title: saOn() ? "Look" : "Theme", key: "theme", sub: "Auto follows this device's light or dark setting.",
    actions: THEMES.map(([t, name]) => { const b = button(name, () => { setTheme(t); ctx.update(); }, { size: "s", ...(t === cur ? { kind: "primary" } : {}) }); b.setAttribute("aria-pressed", t === cur ? "true" : "false"); return b; }) });
}
// Look A's sub-looks (ui/looka.js SUBS, css/look-a-sub.css), each saying in its hover what it changes, and the way back to the classic look.
function lookBlock(ctx) {
  const q = new URLSearchParams(location.search); q.set("look", lookA() ? "off" : "a"); q.delete("sub");
  // the classic look gets the way back too: a person who tried Classic look had no button to return
  if (!lookA()) return block({ title: "Look", key: "look", sub: "This device keeps whichever look you pick.", actions: button("New look", null, { size: "s", href: "?" + q + "#settings" }) });
  const cur = getSub();
  return block({ title: saOn() ? "Style" : "Look", key: "look", sub: "This device keeps whichever look you pick.",
    actions: [...SUBS.map(([k, name, tip]) => button(name, () => { setSub(k); ctx.update(); }, { size: "s", title: tip, ...(k === cur ? { kind: "primary" } : {}) })),
      button("Classic look", null, { size: "s", kind: "quiet", href: "?" + q + "#settings/this-device" })] });   // lands where the classic look's New look button is
}
function langBlock() {
  const cur = getLang();
  const sub = "The words on the screens. Agents answer in the language you write in, whatever this says.";
  if (saOn()) return block({ title: "Language", key: "lang", sub,
    actions: h("select", { class: "input", "aria-label": "Language", onchange: (e, n) => chooseLang(n.value) }, LANGS.map(([code, name]) => h("option", { value: code, lang: code, selected: code === cur }, name))) });
  return block({ title: "Language", key: "lang", sub,
    actions: LANGS.map(([code, name]) => { const b = button(name, () => chooseLang(code), { size: "s", ...(code === cur ? { kind: "primary" } : {}) }); b.lang = code; return b; }) });   // each name in its own language, marked so (WCAG 3.1.2)
}
// One-key shortcuts (WCAG 2.1.4, core/onekey.js): ?, F and / act on one key press with nothing held; this turns them off here.
function keysBlock(ctx) {
  const on = oneKeyOn(), label = "One-key shortcuts";
  return block({ title: label, key: "onekey",
    sub: on ? "On: ? lists the shortcuts, F goes full screen, / searches Memory." : "Off: ?, F and / type nothing special. Shortcuts with Ctrl or ⌘ still work.",
    actions: [savedMark(label), h("input", { type: "checkbox", role: "switch", class: "switch", "aria-label": label, checked: on,
      onchange: (e, n) => { setOneKey(n.checked); flash(label, ctx.update); ctx.update(); } })] });
}
// Phone alerts: the server sends one line through ntfy.sh when a post to you goes unread, so it works with this page closed. Off until switched on here.
async function loadPhone(ctx) {
  if (!can("config")) return;
  try { F.phone = await jget("/api/ntfy"); } catch (e) { F.phone = { failed: e.message }; }
  ctx.update();
}
async function phoneDo(ctx, what, ok) {
  try { const r = await post("/api/ntfy", { do: what }); await loadPhone(ctx); say("phone", ok, "good"); if (r && r.tested) say("phone", "Sent. Your phone should show it in a moment.", "good"); }
  catch (e) { say("phone", e.message, "bad"); }
  ctx.update();
}
function phoneBlock(ctx) {
  const P = F.phone;
  if (!can("config") || !P) return null;
  if (P.failed) return block({ live: true, title: "Phone alerts", key: "phone", sub: `Couldn't read whether phone alerts are on: ${P.failed}.`, actions: button("Try again", () => loadPhone(ctx), { size: "s" }) });
  const sub = P.on && P.preview ? "On, with the first line of each reply. It shows on your phone's lock screen and passes through ntfy.sh, a public service. Anyone who learns the topic below can read those lines, so keep it to yourself."   // E208
    : P.on
    ? `On. When something is waiting for you and you haven't seen it, your Hive sends one line to ntfy.sh${P.line ? `: "${P.line}"` : ""}. That is all it sends: no names, no words from your agents${P.link ? ", and a link back to this address" : ""}. Anyone who learns the topic below can read those lines, so keep it to yourself.`
    : "Off: turn on for one line on your phone when your Hive asks something or finishes a job. Sent through ntfy.sh, a free public service.";
  return block({ title: "Phone alerts", key: "phone", sub,
    actions: [button(P.on ? "Turn off" : "Turn on phone alerts", () => phoneDo(ctx, P.on ? "off" : "on", P.on ? "Off." : "On."), { size: "s" }),
      P.on ? button("Send a test", () => phoneDo(ctx, "test"), { size: "s" }) : null] },
    P.on ? h("div", { class: "fields" },
      h("p", null, "On your phone: install the ntfy app (free), tap +, choose \"Subscribe to topic\", and enter this topic:"),
      h("p", null, h("code", null, P.topic), " ", copyButton(P.topic)),
      h("p", { class: "field-h" }, P.link ? "Tapping the alert opens " + P.link : "Tapping the alert won't open your Hive: you turned this on from an address a phone can't reach. Turn it off and on again from your Hive's public address to add the link."),
      // E208: the reply's own first line, off until asked for, because it shows on the lock screen and goes through ntfy.sh
      button(P.preview ? "Hide the reply's first line" : "Show the reply's first line in the alert", () => phoneDo(ctx, P.preview ? "preview-off" : "preview-on", P.preview ? "The alerts no longer carry any words from a reply." : "The alerts now carry the reply's first line."), { size: "s" }),
      h("p", { class: "field-h" }, P.preview ? "Anyone who can see your phone's lock screen can read that line." : "Off: the alert only says something is waiting, so nothing from a reply shows on the lock screen."),
      button(P.runs ? "Stop run-finished alerts" : "Also tell me when a run I started ends", () => phoneDo(ctx, P.runs ? "runs-off" : "runs-on", P.runs ? "Run-finished alerts off." : "You will get a line when a run you started ends."), { size: "s" }),
      button("Make a new topic", () => confirm({ title: "Make a new topic?", body: ["The topic your phone follows stops working. You'd subscribe to the new one on your phone."], ok: "Make a new topic", onOk: () => phoneDo(ctx, "topic", "New topic. Subscribe to it on your phone; the old one is dead.") }), { size: "s" }),
      P.error ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, P.error) : null, msg("phone")) : msg("phone"));
}
// Open on your phone (E122): a QR code for the address a phone can actually reach (dash.py phone_link: the outside address, else the
// tailnet name), drawn black on white in any theme so a camera reads it. With neither set, plain words and a way to Access from outside.
function qrSvg(rows, label) {
  const n = rows.length, q = 4, d = rows.flatMap((r, y) => [...r].flatMap((c, x) => c === "1" ? [`M${x + q} ${y + q}h1v1h-1z`] : [])).join("");
  return s("svg", { class: "qr", viewBox: `0 0 ${n + 2 * q} ${n + 2 * q}`, width: 200, height: 200, role: "img", "aria-label": label, "shape-rendering": "crispEdges", "data-key": "qr" },
    s("rect", { width: n + 2 * q, height: n + 2 * q, fill: "#fff" }), s("path", { d, fill: "#000" }));
}
// E454: the same address over Tailscale, set up from here. The app only reads where Tailscale stands (/api/phone-tailnet) and saves which of the
// owner's own devices may open it; the one command that makes the address is the owner's to run. Only on the machine itself (route local).
async function loadTail(ctx) {
  F.tailWait = true; ctx.update();
  try { F.tail = await jget("/api/phone-tailnet"); F.tailPick = new Set(F.tail.devices.filter(d => d.on).map(d => d.id)); } catch (e) { F.tail = { failed: e.message }; }
  F.tailWait = false; ctx.update();
}
async function saveTail(ctx, nodes) {
  try {
    F.tail = await act("phone-tailnet", nodes.length ? "Saving which devices can open your Hive" : "Turning off your phone's address", () => post("/api/phone-tailnet", { nodes }), ctx.update);
    F.tailPick = new Set(F.tail.devices.filter(d => d.on).map(d => d.id)); await loadApp();
    say("tail", nodes.length ? "Saved. Scan the code with your phone." : "Off. No phone or other device can open this Hive over Tailscale now.", "good");
  } catch (e) { say("tail", e.message, "bad"); }
  ctx.update();
}
// E465: on Windows and a Mac the Hive runs in a Linux system of its own and looks for Tailscale in there, so the computer's normal Tailscale app doesn't
// count. V.place says which one, V.setup has the two commands that put it there, and every other command comes ready to type on that computer.
const placeSetup = V => {
  const win = V.place === "windows", p = t => h("p", null, t);
  return [p(win ? "Your Hive runs in its own Linux system inside Windows, so Tailscale has to be installed in there. The normal Windows app can't do it." : "Your Hive runs in its own Linux system on this Mac, so Tailscale has to be installed in there. The normal Mac app can't do it."),
    p(win ? "Run these two commands in PowerShell, one after the other. The second shows a link: open it and sign in." : "Run these two commands in the Terminal app, one after the other. The second shows a link: open it and sign in."),
    V.setup.map(cmd), win ? p("If the Tailscale app for Windows is running, quit it. Both at once can cause connection problems.") : null,
    h("p", { class: "field-h" }, win ? "We haven't tried this on a real Windows PC yet." : "We haven't tried this on a real Mac yet.")];
};
// shown: a command is on the screen
const placeNote = (V, shown) => V.place && shown ? h("p", { class: "field-h" }, V.place === "windows" ? "Run commands from this page in PowerShell, not in your Hive's own terminal." : "Run commands from this page in the Mac's Terminal app, not in your Hive's own terminal.") : null;
function tailPart(ctx) {
  const V = F.tail, p = (...t) => h("p", null, ...t);
  if (!V) return p("Checking Tailscale…");
  const on = V.state === "on", ready = on || V.state === "pick", none = ready && !V.devices.length;
  const busy = isBusy("phone-tailnet");
  return h("div", { class: "tail", "data-key": "tail", "data-state": V.failed ? "failed" : V.state },
    V.failed ? p("Couldn't check Tailscale here: ", V.failed)
      : V.state === "none" && V.setup ? [h("b", null, "Step 1 of 3"), placeSetup(V), p("Then install the Tailscale app on your phone and sign in with the same account. Your Hive stays off the public internet.")]
      : V.state === "none" ? [h("b", null, "Step 1 of 3"), p("Install Tailscale on this computer and on your phone. Sign in to both with the same account. It links your own devices to each other, and your Hive stays off the public internet."),
        h("a", { class: "btn", "data-size": "s", href: "https://tailscale.com/download", target: "_blank", rel: "noreferrer" }, "Get Tailscale")]
      : V.state === "tagged" ? p("This computer is signed in to Tailscale with a tag, so the app can't tell which devices are yours. Sign it in as yourself, then check again.")
      : V.state === "public" ? [p("That Tailscale address is open to the whole internet (Funnel), so it can't be used here. Close it with this command in a terminal on this computer, then check again."), closeWith(V.off)]
      : V.state === "serve" ? [h("b", null, "Step 2 of 3"), p("Run this command in a terminal on this computer. It gives your Hive an address inside your Tailscale network. The first time, it may show a link to turn on HTTPS: open it and agree."), cmd(V.cmd),
        h("p", { class: "field-h" }, "Turning on HTTPS puts this computer's Tailscale name in a public list, so don't use a name you'd mind strangers seeing.")]
      : none ? p("No other device of yours is on Tailscale yet. Open the Tailscale app on your phone, sign in with the same account, then check again.")
      : [V.lost ? [p("Tailscale isn't passing your Hive's address on right now. Run this command in a terminal on this computer, then check again."), cmd(V.cmd)] : null,
        on ? null : h("b", null, "Step 3 of 3"), p("Tick your phone, then save. A ticked device can do everything in this app with no other sign-in, so tick only your own and keep them locked."),
        h("div", { class: "checks" }, V.devices.map(d => check(d.name, F.tailPick.has(d.id), v => { v ? F.tailPick.add(d.id) : F.tailPick.delete(d.id); ctx.update(); }, d.os)))],
    h("div", { class: "blk-a" },
      ready && !none ? button("Save", () => saveTail(ctx, [...F.tailPick]), { size: "s", kind: "primary", disabled: busy || (!on && !F.tailPick.size) }) : null,
      on ? button("Turn off", () => saveTail(ctx, []), { size: "s", disabled: busy }) : null,
      button("Check again", () => { say("tail", ""); return loadTail(ctx); }, { size: "s", disabled: busy || F.tailWait })),
    msg("tail"),
    V.state === "pick" && F.say.tail?.tone === "good" ? [p("To close the address too, run this in a terminal on this computer:"), cmd(V.off)] : null,
    placeNote(V, V.state === "serve" || V.lost || V.off && (V.state === "public" || V.state === "pick" && F.say.tail?.tone === "good")));
}
function phoneLinkBlock(ctx) {
  if (laPhone()) return null;   // on the phone itself there is no other phone to open it on
  const L = S.app.phone_link;
  if (S.app.phone_link === undefined) return null;   // an older server, or the open dash
  const may = S.app.route === "local" && can("config") && (!L || L.via === "tailnet"), tail = may && F.tailOpen ? tailPart(ctx) : null;
  const go = may && !F.tailOpen ? button(L ? "Choose devices" : "Set up with Tailscale", () => { F.tailOpen = true; return loadTail(ctx); }, { size: "s" }) : null;
  if (!L) return block({ title: "Open on your phone", key: "phone-link",
    sub: "Your phone can't open this Hive yet: only this computer can. It needs an address the phone can reach, either a name on the internet set up under Access from outside, or this computer on your tailnet (Tailscale)." },
    tail || h("div", { class: "tail-go" }, go, S.app.route === "local" && S.app.outside ? h("a", { class: "btn", "data-size": "s", href: href("settings", "access-from-outside"), "data-key": "phone-link-go" }, "Access from outside") : null));
  return block({ title: "Open on your phone", key: "phone-link",
    sub: L.via === "outside" ? "Scan the code with your phone's camera to open your Hive at its internet address."
      : "Scan the code with your phone's camera. It opens only with the Tailscale app signed in on the phone.", actions: go },
    h("div", { class: "qr-box" }, qrSvg(L.qr, "QR code"), h("p", null, h("code", { "data-key": "phone-link-url" }, L.url), " ", copyButton(L.url))), tail);
}
// Add to home screen (E56c): how to put the Hive on a phone's home screen, so it opens full screen like an app. Hidden once it is running
// that way. The Install app button shows only where the browser said it can install the page (beforeinstallprompt, core/notify.js).
function installBlock(ctx) {
  if (standalone()) return null;
  onInstallChange(() => ctx.update());
  // E56f: only the line for the phone in use (an iPad says Macintosh but has touch); a computer gets both.
  const ua = navigator.userAgent || "", os = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "ios" : /Android/.test(ua) ? "android" : "";
  return block({ title: "Add to home screen", key: "install", sub: "Put your Hive on your home screen and it opens full screen, like an app.",
    actions: canInstall() ? button("Install app", async () => { await installApp().catch(() => false); ctx.update(); }, { size: "s" }) : null },
    os !== "android" ? h("p", { class: "field-h", "data-key": "install-ios" }, "iPhone or iPad: in Safari, tap Share, then Add to Home Screen.") : null,
    os !== "ios" ? h("p", { class: "field-h", "data-key": "install-android" }, "Android or Chrome: open the browser menu, then Install app.") : null);
}
// Off until you turn them on here; the browser then asks once. Kept in this browser.
function notifyBlock(ctx) {
  if (!notifySupported()) return null;
  const on = notifyOn(), blocked = notifyBlocked();
  return block({ title: "Notifications", key: "notify",
    sub: blocked ? "Your browser is blocking notifications for this page. Allow them in the browser's site settings, then come back here."
      : on ? "On: this browser shows a notification when your Hive asks you something or finishes a job, while this page isn't in front."
      : "Off: turn on to hear about questions and finished jobs while this page is in the background.",
    actions: blocked ? null : [
      button(on ? "Turn off" : "Turn on notifications", async () => { await setNotify(!on); ctx.update(); }, { size: "s" }),
      on ? button("Send a test", () => notifyTest().catch(() => {}), { size: "s" }) : null] });
}
// Push with the page closed (module conn-webpush). Shows only to a full sign-in, and only once `conn on webpush` has made the key: anything else gets no block.
async function loadPush(ctx) {
  if (!can("config") || !pushSupported()) return;
  try { const P = await jget("/api/webpush"); F.push = P.available ? { ...P, on: await pushOn(post) } : null; } catch (e) { F.push = { failed: e.message }; }
  ctx.update();
}
async function pushDo(ctx, on) {
  try { await setPush(on, F.push.public_key, post); await loadPush(ctx); say("push", on ? "On." : "Off.", "good"); }
  catch (e) { say("push", e.message, "bad"); }
  ctx.update();
}
function pushBlock(ctx) {
  const P = F.push;
  if (!can("config") || !P || !pushSupported()) return null;
  if (P.failed) return block({ live: true, title: "Push notifications", key: "push", sub: `Couldn't read whether push is on for this browser: ${P.failed}.`, actions: button("Try again", () => loadPush(ctx), { size: "s" }) });
  return block({ title: "Push notifications", key: "push",
    sub: P.on ? `On for this browser: it hears from your Hive even with this page closed. An alert names the conversation and gives the first words of the reply, locked so only this browser can read them; the push service passes it on unread.`
      : `Off for this browser. Turn it on to hear from your Hive with this page closed. An alert names the conversation and gives the first words of the reply. It goes through your browser's push service (Google, Mozilla, Apple or Microsoft), locked so only this browser can read it.`,
    actions: button(P.on ? "Turn off" : "Turn on push", () => pushDo(ctx, !P.on), { size: "s" }) }, msg("push"));
}
// The name saves when you leave the box; a picture saves as soon as it's picked. Every tab and page picks them up from /api/app.
const LOGO_MAX = 2 * 2 ** 20;
// hive-app 7e2 (DESIGN-many-hives.md): one project out to this device's Downloads as a zip with its history, or one brought in from such a zip.
// The Hive runs its export / import commands (core/projmove.py makes every check) as a job this page asks after every second; a refusal shows its reason.
const PM = { pick: "", as: "", lines: null, tried: false };
async function projJob(d, tick) {
  let j = await post("/api/project-job", d);
  const id = j.id, logs = d.do === "logs";
  let lost = 0;
  while (j.state === "running") {
    await new Promise(r => setTimeout(r, 1000));
    if (tick) tick(j);
    try { j = await jget("/api/project-job?id=" + encodeURIComponent(id)); lost = 0; }
    catch (e) {
      if (e.status === 404) throw Error("your Hive restarted while this ran; start it again");
      // a log pack's zip is only offered to the page that started it, so the way on is to start it again, not to look somewhere
      if (e.status === 403) throw Error(logs ? "this sign-in can't follow it any more (full access ended after a while idle); sign in again and package the logs again" : "this sign-in can't follow it any more (full access ended after a while idle); it goes on running on your Hive, so sign in again and look in Projects");
      if (!e.status && ++lost < 120) continue;   // a dropped connection: ask again, for two minutes
      throw Error(e.status ? e.message : logs ? "your Hive stopped answering; try again in a while" : "your Hive stopped answering; it may still be running, so look in Projects in a while");
    }
  }
  if (j.state !== "done") throw Error(j.error || "it stopped without saying why");
  return j;
}
function projectsBlock(ctx) {
  if (!can("config")) return null;
  if (Array.isArray(S.projects)) PM.tried = false;
  else if (!S.projects && !PM.tried) { PM.tried = true; loadProjects().then(ctx.update); }   // once: a list that can't be read isn't asked for on every redraw
  const names = Array.isArray(S.projects) ? S.projects.map(p => p.name) : [];
  if (!names.includes(PM.pick)) PM.pick = names[0] || "";
  const busy = isBusy("projects");
  const out = async () => {
    const name = PM.pick; if (!name) return;
    say("projects", `Exporting ${name}…`); PM.lines = null; ctx.update();
    try {
      const j = await act("projects", "Exporting " + name, () => projJob({ do: "export", name }), ctx.update);
      if (!j) return;
      const a = h("a", { href: "/api/project-job/file?id=" + encodeURIComponent(j.id), download: j.file, hidden: true });
      document.body.appendChild(a); a.click(); a.remove();
      PM.lines = j.lines || null;
      say("projects", `${j.file} is downloading. Bring it in on the other Hive with "Bring in a project", here in its Settings.`, "good");
    } catch (e) { say("projects", `${name} wasn't exported: ${e.message}`, "bad"); }
    ctx.update();
  };
  const bring = async f => {
    if (!f) return;
    const as = PM.as.trim();
    say("projects", `Bringing in ${f.name}…`); PM.lines = null; ctx.update();
    try {
      const j = await act("projects", "Bringing in " + f.name, async () => projJob({ do: "import", ref: await uploadFile(f), ...(as ? { as } : {}) }), ctx.update);
      if (!j) return;
      PM.lines = j.lines || null; PM.as = ""; S.projects = null; loadProjects().then(ctx.update);
      say("projects", `Brought in as ${j.name}: it's in Projects now.`, "good");
    } catch (e) { say("projects", `${f.name} wasn't brought in: ${e.message}`, "bad"); }
    ctx.update();
  };
  return block({ title: "Projects", key: "projects", sub: "Move a project and its history to another Hive, as a zip." },
    h("div", { class: "frow" },
      h("select", { class: "input", "aria-label": "Project to export", title: "Project to export", value: PM.pick, disabled: !names.length || busy, onchange: (e, n) => { PM.pick = n.value; } },
        names.length ? names.map(n => h("option", { value: n }, n)) : h("option", { value: "" }, S.projects === "loading" ? "Reading…" : Array.isArray(S.projects) ? "No projects yet" : "Couldn't read the projects")),
      button("Export", out, { size: "s", icon: "download", disabled: !names.length, busy, title: "Export the project as a zip" })),
    h("div", { class: "frow" },
      input({ type: "text", maxlength: 64, placeholder: "Name on this Hive (optional)", "aria-label": "Name for the project brought in", value: PM.as, oninput: (e, n) => { PM.as = n.value; } }),
      h("input", { type: "file", accept: ".zip,application/zip", hidden: true, class: "proj-pick", onchange: (e, n) => { bring(n.files[0]); n.value = ""; } }),
      button("Bring in a project…", (e, n) => n.parentNode.querySelector(".proj-pick").click(), { size: "s", busy, title: "Bring in a project from a zip" })),
    msg("projects"),
    PM.lines && PM.lines.length ? h("ul", { class: "field-h", "aria-label": "What it did" }, PM.lines.map(l => h("li", null, l))) : null);
}

// R-1114-m (the person, post 11141355cf9e): the agents' logs over a span (transcripts, the board, the Hive's events) as one checked zip.
// The Hive runs `hivelog pack` (secrets masked, then scanned again) as a project-job; this page asks after it every second and shows the time so far.
const LG = { hours: 24, lines: null };
const LOG_SPANS = [[1, "Last hour"], [6, "Last 6 hours"], [24, "Last day"], [72, "Last 3 days"], [168, "Last week"]];
function logsBlock(ctx) {
  if (!can("config")) return null;
  const busy = isBusy("logs");
  const go = async () => {
    const t0 = Date.now();
    say("logs", "Checking how much there is to pack…"); LG.lines = null; ctx.update();
    const tick = () => { const s = Math.round((Date.now() - t0) / 1000); say("logs", `Packing the logs… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} so far.`); ctx.update(); };
    try {
      const j = await act("logs", "Packing the logs", () => projJob({ do: "logs", hours: LG.hours }, tick), ctx.update);
      if (!j) return;
      const a = h("a", { href: "/api/project-job/file?id=" + encodeURIComponent(j.id), download: j.file, hidden: true });
      document.body.appendChild(a); a.click(); a.remove();
      LG.lines = j.lines || null;
      if (j.complete === false) say("logs", `${j.file} is downloading. Some logs couldn't be packed; they're listed below.`);
      else say("logs", `${j.file} is downloading.`, "good");
    } catch (e) { say("logs", `The logs weren't packed: ${e.message}`, "bad"); }
    ctx.update();
  };
  return block({ title: "Package logs", key: "logs", sub: "What the agents did over the time you pick, in one zip: their transcripts, the board and the Hive's events. Secrets are masked, then checked again before it's offered.",
    actions: [h("select", { class: "input", value: LG.hours, disabled: busy, "aria-label": "How far back", title: "How far back", onchange: (e, n) => { LG.hours = +n.value; } },
        LOG_SPANS.map(([v, label]) => h("option", { value: v }, label))),
      button("Package", go, { size: "s", icon: "download", busy, title: "Package the logs as a zip" })] },
    msg("logs"),
    LG.lines && LG.lines.length ? h("ul", { class: "field-h", "aria-label": "What the pack holds" }, LG.lines.map(l => h("li", null, l))) : null);
}

const UNSAVED = "The Hive's answer came back broken, so this may not be saved. Try it again.";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function brandBlocks(ctx) {
  if (T.name != null && T.name.trim() === (brandName() || "")) delete T.name;
  F.name ??= T.name ?? brandName() ?? "";
  // took: does the Hive hold it now? Asked when its answer couldn't be read, so the page never says saved or failed without knowing.
  const done = async (work, ok, mark, took) => {
    try { try { await work(); } catch (e) { if (!unread(e)) throw e; await loadApp(); if (!took()) throw Error(UNSAVED); } await loadApp(); if (mark) { say("brand", ""); flash(mark, ctx.update); } else say("brand", ok, "good"); if (T.name == null || T.name.trim() === (brandName() || "")) { delete T.name; F.name = brandName() || ""; } }   // the box shows what the Hive now holds; words it didn't take stay
    catch (e) { say("brand", e.message, "bad"); }   // a refused save keeps the typed name in the box
    ctx.update();
  };
  const saveName = () => {
    const v = F.name.trim();
    if (v === (brandName() || "") || v === F.nameSent) return;
    F.nameSent = v;   // a change and the blur after it are one save, not two
    done(() => post("/api/brand", { name: v }), "", "Name", () => (brandName() || "") === v).finally(() => { F.nameSent = null; });
  };
  const pick = async file => {
    if (!file) return;
    if (file.size > LOGO_MAX) { say("brand", "A logo can be up to 2 MB.", "bad"); ctx.update(); return; }
    const was = brandLogo();   // the same picture again keeps its address: then the page says it isn't sure
    done(async () => {
      const r = await fetch("/api/brand/logo", { method: "POST", headers: { "X-Hive-Dash": "1", "Content-Type": "application/octet-stream" }, body: file });
      if (r.redirected) throw Error("sign in again and reload the page");
      const j = r.ok ? await answered200(r) : await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error || said(r.status));
    }, "Logo saved.", "", () => brandLogo() !== was);
  };
  const logo = brandLogo();
  const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml", hidden: true, class: "brand-pick", onchange: (e, n) => { pick(n.files[0]); n.value = ""; } });
  return [
    block({ title: "Name", key: "name", sub: lookA() ? "Shown in the sidebar and the browser tab. Empty uses the default." : "Shown in the top bar and the browser tab. Empty uses the default.",
      actions: [savedMark("Name"), input({ type: "text", maxlength: 40, placeholder: DEFAULT_NAME, "aria-label": "Hive name", value: F.name, oninput: (e, n) => { F.name = T.name = n.value; }, onchange: saveName, onfocusout: saveName })] }),
    block({ key: "logo", title: "Logo", sub: "Shown next to the name and as the tab's icon. PNG, JPEG, GIF, WebP or SVG, up to 2 MB. A square picture works best.",
      actions: [logo ? h("img", { class: "brand-logo set-logo", src: logo, alt: "Current logo", "data-key": "preview" }) : lookA() ? null : h("span", { class: "set-logo set-logo-none", "aria-hidden": "true" }), file,   // look A: no empty dashed box beside Upload (it said nothing)
        button(logo ? "Replace" : "Upload", (e, n) => n.parentNode.querySelector(".brand-pick").click(), { size: "s" }),
        logo ? button("Remove", () => done(() => post("/api/brand", { logo: null }), "Logo removed.", "", () => !brandLogo()), { size: "s", kind: "quiet" }) : null] })];
}

function hiveSection(ctx) {
  // Full mode can end while a number is being typed (dash.py FULL_IDLE_S): the section stays, with what was typed and the way back beside it (WCAG 3.3.1).
  if (!can("config") && !(F.lost && F.ed)) return null;
  if (!F.ed) return section({ title: "Everyday", note: "what you change in a normal week; changes save as you make them", level: 1 }, F.cfgErr ? [empty(`Couldn't read the settings: ${F.cfgErr}`, { kind: "error" }), button("Try again", () => { F.cfgErr = null; ctx.update(); return loadCfg(ctx); }, { size: "s" })] : empty("Reading…", { kind: "loading" }));
  const E = F.ed, up = S.app.setup && S.app.setup.starter, brand = brandBlocks(ctx);
  // Each control saves on its own and sends only its own field; a refusal puts the old value back.
  // key: the box it came from. If full mode ended, the box keeps what was typed and says so beside itself; the next save tries again.
  const save = async (fields, undo, mark, key) => {
    // An answer that couldn't be read: ask what the Hive holds now. Its own numbers settle it; if they can't be read either, the page says it isn't sure.
    const sent = () => post("/api/config", fields).catch(async e => {
      const c = unread(e) && await jget("/api/config").catch(() => null);
      if (!c || !Object.keys(fields).every(k => k in c && same(c[k] || null, fields[k] || null))) throw e;
    });
    if (key) keep("set." + key, String(F.ed[key]));   // before it goes: on the new front page Settings closes with the page, and a save that fails after that has nobody to tell
    try { await sent(); F.lost = false; if (key) { keep("set." + key, null); F.kept[key] = false; } if (mark) { say("hive", ""); flash(mark, ctx.update); } else say("hive", "Saved. The hive uses it within seconds.", "good"); }
    catch (e) {
      if (fullEnded(e)) F.lost = true;   // for the switches too, or this section went from under the message
      if (key && fullEnded(e)) { F.saved[key] = F.was[key]; F.bad[key] = FULL_KEPT; keep("set." + key, String(F.ed[key])); }
      // No network: the typed number stays in the box with the reason beside it, and leaving the box again saves it (WCAG 3.3.1).
      else if (key && unread(e)) { F.saved[key] = F.was[key]; F.bad[key] = "The Hive's answer came back broken, so this may not be saved. What you typed is kept: click in the box, then leave it, to save it again."; keep("set." + key, String(F.ed[key])); }
      else if (key && unreached(e)) { F.saved[key] = F.was[key]; F.bad[key] = "Couldn't reach the Hive, so this wasn't saved. What you typed is kept: click in the box, then leave it, to save once you're back online."; keep("set." + key, String(F.ed[key])); }
      else { undo(); if (key) keep("set." + key, null); say("hive", unread(e) ? UNSAVED : e.message, "bad"); }
    }
    ctx.update();
  };
  const toggle = (label, on, onChange) => [savedMark(label), h("input", { type: "checkbox", role: "switch", class: "switch", "aria-label": label, checked: on, onchange: (e, n) => onChange(n.checked) })];
  const saveMax = () => {
    const was = F.saved.max, v = F.badIn.max ? "?" : String(E.max).trim();   // a number box holding letters reads as empty: that's not "no limit"
    if (v === String(was)) { if (F.kept.max) { F.kept.max = false; keep("set.max", null); } if (F.bad.max) { F.bad.max = ""; ctx.update(); } return; }
    // A bad number stays in the box, marked, with the reason beside it (WCAG 3.3.1); nothing is saved until it's fixed or emptied.
    if (v !== "" && !(Number.isInteger(+v) && +v >= 1 && +v <= 200)) { F.bad.max = "Agents at once is a whole number from 1 to 200, or empty for no limit."; ctx.update(); return; }
    F.bad.max = "";
    F.saved.max = v; F.was.max = was;
    save({ max_agents: v === "" ? null : +v }, () => { E.max = F.saved.max = was; }, "Agents at once", "max");
  };
  const saveBud = () => {
    const was = F.saved.bud, v = F.badIn.bud ? "?" : String(E.bud).trim();   // a number box holding letters reads as empty: that's not "no limit"
    if (v === String(was)) { if (F.kept.bud) { F.kept.bud = false; keep("set.bud", null); } if (F.bad.bud) { F.bad.bud = ""; ctx.update(); } return; }
    if (v !== "" && !(+v > 0 && +v < 10000)) { F.bad.bud = "The most one run may spend is a number of dollars above 0 and under 10,000, or empty for no cap."; ctx.update(); return; }
    F.bad.bud = "";
    F.saved.bud = v; F.was.bud = was;
    save({ max_budget_usd: v === "" ? null : +v }, () => { E.bud = F.saved.bud = was; }, "Budget per run", "bud");
  };
  const saveDay = () => {
    const was = F.saved.day, v = F.badIn.day ? "?" : String(E.day).trim();   // a number box holding letters reads as empty: that's not "no limit"
    if (v === String(was)) { if (F.kept.day) { F.kept.day = false; keep("set.day", null); } if (F.bad.day) { F.bad.day = ""; ctx.update(); } return; }
    if (v !== "" && !(+v > 0 && +v < 100000)) { F.bad.day = "The daily cap is a number of dollars above 0 and under 100,000, or empty for no cap."; ctx.update(); return; }
    F.bad.day = "";
    F.saved.day = v; F.was.day = was;
    save({ max_daily_usd: v === "" ? null : +v }, () => { E.day = F.saved.day = was; }, "Daily cap", "day");
  };
  // E33: how the person wants answers, given to every new chat (the starter adds ~/answer-style.md to each agent's instructions).
  const saveStyle = () => {
    const was = F.saved.style, v = String(E.style).trim();
    if (v === String(was).trim()) { if (F.kept.style) { F.kept.style = false; keep("set.style", null); } if (F.bad.style) { F.bad.style = ""; ctx.update(); } return; }
    F.bad.style = "";
    if (v.length > 2000) { say("hive", "How you want answers fits in 2000 characters.", "bad"); ctx.update(); return; }
    F.saved.style = v; F.was.style = was;
    save({ answer_style: v }, () => { F.saved.style = was; }, "How I want answers", "style");   // a refused save keeps what was typed; the next focus-out tries again
  };
  // E39b (projects/everyday MEMORY.md): what new chats are told about the person. core/memory.py writes ~/memory.md; here it's read, deleted and turned off.
  const mem = F.cfg.memory || {};
  const memSet = async (fields, label) => {
    try { const c = await act("memory", label, () => post("/api/config", fields), ctx.update); if (c && c.memory) F.cfg.memory = c.memory; say("memory", ""); if (fields.memory_on != null) flash("Tell new chats about you", ctx.update); }
    catch (e) { if (fullEnded(e)) F.lost = true; say("memory", e.message, "bad"); loadCfg(ctx); }
    ctx.update();
  };
  const memWhere = i => i.chat === "settings" ? "added in Settings" : i.gone ? "chat deleted" : h("a", { href: threadHref(i.chat) }, i.title || threadTitle(i.chat) || "the chat");
  const memDay = d => { const t = new Date(d + "T12:00:00"); return isNaN(t) ? d : t.toLocaleDateString(undefined, { day: "numeric", month: "short", year: t.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }); };
  const DELETE_SAYS = "Removed: new chats won't be given it. The chat where you said it still has it, and an agent can still find it there.";
  const memN = (mem.items || []).length;
  // The newest five first. What a project's own questions kept (intake.product.…) isn't about the person: it comes last, behind the button.
  const memNew = [...(mem.items || [])].sort((a, b) => String(b.date).localeCompare(String(a.date))), memJob = i => /^intake\.product\./.test(i.text), memFacts = memNew.filter(i => !memJob(i));
  const memRows = F.memAll ? [...memFacts, ...memNew.filter(memJob)] : (memFacts.length ? memFacts : memNew).slice(0, 5);
  const memory = !mem.available ? null : block({ title: "About you", sub: mem.on ? "New chats are given what you told other chats, like \"I'm vegetarian\". A chat says \"Saved to memory\" when it keeps something." : "Off: new chats aren't given these, and nothing new is kept. Turn it on to use them again.",
      key: "memory", actions: toggle("Tell new chats about you", !!mem.on, v => memSet({ memory_on: v }, v ? "Turning this on" : "Turning this off")) },
    memN ? h("ul", { class: "list mem-list", "aria-label": "What new chats are told about you" }, memRows.map(i => h("li", { class: "lr", "data-key": "mem-" + i.id },
      h("div", { class: "lr-in frow fsplit" }, h("span", { class: "mem-t" }, plainFact(i.text), h("span", { class: "lr-s" }, " · ", memDay(i.date), i.how === "asked" ? [" · ", "you asked"] : null, " · ", memWhere(i))),
        h("span", { class: "frow-end" }, button("Delete", () => memSet({ memory_forget: [i.id] }, "Deleting"), { size: "s", kind: "quiet", busy: isBusy("memory"), title: "Delete: " + plainFact(i.text) + (lookA() ? ". " + DELETE_SAYS : "") })))))) :
      h("p", { class: "field-h" }, mem.on ? "Nothing yet. Tell a chat \"remember that…\" and it shows here." : "Nothing kept."),
    F.memAll || memRows.length < memN ? h("div", { class: "lr-more" }, button(F.memAll ? "Show less" : `Show all ${memN}`, () => { F.memAll = !F.memAll; ctx.update(); }, { size: "s", kind: "quiet" })) : null,
    memN && !lookA() ? h("p", { class: "field-h" }, "Delete: " + DELETE_SAYS) : null,
    memN ? h("div", { class: "frow" }, button("Delete all…", () => confirm({ title: "Delete everything about you?", body: [`All ${plural(memN, "line")} go: new chats won't be given any of them. The chats where you said them still have them, as does the Hive's backup, and an agent can still find them there.`],
      ok: "Delete all", kind: "danger", onOk: () => memSet({ memory_forget: "all" }, "Deleting everything about you") }), { size: "s", kind: "danger", busy: isBusy("memory"), title: "Delete everything about you" })) : null,
    msg("memory"));
  const spent = `Spent today: $${fix((+(F.cfg.spend_today || 0)), 2)} at API prices (UTC day). `;
  const starter = async () => {
    say("starter", up ? "Stopping…" : "Starting…");
    try {
      await act("starter", up ? "Stopping the Hive" : "Starting the Hive", async () => {
        await post("/api/starter", { do: up ? "stop" : "start" });
        await new Promise(r => setTimeout(r, up ? 500 : 4000));
        await loadApp();
      }, ctx.update);
      const now = S.app.setup && S.app.setup.starter;
      say("starter", now === up ? (up ? "It hasn't stopped yet." : "It still isn't running. Try once more.") : "", now === up ? "bad" : null);
    } catch (e) { say("starter", e.message, "bad"); }
    ctx.update();
  };
  // R7: the controls you reach for in a normal week first, Stop the Hive as the last of them; what you set up once lives in its own section.
  const everyday = section({ title: "Everyday", note: "what you change in a normal week; changes save as you make them", level: 1, actions: statusLabel(up ? "working" : "ended", up ? "running" : "not running") },
    blocks(
      block({ title: "How I want answers", sub: "Every chat follows this from its next reply, like \"short answers, metric units, no bullet lists\". Saves when you leave the box.", key: "answer-style", actions: savedMark("How I want answers") },
        h("textarea", { class: "input set-style", rows: 6, maxlength: 2000, "aria-label": "How I want answers", placeholder: "Anything every answer should follow", value: E.style, ...invalid("err-style", F.bad.style),
          oninput: (e, n) => { E.style = T.style = n.value; }, onchange: saveStyle, onfocusout: saveStyle }),
        boxErr("style"), keptNote("style")),
      memory,
      // E34 (GAPS row 19): every chat as plain text with its files, in one zip, made by the server (/api/export).
      can("config") ? block({ title: "Download my chats", sub: "Every chat as plain text with its files, in one zip. A big Hive takes a minute.", key: "export",
        actions: button("Download", null, { size: "s", href: "/api/export", icon: "download", title: "Download my chats" }) }) : null,
      projectsBlock(ctx),
      logsBlock(ctx),
      block({ key: "at-once", title: "Agents at once", sub: "Leave it empty for no limit, even when the computer is overloaded. Saves when you leave the box.",
        actions: [savedMark("Agents at once"), input({ type: "number", min: 1, max: 200, placeholder: "no limit", "aria-label": "Agents at once", value: E.max, ...invalid("err-max", F.bad.max), oninput: (e, n) => { E.max = n.value; F.badIn.max = n.validity.badInput; }, onchange: saveMax, onfocusout: saveMax })] },
        boxErr("max"), keptNote("max")),
      // Always on: picking up work that stopped is the Hive's promise, not a switch (the person, 2026-11-08, post 110818074c18). Only the pace is chosen.
      block({ key: "keep-moving", title: "Keep work moving", sub: `${paceSay(E.kpe)}, pick up work that stopped and start work nobody asked for, and sooner once nothing has run for half an hour. It uses your limits.`,
        actions: [h("select", { class: "input", value: E.kpe, "aria-label": "How often to keep work moving", title: "How often to keep work moving",
            onchange: e => { const was = E.kpe, v = +e.target.value; E.kpe = v; save({ keeper_every_s: v }, () => { E.kpe = was; }, "Keep work moving"); } },
            paceOpts(E.kpe).map(([v, label]) => h("option", { value: v }, label)))] }),
      block({ title: up ? "Stop the Hive" : "Start the Hive", sub: up ? "Stopping lets agents finish their turn." : "The Hive isn't running.", key: "starter", actions: button(up ? "Stop the Hive…" : "Start the Hive", () => up ? confirm({ title: "Stop the Hive?", body: ["Agents finish their turn, and nothing new starts until you start it again here."], ok: "Stop the Hive", kind: "danger", onOk: starter }) : starter(), { size: "s", kind: up ? "danger" : "primary", busy: isBusy("starter"), title: up ? "Stop the Hive" : "Start the Hive" }) })),
    msg("starter"), msg("hive"));
  const setOnce = section({ title: "Set once", note: "the name, the model, updates and spending caps; changes save as you make them", level: 1 },
    F.cfg.default_model ? [h("h3", { class: "set-sub", "data-key": "model-h" }, "Model"), modelPart(ctx.update, F.cfg.default_model)] : null,
    blocks(brand[0], brand[1],
      versionBlocks(ctx, save),
      block({ key: "auto-update", title: "Update by itself", sub: F.up && F.up.installed ? "Installs new releases as often as chosen above, keeps your settings and goes back if one fails. When it's off, this page only shows that a new one is out." : "Installs each new release. Keeps your settings and goes back if it fails.",
        actions: toggle("Update by itself", E.au, v => { E.au = v; save({ auto_update: v }, () => { E.au = !v; }, "Update by itself"); }) }),
      block({ key: "budget", title: "Budget per run", sub: E.bud === "" ? "Leave it empty for no cap. A run that reaches the cap (at API prices) stops and says so in its thread." : `Each run stops at $${E.bud}, counted at API prices, and says so in its thread. Applies from each run's next start. Empty the box to remove the cap.`,
        actions: [savedMark("Budget per run"), input({ type: "number", min: 0, step: "any", placeholder: "no cap", "aria-label": "Budget per run in dollars", value: E.bud, ...invalid("err-bud", F.bad.bud), oninput: (e, n) => { E.bud = n.value; F.badIn.bud = n.validity.badInput; }, onchange: saveBud, onfocusout: saveBud })] },
        boxErr("bud"), keptNote("bud")),
      block({ key: "daily-cap", title: "Daily cap", sub: spent + (E.day === "" ? "Leave it empty for no cap. Once a day's spend reaches the cap, no new agents start; running ones finish." : `No new agents start once a day's spend reaches $${E.day}; running ones finish. Empty the box to remove the cap.`),
        actions: [savedMark("Daily cap"), input({ type: "number", min: 0, step: "any", placeholder: "no cap", "aria-label": "Daily cap in dollars", value: E.day, ...invalid("err-day", F.bad.day), oninput: (e, n) => { E.day = n.value; F.badIn.day = n.validity.badInput; }, onchange: saveDay, onfocusout: saveDay })] },
        boxErr("day"), keptNote("day"))),
    msg("brand"), msg("hive"));
  return [everyday, setOnce];
}

// Codex and API keys: same section as Claude, because to the person they're all accounts. With settings.json and config rights they come with the
// settings page; otherwise from /api/accounts, which needs only logins.
function otherAccounts(ctx) {
  const whole = S.app.settings && can("config");
  const acc = whole ? (pageData(ctx.update) || {}).accounts : accountsData(ctx.update);
  if (!acc) return can("logins") ? { rows: [h("div", { class: "blk" }, reading())] } : null;
  const keys = (acc.keys || []).length, codex = (acc.codex.logins || []).length;
  return { note: rootNote(), rows: [h("div", { class: "blk", "data-key": "codex-row" }, codexPart(ctx.update)),
    block({ title: "API keys", sub: keys ? `${plural(keys, "key")} saved, charged per use` : acc.settings_file === false ? "Anthropic, OpenRouter or any Anthropic-compatible API. Charged per use." : "Charged per use. Used only when no Claude or Codex login has room.",
      key: "api-keys", fold: true, open: F.keysOpen ?? keys > 0, onToggle: o => { F.keysOpen = o; } }, keysPart(ctx.update))], codex };
}

// Simple mode's whole Usage page: how full the Claude account's two limits are, and what happens when one fills.
function useSection() {
  const use = simpleOn() && !needsAccount() ? accountUse() : null; if (!use) return null;
  const row = (title, x, word) => x && block({ title, sub: x.back ? `${word} in ${dur(x.back - now())}` : null, state: h("b", null, x.used + "% used"), key: title }, meter({ value: x.used, label: title }));
  return section({ title: "Usage limit", note: "where new work stops", level: 1 },
    h("p", null, "Your Claude account has a weekly limit and a 5-hour limit. When either is used up, your Hive is paused until it refills."),
    blocks(row("This week", use.week, "Refills"), row("These 5 hours", use.five, "Refills")));
}

// Beside Sign in for a Pro or Max login that Claude has turned down, or whose sign-in ends within the week: Claude's sign-in that lasts a year (setup_state's year).
const yearOffer = l => !!(l && l.year) && (!l.signed_in || ((S.live && S.live.logins) || []).some(x => x.name === l.name && endsSoon(x)));
const yearButton = (l, key, ctx) => yearOffer(l) ? button("Sign in for a year", () => startSignin(key, l.name, false, ctx.update, null, true), { size: "s", kind: "quiet" }) : null;
const yearHint = l => yearOffer(l) ? h("p", { class: "field-h", "data-key": "year-hint" }, l.signed_in ? "You can also use the sign-in that lasts a year. With that one your Hive can't always read how much of the account is used, and then it won't stop at your limit." : "If you keep getting signed out, use the sign-in that lasts a year. With that one your Hive can't always read how much of the account is used, and then it won't stop at your limit.") : null;
function loginsSection(ctx) {
  if (!can("logins")) return null;
  const logins = (S.app.setup && S.app.setup.logins) || [], yes = logins.filter(l => l.signed_in).length, out = logins.length - yes;
  const state = !logins.length ? statusLabel("off", "none yet") : out ? statusLabel("out", `${out} not signed in`) : statusLabel("working", "signed in");
  if (simpleOn()) {  // one account, no names for it, and nothing about the machinery
    const on = yes > 0, bad = !on && logins.some(l => l.changed), end = on ? endingLogin() : null, first = logins.find(l => !l.signed_in) || logins[0] || {}, name = (end || first).name || null, yr = end ? logins.find(l => l.name === end.name) : on ? null : first;
    return section({ title: "Accounts", note: "what your agents sign in with", level: 1 }, blocks(block({ title: "Claude", sub: end ? `Sign-in ends ${endDay(end.ends)}` : on ? "Your Hive works through this account." : bad ? CHANGED : "Your Hive works through a paid Claude account. Sign in to yours, and it can start.",
      state: statusLabel(on ? "working" : "out", on ? "signed in" : "not signed in"), key: "claude",
      actions: [yearButton(yr, "login-first", ctx), button(on || bad ? "Sign in again" : "Sign in to Claude Code", () => startSignin("login-first", name, false, ctx.update), { size: "s", kind: on && !end ? "quiet" : "primary" })] },
      yearHint(yr), signinBox("login-first", ctx.update))));
  }
  const other = otherAccounts(ctx) || { rows: [] };
  return section({ title: "Accounts", note: "what your agents sign in with", level: 1 }, other.note,
    blocks(block({ title: "Claude", sub: logins.length ? (out ? `${yes} of ${plural(logins.length, "account")}` : plural(logins.length, "account")) : "a subscription runs the agents", state, key: "claude", fold: true, open: F.acctOpen ?? (out > 0 || !logins.length), onToggle: o => { F.acctOpen = o; } },
      h("p", { class: "field-h" }, "What each has left, pausing it and where it stops are under ", h("a", { href: lookA() ? href("now", "usage") : href("usage") }, "Usage"), "."),
      logins.length ? h("ul", { class: "list" }, logins.map(l => h("li", { class: "lr", "data-key": l.name },
        h("div", { class: "lr-in frow fsplit" }, h("b", null, l.name), l.signed_in ? null : statusLabel("out"),
          h("span", { class: "frow-end" }, yearButton(l, "login-" + l.name, ctx), button(l.signed_in || l.changed ? "Sign in again" : "Sign in", () => startSignin("login-" + l.name, l.name, false, ctx.update), { size: "s", kind: l.signed_in ? "quiet" : null }))),
        changedLine([l]), yearHint(l),
        signinBox("login-" + l.name, ctx.update)))) : null,
      h("form", { class: "frow", onsubmit: e => { e.preventDefault(); if (F.newLogin.trim()) { say("newlogin", null); F.bad.login = ""; startSignin("login-new", F.newLogin.trim(), false, ctx.update, () => { F.newLogin = ""; }); } else { F.bad.login = "Give it a name first, like work."; ctx.update(); } } },
        h("div", { class: "frow-grow", "data-size": "s" }, field("Add another account", input({ placeholder: "a name for it, like work", value: F.newLogin, ...invalid("err-login", F.bad.login), oninput: (e, n) => { F.newLogin = n.value; } }))),
        button("Sign in to it", null, { type: "submit" })),
      fieldErr("err-login", F.bad.login), msg("newlogin"),
      h("p", { class: "field-h" }, S.usage && planUse(S.usage).mode === "order" ? null : "With a second subscription, new agents start on the account that has the most left. ", "You sign in, then your Hive checks that you haven't added that account before and makes one short test run."),
      signinBox("login-new", ctx.update)), other.rows));
}

// ---- with settings.json only: the choices the first run made, to change here ----
// When the sandbox's own check fails, say so in red above the power cards. The words are the check's own (sandbox_check.why); the
// full note, with what to do, stays under Sandbox below.
const sandboxBroken = pg => pg.settings.sandbox !== "bare" && pg.sandbox_check.state === "broken"
  ? h("p", { class: "fmsg", "data-tone": "bad", "data-key": "sandbox-broken", role: "status" }, "The sandbox doesn't work on this machine, so agents don't start. ", pg.sandbox_check.why || "") : null;
function setupSections(ctx) {
  if (!S.app.settings) return [];
  const pg = pageData(ctx.update);
  if (!can("config")) return [];
  return [
    section({ title: "Power and sandbox", level: 1, note: "who decides what agents may do, and what holds them to it; changes save as you make them" }, pg ? [sandboxBroken(pg), powerPart(ctx.update), h("h3", { class: "set-sub", "data-key": "sandbox" }, "Sandbox"), sandboxPart(ctx.update)] : reading()),
    section({ title: "Data sharing", level: 1, note: "what's sent, and whether it is; changes save as you make them" }, pg ? [sharePart(ctx.update, true)] : reading())];
}
const secretsSection = ctx => can("secrets") || secretsLost() ? section({ title: "Secrets", level: 1, note: "send a token to the Hive; it's never shown back" }, h("div", { class: "stack secrets" }, secretParts(ctx))) : null;

// Shops and suppliers (shops.py, GET /api/shops): a signed-in state that was checked in the last 10 minutes, else "Checking…". Read-only.
let shopTimer = null;
async function loadShops(ctx) {
  clearTimeout(shopTimer); shopTimer = null;
  if (!can("logins")) return;
  const turn = F.shopTurn = (F.shopTurn || 0) + 1;
  let got = null, err = null;
  try { got = await jget("/api/shops"); } catch (e) { err = e.message; }
  if (got && !Array.isArray(got.rows)) { err = got.error || "the answer had no list"; got = null; }
  if (turn !== F.shopTurn) return;   // left the screen, or a newer read is under way
  F.shopsErr = err; F.shops = got;   // a failed read drops the old rows: nothing stays green on old news
  ctx.update();
  shopTimer = setTimeout(() => loadShops(ctx), got && got.rows.some(r => r.state === "checking") ? 10000 : 60000);
}
function shopsBlock() {
  if (!can("logins")) return null;
  const R = F.shops, here = ["127.0.0.1", "localhost"].includes(location.hostname);
  if (R && !R.rows.length) return null;   // a Hive with no shops set up (the release has no shops.py): no block
  const row = x => {
    const [key, word] = SHOP_STATE[x.state] || SHOP_STATE.unknown;
    return h("li", { class: "lr conn-row", "data-key": x.id, "data-state": x.state },
      h("div", { class: "lr-in conn-in" },
        h("div", { class: "conn-head" }, h("b", { class: "conn-name" }, x.label), statusLabel(key, word)),
        h("p", { class: "conn-line" }, x.model),
        h("p", { class: "conn-needs muted" }, h("span", { class: "conn-step" }, "The Hive may:"), " ", x.may),
        h("div", { class: "conn-acts" }, x.local && !here ? h("span", { class: "muted" }, "Opens only on the Hive's own computer for now.")
          : h("a", { class: "conn-readme", href: x.url, target: "_blank", rel: "noreferrer noopener", "aria-label": `Open the site for ${x.label}` }, "Open the site"))));
  };
  return block({ title: "Shops and suppliers", sub: "Checked while this page is open." },
    R ? h("ul", { class: "list conn-list" }, R.rows.map(row)) : F.shopsErr ? empty(`Couldn't read the shops: ${F.shopsErr}`, { kind: "error" }) : empty("Reading…", { kind: "loading" }));
}
// ---- Connectors (projects/everyday/CONNECTORS.md, E55): the reach bundle's connectors, one row each, read from GET /api/connectors. ----
// Nothing here turns a connector on: no route runs `conn`, and a two-way one (it talks back into the Hive) has no On at all until it runs
// under a separate account (warden ruling). The only writes are Add/Remove of `reach` (/api/module) and a pasted token (/api/secret).
async function loadConns(ctx, fresh) {
  if (!can("modules")) return;
  try { F.conns = await jget("/api/connectors" + (fresh ? "?fresh=1" : "")); F.connsErr = null; } catch (e) { F.connsErr = e.message; }
  try { F.mcpUrls = await jget("/api/mcp-url"); } catch (e) { F.mcpUrls = null; }
  ctx.update();
  await loadTry(ctx.update);
}
// A connector added by its address (E120a): a remote MCP server, as Claude's custom connectors. The list and mcp.json are dash.py's mcp_url_do;
// the token goes into mcp.json for the agents and is never sent back, so a row says only that it has one.
function mcpUrlBlock(ctx) {
  const M = F.mcpUrls, A = F.mcpAdd ||= { name: "", url: "", token: "" };
  if (!M || !Array.isArray(M.servers)) return null;   // the consumer preview answers without a list (sweep 11-23: "reading length" crashed Settings)
  const run = async (body, key, done) => {
    F.busy[key] = true; ctx.update();
    try { F.mcpUrls = await post("/api/mcp-url", body); if (done) done(); say("mcpurl", body.do === "add" ? "Added. Agents can use it from their next run." : "Removed.", "good"); } catch (e) { say("mcpurl", e.message, "bad"); }
    delete F.busy[key]; ctx.update();
  };
  // E129: the dash runs the server's sign-in and keeps the token for the agents; this tab goes to the server's page and comes back to Settings
  const signin = async name => {
    F.busy["mcpin-" + name] = true; ctx.update();
    try { const r = await post("/api/mcp-url", { do: "signin", name });
      if (r && typeof r.go === "string" && /^https?:\/\//.test(r.go)) { location.href = r.go; return; }
      if (r && r.need_client && typeof r.redirect === "string") F.mcpNeed = { name, redirect: r.redirect, id: "", secret: "" };   // E135: no self-registration
      else say("mcpurl", "The server sent no sign-in page.", "bad"); }
    catch (e) { say("mcpurl", e.message, "bad"); }
    delete F.busy["mcpin-" + name]; ctx.update();
  };
  // E135: the client ID (and secret) of an app the person registered at the server's maker; the secret goes to dash.py and never comes back
  const saveClient = async () => {
    const N = F.mcpNeed; F.busy["mcpcli"] = true; ctx.update();
    try { F.mcpUrls = await post("/api/mcp-url", { do: "client", name: N.name, client_id: N.id.trim(), client_secret: N.secret }); F.mcpNeed = null; delete F.busy["mcpcli"]; return signin(N.name); }
    catch (e) { say("mcpurl", e.message, "bad"); }
    delete F.busy["mcpcli"]; ctx.update();
  };
  const N = F.mcpNeed && M.servers.some(x => x.name === F.mcpNeed.name) ? F.mcpNeed : null;
  // E137: a listed server that doesn't register clients itself carries a short guide for registering the app (mcp-known.json)
  const G = N ? ((M.known || []).find(k => k.guide && M.servers.some(x => x.name === N.name && x.url === k.url)) || {}).guide : null;
  const need = N ? h("form", { class: "mcp-client", onsubmit: e => { e.preventDefault(); saveClient(); } },
    h("p", { class: "muted" }, "This server needs an app you register yourself on its maker's site. Give that app this return address, then paste its client ID here."),
    h("p", null, h("code", null, N.redirect)),
    G ? h("div", { class: "mcp-guide" }, h("ol", null, G.steps.map(t => h("li", null, t))),
      h("p", null, h("a", { href: G.where, target: "_blank", rel: "noreferrer noopener" }, "Open the setup page"))) : null,
    h("div", { class: "frow" },
      h("div", { class: "frow-grow" }, field("Client ID", input({ value: N.id, autocomplete: "off", oninput: (e, n) => { N.id = n.value; } }))),
      h("div", { class: "frow-grow" }, field("Client secret (if it gave one)", input({ type: "password", value: N.secret, autocomplete: "new-password", oninput: (e, n) => { N.secret = n.value; } }))),
      button("Save and sign in", null, { type: "submit", size: "s", kind: "primary", busy: F.busy["mcpcli"] }))) : null;
  const add = () => run({ do: "add", name: A.name.trim(), url: A.url.trim(), token: A.token }, "mcpurl-add", () => { F.mcpAdd = { name: "", url: "", token: "" }; });
  // E132: official servers from mcp-known.json; picking one sends only its id, and one that needs a sign-in goes straight on to it
  const pick = async k => {
    F.busy["mcpk-" + k.id] = true; ctx.update();
    try { F.mcpUrls = await post("/api/mcp-url", { do: "add", known: k.id }); } catch (e) { say("mcpurl", e.message, "bad"); delete F.busy["mcpk-" + k.id]; ctx.update(); return; }
    delete F.busy["mcpk-" + k.id];
    if (k.signin) return signin(k.id);
    say("mcpurl", "Added. Agents can use it from their next run.", "good"); ctx.update();
  };
  const known = Array.isArray(M.known) && M.known.length ? block({ title: "Known servers", sub: "Official servers from the companies that make them. Pick one to add it; one that needs your account takes you to its sign-in page." },
    h("ul", { class: "list mcp-known-list" }, M.known.map(k => h("li", { class: "lr mcp-known-row", "data-key": k.id },
      h("div", { class: "lr-in" }, h("b", null, k.label), " ", h("span", { class: "meta" }, k.guide ? "needs an app you register" : k.signin ? "needs your account" : "no account needed"), h("p", { class: "muted mcp-known-line" }, k.line)),
      k.added ? h("span", { class: "meta" }, "added") : button(k.signin ? "Add and sign in" : "Add", () => pick(k), { size: "s", kind: "quiet", busy: F.busy["mcpk-" + k.id], disabled: M.servers.length >= M.max })))) ) : null;
  return [known, block({ title: "Add a connector by address", sub: "A remote MCP server, like a custom connector in Claude. Your agents can use its tools from their next run, so only add a server you trust." },
    M.servers.length ? h("ul", { class: "list mcp-url-list" }, M.servers.map(x => h("li", { class: "lr mcp-url-row", "data-key": x.name },
      h("div", { class: "lr-in" }, h("b", null, x.name), " ", h("span", { class: "meta mcp-url" }, x.url), x.token ? [" ", h("span", { class: "meta" }, "has a token")] : null, x.client ? [" ", h("span", { class: "meta" }, "has its own app")] : null,
        x.signed === "in" ? [" ", h("span", { class: "meta" }, "signed in")] : x.signed === "lapsed" ? [" ", h("span", { class: "meta" }, "sign-in ended")] : null),
      x.token || x.open ? null : button(x.signed === "in" ? "Sign in again" : "Sign in", () => signin(x.name), { size: "s", kind: x.signed === "lapsed" ? "primary" : "quiet", busy: F.busy["mcpin-" + x.name] }),
      button("Remove", () => confirm({ title: `Remove ${x.name}?`, body: ["Agents stop seeing its tools from their next run."], ok: "Remove", kind: "danger", onOk: () => run({ do: "remove", name: x.name }, "mcpurl-" + x.name) }), { size: "s", kind: "quiet", busy: F.busy["mcpurl-" + x.name] })))) : null,
    need,
    M.servers.length < M.max ? h("form", { class: "mcp-url-add", onsubmit: e => { e.preventDefault(); add(); } },
      h("div", { class: "frow" },
        h("div", null, field("Name", input({ value: A.name, autocomplete: "off", maxlength: 40, placeholder: "tools", oninput: (e, n) => { A.name = n.value; } }))),
        h("div", { class: "frow-grow" }, field("Address", input({ type: "url", value: A.url, autocomplete: "off", placeholder: "https://example.com/mcp", oninput: (e, n) => { A.url = n.value; } })))),
      h("div", { class: "frow" },
        h("div", { class: "frow-grow" }, field("Token (if the server needs one)", input({ type: "password", value: A.token, autocomplete: "new-password", oninput: (e, n) => { A.token = n.value; } }))),
        button("Add", null, { type: "submit", size: "s", kind: "primary", busy: F.busy["mcpurl-add"] }))) : h("p", { class: "muted" }, `${M.max} is the most. Remove one to add another.`),
    msg("mcpurl"))];
}
function connectorsSection(ctx) {
  if (!can("modules")) return null;
  const C = F.conns, F2 = F.connIn ||= {};
  const bundle = async what => {
    F.busy.reach = true; say("conns", what === "add" ? "Adding the connectors…" : "Removing the connectors…"); ctx.update();
    try { await post("/api/module", { do: what, name: "reach" }); say("conns", what === "add" ? "Added the connectors. Each row below says what it still needs." : "Removed.", "good"); /* never the reply's own text: that is the install's output, with this machine's paths */ } catch (e) { say("conns", e.message, "bad"); }
    delete F.busy.reach; await loadConns(ctx, true); loadMods(ctx);
  };
  const paste = async x => {
    const v = (F2[x.name] || "").trim();
    if (!v) { say("conn-" + x.name, "Paste it first.", "bad"); ctx.update(); return; }
    F.busy["conn-" + x.name] = true; ctx.update();
    try { await post("/api/secret", { name: x.secret, value: v }); F2[x.name] = ""; say("conn-" + x.name, "Saved. It can't be shown again.", "good"); } catch (e) { say("conn-" + x.name, e.message, "bad"); }
    delete F.busy["conn-" + x.name]; await loadConns(ctx, true);
  };
  const step = x => x.two_way || x.link || ["usable", "on", "nothing"].includes(x.state) ? null :   // one that runs, or has nothing to turn on, has no step left
    x.can_finish_here ? h("span", { class: "conn-step", "data-tone": "good" }, "Finish here") : h("span", { class: "conn-step" }, "Needs an agent or a terminal");
  const row = x => {
    const [key, word] = CONN_STATE[x.state] || CONN_STATE.off;
    const box = x.secret && !x.two_way && !x.link && can("secrets") && x.state !== "on" && !(x.shared && x.saved);   // a shared secret (Telnyx: the phone line's key) is never replaced from here
    const cal = x.name === "arm-calendar", hook = x.name === "conn-teams" || x.name === "conn-googlechat", sms = x.name === "conn-sms";   // what the paste box asks for
    return h("li", { class: "lr conn-row", "data-key": x.name, "data-state": x.state },
      h("div", { class: "lr-in conn-in" },
        h("div", { class: "conn-head" },
          h("b", { class: "conn-name" }, x.label),
          h("span", { class: "conn-kind meta" }, x.kind === "arm" ? "Let the agent read this" : "Reach you from another app"),
          statusLabel(key, word, { title: CONN_HINT[x.state] })),
        h("p", { class: "conn-line" }, x.line),
        x.state === "on" || (lookA() && !box && !F.how?.[x.name]) ? null : h("p", { class: "conn-needs muted" }, step(x), step(x) && !x.saved ? " " : null, x.saved ? null : x.needs,   // once the key is saved, "needs its key" is no longer so
          lookA() && !box && x.readme ? [" ", h("a", { href: x.readme, target: "_blank", rel: "noreferrer noopener" }, "Full instructions")] : null),
        h("div", { class: "conn-acts" },
          x.link ? button(x.name === "conn-ntfy" ? "Open Phone alerts" : "Open Push notifications", null, { size: "s", href: href("settings", saOn() && x.link === "this-device" ? "notifications" : x.link) }) : null,
          x.state === "on" ? null : lookA() && !box ? h("button", { class: "btn", type: "button", "data-size": "s", "data-kind": "quiet", "aria-expanded": String(!!F.how?.[x.name]), onclick: () => { (F.how ||= {})[x.name] = !F.how[x.name]; ctx.update(); } }, "How to set it up") : x.readme && h("a", { class: "conn-readme", href: x.readme, target: "_blank", rel: "noreferrer noopener" }, "How to set it up")),
        box ? h("form", { class: "frow conn-paste", onsubmit: e => { e.preventDefault(); paste(x); } },
          h("div", { class: "frow-grow" }, field(x.can_finish_here ? "Paste the link" : hook ? "Paste the webhook address" : sms ? "Paste the API key" : "Paste the token", input({ type: "password", autocomplete: "new-password", value: F2[x.name] || "", placeholder: cal ? "https://…/basic.ics" : null, oninput: (e, n) => { F2[x.name] = n.value; } }))),
          button("Save", null, { type: "submit", size: "s", busy: F.busy["conn-" + x.name] })) : null,
        x.shared ? h("p", { class: "conn-shared muted" }, x.saved ? "Its key is saved. The phone line uses the same key, so it isn't changed from here: use Secrets." : "The phone line uses this key too: saving it here changes the phone line's key.") : null,
        msg("conn-" + x.name)));
  };
  // Off, and nothing on this page turns it on: such rows wait in a closed fold, not among the ones that work
  const shut = x => ["off", "two_way", "ready"].includes(x.state) && !x.link && !x.can_finish_here;
  const body = () => !C.installed
    ? block({ title: "Connect other apps", sub: "Set up phone alerts with ntfy, Gotify or web push, and let agents read a calendar, feeds or Home Assistant. Chat apps like Telegram need a separate account first. Each stays off until you set it up.",
        actions: button("Add", () => bundle("add"), { size: "s", kind: "primary", busy: F.busy.reach }) },
        h("p", { class: "muted mod-none" }, "A module's code runs with the same rights as your agents, so only add ones you trust."))
    : [h("ul", { class: "list conn-list" }, C.rows.filter(x => !shut(x)).map(row)),
       C.rows.some(shut) ? section({ title: "Can't be turned on here", summary: String(C.rows.filter(shut).length), fold: true, key: "conn-shut" }, h("ul", { class: "list conn-list" }, C.rows.filter(shut).map(row))) : null,
       C.removable ? h("div", { class: "lr-more" }, button("Remove the connectors", () => confirm({ title: "Remove every connector?", body: ["They all come off this Hive, with any that are on. You can add them back from this page."], ok: "Remove", kind: "danger", onOk: () => bundle("remove") }), { size: "s", kind: "quiet", busy: F.busy.reach })) : null];
  return section({ title: "Connectors", level: 1, note: "other apps that can reach you, or that the agent can read" },
    shopsBlock(),
    Buy && can("logins") ? Buy.sitesPart(ctx.update) : null,   // any site, signed in for `web` (ui/shop_signin.js sitesBlock)
    msg("conns"),   // above the list: after Add the line shows where the person is looking, not under 24 rows
    C == null ? (F.connsErr ? [empty(`Couldn't read the connectors: ${F.connsErr}`, { kind: "error" }), button("Try again", () => { F.connsErr = null; ctx.update(); return loadConns(ctx, true); }, { size: "s" })] : empty("Reading…", { kind: "loading" })) : body(),
    mcpUrlBlock(ctx),
    tryBlock(ctx.update));
}

function modulesSection(ctx) {
  if (!can("modules")) return null;
  const act = async (what, name) => {
    F.busy[name] = true; say("skills", null); say("mods", (what === "add" ? "Adding " : "Removing ") + name + "…"); ctx.update();
    try { await post("/api/module", { do: what, name }); const sk = ((F.mods || []).find(x => x.name === name) || {}).skills || [];
      say("mods", what === "add" ? `Added ${name}.` + (sk.length ? ` ${sk.length === 1 ? "Its skill" : "Its skills"} ${sk.map(k => k.name).join(", ")} ${sk.length === 1 ? "is" : "are"} ready for your agents from their next run.` : " Agents can use it from their next run.") : `Removed ${name}.`, "good"); /* never the reply's own text: it is the install's output, with this machine's paths (E203) */ } catch (e) { say("mods", e.message, "bad"); }
    delete F.busy[name]; await loadMods(ctx);
  };
  const about = x => x.about.replace(/`/g, "") + (x.needs ? ` Needs ${x.needs}.` : "");
  const WHERE = { github: "On GitHub", git: "In a Git repository elsewhere", local: "Only on this machine" };
  const slackBtn = () => button(F.slack ? "Close" : "Set up", () => { F.slack = F.slack ? null : { step: 1, bot: "", app: "", channel: "" }; ctx.update(); }, { size: "s", kind: F.slack ? "quiet" : null });
  const end = (x, inBrowse) => {
    if (x.name === "dash") return h("span", { class: "meta" }, "this app");
    if (x.name === "my-skills") return h("span", { class: "meta" }, "your skills are under Skills"); // removing it whole would delete every skill you added
    if (x.name === "slack-door" && built("slack-door") && !(S.app.slack_door || {}).connected) return slackBtn();
    if (x.name === "slack-door" && built("slack-door")) return h("span", { class: "mod-end" }, // connected: say where it answers, so a reload shows Slack is on
      h("span", { class: "meta" }, "Connected to " + (S.app.slack_door.channel || "Slack")), " ",
      S.app.slack_door.problem ? h("span", { class: "meta mod-problem", "data-tone": "bad", title: "Disconnect, then Set up again with new tokens." }, "but " + S.app.slack_door.problem.split(": ")[0] + ": Disconnect, then Set up again") : null, // a token revoked in Slack after Connect
      S.app.slack_door.problem ? " " : null,
      button("Disconnect", () => confirm({ title: "Disconnect Slack?", body: ["The Hive stops answering in Slack and deletes its two Slack tokens from this computer. You can connect again from this row."], ok: "Disconnect", kind: "danger", onOk: async () => {
        F.busy["slack-door"] = true; ctx.update();
        try { const r = await post("/api/slack-door", { do: "disconnect" }); S.app.slack_door = { connected: r.connected, channel: r.channel }; F.slack = null; say("mods", r.said, "good"); } catch (e) { say("mods", e.message, "bad"); }
        delete F.busy["slack-door"]; ctx.update(); } }), { size: "s", kind: "quiet", busy: F.busy["slack-door"] }));
    if (x.state === "installed" && x.default) return h("span", { class: "meta" }, "comes with the Hive");
    if (x.state === "installed" && inBrowse) return h("span", { class: "meta" }, "installed");
    return x.state === "installed"
      ? button("Remove", () => confirm({ title: `Remove ${x.name}?`, body: ["It comes off this Hive. You can add it back from this page."], ok: "Remove", kind: "danger", onOk: () => act("remove", x.name) }), { size: "s", busy: F.busy[x.name] })
      : button(F.busy[x.name] ? "Adding…" : "Add", () => act("add", x.name), { size: "s", busy: F.busy[x.name], cls: "btn-says" });   // E203d: the word while it installs, not only a spinner
  };
  const row = (x, inBrowse) => h("li", { class: "lr", "data-key": x.name },
    h("div", { class: "lr-in mod-row" },
      h("b", { class: "mod-name" }, x.repo ? h("a", { href: x.repo, target: "_blank", rel: "noreferrer noopener" }, x.name) : x.name),
      h("span", { class: "muted mod-about" },
        h("span", { class: "mod-line" }, h("span", { class: "mod-one" }, about(x)), infoButton("About " + x.name, about(x))),
        (x.skills || []).length ? h("span", { class: "mod-skills", "data-key": "skills" }, (x.skills.length === 1 ? "Brings the skill " : "Brings the skills "), x.skills.map((k, i) => [i ? ", " : null, h("b", { title: k.about || null }, k.name)]), x.skills.length === 1 && x.skills[0].about ? ": " + x.skills[0].about : null) : null,   // E203d: what a module adds, in the word the chat apps use
        x.source === "own" ? h("span", { class: "mod-where" }, WHERE[x.where] || WHERE.local) : null),
      end(x, inBrowse)));
  const list = (rows, inBrowse) => h("ul", { class: "list" }, rows.map(x => row(x, inBrowse)));
  // E203f: every skill in one place, the way the chat apps list skills: what it is for, which module brings it, and a switch for an
  // installed one (off takes it out of the agents' skills folder and keeps the module; /api/module skill-off|skill-on, dash.py skill_switch).
  const flip = async (x, k, on) => {
    const key = x.name + "/" + k.name; F.busy[key] = true; say("mods", null); ctx.update();
    try { await post("/api/module", { do: on ? "skill-on" : "skill-off", name: x.name, skill: k.name }); say("skills", on ? `The ${k.name} skill is on: agents can use it from their next run.` : `The ${k.name} skill is off: agents won't use it from their next run. The ${x.name} module stays added.`, "good"); }
    catch (e) { say("skills", e.message, "bad"); }
    delete F.busy[key]; await loadMods(ctx);
  };
  // E203h (GAPS row 16): a skill of the person's own, the way the chat apps let you make one: a short form (name, what it's for, the
  // steps) or an uploaded SKILL.md. dash.py skill_new writes it into the my-skills module and links it for every login.
  const cap = t => t ? t[0].toUpperCase() + t.slice(1) : t;
  const mkSkill = async body => {
    F.busy.newSkill = true; say("mods", null); say("skills", "Adding the skill…"); ctx.update();
    try { const r = await post("/api/module", { do: "skill-new", ...body }); say("skills", r.said + ".", "good"); F.newSkill = null; }
    catch (e) { say("skills", cap(e.message) + (/[.!?]$/.test(e.message) ? "" : "."), "bad"); }
    delete F.busy.newSkill; await loadMods(ctx);
  };
  const upload = async file => {
    if (!file) return;
    if (file.size > 100000) { say("skills", "That file is over 100 KB; a SKILL.md is a page of steps.", "bad"); ctx.update(); return; }
    await mkSkill({ text: await file.text() });
  };
  const NS = F.newSkill;
  const newSkillForm = () => h("form", { class: "mod-newskill", "data-key": "new-skill", onsubmit: e => { e.preventDefault(); mkSkill({ skill_name: NS.name.trim(), about: NS.about.trim(), steps: NS.steps }); } },
    h("h4", { class: "mod-gt" }, "New skill"),
    field("Name", input({ placeholder: "trip-planner", maxlength: 64, autocomplete: "off", spellcheck: false, value: NS.name, oninput: (e, n) => { NS.name = n.value; } }), "Short and lowercase, with hyphens between words, like trip-planner."),
    field("What it's for", input({ placeholder: "Plan a trip: dates, budget and who's going", maxlength: 1024, value: NS.about, oninput: (e, n) => { NS.about = n.value; } }), "Agents read this to decide when to use it."),
    field("Steps", h("textarea", { class: "input", rows: 6, maxlength: 100000, placeholder: "1. Ask where, when and the budget.\n2. …", value: NS.steps, oninput: (e, n) => { NS.steps = n.value; } }), "What the agent should do, in order."),
    h("div", { class: "frow" }, button(F.busy.newSkill ? "Adding…" : "Add skill", null, { type: "submit", kind: "primary", size: "s", busy: F.busy.newSkill, cls: "btn-says" }),
      button("Cancel", () => { F.newSkill = null; ctx.update(); }, { size: "s", kind: "quiet" })));
  const skillTools = () => NS ? newSkillForm() : h("div", { class: "lr-more mod-skill-tools" },
    button("New skill", () => { F.newSkill = { name: "", about: "", steps: "" }; say("skills", null); ctx.update(); }, { size: "s" }),
    h("input", { type: "file", accept: ".md,text/markdown,text/plain", hidden: true, class: "skill-pick", onchange: (e, n) => { upload(n.files[0]); n.value = ""; } }),
    button("Upload a skill (SKILL.md)", (e, n) => n.parentNode.querySelector(".skill-pick").click(), { size: "s", kind: "quiet", busy: F.busy.newSkill }));
  const delSkill = k => confirm({ title: `Delete the ${k.name} skill?`, body: ["You added it on this Hive, so this deletes its file too. Agents stop using it from their next run."], ok: "Delete", kind: "danger", onOk: async () => {
    F.busy["my-skills/" + k.name] = true; say("mods", null); ctx.update();
    try { const r = await post("/api/module", { do: "skill-delete", skill: k.name }); say("skills", r.said + ".", "good"); } catch (e) { say("skills", cap(e.message), "bad"); }
    delete F.busy["my-skills/" + k.name]; await loadMods(ctx); } });
  const skillRow = (x, k) => h("li", { class: "lr", "data-key": "skill:" + k.name, "data-off": k.off ? "" : null },
    h("div", { class: "lr-in mod-row" },
      h("b", { class: "mod-name" }, k.name),
      h("span", { class: "muted mod-about" },
        h("span", { class: "mod-line" }, h("span", { class: "mod-one" }, k.about || "A skill your agents can use.")),
        h("span", { class: "mod-where" }, x.name === "my-skills" ? "Added by you" : (x.state === "installed" ? "From the " : "Comes with the ") + x.name + " module" + (x.state === "installed" ? "" : ", not added yet"))),
      h("span", { class: "mod-acts" }, x.name === "my-skills" ? button("Delete", () => delSkill(k), { size: "s", busy: F.busy["my-skills/" + k.name] }) : null,
      x.state === "installed"
        ? h("label", { class: "mod-sw" }, h("input", { type: "checkbox", role: "switch", class: "switch", checked: !k.off, disabled: !!F.busy[x.name + "/" + k.name], "aria-label": (k.off ? "Turn on " : "Turn off ") + k.name, onchange: (e, n) => flip(x, k, n.checked) }), k.off ? "Off" : "On")
        : button(F.busy[x.name] ? "Adding…" : "Add", () => act("add", x.name), { size: "s", busy: F.busy[x.name], cls: "btn-says" }))));
  const group = (key, title, note, ...body) => h("div", { class: "mod-group", "data-group": key }, h("h3", { class: "mod-gt" }, title, note ? h("span", { class: "mod-gn" }, note) : null), body);
  // A link to one module's row (#settings/modules/<name>, F.goRow from render): once the list is read, open the full list if the row
  // is only there, and scroll the row into view, so a link to the Slack row shows its "Set up" with no press.
  if (F.goRow && F.mods) {
    const name = F.goRow; F.goRow = null;
    if (F.mods.some(x => x.name === name && x.source !== "own" && x.state !== "installed" && !x.recommended)) F.browse = true;
    setTimeout(() => { const el = document.querySelector(`.set-s li[data-key="${CSS.escape(name)}"]`); if (el) el.scrollIntoView({ block: "center" }); }, 0);
  }
  if (F.goAt && F.mods && (F.conns || F.connsErr)) {   // both lists are in, so the place no longer moves
    const at = F.goAt; F.goAt = null;
    setTimeout(() => { const el = document.querySelector(at); if (el) el.scrollIntoView({ block: at.startsWith(".mod") ? "start" : "center" }); }, 0);
  }
  const shelves = () => {
    const pub = F.mods.filter(x => x.source !== "own"), own = F.mods.filter(x => x.source === "own");
    const have = pub.filter(x => x.state === "installed"), rec = pub.filter(x => x.recommended && x.state !== "installed");
    const q = (F.modQ || "").trim().toLowerCase(), shown = pub.filter(x => !q || (x.name + " " + x.about + " " + (x.skills || []).map(k => k.name + " " + k.about).join(" ")).toLowerCase().includes(q));
    const skills = F.mods.flatMap(x => (x.skills || []).map(k => [x, k])).sort((a, b) => (b[0].state === "installed") - (a[0].state === "installed") || a[1].name.localeCompare(b[1].name));
    return [
      group("installed", "Installed", null, have.length || own.length ? [have.length ? list(have) : null, own.length ? list(own) : null] : empty("None installed yet.")),
      group("skills", "Skills", "what your agents know how to do; turn one off to keep agents from using it, or write your own",
        skills.length ? h("ul", { class: "list" }, skills.map(([x, k]) => skillRow(x, k))) : h("p", { class: "muted mod-none" }, "No skills yet."), msg("skills"), skillTools()),
      group("available", "Available", null,
        rec.length ? list(rec) : h("p", { class: "muted mod-none" }, "You have everything we recommend."),
        h("div", { class: "lr-more" }, button(F.browse ? "Hide the full list" : `Browse all ${pub.length} public modules`, () => { F.browse = !F.browse; ctx.update(); }, { size: "s", kind: "quiet" })),
        F.browse ? h("div", { class: "mod-browse" },
          field("Filter", input({ placeholder: "Name or what it does", value: F.modQ || "", oninput: (e, n) => { F.modQ = n.value; ctx.update(); } })),
          shown.length ? list(shown, true) : empty("No module matches that.")) : null,
        h("form", { class: "frow", onsubmit: e => { e.preventDefault(); if (F.url.trim()) act("add", F.url.trim()); else { say("mods", "Paste the module's Git URL first.", "bad"); ctx.update(); } } },
          h("div", { class: "frow-grow" }, field("Add from a Git URL", input({ placeholder: "Git URL of a module", value: F.url, oninput: (e, n) => { F.url = n.value; } }))),
          button("Add", null, { type: "submit", busy: F.busy[F.url.trim()] })),
        h("p", { class: "muted mod-none" }, "A module's code runs with the same rights as your agents, so only add ones you trust.")),
    ];
  };
  return section({ title: lookA() ? "Skills and modules" : "Modules", name: "Modules", level: 1, note: "tools and skills your agents can use" },   // look A: the sidebar's Modules is the modules' pages, so this tab says what it holds (two links named Modules went to two places)
    F.mods == null ? (F.modsErr ? [empty(`Couldn't read the modules: ${F.modsErr}`, { kind: "error" }), button("Try again", () => { F.modsErr = null; ctx.update(); return loadMods(ctx); }, { size: "s" })] : empty("Reading…", { kind: "loading" })) : [F.modsErr ? staleNote("Couldn't refresh the modules, so this shows what it read last. It keeps trying.") : null, F.mods.length ? shelves() : empty("No modules listed.")],
    F.slack ? slackSetup(ctx) : null,
    msg("mods"));
}

// ---- The Slack door, set up from here instead of a file: POST /api/slack-door {bot_token, app_token, channel} (dash.py slack_door_connect). ----
const MANIFEST = `display_information:
  name: Hive
features:
  bot_user:
    display_name: Hive
  app_home:
    messages_tab_enabled: true
    messages_tab_read_only_enabled: false
oauth_config:
  scopes:
    bot: [chat:write, reactions:write, channels:history, groups:history, im:history, channels:read, groups:read, im:read, im:write, users:read, files:read, files:write]
settings:
  event_subscriptions:
    bot_events: [message.channels, message.groups, message.im]
  socket_mode_enabled: true`;
function slackSetup(ctx) {
  const Z = F.slack, step = (n, title, ...body) => h("li", { class: "sl-step", "data-on": Z.step === n ? "" : null, "data-done": Z.step > n ? "" : null },
    h("b", null, title), Z.step === n ? body : Z.step > n ? h("span", { class: "meta" }, "done") : null);
  const connect = async () => {
    if (Z.busy) return; Z.busy = true; ctx.update();
    try { const r = await post("/api/slack-door", { bot_token: Z.bot.trim(), app_token: Z.app.trim(), channel: Z.channel.trim() }); say("slack", r.channel && r.channel[0] === "#" ? `${r.said} Post in ${r.channel} to test it: an agent answers there.` : r.said, "good"); Z.step = 4; Z.bot = Z.app = ""; loadApp().catch(() => {}); }
    catch (e) { say("slack", e.message, "bad"); }
    Z.busy = false; ctx.update();
  };
  return h("div", { class: "signin slk", "data-key": "slack" },
    h("p", null, h("b", null, "Reach the Hive from Slack")),
    h("p", { class: "field-h" }, "You make a small Slack app of your own, so messages go only between your Slack and this computer. You write to it in its Messages tab, or in a channel."),
    h("ol", { class: "sl-steps" },
      step(1, "Make the Slack app", h("p", { class: "field-h" }, "Slack's page opens with this app text filled in: pick your workspace, then Next and Create. If the box is empty, choose From a manifest and paste this:"),
        h("div", { class: "sl-man" }, h("pre", null, MANIFEST), copyButton(MANIFEST)),
        h("div", { class: "frow" }, h("a", { class: "btn", href: "https://api.slack.com/apps?new_app=1&manifest_yaml=" + encodeURIComponent(MANIFEST), target: "_blank", rel: "noopener noreferrer" }, "Open Slack's app page"), button("Done", () => { Z.step = 2; ctx.update(); }, { kind: "primary" }))),
      step(2, "Paste its two keys", h("p", { class: "field-h" }, "Install the app to your workspace. Then copy the Bot token (OAuth & Permissions, starts xoxb-) and make an App token with connections:write (Basic Information, starts xapp-)."),
        h("div", { class: "fgrid" },
          field("Bot token", input({ placeholder: "xoxb-…", autocomplete: "off", spellcheck: "false", value: Z.bot, oninput: (e, n) => { Z.bot = n.value; } })),
          field("App token", input({ placeholder: "xapp-…", autocomplete: "off", spellcheck: "false", value: Z.app, oninput: (e, n) => { Z.app = n.value; } }))),
        h("div", { class: "frow" }, button("Next", () => { if (/^xoxb-/.test(Z.bot.trim()) && /^xapp-/.test(Z.app.trim())) { say("slack", ""); Z.step = 3; } else say("slack", "The bot token starts xoxb- and the app token xapp-.", "bad"); ctx.update(); }, { kind: "primary" }))),
      step(3, "Pick the channel", field("Channel (optional)", input({ value: Z.channel, placeholder: "empty: talk to the app directly", oninput: (e, n) => { Z.channel = n.value; } }), "Leave it empty to write to the app in Slack's Messages tab. If others share your Slack, type your name as Slack shows it. For a #channel, /invite @Hive in it first: everyone there can direct this Hive."),
        h("div", { class: "frow" }, button("Connect", connect, { kind: "primary", busy: Z.busy }), button("Back", () => { Z.step = 2; ctx.update(); }, { kind: "quiet" })))),
    msg("slack"));
}

// E377: Share links. Every link this Hive keeps (share_links.py, /api/share-links with no thread): the chats' and the pages shared on
// their own, a file's too, made in no chat. Each says what it opens, who may open it, when it was made and how often it was opened, with
// Copy and Turn off; a chat's snapshot made since links remember what was removed (remade) gets Update link, the same address showing
// the chat as it is now. A page's own link is updated from its Share dialog, where the page is. Turn off all ends every one, after a confirm.
const SH = { links: null, err: null, base: "", any: "", turn: 0, say: {} };   // say: each row's last result line by id, kept across re-renders
async function loadShares(ctx) {
  if (!can("config")) return;
  const turn = ++SH.turn;
  try { const r = await jget("/api/share-links"); if (turn !== SH.turn) return; SH.links = Array.isArray(r?.links) ? r.links : []; SH.base = okBase(r?.base); SH.any = okBase(r?.base_anyone); SH.err = null; }
  catch (e) { if (turn !== SH.turn) return; SH.err = e.message; }
  ctx.update();
}
function shareRow(l, ctx) {
  const url = linkUrl(l, SH.base, SH.any), named = l.kind === "people" || l.kind === "chat", said = h("p", { class: "sh-said", role: "status" }, SH.say[l.id] || "");
  // a chat link opens the whole chat, not one page, and keeps up with it: the list says so, as the Share dialog does when it is made (design pass 12-15 #14)
  const who = (l.what === "page" ? tr("This page only") + " · " : "") + (l.kind === "chat" ? tr("Live chat: ") + (l.emails || []).join(", ") + (l.what === "page" ? "" : " · " + tr("opens the whole chat, as it goes on")) : l.kind === "people" ? tr("Only: ") + (l.emails || []).join(", ") : tr("Anyone with the link"))
    + (!SH.base && isHere() && (named || !SH.any) ? " · " + tr(SH.any ? NAMED_NOTE : HERE_NOTE) : "");   // a loopback link reaches no one else: say so where the link is listed, as the Share dialog does
  const when = tr("Made") + " " + ago((l.made_at || 0) * 1000) + (l.updated_at ? " · " + tr("updated") + " " + ago(l.updated_at * 1000) : "") + ` · ${tr("opened")} ${l.opened || 0}×`;
  // Turn off can't be undone, so it asks first, as Turn off all does; focus then goes to the row that took its place (the button went with its row)
  const off = () => confirm({ title: "Turn off this link?", body: ["It stops working for everyone who has it. This can't be undone; Share makes a new one."], ok: "Turn off", kind: "danger",
    onOk: async () => { await post("/api/share-unlink", { id: l.id }); SH.links = (SH.links || []).filter(x => x.id !== l.id); delete SH.say[l.id]; ctx.update();
      setTimeout(() => { const n = document.querySelector("#main .sh-set-row, #main .sh-none"); if (n) { n.tabIndex = -1; n.focus(); } }, 0); } });
  // Copy is a labelled button that says in the row's status line whether it copied (the bare ⧉ said nothing to a screen reader)
  // the word goes in SH.say, as Update's does: a redraw morphs the live row, so this row's own said may no longer be the one on the page
  const say = t => { SH.say[l.id] = said.textContent = t; ctx.update(); setTimeout(() => { if (SH.say[l.id] === t) { delete SH.say[l.id]; ctx.update(); } }, 5000); };
  const copy = () => copyText(url).then(() => say(tr("Copied")), e => say(e.message));
  // Update puts the chat as it is now behind the link, leaving out what was removed when it was made; anything written since shows too
  const upd = () => confirm({ title: "Update this link?", body: ["Whoever has the link will see the chat as it is now, new messages included. Messages you removed when you made it stay out."], ok: "Update link",
    onOk: async () => { await updateLink(l, {}, said); SH.say[l.id] = said.textContent; loadShares(ctx); } });
  return h("li", { class: "sh-set-row", "data-key": "share-" + l.id, "data-id": l.id },
    h("div", null, h("b", { "data-content": "" }, l.title || "Untitled"), " · ", l.thread ? h("span", { class: "meta", "data-content": "" }, titled(threadTitle(l.thread))) : h("span", { class: "meta" }, "Made outside a chat")),
    h("p", { class: "meta" }, who, " · ", when),
    h("code", { class: "sh-set-url" }, url),
    h("div", { class: "sh-link-a" },
      button("Copy", copy, { size: "s", title: "Copy the link" }),
      l.remade ? button("Update link", upd, { size: "s", title: "Same link, the chat as it is now" }) : null,
      button("Turn off", off, { size: "s", kind: "quiet", title: "The link stops working for everyone" })),
    l.what === "page" ? h("p", { class: "meta" }, "To update it, open the page and choose Share.") : l.kind !== "chat" && !l.remade ? h("p", { class: "meta" }, "Made before links could be updated: make a new one to update.") : null,
    said);
}
function sharesSection(ctx) {
  if (!can("config")) return null;
  const L = SH.links;
  const all = () => confirm({ title: "Turn off every share link?", body: ["Every link stops working for everyone who has it. This can't be undone; Share makes new ones."], ok: "Turn off all", kind: "danger",
    onOk: async () => { await post("/api/share-unlink", { all: true }); SH.links = []; SH.say = {}; ctx.update();
      // the button is gone with the list: focus goes to what took its place, so a keyboard or screen reader isn't left on nothing
      setTimeout(() => { const n = document.querySelector("#main .sh-none"); if (n) { n.tabIndex = -1; n.focus(); } }, 0); } });
  const info = "Links made with Share in a chat or on a page. A link shows the page as it was when made, until you update it; turning it off deletes it.";
  // look A shows this section under its own part heading without the section's "i" (kids() drops .sec-h), so the sentence is shown as text there
  return section({ title: "Share links", key: "share-links", info },
    lookA() ? h("p", { class: "meta sh-info", "data-key": "share-info" }, info) : null,
    L == null ? (SH.err ? h("p", { class: "meta", role: "status" }, "Couldn't read the share links:", " ", SH.err) : waiting()) :
    !L.length ? Object.assign(empty("No share links yet. Use Share in a chat or on a page to make one."), { className: "empty sh-none" }) :
    [SH.err ? h("p", { class: "meta", role: "status" }, "Couldn't read the share links again:", " ", SH.err) : null,
      !SH.base && !SH.any && isHere() && S.app.outside ? h("p", { class: "meta", "data-key": "share-setup" }, addressLink()) : null,
      h("ul", { class: "sh-set", "aria-label": "Share links" }, L.map(l => shareRow(l, ctx))),
      h("div", { class: "sh-link-a" }, button("Turn off all", all, { size: "s", kind: "danger", title: "Every link stops working" }))]);
}

// E461: the same with no domain, over Tailscale Funnel (share_funnel.py). The app opens a small server of its own on this computer, for the pages behind
// links for anyone and nothing else; the one command that puts it on the internet is the owner's to run. Only on the machine itself (route local).
async function loadFun(ctx) {
  if (S.app.route !== "local" || !S.app.outside || !can("config")) return;
  F.funWait = true; ctx.update();
  try { F.fun = await jget("/api/share-funnel"); } catch (e) { F.fun = { failed: e.message, links: [], others: [] }; }
  F.funWait = false; ctx.update();
  if (!F.fun.failed && (F.fun.state === "on") !== !!SH.any) loadShares(ctx);   // the links were read before Tailscale's answer changed: read them again, or the line above still says Off
}
async function turnFun(ctx, on) {
  try {
    F.fun = await act("share-funnel", on ? "Turning on share links over Tailscale" : "Turning off share links over Tailscale", () => post("/api/share-funnel", on ? { on, seen: F.fun.links.map(l => l.id) } : { on }), ctx.update);
    say("fun", on ? "" : "Off. Your links no longer open from the internet.", "good"); loadShares(ctx);
  } catch (e) { await loadFun(ctx); say("fun", e.message, "bad"); }
  ctx.update();
}
// what closes a public address: its command, or, started without --bg, the terminal it runs in
const closeWith = off => off ? cmd(off) : h("p", { class: "field-h" }, "It was started in a terminal on this computer: press Ctrl+C there.");
function funPart(ctx) {
  const V = F.fun, p = (...t) => h("p", null, ...t);
  if (!V) { if (!F.funWait) setTimeout(() => { if (!F.fun && !F.funWait) loadFun(ctx); }, 0); return p("Checking Tailscale…"); }   // a reload on this page enters it before the app has said what it may do
  const s = V.state, busy = isBusy("share-funnel"), may = s === "off" || s === "closing";
  const drop = l => async () => { try { await post("/api/share-unlink", { id: l.id }); } catch (e) { say("fun", e.message, "bad"); } loadShares(ctx); return loadFun(ctx); };
  return h("div", { class: "tail", "data-key": "share-funnel", "data-state": V.failed ? "failed" : s },
    V.failed ? p("Couldn't check Tailscale here: ", V.failed) : [
      V.warn ? [p("Your whole app is open to the internet over Tailscale, not only shared pages, at", " ", h("b", { class: "mono", "data-content": "" }, V.warn.at), ". ", "Close that address, then check again."), closeWith(V.warn.off)] : null,
      s === "none" && V.setup ? [p("Tailscale can give links for anyone a free address. The people you send a link to don't need Tailscale. Only shared pages open there, never the rest of your Hive."), placeSetup(V)]
      : s === "none" ? [p("Tailscale can give links for anyone a free address. Install it on this computer and sign in. The people you send a link to don't need it."),
          h("a", { class: "btn", "data-size": "s", href: "https://tailscale.com/download", target: "_blank", rel: "noreferrer" }, "Get Tailscale")]
      : s === "busy" ? p(V.on ? "Something else on this computer uses that Tailscale address now, so your links don't open. Close it, or turn this off." : "Tailscale already uses both addresses this could have (ports 8443 and 10000) for something else. Free one, then check again.")
      : s === "taken" ? [p("Another program on this computer has the port your links use, so they don't open. Turn this off and close the address."), V.off || V.fg ? closeWith(V.off) : null]
      : s === "run" ? [p("Run this command in a terminal on this computer, then check again. It opens the address on the internet. The first time, it may show a link to allow Funnel: open it and agree."), cmd(V.cmd)]
      : s === "on" ? [p("New links for anyone use", " ", h("b", { class: "mono", "data-content": "" }, "https://" + V.host)), p("A new address can take up to 10 minutes to open for other people."), V.others.length ? p("Something else answers on the same address too:", " ", h("span", { class: "mono", "data-content": "" }, V.others.join(", "))) : null]
      : null,
      s === "closing" ? [p("To close the address too, run this in a terminal on this computer:"), closeWith(V.off), h("p", { class: "field-h" }, "Until then your Hive keeps the address and shows nothing there.")] : null,
      placeNote(V, V.warn?.off || s === "run" || V.off && (s === "closing" || s === "taken")),
      s === "off" ? [p("Tailscale can give links for anyone a free address. The people you send a link to don't need Tailscale. Only shared pages open there, never the rest of your Hive."),
        p("Strangers can see the address in a public list, with this computer's Tailscale name in it:", " ", h("b", { class: "mono", "data-content": "" }, V.host))] : null,
      may && V.links.length ? [p("Once this is on, these links open for anyone on the internet who has them. Turn off any you don't want open."),
        h("ul", { class: "sh-set", "aria-label": "Links for anyone" }, V.links.map(l => h("li", { class: "sh-set-row", "data-key": "fun-" + l.id }, h("b", { "data-content": "" }, l.title || "Untitled"), " ", h("span", { class: "meta" }, tr("Made") + " " + ago((l.made_at || 0) * 1000)), " ", button("Turn off", drop(l), { size: "s", kind: "quiet", title: "The link stops working for everyone" }))))] : null],
    h("div", { class: "blk-a" },
      may && !V.warn ? button("Turn on", () => turnFun(ctx, true), { size: "s", kind: s === "off" ? "primary" : null, disabled: busy || F.funWait }) : null,
      V.on ? button("Turn off", () => turnFun(ctx, false), { size: "s", disabled: busy }) : null,
      button("Check again", () => { say("fun", ""); loadShares(ctx); return loadFun(ctx); }, { size: "s", disabled: busy || F.funWait })),
    msg("fun"));
}

// E455: the public address share links use. /s/ID and /si/ID need Access applications of their own in Cloudflare, made by the person; this part
// says how and takes their audience tags (share_aud). It opens nothing itself, and it saves alone, so a half-typed sign-in rule can't go with it.
function shareAddress(ctx, o) {
  const sites = Object.keys(o.sites || {}), hosts = o.hosts.filter(x => !sites.includes(x.toLowerCase()));
  const doors = [...(hosts.length && o.team && o.aud ? [{ id: "", names: hosts, access: { aud: o.aud, share_aud: o.share_aud } }] : []), ...sites.map(n => ({ id: n, names: [n], access: o.sites[n]?.access || {} }))];
  const T = F.shareTags ||= {}, saved = d => [].concat(d.access.share_aud || []).join(" "), typed = d => T[d.id] ?? saved(d);
  const words = s => s.split(/[\s,]+/).filter(Boolean);
  const tagsFor = d => doors.length < 2 ? "Tags of the two share applications" : h("span", null, tr("Tags of the two share applications"), " (", h("span", { "data-content": "" }, d.names.join(", ")), ")");
  if (toAddress.open) { toAddress.open = false; F.shareOpen = true; setTimeout(() => document.querySelector("#main [data-key=access-share]")?.scrollIntoView({ block: "start" }), 400); }   // sent here from Share or the list of links
  const save = async () => {
    try {
      const share_aud = {};
      for (const d of doors) {
        const tags = share_aud[d.id] = words(typed(d));
        const odd = tags.find(t => !/^[A-Za-z0-9_-]{1,200}$/.test(t));
        if (odd) throw new Error(tr("This isn't an audience tag:") + " " + odd);
        if (tags.length > 4) throw new Error(tr("That's more than 4 tags. Paste only those of the share applications."));
        if (tags.includes(d.access.aud)) throw new Error(tr("One of these is the tag of the application for the whole name. Paste the tags of the two share applications."));
      }
      say("share-aud", "");
      await act("share-aud", "Saving the address for share links", () => post("/api/access", { share_aud }), ctx.update);
      F.shareTags = {}; SH.base = "";
      await loadApp(); loadShares(ctx);
      say("share-aud", S.app.outside?.share_base ? tr("Saved. Make a link with Share and open it in a private window to check.") : tr("Saved. Share links open only on this computer now."), "good");
    }
    catch (e) { say("share-aud", e.message, "bad"); }
    ctx.update();
  };
  return block({ title: "Address for share links", key: "access-share", fold: true, open: F.shareOpen ?? !!(o.share_base || F.fun?.on || F.fun?.state === "closing"), onToggle: v => { F.shareOpen = v; } },
    h("p", { "data-key": "share-base" }, statusLabel(o.share_base || SH.any ? "working" : "off", o.share_base || SH.any ? "Ready" : "Off"), " ", o.share_base ? [tr("New share links use"), " ", h("b", { class: "mono", "data-content": "" }, o.share_base)] : SH.any ? "Links for anyone open from the internet. Links for people you name open only on this computer." : "Share links open only on this computer."),
    h("p", { class: "field-h" }, "With an address, the people you send a link to can open that one page. The rest of your Hive stays behind your own sign-in."),
    h("b", null, "With no domain: Tailscale, for links for anyone"), funPart(ctx),
    h("b", null, "With your own domain: Cloudflare, for every link"),
    !doors.length ? h("p", { class: "field-h", "data-key": "share-first" }, "First give this Hive a name, a team and an audience in the part above, and save. Then come back here.") : [
      h("p", { class: "field-h" }, "Make two new applications in Cloudflare, for the same name. Don't change the one you already have, or its policies. Do it yourself: an agent can't do this part."),
      h("ol", { class: "sh-steps", "data-key": "share-steps" },
        h("li", null, "In Cloudflare, open Zero Trust, then Access controls, then Applications. Choose Create new application, Self-hosted and private, then Add public hostname."),
        h("li", null, "Links for anyone: make a new application for your name, with this path:", " ", h("code", null, "s/*"), h("div", null, "Don't leave the path empty: an empty path covers your whole Hive."), h("div", null, "Add a policy with the action Bypass that includes Everyone. Use Bypass on this path only.")),
        h("li", null, "Links for people you name: make another new application for your name, with this path:", " ", h("code", null, "si/*"), h("div", null, "Don't leave the path empty: an empty path covers your whole Hive."), h("div", null, "Add a policy with the action Allow that includes Everyone, and choose One-time PIN as the way to sign in. Cloudflare emails each person a code, and your Hive checks that the link is for them."),
          h("div", null, "If One-time PIN isn't offered, add it first: Integrations, then Identity providers.")),
        h("li", null, "Open each application again. Under Additional settings, copy its Application Audience (AUD) Tag. Paste both tags here."),
        h("li", null, "Once it's saved, open your plain address in a private window. It must still ask you to sign in as it did before. A code sent to an email that isn't on your list must not get in.")),
      h("div", { class: "fgrid" }, doors.map(d => field(tagsFor(d),
        input({ placeholder: "both tags, with a space between", value: typed(d), "data-key": "share-aud-" + d.id, spellcheck: "false", autocomplete: "off", oninput: (e, n) => { T[d.id] = n.value; } })))),
      h("div", { class: "frow" }, button("Save share address", save, { kind: "primary", busy: isBusy("share-aud") }), msg("share-aud")),
      o.share_base ? h("p", { class: "field-h" }, "To stop, delete the tags here and save. Delete the two applications in Cloudflare too.") : null]);
}

function accessSection(ctx) {
  const o = S.app.route === "local" && S.app.outside;
  if (!o) return null;
  const who = mode => Object.keys(o.people || {}).filter(k => o.people[k] === mode).join(" ");
  const A = F.access ||= { can: new Set(o.can), hosts: o.hosts.join(" "), team: o.team || "", aud: o.aud || "", emails: o.emails.join(" "), full: who("full"), limited: who("limited") };
  const words = s => s.split(/\s+/).filter(Boolean);
  const save = async () => {
    const people = {};
    for (const a of words(A.limited)) people[a] = "limited";
    for (const a of words(A.full)) people[a] = people[a] ? "both" : "full";
    const both = Object.keys(people).find(a => people[a] === "both");
    // Lists stay absent until someone is named, so a Hive without them keeps the ticks. Emptied later, they let nobody in: never back to anyone Access passes.
    const named = Object.keys(people).length || Object.keys(o.people || {}).length;
    try {
      if (both) throw new Error(`${both} is on both lists. Keep it on one.`);
      say("access", "");
      await act("access", "Saving who can reach this from outside", () => post("/api/access", { can: o.caps.filter(c => A.can.has(c)), hosts: words(A.hosts), access: { team: A.team, aud: A.aud, emails: words(A.emails) }, ...(named ? { people } : {}) }), ctx.update);
      loadApp();   // the names just saved are what the parts below offer
      say("access", "Saved.", "good"); F.accessTyped = false;
    }
    catch (e) { say("access", e.message, "bad"); }
    ctx.update();
  };
  const toRows = () => Object.entries(o.sites || {}).map(([host, v]) => {
    const pe = v.people || {}, ks = m => Object.keys(pe).filter(k => pe[k] === m).join(" ");
    return { was: host, host, team: v.access?.team || "", aud: v.access?.aud || "", emails: (v.access?.emails || []).join(" "), full: ks("full"), limited: ks("limited"), names: v.names };
  });
  const R = A.rows ||= toRows();
  const saveSites = async () => {
    try {
      const sites = {};
      for (const r of R) {
        const host = r.host.trim().toLowerCase();
        if (!host) throw new Error("Every name needs a hostname.");
        const people = {};
        for (const a of words(r.limited)) people[a] = "limited";
        for (const a of words(r.full)) { if (people[a]) throw new Error(`${a} is on both lists for ${host}. Keep it on one.`); people[a] = "full"; }
        if (!Object.keys(people).length) throw new Error(`${host} needs at least one person, or it would let nobody in.`);
        if (!r.team.trim() || !r.aud.trim()) throw new Error(`${host} needs an Access team and audience.`);
        sites[host] = { access: { team: r.team.trim(), aud: r.aud.trim(), ...(words(r.emails).length ? { emails: words(r.emails) } : {}), ...(o.sites?.[r.was]?.access?.share_aud ? { share_aud: o.sites[r.was].access.share_aud } : {}) }, people, ...(r.names ? { names: r.names } : {}) };
      }
      say("sites", "");
      await act("sites", "Saving the names with their own sign-in", () => post("/api/access", { sites }), ctx.update);
      for (const r of R) r.was = r.host.trim().toLowerCase();
      loadApp();
      say("sites", "Saved.", "good"); F.accessTyped = false;
    }
    catch (e) { say("sites", e.message, "bad"); }
    ctx.update();
  };
  const rowTxt = (r, label, k, ph) => field(label, input({ placeholder: ph, value: r[k], oninput: (e, n) => { r[k] = n.value; F.accessTyped = true; } }));
  const siteRows = R.map((r, i) => h("div", { class: "fgrid", "data-key": "site-" + i },
    rowTxt(r, "Hostname", "host", "h3.example.com"), rowTxt(r, "Access team domain", "team", "yourteam.cloudflareaccess.com"),
    rowTxt(r, "Application audience", "aud", "the Access application's AUD tag"), rowTxt(r, "Allowed emails", "emails", "optional: only these emails"),
    rowTxt(r, "People with full access", "full", "you@example.com"), rowTxt(r, "People with limited access", "limited", "friend@example.com"),
    button("Remove", () => { R.splice(i, 1); ctx.update(); }, { kind: "quiet" })));
  const txt = (label, k, ph) => field(label, input({ placeholder: ph, value: A[k], oninput: (e, n) => { A[k] = n.value; F.accessTyped = true; } }));
  const sites = Object.keys(o.sites || {}), names = [...sites, ...o.hosts.filter(x => !sites.includes(x))];
  return section({ title: "Access from outside", level: 1, note: "only changeable from this machine" },
    h("p", null, statusLabel(names.length ? "working" : "off", names.length ? "Set up" : "Off"), " ", names.length ? "These names can reach this Hive from the internet, through Cloudflare, once their tunnel is up:" : "Only this computer can open this Hive. You need this only to reach it from a phone or another machine."),
    names.length ? h("ul", { class: "plain", "data-key": "access-names" }, names.map(n => h("li", { "data-key": n }, h("b", { class: "mono" }, n), sites.includes(n) ? h("span", { class: "muted" }, " has its own sign-in rules. Change them under Names with their own sign-in, below.") : null))) : null,
    foot("Each part below saves as one set with its own button, because a half-typed sign-in rule could lock people out."),   // E56f: above the parts it speaks of
    blocks(block({ title: "How access works", key: "access-how", fold: true, open: F.accessHow, onToggle: o => { F.accessHow = o; } },
      h("p", { class: "field-h" }, "Opening a name takes a Cloudflare tunnel and an Access policy, set up in Cloudflare. If you name people below, each gets limited (read, chat, kill agents) or full (everything here, from signing in until that sign-in ends), and the ticks don't apply. Anyone else is refused, and emptying both lists afterwards refuses everyone. Type addresses here yourself: an agent's tools can refuse your account's address. From this machine, the secret gets everything. Through a tunnel, each request must carry a token signed by Cloudflare Access, and it can do only what's ticked here.")),
      block({ title: o.hosts.length || o.team ? "Change the settings" : "Set it up", key: "access-edit", fold: true, open: F.accessOpen ?? !!(o.hosts.length || o.team || Object.keys(o.people || {}).length), onToggle: v => { F.accessOpen = v; } },
        h("div", { class: "checks", role: "group", "aria-label": "What outside requests may do" }, o.caps.map(c => check(CAPTEXT[c] || c, A.can.has(c), v => { v ? A.can.add(c) : A.can.delete(c); }))),
        h("div", { class: "fgrid" }, txt("Hostnames", "hosts", "hive.example.com"), txt("Access team domain", "team", "yourteam.cloudflareaccess.com"),
          txt("Application audience", "aud", "the Access application's AUD tag"), txt("Allowed emails", "emails", "optional: only these emails"),
          txt("People with full access", "full", "you@example.com"), txt("People with limited access", "limited", "friend@example.com")),
        h("div", { class: "frow" }, button("Save access settings", save, { kind: "primary", busy: isBusy("access") }), msg("access"))),
      shareAddress(ctx, o),
      block({ title: "Names with their own sign-in", key: "access-sites", fold: true, open: F.sitesOpen ?? R.length > 0, onToggle: v => { F.sitesOpen = v; } },
        h("p", { class: "field-h" }, "A name here has its own Access team, audience and people, apart from the settings above. A sign-in for one name never works on another. Each needs a team, an audience and at least one person, and its tunnel must pass the public name on as the Host. Those above don't change when you save here."),
        ...siteRows,
        h("div", { class: "frow" }, button("Add a name", () => { R.push({ host: "", team: "", aud: "", emails: "", full: "", limited: "" }); F.sitesOpen = true; ctx.update(); }, { kind: "quiet" }),
          button("Save names", saveSites, { kind: "primary", busy: isBusy("sites") }), msg("sites")))));
}

// Each section's state, as a dot after its name in the side nav: what the six chips up top used to say.
function navDots(ctx) {
  const s = S.app.setup || {}, logins = s.logins || [], pg = S.app.settings && can("config") ? pageData(ctx.update) : null, o = S.app.route === "local" && S.app.outside, d = {};
  if (simpleOn()) return d;
  // Only what is off or needs action gets a dot; "fine" repeats the section's own state.
  const dot = (title, tone, value) => { if (st(tone).tone !== "good") d[title] = [tone, value]; };
  if (can("config")) dot("Everyday", s.starter ? "working" : "ended", s.starter ? "running" : "not running");
  if (can("logins") && logins.length) dot("Accounts", logins.some(l => !l.signed_in) ? "out" : "working", `${logins.filter(l => l.signed_in).length} of ${logins.length} signed in`);
  if (pg) {
    const c = pg.sandbox_check.state, bare = pg.settings.sandbox === "bare";
    dot("Power and sandbox", bare ? "limited" : c === "works" ? "working" : c === "broken" ? "failed" : "ended", "sandbox " + (bare ? "off" : c === "works" ? "on" : c === "broken" ? "not working" : "unknown"));
  }
  if (can("tier")) { const p = pausedTiers(); if (p) dot("Work tiers", "paused", p); }
  if (o) { const n = Object.keys(o.sites || {}).length + o.hosts.length; dot("Access from outside", n ? "working" : "off", n ? "set up" : "off"); }
  return d;
}

// Buying (ui/buying.js, which brings ui/shop_signin.js) loads when Settings first asks for it, with the logins right: no other page needs it.
let Buy = null, buyLoad = null, buyTurn = 0;
const buyKnownHere = () => { try { return localStorage.getItem("h2.buy.installed") === "1"; } catch (e) { return false; } };   // the flag ui/buying.js keeps; read here too so the tab is there before that file arrives
const importBuying = () => buyLoad ||= import("../ui/buying.js").then(m => { Buy = m; }, e => { buyLoad = null; console.error("Buying didn't load:", e); });
function readBuying(ctx) {
  if (!can("logins")) return;
  const turn = buyTurn;
  importBuying().then(() => { if (Buy && turn === buyTurn) Buy.loadBuying(ctx.update); });   // turn: left Settings while the file was on its way
}
function buyingPart(ctx) {
  if (Buy) return Buy.buyingSection(ctx);
  if (can("logins") && !buyLoad) readBuying(ctx);   // the right arrived while Settings was open, or an earlier load failed
  return can("logins") && buyKnownHere() ? section({ title: "Purchases", note: "Stripe Link, for agents' purchases", level: 1, key: "buying" }, waiting()) : null;   // Buying was there last time: hold its tab while the file loads
}

// ---- look A's Settings: six sections (frames p06a–p06i, projects/dash-rethink). The old builders above draw as before; their blocks are
// then moved, by data-key, into the new sections. What isn't claimed stays in its source's own section, so no control can drop out
// (web/test/test_settings_map.py).
const saOn = () => lookA();
const SA = [["you", "You"], ["accounts", "Accounts and limits"], ["connectors", "Connectors"], ["purchases", "Purchases"], ["devices", "Devices and sign-in"], ["advanced", "Advanced"]];
// an old link -> [section, the Advanced fold it opens]
const SA_ALIAS = { you: ["you"], everyday: ["you"], accounts: ["accounts"], "work-tiers": ["accounts"], "usage-limit": ["accounts"], connectors: ["connectors"], modules: ["connectors"], purchases: ["purchases"], buying: ["purchases"],
  devices: ["devices"], "this-device": ["devices"], "access-from-outside": ["devices"], advanced: ["advanced"], "set-once": ["advanced", "updates"], "power-and-sandbox": ["advanced", "models"],
  "data-sharing": ["advanced", "data"], secrets: ["advanced", "data"], "wipe-the-knowledge-base": ["advanced", "data"], notifications: ["advanced", "notify"], projects: ["advanced", "projects"], logs: ["you"], "this-hive": ["advanced", "hive"], brand: ["advanced", "hive"] };

// One login: its name and plan, when its week resets, a switch to stop using it, and how full the week is (p06b).
// A signed-out login gets its Sign in here too: the person looked for it at these meters and found none (112920092b28). The button
// starts the same sign-in as the Claude list below and scrolls to that row, whose box takes the code, so there is one box per login.
// A login whose sign-in ends within the week gets the button too, beside that date.
function signInBelow(name, ctx) {
  const simple = simpleOn(); if (!simple) F.acctOpen = true;
  if (!isBusy("signin")) startSignin(simple ? "login-first" : "login-" + name, name, false, ctx.update);
  setTimeout(() => { const el = document.querySelector(simple ? '[data-key="g-signin"]' : `[data-key="g-signin"] li[data-key="${CSS.escape(name)}"]`); if (el) el.scrollIntoView({ block: "center" }); }, 50);
}
function saSignIn(l, ctx) {
  const s = ((S.app.setup && S.app.setup.logins) || []).find(x => x.name === l.name);
  const soon = endsSoon(l);
  if (!s || (s.signed_in && !soon) || !can("logins") || !ctx) return null;
  return button(s.changed || soon ? "Sign in again" : "Sign in", () => signInBelow(l.name, ctx),
    { size: "s", kind: "primary", title: s.changed ? CHANGED : s.signed_in ? null : "This account's login has run out: sign in to it again" });
}
const endDay = t => new Date(t).toLocaleDateString(LOC, { month: "short", day: "numeric", ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
function saAccountRow(U, l, ctx) {
  const r = loginRow(U, l, now()), w = r.gauges[0] || {}, reset = (w.lines || []).find(x => typeof x === "string") || "";
  return h("div", { class: "sa-acct", "data-key": "acct-" + l.name },
    h("div", { class: "sa-acct-h" },
      h("span", { class: "sa-acct-n" }, h("b", null, l.name), l.plan ? h("span", { class: "sa-dim" }, l.plan) : null, r.state.key === "out" ? statusLabel("out") : reset ? h("span", { class: "sa-dim" }, reset.charAt(0).toUpperCase() + reset.slice(1)) : null,
        l.ends ? h("span", { class: "sa-dim" }, `Sign-in ends ${endDay(l.ends * 1000)}`) : null),
      saSignIn(l, ctx),
      can("limits") ? h("label", { class: "sa-sw" }, h("span", null, "Don't use this account"), h("input", { type: "checkbox", role: "switch", class: "switch", "aria-label": `${tr("Don't use this account")}: ${l.name}`, checked: !!l.paused, onchange: (e, n) => { n.checked = !!l.paused; askPause(U, l); } })) : null),
    meter({ value: w.pct, stop: w.stop, label: l.name + " weekly" }),
    h("p", { class: "sa-dim sa-pct" }, w.pct == null ? "Weekly use not read yet" : `${w.value} of the week used`));
}
function saAccounts(ctx) {
  const U = S.usage;
  if (!can("logins") || simpleOn() || !U || !(U.logins || []).length) return [];
  const plans = planChoice(U, ctx.update);
  return [h("div", { class: "sa-g", "data-key": "g-accts" }, U.logins.map(l => saAccountRow(U, l, ctx))),
    plans ? h("div", { class: "sa-g sa-part", "data-key": "g-plans" }, h("h3", { class: "sa-h3" }, "How your plans are used"), plans) : null,
    can("config") ? h("div", { class: "sa-g", "data-key": "g-line" }, h("div", { class: "sa-row" }, h("b", null, "Where new agents stop"), button(U.stop_pct == null ? "Set" : `at ${U.stop_pct}% of the week`, () => askStopLine(U), { size: "s" }))) : null];
}

function saRender(ctx, slug, row) {
  const [picked, wantFold] = SA_ALIAS[slug] || [];
  const cur = picked || "you";
  F.saFold ||= {};
  const linkFold = row ? null : (slug && SA_ALIAS[slug] ? wantFold : null);
  if (F.saSlug !== slug) { F.saSlug = slug; if (linkFold) F.saFold[linkFold] = true; }
  const kbCtx = cur === "advanced" && F.saFold.data ? { ...ctx, arg: "wipe-the-knowledge-base" } : ctx;
  const hive = hiveSection(ctx), [everyday, setOnce] = Array.isArray(hive) ? hive : [hive, null];
  // Only the open section's own sources are built (adeaf's timings, 2026-11-30: building all of them cost 0.8-1.9 s a click, the work tiers alone 90-160 ms).
  // The shared ones (everyday, set once, view) are always built, since every section takes its rows from them and the leftovers go where nothing claimed them.
  const once = f => { let done = false, v; return () => (done ? v : (done = true, v = f())); };
  const src = { everyday, setOnce, view: viewSection(ctx) };
  for (const [k, f] of Object.entries({ logins: () => loginsSection(ctx), buying: () => buyingPart(ctx), use: () => useSection(), tiers: () => tiersSection(ctx), setup: () => setupSections(ctx), secrets: () => secretsSection(ctx),
    connectors: () => connectorsSection(ctx), modules: () => modulesSection(ctx), access: () => accessSection(ctx), wipe: () => kbWipeSection(kbCtx) })) Object.defineProperty(src, k, { get: once(f), enumerable: true });
  const kids = el => {   // a source section's own parts, without its heading
    if (!el) return [];
    const box = el.matches("details.fold-row") ? el.querySelector(":scope>.fold-in") : el;
    return [...box.childNodes].filter(n => !(n.classList && n.classList.contains("sec-h")));
  };
  const take = (el, ...keys) => keys.map(k => { const n = el && el.querySelector(`[data-key="${k}"]`); if (n) n.remove(); return n; }).filter(Boolean);
  const rest = el => kids(el).filter(n => !(n.classList && n.classList.contains("blks") && !n.children.length));
  const group = (key, ...nodes) => { const n = nodes.flat().filter(Boolean); return n.length ? h("div", { class: "sa-g", "data-key": "g-" + key }, n) : null; };
  const part = (key, title, ...nodes) => { const n = nodes.flat().filter(Boolean); return n.length ? h("div", { class: "sa-g sa-part", "data-key": "g-" + key }, title ? h("h3", { class: "sa-h3" }, title) : null, n) : null; };
  const fold = (key, title, ...nodes) => {
    const n = nodes.flat().filter(Boolean);
    return n.length ? h("details", { class: "sa-fold", "data-key": "f-" + key, open: F.saFold[key] ? "" : null, ontoggle: (e, d) => { if (e.target !== d || !!F.saFold[key] === d.open) return; F.saFold[key] = d.open; if (key === "data") ctx.update(); } },
      h("summary", { onclick: (e, s) => { F.saFold[key] = !s.parentNode.open; if (key === "data") setTimeout(ctx.update, 0); } }, icon("chevron-right"), title), h("div", { class: "sa-fold-in" }, n)) : null;
  };
  const E = src.everyday, V = src.view, O = src.setOnce;
  // claims first, leftovers after: a source's rest() is read once everything else was taken from it
  const unread = F.ed ? [] : rest(E);   // the settings didn't load: say so on the first section, not inside a shut fold
  const you = [group("unread", unread), group("answers", take(E, "answer-style", "msg-hive")), group("memory", take(E, "memory")), group("view", take(V, "lang", "theme", "look", "simple")), group("export", take(E, "export", "logs")), part("shares", "Share links", kids(sharesSection(ctx)))];
  const pace = [...take(E, "at-once", "keep-moving"), ...take(O, "budget", "daily-cap", "msg-hive")];
  const notify = take(V, "notify", "push", "phone"), projects = take(E, "projects");
  // What a save or a read of the settings has to say (say.hive) is shown in each section that holds such settings: You, Accounts, Updates.
  // Left among the leftovers it ended in the shut "This Hive" fold, so You showed an old reading as if it were current.
  const hiveName = take(O, "name", "logo", "msg-brand"), versions = [...take(O, "version", "up-look", "up-pace", "auto-update"), msg("hive")];
  // every claim on the shared sources is made above; a section's body is built when it is asked for, and its leftovers (rest) are read then
  const bodies = { you: () => you,
    accounts: once(() => { const acct = group("signin", rest(src.logins)), tiers = part("tiers", src.tiers ? "Work tiers" : null, kids(src.tiers)); return [...saAccounts(ctx), acct, group("pace", pace), tiers, part("use", src.use ? "Usage limit" : null, kids(src.use))]; }),   // signing in and adding an account stand under the meters: after the work tiers they were 19 phone screens down
    connectors: once(() => [group("conns", rest(src.connectors)), part("modules", src.modules ? "Skills and modules" : null, kids(src.modules))]),
    purchases: once(() => [group("buying", kids(src.buying))]),
    devices: once(() => [group("device", rest(V)), part("access", src.access ? "Access from outside" : null, kids(src.access))]),
    advanced: once(() => { const [power, share] = src.setup; return [h("div", { class: "sa-folds", "data-key": "g-folds" },
      fold("projects", "Projects export and import", projects),
      fold("notify", "Notifications", notify),
      fold("models", "Models and power", rest(O), kids(power)),
      fold("updates", "Updates", versions),
      fold("hive", "This Hive", hiveName, rest(E)),
      fold("data", "Data and secrets", kids(share), kids(src.secrets), src.wipe))]; }) };
  const has = k => bodies[k]().some(n => n && (!n.classList.contains("sa-folds") || n.children.length));
  // Which sections the list shows comes from a full build at most every 30 s. In between, the open one and the missing ones are checked
  // on each draw: a missing one may have filled in since (its read came back), and an empty one is cheap to build. A Hive without
  // Buying no longer builds every section on every click for its missing Purchases. When the open one has gone (a right lost,
  // connectors removed), the whole list is built again.
  const full = () => { F.saHas = Object.fromEntries(SA.map(([k]) => [k, has(k)])); F.saHasAt = Date.now(); };
  if (!F.saHas || Date.now() - F.saHasAt > 30000) full();
  else { const now = has(cur); if (!now && F.saHas[cur]) full(); else { F.saHas[cur] = now; for (const [k] of SA) if (!F.saHas[k]) F.saHas[k] = has(k); } }
  const shown = SA.filter(([k]) => F.saHas[k]);
  const header = pageHeader({ title: "Settings" });
  if (!shown.length) return form({ header, sections: [empty("This connection can't change any settings.")] });
  const [key, label] = shown.find(([k]) => k === cur) || shown[0];
  const dots = navDots(ctx), both = [dots.Accounts, dots["Work tiers"]].filter(Boolean);   // a signed-out account and a paused tier are both said
  const dotFor = { accounts: both.length ? [both[0][0], both.map(d => d[1]).join(", ")] : null, devices: dots["Access from outside"], advanced: dots["Power and sandbox"] || dots.Everyday };
  const install = S.app.install ? h("p", { class: "meta", "data-key": "install" }, "Install code ", h("code", { title: "This Hive's id in the reports it sends" }, S.app.install)) : null;
  const why = !F.ed && F.cfgErr || S.failed;   // a phone shows only the list: a failed read is said above it too
  return h("div", { class: "page set sa", "data-width": "narrow", "data-key": "settings", "data-picked": picked ? "yes" : "no" }, header,
    !picked && why ? h("p", { class: "sa-failed", role: "status", "data-key": "failed" }, `Couldn't read the settings: ${typeof why === "string" ? why : why.message || "the Hive isn't answering"}`) : null,
    h("div", { class: "set-b" },
      h("nav", { class: "set-n", "aria-label": "Settings sections", "data-key": "nav" }, shown.map(([k, t]) => h("a", { class: "sa-navl", href: href("settings", k), "data-key": k, "aria-current": k === key ? "page" : null, title: dotFor[k] ? dotFor[k][1] : null },
        h("span", null, t), dotFor[k] ? statusDot(dotFor[k][0]) : null, dotFor[k] ? h("span", { class: "vh" }, dotFor[k][1]) : null, icon("chevron-right")))),
      h("div", { class: "set-s" },
        h("a", { class: "sa-back", href: href("settings"), "data-key": "back" }, icon("chevron-left"), h("span", null, label), h("span", { class: "vh" }, "Back to Settings")),
        h("section", { class: "sec sa-sec", "data-key": "sa-" + key, "data-name": key, "aria-label": label }, h("header", { class: "sec-h" }, h("h2", { class: "sec-t" }, label)), bodies[key]()),
        install)));
}

export default {
  id: "settings", label: "Settings", about: "accounts, modules, access", tab: () => S.app.app && (can("config") || can("modules") || can("logins")),
  enter(ctx) { F.tail = null; F.tailOpen = false; F.fun = null; F.navShown = null; F.keysOpen = null; F.flash = {}; F.ed = null; F.lost = false; F.name = null; F.saved = null; if (!F.accessTyped) F.access = null;   /* unsaved access edits stay for the session (3.3.7) */ F.acctOpen = null; F.accessOpen = null; F.sitesOpen = null; F.say = {}; clearSignin(); forget(); F.upLast = F.up || F.upLast; F.up = null; loadCfg(ctx); loadPhone(ctx); loadVoice(ctx); loadPush(ctx); loadUpdate(ctx); watchUpdate(ctx); loadMods(ctx); loadConns(ctx); loadShops(ctx); readBuying(ctx); loadShares(ctx); loadFun(ctx); if (can("tier")) loadTiers(ctx.update, true); if (S.app.settings && can("config")) loadPage(ctx.update);
    if (!S.projects && !PM.tried) { PM.tried = true; loadProjects().then(ctx.update); }   // the project list (a read) asks beside the page's other reads, not after /api/app answers: on a slow link that was a second wait (drive_app_slow)
  },
  back(ctx) { loadCfg(ctx); loadPhone(ctx); loadVoice(ctx); loadPush(ctx); loadUpdate(ctx); loadMods(ctx); loadConns(ctx); loadShops(ctx); readBuying(ctx); loadShares(ctx); loadFun(ctx); if (can("tier")) loadTiers(ctx.update, true); if (S.app.settings && can("config")) loadPage(ctx.update); },   // what enter reads, without enter's clearing: what the person is typing stays
  leave() { F.goTo = null; clearTimeout(shopTimer); shopTimer = null; F.shopTurn = (F.shopTurn || 0) + 1; F.shops = null; clearInterval(upTimer); upTimer = null; clearTimeout(voiceTimer); voiceTimer = null; forget(); forgetSecrets(); buyTurn++; if (Buy) Buy.forgetBuying(); F.connIn = {}; forgetTry(); },   // tokens typed in Connectors but not saved don't outlive the screen
  render(ctx) {
    if (S.app.can == null) return h("div", { class: "page", "data-width": "narrow" }, waiting(S.failed));   // /api/app hasn't answered: don't say "only in the app" yet
    if (!S.app.app) return h("div", { class: "page", "data-width": "narrow" }, empty("Settings show only in the app, opened from this machine.", { kind: "page", title: "Settings" }));
    const [slug, row] = (ctx.arg || "").split("/");   // #settings/modules/slack-door: the section, then a row to open on (modulesSection's F.goRow)
    if (F.goTo && F.goTo !== ctx.arg) F.goTo = null;   // gone elsewhere in Settings: the same link works again
    if (row && slug === "modules" && F.goTo !== ctx.arg) { F.goTo = ctx.arg; F.goRow = row; }
    if (F.goTo !== ctx.arg && (slug === "modules" ? !row : slug === "connectors" && row)) { F.goTo = ctx.arg; F.goAt = row ? `.conn-list>li[data-key="${CSS.escape(row)}"]` : '.mod-group[data-group="available"]'; }   // "Add a module", or one connector's row on the Modules page   // once per link, so "Hide the full list" stays hidden
    if (row === "signin" && slug === "accounts" && S.app.setup && (F.goTo !== ctx.arg || LINK.again) && can("logins")) {   // #settings/accounts/signin: the sign-in starts by itself, once per link or press, so a member's first step is just opening the link
      const logins = S.app.setup.logins || [], out = !logins.some(l => l.signed_in), name = (logins.find(l => !l.signed_in) || logins[0] || {}).name || null;
      if (out || S.live) { F.goTo = ctx.arg; LINK.again = false; const l = out ? null : S.live.signin?.[0] || endingLogin();   // never over an account with weeks left: that Hive just shows Accounts. It is the one Claude rejected while another works, or the one in its sign-in's last week (the line at the top in ui/shell.js, the desktop app's notice)
        if (!isBusy("signin")) { if (out && !name) queueMicrotask(() => startSignin("login-first", null, false, ctx.update)); else if (out || l) queueMicrotask(() => signInBelow(out ? name : l.name, ctx)); }
        else { if (!simpleOn()) F.acctOpen = true; setTimeout(() => { const el = document.querySelector('.signin[data-key^="signin-"]'); if (el) el.scrollIntoView({ block: "center" }); }, 50); } } }   // one is under way: back to it
    if (saOn()) return saRender(ctx, slug, row);
    const hive = hiveSection(ctx), [everyday, setOnce] = Array.isArray(hive) ? hive : [hive, null];
    const secs = [everyday, loginsSection(ctx), buyingPart(ctx), useSection(), tiersSection(ctx), ...setupSections(ctx), secretsSection(ctx), viewSection(ctx), setOnce, connectorsSection(ctx), modulesSection(ctx), accessSection(ctx), sharesSection(ctx), kbWipeSection(ctx)].filter(Boolean);
    const header = pageHeader({ title: "Settings" });
    if (!secs.length) return form({ header, sections: [empty("This connection can't change any settings.")] });
    const nav = secs.map(n => n.dataset.name || n.getAttribute("aria-label")), label = new Map(secs.map(n => [n.dataset.name || n.getAttribute("aria-label"), n.getAttribute("aria-label") || n.dataset.name])),   // data-name: the English title, which the interface language (core/lang.js) leaves alone, so #settings/this-device works in any language
    dots = navDots(ctx);
    // One section at a time (#settings/<slug>); #settings, or a slug nobody can see, shows the first. The nav is real links, so Back works.
    const slugOf = t => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const now = nav.find(t => slugOf(t) === (slug === "buying" ? "purchases" : slug)) || nav[0];   // buying: the old name of Purchases, still in posted links and setup cards
    if (F.navShown !== now) { F.navShown = now; requestAnimationFrame(() => { const n = document.querySelector(".set-n"), a = n && n.querySelector("a[aria-current=page]"); if (n && a && n.scrollWidth > n.clientWidth) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2; }); }   // a phone's one-row chips: the open section's chip comes into view, once per section, so a hand scroll stays put
    const item = t => h("a", { href: href("settings", slugOf(t)), "data-key": t, "aria-current": t === now ? "page" : null, title: dots[t] ? dots[t][1] : null }, h("span", null, label.get(t) || t), dots[t] ? statusDot(dots[t][0]) : null, dots[t] ? h("span", { class: "vh" }, dots[t][1]) : null);
    // Look A: the install code sits in the content column, under the section it follows; at the page's foot it lined up with the nav, flush to the card
    const install = S.app.install ? h("p", { class: "meta", "data-key": "install" }, "Install code ", h("code", { title: "This Hive's id in the reports it sends" }, S.app.install), lookA() ? null : " · this Hive's id in the reports it sends") : null;
    return h("div", { class: "page set", "data-width": "narrow", "data-key": "settings" }, header,
      h("div", { class: "set-b" },
        h("nav", { class: "set-n", "aria-label": "Settings sections", "data-key": "nav" }, nav.map(t => t === "Set once" ? [h("hr", { class: "set-rule" }), item(t)] : item(t))),
        h("div", { class: "set-s" }, secs.filter(n => (n.dataset.name || n.getAttribute("aria-label")) === now), lookA() ? install : null)),
      lookA() ? null : install);
  },
};
