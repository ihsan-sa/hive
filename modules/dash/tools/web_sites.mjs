// web_sites.mjs: what the live sign-in (shop_signin.mjs web URL) and `web` (modules/web/web.mjs) share about sites the person signed in to
// from Settings › Connectors . dash.py keeps a copy of baseOf (web_base) and the
// file's format; test_shop_signin.py checks the two agree.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readlinkSync, rmSync, rmdirSync, mkdtempSync, chmodSync, renameSync, linkSync, statSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = process.env.HOME;
// The kept profile `web` uses for its visible retries of pages that came back blocked. No sign-in is ever made in it.
export const WEB_PROFILE = join(HOME, ".cache/web-profiles/default");
// Each site the person signs in to gets a profile of its own, used only for that site's pages (review of 2026-11-25: one shared profile let
// any page `web` was asked to read, from any site, ride the person's sessions, including ones picked up in passing like "Sign in with Google").
// Forget deletes the folder. Only this account can read these; cookies never leave them, and they never go to other Hives or remote runs.
export const SIGNED_DIR = join(HOME, ".cache/web-signed");
export const signedProfile = base => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(base) ? join(SIGNED_DIR, base) : null;
// {base: {"signed_at": epoch}}: written by the dash when the person finishes a sign-in, read by `web`. Hosts only: no path, no cookie.
export const SIGNED_FILE = join(HOME, ".hive/web-signins.json");

// The site a host belongs to, as people say it: www.etsy.com -> etsy.com, signin.ebay.ca -> ebay.ca, www.amazon.co.uk -> amazon.co.uk.
const SECOND = new Set(["co", "com", "org", "net", "ac", "gov", "edu", "ne", "or", "gc", "qc", "on"]);
export function baseOf(host) {
  const l = String(host || "").toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (l.length >= 3 && l[l.length - 1].length === 2 && SECOND.has(l[l.length - 2])) return l.slice(-3).join(".");
  return l.slice(-2).join(".");
}
export const baseOfUrl = u => { try { return baseOf(new URL(u).hostname); } catch { return ""; } };

// Sites nobody signs in to here and whose sessions `web` never uses: banks and payments, email and identity, government (web_refuse.json,
// read by dash.py too). Returns why, or "".
const REFUSE = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "web_refuse.json"), "utf8"));
export function refused(base) {
  const b = String(base || "").toLowerCase(), name = b.split(".")[0];
  for (const [k, l] of Object.entries(REFUSE.names)) if (l.includes(name)) return REFUSE.why[k];
  for (const [k, l] of Object.entries(REFUSE.bases)) if (l.includes(b)) return REFUSE.why[k];
  for (const [k, l] of Object.entries(REFUSE.ends)) if (l.some(e => b.endsWith(e))) return REFUSE.why[k];
  return name.includes("bank") ? REFUSE.why.money : "";
}

// A sign-in page, judged by its address only (never its text): a sign-in host (signin.ebay.com, login.microsoftonline.com) or path (/ap/signin, /login).
// Hosts like accounts., account., secure., id. also serve signed-in pages (account.microsoft.com, secure.newegg.com), so they count only
// with a password box showing (loginishHost).
const LOGIN_HOST = /^(login|signin|sign-in|auth|sso)\./i;
export const loginishHost = u => { try { return /^(accounts?|id|passport|secure|identity)\./i.test(new URL(u).hostname); } catch { return false; } };
const LOGIN_PATH = /\/(log-?in|sign-?in|signon|auth(enticate|orize)?|sso|ap\/signin|session\/new|account\/login|users?\/sign_in|oauth2?)(\/|\.|\?|$)/i;
export function isLoginUrl(u) { try { const x = new URL(u); return LOGIN_HOST.test(x.hostname) || LOGIN_PATH.test(x.pathname); } catch { return false; } }

