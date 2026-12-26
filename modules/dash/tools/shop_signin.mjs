// shop_signin.mjs SITE (or: shop_signin.mjs web, any site, the URL sent as the first stdin line {"t":"url","url":...} so it never shows in
// the process list; kept in that site's own profile, which `web` uses for it): a visible Chrome on a virtual screen, in the site's own kept profile, that the person signs in to from the dashboard
// (class ShopSignin in dash.py). No port opens: Chrome talks over a debug pipe, the dash over
// this process's stdin and stdout. The person types the password and solves any captcha; nothing here fills, reads or stores either.
// Out (one JSON line each): {t:"frame",seq,w,h,data} a JPEG of the page; {t:"state",state,host} where state is open|checking|signed|gone|timeout; {t:"error",why}.
// In (one JSON line each, done in order): {t:"click",fx,fy} (0..1 of the frame), {t:"wheel",fx,fy,dy}, {t:"drag",pts:[[fx,fy,ms],...]} (a pressed
// mouse along the person's path, for slider captchas), {t:"text",s}, {t:"key",key}, {t:"back"}, {t:"close"} (at once, past the queue).
// The virtual screen takes only clients holding its cookie (an -auth file only this user can read), and never listens on TCP or the abstract
// socket, so another account on the machine can neither watch it nor type into it (review a31c707b29fe918db).
// Never written out: page text, cookies, the URL's path or query (they can carry tokens), or what the person typed.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { openChrome } from "./chrome_pipe.mjs";
import { signedProfile, baseOf, isLoginUrl, refused, noSavePrefs, lockProfile, waitLock, INDOORS } from "./web_sites.mjs";

