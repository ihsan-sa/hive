// Start Chrome and talk to it over a debug pipe, so no port opens: another account on the machine could drive a browser on a loopback port with no sign-in, and through it read what this user can.
// The pipe also ends with its owner: when the driver dies, even by SIGKILL, Chrome sees it close and quits.
import { spawn } from "node:child_process";

const sleep = ms => new Promise(r => setTimeout(r, ms));

// send(method, params) gives Chrome's whole reply; onEvent(d) sees everything without an id. A reply that takes over timeoutMs, or a Chrome that exits, rejects.
// downloads: the folder what a page saves goes to. Without one nothing is saved: Chrome's own choice is ~/Downloads, which fills up unseen.
export async function openChrome(args, { onEvent = () => {}, timeoutMs = 30000, cmd = ["google-chrome"], env = {}, downloads = "" } = {}) {   // env: added to Chrome's (cdp.mjs gives TMPDIR, its profile folder)
  // Dead session bus: over it Chrome moves itself into an app-com.google.Chrome-*.scope of its own, out of heavy's or a lane's memory cap.
  const chrome = spawn(cmd[0], [...cmd.slice(1), "--remote-debugging-pipe", ...args], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], env: { ...process.env, ...env, DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent/hive-no-bus" } });
  const [, , , toChrome, fromChrome] = chrome.stdio, waits = new Map();
  let id = 0, rest = Buffer.alloc(0), gone = null;
  const fail = why => { gone = why; for (const [, w] of waits) w.no(Error(why)); waits.clear(); };
  chrome.on("error", e => fail(`can't start Chrome: ${e.message}`));
  chrome.on("exit", (c, s) => fail(`Chrome exited (${c ?? s})`));
  toChrome.on("error", () => {}); fromChrome.on("error", () => {});
  fromChrome.on("data", b => {
    rest = Buffer.concat([rest, b]);
    for (let end; (end = rest.indexOf(0)) >= 0; rest = rest.subarray(end + 1)) {
      const d = JSON.parse(rest.toString("utf8", 0, end));
      if (d.id && waits.has(d.id)) { waits.get(d.id).ok(d); waits.delete(d.id); }
      else if (!d.id) onEvent(d);
    }
  });
  const raw = (method, params, sessionId, ms = timeoutMs) => new Promise((ok, no) => {
    if (gone) return no(Error(gone));
    const i = ++id, t = setTimeout(() => { waits.delete(i); no(Error(`no answer in ${ms / 1000} s: ${method} ${String(params.expression || "").slice(0, 120)}`)); }, ms);
    waits.set(i, { ok: d => { clearTimeout(t); ok(d); }, no: e => { clearTimeout(t); no(e); } });
    toChrome.write(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
  });
  let tab;   // the first answer waits for Chrome to start: 30 s was too short on a busy machine (2026-12-23)
  for (let i = 0; i < 150 && !tab; i++) {
    tab = (await raw("Target.getTargets", {}, undefined, Math.max(timeoutMs, 90000))).result?.targetInfos?.find(t => t.type === "page");
    if (!tab) await sleep(200);
  }
  if (!tab) throw Error("Chrome opened no page");
  const set = await raw("Browser.setDownloadBehavior", downloads ? { behavior: "allow", downloadPath: downloads } : { behavior: "deny" }, undefined, Math.max(timeoutMs, 90000));
  if (set.error) throw Error(`Chrome didn't take the download folder: ${set.error.message}`);
  const { sessionId } = (await raw("Target.attachToTarget", { targetId: tab.targetId, flatten: true })).result;
  // raw: a browser-wide command (no session), e.g. Target.createTarget and Target.activateTarget to put the page behind another tab;
  // or, given a sessionId from Target.attachToTarget, a command to another tab (its events reach onEvent only for domains enabled there)
  return { chrome, send: (method, params = {}) => raw(method, params, sessionId), raw: (method, params = {}, sid) => raw(method, params, sid), targetId: tab.targetId };
}