export function readSigned() { try { const v = JSON.parse(readFileSync(SIGNED_FILE, "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } }

// Chrome must not keep passwords or form data in this profile : set before each launch, since a profile made
// before this change, or one Chrome rewrote, may lack them. Chrome keeps prefs it finds in Preferences when it writes the file back.
// The names are Chrome's own (checked against the installed binary's strings, test_shop_signin.py): credentials_enable_service turns the
// password manager off, credentials_enable_autosignin stops it signing in by itself.
export const NO_SAVE = { credentials_enable_service: false, credentials_enable_autosignin: false, "autofill.profile_enabled": false,
  "autofill.credit_card_enabled": false, "profile.password_manager_leak_detection": false };
export function noSavePrefs(profile) {
  const dir = join(profile, "Default"), f = join(dir, "Preferences");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let p = {};
  if (existsSync(f)) { try { p = JSON.parse(readFileSync(f, "utf8")); } catch { p = {}; } }
  if (!p || typeof p !== "object" || Array.isArray(p)) p = {};
  for (const [k, v] of Object.entries(NO_SAVE)) {
    const path = k.split("."); let o = p;
    for (const s of path.slice(0, -1)) { if (!o[s] || typeof o[s] !== "object") o[s] = {}; o = o[s]; }
    o[path[path.length - 1]] = v;
  }
  writeFileSync(f, JSON.stringify(p), { mode: 0o600 });
}

// What Chrome would otherwise keep outside a kept sign-in's profile: pages in ~/.cache, and a picture of its memory after a crash beside the
// machine's own Chrome. Both go inside the profile, so deleting the profile is a whole sign-out. modules/jlc-cart/paths.mjs has the same two,
// and a Hive can have either module alone: change both together (test_shop_signin.py compares them).
export const INDOORS = {args: (profile) => [`--disk-cache-dir=${join(profile, "disk-cache")}`], env: (profile) => ({BREAKPAD_DUMP_LOCATION: join(profile, "crashes")})};

// Chrome's lock is a link to "host-pid". A live owner (or one on another host, or one we may not signal) means another run has the profile;
// a dead one here (a killed Chrome) is left over, and goes. true: the profile is free now.
export function profileFree(profile) {
  let lock = null; try { lock = readlinkSync(join(profile, "SingletonLock")); } catch { return true; }
  const cut = lock.lastIndexOf("-"), host = lock.slice(0, cut), pid = +lock.slice(cut + 1);
  let alive = host !== hostname() || !(pid > 0);
  if (!alive) try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === "EPERM"; }
  if (alive) return false;
  for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) rmSync(join(profile, f), { force: true });
  return true;
}
// Chrome's own lock is taken only once Chrome starts, so two runs could both find a profile free and both start. A run holds this one from
// before Chrome starts until it exits: a folder made atomically (PROFILE.lock) naming "host-pid". Its owner gone, it is taken over.
// Returns a release function, or null while another live run holds it (or Chrome's own lock says a browser still has the profile).
// modules/jlc-cart/lock.mjs uses the same folder and format: change both together.
const readText = f => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
function ownerAlive(who) {
  const cut = who.lastIndexOf("-"), pid = +who.slice(cut + 1);
  if (who.slice(0, cut) !== hostname() || !(pid > 0)) return true;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
// A file in the folder that is there but empty was left by a power cut or by older code: we never make one. After 10 s its maker counts as gone.
const hollow = f => { const s = statSync(f, { throwIfNoEntry: false }); return !!s && s.size === 0 && Date.now() - s.mtimeMs > 10e3; };
// Several may try to take over at once: whoever makes the next free heir-N in the folder is the one, and only the heir may touch it. (Moving
// the folder away instead let a slow taker move the winner's new one.) An heir that died halfway leaves its number used; the next takes N+1.
// The owner is read again after winning: by then the folder can be a new run's.
// `note` is a file beside the folder that already says who we are. Linking it in makes owner and heir-N appear whole: a full disk or a kill
// halfway can't leave an empty one, which nobody could take over.
// The flush is for a power cut: without it the link can reach the disk before the name does. Two holders are still possible, but only if runs freeze
// at several exact moments: a slow loser removes heir-N by its path, which can by then be in a newer run's folder.
function inherit(d, note) {
  for (let n = 1; n < 1000; n++) {
    const mine = join(d, `heir-${n}`);
    try { linkSync(note, mine); }
    catch (e) { if (e.code !== "EEXIST") return false; const other = readText(mine); if (other ? ownerAlive(other) : !hollow(mine)) return false; continue; }
    const who = readText(join(d, "owner"));
    if (who ? ownerAlive(who) : !hollow(join(d, "owner"))) { rmSync(mine, { force: true }); return false; }
    try { renameSync(note, join(d, "owner")); return true; } catch { return false; }
  }
  return false;
}
function claim(d, note) {
  try { mkdirSync(d, { mode: 0o700 }); linkSync(note, join(d, "owner")); return true; }
  catch (e) {
    if (e.code !== "EEXIST") { if (e.code === "ENOENT") return false; throw e; }
    const who = readText(join(d, "owner"));
    if (!who && hollow(join(d, "owner"))) return inherit(d, note);
    if (!who) {   // being made right now, or its maker died in between: that one goes after 10 s, by an rmdir that fails once anything is in it
      try { if (Date.now() - statSync(d).mtimeMs > 10e3) rmdirSync(d); } catch {}
      return false;
    }
    return !ownerAlive(who) && inherit(d, note);
  }
}
export function lockProfile(profile) {
  const d = profile + ".lock", me = `${hostname()}-${process.pid}`, note = `${d}.new-${process.pid}`;
  mkdirSync(dirname(profile), { recursive: true, mode: 0o700 });
  try { writeFileSync(note, me, { flush: true }); if (!claim(d, note)) return null; } finally { rmSync(note, { force: true }); }
  const free = () => { process.off("exit", free); if (readText(join(d, "owner")) !== me) return; const gone = `${d}.gone-${process.pid}`; try { renameSync(d, gone); rmSync(gone, { recursive: true, force: true }); } catch {} };
  process.on("exit", free);
  if (profileFree(profile)) return free;
  free(); return null;
}
export async function waitLock(profile, ms) {
  for (const t0 = Date.now(); ; await new Promise(r => setTimeout(r, 1000))) { const f = lockProfile(profile); if (f) return f; if (Date.now() - t0 > ms) return null; }
}

// A virtual screen only this user can watch or type into: Xvfb takes only clients holding this run's cookie (an -auth file only we can
// read), and never TCP (as shop_signin.mjs does; review a31c707b29fe918db). A signed-in page shows on it, so no other account may connect.
// Returns {display, auth, stop}; the caller sets DISPLAY and XAUTHORITY for Chrome and calls stop() when done.
export async function privateScreen(size = "1400x1000x24") {
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "hive-screen-")); chmodSync(dir, 0o700);
  const auth = join(dir, "Xauthority"), cookie = randomBytes(16).toString("hex");
  const gone = x => { try { x?.kill(); } catch {} rmSync(dir, { recursive: true, force: true }); };
  for (let n = 90 + Math.floor(Math.random() * 400), tries = 0; tries < 40; n++, tries++) {
    rmSync(auth, { force: true });
    if (spawnSync("xauth", ["-q", "-f", auth, "add", `:${n}`, "MIT-MAGIC-COOKIE-1", cookie], { stdio: "ignore" }).status !== 0) { gone(); throw Error("xauth failed"); }
    chmodSync(auth, 0o600);
    // -terminate: the screen ends once its last client (Chrome) goes, even if whoever started it was killed before it could stop it
    const x = spawn("Xvfb", [`:${n}`, "-auth", auth, "-screen", "0", size, "-nolisten", "tcp", "-terminate"], { stdio: "ignore" });
    const died = await new Promise(r => { x.on("exit", () => r(true)); setTimeout(() => r(false), 700); });
    if (!died) return { display: `:${n}`, auth, stop: () => gone(x) };
  }
  gone(); throw Error("no free virtual screen");
}