const HOME = process.env.HOME;
// start: where the view opens. signed(url): signed in, judged by where the page is (no page text, no cookie read). Navigation isn't fenced:
// the person drives it and may follow links; agents never do. login(url): a sign-in page. back(url): a page of the shop's own that is
// neither; when the page lands there straight after a sign-in page, the view goes to check (default start) to see whether it is signed in
// now, at most three times a run, so a shop that bounced between the two could not keep it going round.
// JLC's sign-in sends you to its home page, not back to the cart (the view once sat open until the person closed it).
// Host and path only: after a sign-in JLC adds its tracking to the address (?up_spm=Jlcpcb.Loginpage.1003), which isn't a sign-in page.
const OUT = u => { try { const x = new URL(u); return /passport|login|signin/i.test(x.host + x.pathname); } catch { return true; } };
export const SITES = {
  jlc: { profile: `${HOME}/.config/hive/jlc-profile`, start: "https://cart.jlcpcb.com/shopcart/cart",
         signed: u => /^https:\/\/cart\.jlcpcb\.com\//.test(u) && !OUT(u),
         login: u => /^https:\/\/([a-z0-9-]+\.)*jlcpcb\.com\//.test(u) && OUT(u),
         back: u => /^https:\/\/([a-z0-9-]+\.)*jlcpcb\.com\//.test(u) && !OUT(u) },
};
const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35 };
const LIFE_MS = +(process.env.SHOP_SIGNIN_LIFE_MS || 15 * 60e3);
// A shop can show its cart for a moment and then send a signed-out visitor to its sign-in page by script, so "signed" waits until the page
// has stayed on a signed-in address this long with no navigation (a script redirect or a pushState both count as one).
const HOLD_MS = +(process.env.SHOP_SIGNIN_HOLD_MS || 10e3);
const out = o => process.stdout.write(JSON.stringify(o) + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hostOf = u => { try { return new URL(u).host; } catch { return ""; } };

// web URL: any site the person names (the dash checked the address). Nothing here can tell for sure that a site is signed in, so it never
// says "signed" by itself: after a sign-in page, landing back on the site's own pages shows "checking" (looks signed in) and the person
// presses Done. Many shops sign in inside a pop-over that never changes the address; Done covers those too.
function webSite(start) {
  let u; try { u = new URL(start); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const base = baseOf(u.hostname), own = x => { try { return baseOf(new URL(x).hostname) === base; } catch { return false; } };
  if (!signedProfile(base) || refused(base)) return null;   // the dash refuses these first; this is the second check
  return { profile: signedProfile(base), start: u.href, web: true,
           signed: () => false, login: x => isLoginUrl(x), back: x => own(x) && !isLoginUrl(x) };
}
// stdin lines: in web mode the first is the URL; the rest are the person's clicks and keys (handled once the browser is up)
const early = []; let onLine = l => early.push(l);
createInterface({ input: process.stdin }).on("line", l => onLine(l));
const firstLine = () => new Promise(r => { if (early.length) return r(early.shift()); onLine = l => { onLine = x => early.push(x); r(l); };
  process.stdin.once("end", () => r("")); setTimeout(() => r(""), 15e3); });
const urlLine = process.argv[2] === "web" ? await firstLine() : "";
const urlSent = (() => { try { const m = JSON.parse(urlLine); return m && m.t === "url" && typeof m.url === "string" ? m.url : ""; } catch { return ""; } })();
const TEST = "", TO = TEST && new URL(TEST).origin + "/";
const site = process.argv[2] === "web" ? webSite(urlSent)
  : TEST ? {   // tests: a local fake sign-in page and a throwaway profile, whatever site is named
  profile: process.env.SHOP_SIGNIN_TEST_PROFILE, start: TEST, check: TO + "done", signed: u => /\/done(\?|$)/.test(u),
  login: u => u.startsWith(TO) && /^\/(start|login)/.test(new URL(u).pathname), back: u => u.startsWith(TO) && /^\/home/.test(new URL(u).pathname) } : SITES[process.argv[2]];
if (!site) { out({ t: "error", why: "unknown site" }); process.exit(2); }

// Always its own screen, never an inherited DISPLAY: Chrome is shown only there, and only holders of this run's cookie can connect.
// Xvfb keeps its abstract socket (@/tmp/.X11-unix/Xn): libxcb tries that name first, so if we left it free another account could claim it
// and catch Chrome's connection and cookie. Holding it ourselves, a name someone else already holds makes Xvfb fail and we take the next display.
let authDir = null;
const NEEDS = "this machine needs two small programs first. Install them with: sudo apt install xvfb xauth";
async function virtualScreen() {
  authDir = mkdtempSync(`${process.env.TMPDIR || tmpdir()}/shop-signin-x-`); chmodSync(authDir, 0o700);
  const auth = `${authDir}/Xauthority`, cookie = randomBytes(16).toString("hex");
  for (let n = 90 + Math.floor(Math.random() * 400), tries = 0; tries < 40; n++, tries++) {
    rmSync(auth, { force: true });
    const made = spawnSync("xauth", ["-q", "-f", auth, "add", `:${n}`, "MIT-MAGIC-COOKIE-1", cookie], { stdio: "ignore" });
    if (made.error?.code === "ENOENT") throw Error(NEEDS);
    if (made.status !== 0) throw Error("xauth failed");
    chmodSync(auth, 0o600);
    const x = spawn("Xvfb", [`:${n}`, "-auth", auth, "-screen", "0", "1400x1000x24", "-nolisten", "tcp", "-terminate"], { stdio: "ignore" });
    const died = await new Promise((r, no) => { x.on("error", e => no(Error(e.code === "ENOENT" ? NEEDS : e.message))); x.on("exit", () => r(true)); setTimeout(() => r(false), 700); });
    if (!died) { process.env.DISPLAY = `:${n}`; process.env.XAUTHORITY = auth; return x; }
  }
  throw Error("no free virtual screen");
}

mkdirSync(site.profile, { recursive: true, mode: 0o700 }); chmodSync(site.profile, 0o700);
// `web` holds a site's profile for up to a minute per page it reads: a sign-in there waits for it. Held until this run exits.
if (!(site.web ? await waitLock(site.profile, 60e3) : lockProfile(site.profile))) { out({ t: "error", why: "busy: another run is using this browser profile" }); process.exit(3); }
// No saved passwords, addresses or cards in any of these profiles : the person types the password each time it's asked
try { noSavePrefs(site.profile); } catch (e) { out({ t: "error", why: "can't set the profile's no-save settings: " + e.message }); process.exit(1); }
let xvfb = null;
process.on("exit", () => { try { xvfb?.kill(); } catch {} if (authDir) rmSync(authDir, { recursive: true, force: true }); });
for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => process.exit(0));
try { xvfb = await virtualScreen(); } catch (e) { out({ t: "error", why: "can't start the screen: " + e.message }); process.exit(1); }
let chrome, send, raw, sid, meta = { w: 1, h: 1 }, seq = 0, state = "open", url = "", ended = false, hold = null, fromLogin = false, backs = 0;
let mainFrame = null;
const pages = [];   // [{targetId, sessionId}] one per page target, newest last: a pop-up sign-in shows over its opener and the view goes back when it closes
const targetOf = new Map();   // every session we hold -> its target: Chrome may hand the same page over on more than one session
let ready = false;   // pages we didn't open (the auto-attach) count only once the main page is set
const end = (why) => {
  if (ended) return; ended = true;
  if (why) out({ t: "state", state: why, host: hostOf(url) });
  // Browser.close is a clean exit, so Chrome writes the new session cookies to the profile (a SIGTERM can lose the last ~30 s of them)
  if (raw) raw("Browser.close", {}).catch(() => {}); else try { chrome?.kill("SIGTERM"); } catch {}
  const done = () => process.exit(0);
  if (!chrome || chrome.exitCode !== null) return void setTimeout(done, 200);
  chrome.once("exit", () => setTimeout(done, 200));
  setTimeout(() => { try { chrome.kill("SIGTERM"); } catch {} setTimeout(() => { try { chrome.kill("SIGKILL"); } catch {} done(); }, 1500); }, 6000);
};

async function show(sessionId) {   // screencast this page, and only this one
  if (sid && sid !== sessionId) await raw("Page.stopScreencast", {}, sid).catch(() => {});
  sid = sessionId;
  await raw("Page.enable", {}, sid);
  await raw("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: 1366, maxHeight: 1000, everyNthFrame: 1 }, sid);
}
function onEvent(d) {
  if (d.method === "Page.screencastFrame" && d.sessionId === sid) {
    const p = d.params; meta = { w: p.metadata.deviceWidth, h: p.metadata.deviceHeight };
    raw("Page.screencastFrameAck", { sessionId: p.sessionId }, sid).catch(() => {});
    out({ t: "frame", seq: ++seq, w: meta.w, h: meta.h, data: p.data });
  } else if (((d.method === "Page.frameNavigated" && !d.params.frame.parentId) || (d.method === "Page.navigatedWithinDocument" && d.params.frameId === mainFrame))
             && targetOf.get(d.sessionId) === pages[0]?.targetId) {
    if (d.method === "Page.frameNavigated") mainFrame = d.params.frame.id;
    url = d.method === "Page.frameNavigated" ? d.params.frame.url : d.params.url;
    clearTimeout(hold); hold = null;
    const say = st => { state = st; out({ t: "state", state, host: hostOf(url) }); };
    if (site.signed(url)) {
      fromLogin = false;
      if (state === "open") say("checking");   // the page shows it signed in; "signed" once it has stayed so for HOLD_MS
      hold = setTimeout(() => { if (site.signed(url) && state !== "signed") say("signed"); }, HOLD_MS);
    } else {
      if (site.web) {   // any site: a sign-in page puts it back to open; the site's own page after one looks signed in, until the person says
        if (site.login(url)) { fromLogin = true; if (state !== "open") say("open"); }
        else if (site.back(url) && (fromLogin || state === "checking")) { fromLogin = false; if (state !== "checking") say("checking"); }
        else if (state !== "open" && !site.back(url)) say("open");
        return;
      }
      if (state !== "open") say("open");
      if (site.login(url)) fromLogin = true;
      else if (fromLogin && site.back(url) && backs < 3) {   // just signed in and sent elsewhere: look at start again, once per sign-in page
        fromLogin = false; backs++; const s = d.sessionId;
        setTimeout(() => { if (!ended && url && !site.signed(url) && !site.login(url)) raw("Page.navigate", { url: site.check || site.start }, s).catch(() => {}); }, 1500);
      }
    }
  } else if (d.method === "Target.attachedToTarget") {
    targetOf.set(d.params.sessionId, d.params.targetInfo.targetId);
    if (!ready || d.params.targetInfo.type !== "page" || pages.some(p => p.targetId === d.params.targetInfo.targetId)) return;
    const s = d.params.sessionId; pages.push({ targetId: d.params.targetInfo.targetId, sessionId: s });
    show(s).catch(() => {});
  } else if (d.method === "Target.detachedFromTarget" || d.method === "Target.targetDestroyed") {
    if (d.method === "Target.detachedFromTarget") targetOf.delete(d.params.sessionId);
    const i = pages.findIndex(p => d.method === "Target.targetDestroyed" ? p.targetId === d.params.targetId : p.sessionId === d.params.sessionId);
    if (i > 0) { const was = pages[i].sessionId; pages.splice(i, 1); if (was === sid) show(pages[pages.length - 1].sessionId).catch(() => {}); }
    else if (i === 0) end("gone");
  }
}

try {
  ({ chrome, send, raw } = await openChrome(["--no-first-run", "--no-default-browser-check", "--password-store=basic", "--disable-gpu",
    "--window-position=0,0", "--window-size=1366,1000", "--disable-features=Translate", `--user-data-dir=${site.profile}`, ...INDOORS.args(site.profile), "about:blank"], { onEvent, timeoutMs: 45000, cmd: [process.env.SHOP_CHROME || "google-chrome"], env: INDOORS.env(site.profile) }));
  chrome.on("exit", () => end("gone"));
  const first = (await raw("Target.getTargets", {})).result.targetInfos.find(t => t.type === "page");
  const main = (await raw("Target.attachToTarget", { targetId: first.targetId, flatten: true })).result.sessionId;
  targetOf.set(main, first.targetId); pages.push({ targetId: first.targetId, sessionId: main }); ready = true;
  await raw("Target.setDiscoverTargets", { discover: true });
  await raw("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });   // browser-wide: a pop-up the page opens
  await show(main);
  await raw("Page.navigate", { url: site.start }, main);
} catch (e) { out({ t: "error", why: "can't start Chrome: " + e.message }); end(null); }
setTimeout(() => end("timeout"), LIFE_MS);

const mouse = (type, x, y, extra = {}) => raw("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra }, sid);
const px = (fx, fy) => [Math.max(0, Math.min(1, +fx || 0)) * meta.w, Math.max(0, Math.min(1, +fy || 0)) * meta.h];
// One at a time, in the order sent: a click's press and release, then the next key, so typing lands where it was meant and in order
let queue = Promise.resolve();
onLine = line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.t === "close") return end("closed");
  queue = queue.then(() => act(m)).catch(() => {});
};
early.splice(0).forEach(onLine);
async function act(m) {
  if (ended || !sid) return;
  {
    const [x, y] = px(m.fx, m.fy);
    if (m.t === "click") { await mouse("mouseMoved", x, y, { button: "none" }); await mouse("mousePressed", x, y); await sleep(60); await mouse("mouseReleased", x, y); }
    else if (m.t === "drag" && Array.isArray(m.pts) && m.pts.length >= 2 && m.pts.length <= 80) {
      const pts = m.pts.map(p => [...px(p[0], p[1]), Math.max(0, Math.min(200, +p[2] || 0))]);
      await mouse("mouseMoved", pts[0][0], pts[0][1], { button: "none" }); await mouse("mousePressed", pts[0][0], pts[0][1]);
      for (const [x2, y2, ms] of pts.slice(1)) { await sleep(ms); await mouse("mouseMoved", x2, y2, { buttons: 1 }); }
      const [xe, ye] = pts[pts.length - 1]; await sleep(40); await mouse("mouseReleased", xe, ye);
    }
    else if (m.t === "wheel") await raw("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: Math.max(-2000, Math.min(2000, +m.dy || 0)) }, sid);
    else if (m.t === "text" && typeof m.s === "string" && m.s.length <= 500) await raw("Input.insertText", { text: m.s }, sid);
    else if (m.t === "key" && KEYS[m.key]) {
      const k = { key: m.key, code: m.key, windowsVirtualKeyCode: KEYS[m.key], nativeVirtualKeyCode: KEYS[m.key] };
      // Enter must also send its character, or a form never submits on Enter (rawKeyDown alone fires keydown only)
      await raw("Input.dispatchKeyEvent", m.key === "Enter" ? { type: "keyDown", ...k, text: "\r", unmodifiedText: "\r" } : { type: "rawKeyDown", ...k }, sid);
      await raw("Input.dispatchKeyEvent", { type: "keyUp", ...k }, sid);
    }
    else if (m.t === "back") await raw("Runtime.evaluate", { expression: "history.back()" }, sid);
  }
}
process.stdin.on("end", () => end(null));   // the dash went away: so does the browser
