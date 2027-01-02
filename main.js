// The Hive as a desktop app. A thin shell: it finds the Hive on this machine (or installs it with the site's own installer),
// asks it for its address, and shows the web app in a window. All the product is the web app, so it has one version on every system.
'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, shell, session, net, Menu, screen, clipboard, dialog, safeStorage, globalShortcut } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const lib = require('./lib');
const gate = require('./gate');

let hiveUrl = null, child = null, kept = '', fails = 0, newer = null, shown = null;   // shown: the update notification, kept so its click still arrives
// The Hives the app can show (DESIGN-many-hives.md). The local one is found as before; its rules read its address as it is
// at the moment of asking. A remote one is one the person connected to by its address, kept in hives.json (step 3).
const local = { id: 'local', kind: 'local', first: true, name: 'This computer', url: () => hiveUrl, same: u => !!hiveUrl && lib.sameApp(u, hiveUrl), popups: new Set() };
let remotes = [], hivesFile = null, localState = ['starting', ''], stepNow = null;
// Another Hive on this computer (step 8.6): one the person opened from its row in the manager, kept in hives.json as
// {kind: 'local', user}. Its address (with its key) is asked of root's tool (`hive-admin open USER`) when a window opens it,
// and held in memory only, as this computer's own Hive's is.
let others = [];
// The app's windows (step 4). Each shows one Hive at a time: W = { bw, chosen, aside, views: Map(hive id -> its view), recent }.
// Two windows may show the same Hive, each with a view of its own; a window keeps its last few Hives' views so switching back is instant.
const wins = new Set();
let last = null, quitting = false, started = false;
const alive = W => !!W && !!W.bw && !W.bw.isDestroyed();
const all = () => [...wins].filter(alive);
// The local Hive is in the list unless the person connected to a Hive somewhere else instead of setting one up here
// (DESIGN-many-hives.md, step 5), and none is installed: then the app is only for the Hives they connected to.
const hasLocal = () => !store.extra.noLocal || !!hiveUrl || !!child || !!localCommand();
const hives = () => hasLocal() ? [local, ...others, ...remotes] : [...others, ...remotes];
const home = () => hives()[0] || local;   // where a new window goes when nothing else says
const many = () => hives().length > 1;   // the rail shows once a second Hive exists
const winOf = bw => all().find(W => W.bw === bw);
// The window a menu click, a key in a popup or a second launch means: the focused one, else the one focused last.
const front = () => winOf(BrowserWindow.getFocusedWindow()) || (alive(last) ? last : all().at(-1)) || null;
const logFile = () => path.join(app.getPath('userData'), 'app.log');
const log = t => lib.appendLog(logFile(), t);
const setupFile = path.join(__dirname, 'setup.html');

// Runs a command with no terminal of its own (so an installer that would ask on one says so instead of hanging), calling out(text) as it prints.
function run(cmd, out, timeoutMs, track = true) {
  return new Promise(resolve => {
    let all = '', t = null, p;
    try {
      const env = { ...process.env, ...(cmd.env || {}) };
      // Windows keeps the case a name was set with (PSModulePath, Path), so match it loosely.
      for (const k of cmd.unset || []) for (const have of Object.keys(env)) if (have.toLowerCase() === k.toLowerCase()) delete env[have];
      p = spawn(cmd.file, cmd.args, { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { return resolve({ code: -1, text: String(e.message || e) }); }
    const take = d => { const s = d.toString(); all += s; if (out) out(s); };
    p.stdout.on('data', take); p.stderr.on('data', take);
    if (timeoutMs) t = setTimeout(() => { try { p.kill(); } catch { } }, timeoutMs);
    p.on('error', e => { clearTimeout(t); resolve({ code: -1, text: all + String(e.message || e) }); });
    p.on('close', code => { clearTimeout(t); resolve({ code: code === null ? -1 : code, text: all }); });
    if (out && track) child = p;
  });
}

// Outside links go to the person's own browser (not in the tests, which have none).
// An email address opens the mail app (k3280); any other kind of address (file:, javascript:, a custom scheme) goes nowhere.
function external(url) {
  const mail = /^mailto:/i.test(url);
  if (!mail && !/^https?:\/\//.test(url)) return;
  if (process.env.HIVE_APP_TEST === '1') return log('external ' + (mail ? 'mailto' : hostOf(url)));   // the tests check where a link went, by its host only
  shell.openExternal(url);
}

// A message to a window's own page (only while it is the app's page), or to every window's.
function sendTo(W, name, ...a) { if (alive(W) && isSetup(W.bw.webContents)) W.bw.webContents.send(name, ...a); }
function sendAll(name, ...a) { for (const W of all()) sendTo(W, name, ...a); }
const setupUrl = require('url').pathToFileURL(setupFile).href;
const isSetupUrl = u => String(u).split(/[?#]/)[0] === setupUrl;
function isSetup(wc) { return isSetupUrl(wc.getURL()); }

// Waits until the address answers: a VM's port can come a moment after the Hive prints its address.
async function answers(url, ms) {
  const base = new URL(url).origin + '/', end = Date.now() + ms;
  for (;;) {
    const ok = await new Promise(res => {
      const q = require('http').get(base, { timeout: 2000 }, r => { r.resume(); res(true); });
      q.on('error', () => res(false)); q.on('timeout', () => { q.destroy(); res(false); });
    });
    if (ok) return true;
    if (Date.now() > end) return false;
    await new Promise(r => setTimeout(r, 1500));
  }
}

// True when the server at the address shows it holds the key (see lib.proofAsk), or the address carries none.
async function proves(url) {
  const p = lib.proofAsk(url, require('crypto').randomBytes(24).toString('base64url'));
  if (!p) return true;
  const got = await new Promise(res => {
    const q = require('http').get(p.ask, { timeout: 5000 }, r => {
      let b = ''; r.setEncoding('utf8');
      r.on('data', d => { b += d; if (b.length > 200) { q.destroy(); res(''); } });
      r.on('end', () => res(r.statusCode === 200 ? b : '')); r.on('error', () => res(''));
    });
    q.on('error', () => res('')); q.on('timeout', () => { q.destroy(); res(''); });
    setTimeout(() => { q.destroy(); res(''); }, 8000);   // an answer that drips in slowly is no answer
  });
  return lib.proofOk(p.want, got);
}

// The local Hive's own screen (setup, starting, didn't start). It shows in every window that is on the local Hive.
// The command for this computer's Hive: the one the app's installer makes, or else (Windows) the one the person opened from the
// first screen, in a Linux system of their own (hives.json, wslHive).
const localCommand = () => lib.openCommand(process.platform, process.env) || (wslHere() ? lib.wslHiveCommand(process.env, store.extra.wslHive) : null);
const wslHere = () => process.platform === 'win32' || (process.env.HIVE_APP_TEST === '1' && !!process.env.HIVE_APP_LXSS);   // the tests give the registry's answer as a file
const inWsl = () => (localCommand() || {}).distro || '';
// With the first screen up on Windows: is there a Hive in one of the person's own Linux systems? The screen doesn't wait for it;
// a found one is offered there, and opened only when they press Open. Asking starts that Linux system for a moment.
// oldWsl: none found, but an old one (v0.x) is in this Linux system; the screen gives the line that moves it, and a look again
// when the person comes back to the window finds the new one.
let wslFound = null, wslLooking = false, oldWsl = '';
// ... and is an old Hive (v0.x) on this PC, which Install would replace? Its line goes in the Install card when the answer is in.
let oldFound = null;
async function lookForOld() {
  const t = process.env.HIVE_APP_TEST === '1' && process.env.HIVE_APP_OLD;   // the tests give a folder that stands in for the three
  if (process.platform !== 'win32' && !t) return;
  try {
    oldFound = await lib.oldHive(t ? { LOCALAPPDATA: path.join(t, 'Local'), APPDATA: path.join(t, 'Roaming'), USERPROFILE: path.join(t, 'Home') } : process.env);
    log(oldFound ? 'an old Hive (v0.x) is here' + (oldFound.pending ? ', half moved' : '') : 'no old Hive (v0.x) here');
    if (oldFound) sendLocal('old', oldFound);
  } catch (e) { log('looking for an old Hive: ' + e.message); }
}
async function lookInWsl() {
  if (wslLooking || wslFound || !wslHere()) return;
  wslLooking = true;
  try {
    const f = process.env.HIVE_APP_TEST === '1' && process.env.HIVE_APP_LXSS;
    const names = lib.wslDistros(f ? fs.readFileSync(f, 'utf8') : (await run(lib.wslListCommand(process.env), null, 10000)).text);
    let old = '';
    for (const distro of names) {
      if (localCommand() || busy) return;   // an install started meanwhile
      const a = await run(lib.wslAsk(distro), null, 60000);
      let user = null;
      if (lib.wslSaid(a.text, 'hive-own')) user = '';
      else for (const u of lib.WSL_USERS) {
        if (lib.wslSaid(a.text, 'hive-user-' + u) && lib.wslSaid((await run(lib.wslAsk(distro, u), null, 60000)).text, 'hive-installed')) { user = u; break; }
      }
      if (user === null) { if (!old && lib.wslSaid(a.text, 'hive-old')) old = distro; continue; }
      wslFound = { distro, user }; oldWsl = '';
      log('a Hive is already in ' + distro + (user ? ', with its own user ' + user : ', in the account there'));
      sendLocal('found', distro);
      return;
    }
    if (localCommand() || busy) return;
    if (old && old !== oldWsl) { log('an old Hive (v0.x) is in ' + old); sendLocal('old-wsl', old); }
    oldWsl = old;
    if (names.length) log('no Hive in the ' + names.length + ' Linux systems here');
  } catch (e) { log('looking for a Hive in WSL: ' + e.message); } finally { wslLooking = false; }
}
async function showSetup(state, note) {
  log('screen ' + state + (note ? ': ' + note : ''));
  if (state === 'nostart') openEnded('nostart');
  localState = [state, note || ''];
  for (const W of all()) { closeView(W, local.id); if (W.chosen === local && !W.aside) display(W); }
}
function render(W, state, extra) {
  sendTo(W, 'state', state, { platform: process.platform, note: '', ...extra });
  if (newer) sendTo(W, 'newer', newer);
}

// What a window shows: its Hive's view over the app's own page, or the app's page (setup, Hives, Connect, can't reach).
// With more than one Hive the page's rail of Hives shows down the left and the view sits beside it.
function display(W) {
  if (!alive(W)) return;
  const h = W.chosen, bw = W.bw, mine = W.views.get(h.id), v = !W.aside && mine && !h.pending ? mine : null;
  const bar = v && barWanted(W) ? barOf(W) : null;
  for (const c of bw.contentView.children) if (c !== v && c !== bar) bw.contentView.removeChildView(c);
  rail(W);
  if (v) {
    // The bar goes under the Hive's view in the list (they don't overlap), so the Hive's view stays the top one.
    if (bar && !bw.contentView.children.includes(bar)) bw.contentView.addChildView(bar, 0);
    if (bar) barThread(W);
    devSoon();   // with no bar too: a Hive whose id isn't known yet is asked for it now, not at the next focus
    if (!bw.contentView.children.includes(v)) bw.contentView.addChildView(v);
    layout(W);
    const t = v.webContents.getTitle();
    bw.setTitle(t && !/^https?:|^about:/.test(t) ? t : h.name);
    v.webContents.focus();
    return;
  }
  bw.setTitle('Hive');
  if (W.aside) return;
  if (h === local) render(W, localState[0], { note: localState[1], step: stepNow, found: inWsl() || wslFound && wslFound.distro || '', old: oldFound, oldWsl, locked });
  else if (h.signin) render(W, 'signin', { name: h.name, host: hostOf(h.saved.url), waiting: !!h.gateRun, again: !h.fresh, why: h.why || '' });
  else if (h.kind === 'other' && !h.down) render(W, 'starting', { name: h.name, mac: process.platform === 'darwin' });
  else render(W, 'cantreach', { name: h.name, host: placeOf(h), why: h.why || '' });
  bw.webContents.focus();
}
const RAIL = 72, STRIP = 16;   // the rail's width open and folded, in the page's own pixels (setup.html), so they grow with the page's zoom
const folded = () => store.extra.railFolded === true;   // step 8c: the rail folded to a thin strip, for every window, kept in hives.json
function layout(W) {
  if (!alive(W)) return;
  const [width, height] = W.bw.getContentSize();
  const x = many() ? Math.round((folded() ? STRIP : RAIL) * W.bw.webContents.getZoomFactor()) : 0;
  const kids = W.bw.contentView.children, bar = W.bar && kids.includes(W.bar) ? Math.min(BAR, height) : 0;
  for (const c of kids) c.setBounds(c === W.bar ? { x, y: height - bar, width: Math.max(0, width - x), height: bar } : { x, y: 0, width: Math.max(0, width - x), height: height - bar });
}

// Signed from the start (projects/word-shell/SIGNED-FROM-START.md, step 1). The app keeps one device key in the owner's
// own account, and draws its own composer bar under the local Hive's page, from its own file: the Hive's page can't read
// or fill it, and tells it nothing but the open thread, which the app reads from the page's address. What the owner types
// there is signed for this Hive (its id, from the installer), the thread, the time and a nonce, and posted to the Hive.
// The bar shows for each Hive with an id (step 4: under a remote Hive's page too, and a Hive is asked for its id when it has none).
// A device whose key isn't pinned there yet shows the approve code in the bar instead (devOne, below).
const BAR = 76;
const composerFile = path.join(__dirname, 'composer.html');
const composerUrl = require('url').pathToFileURL(composerFile).href;
const isComposer = u => String(u).split(/[?#]/)[0] === composerUrl;
// A Hive's id: the local one's from its installer, a remote one's from its pin link, or for either (step 4) from the Hive's
// own {"op": "id"}, which nothing rests on: an id that isn't the Hive's only makes the approve codes differ, and posts unprovable.
const hiveOf = h => (h === local ? store.extra.localHive : h && h.saved && h.saved.hive) || '';
const barMeant = (h = local) => lib.HIVE_ID.test(hiveOf(h)) && (h !== local || !!hiveUrl);
const barWanted = W => !W.aside && barMeant(W.chosen);
function barOf(W) {
  if (W.bar && !W.bar.webContents.isDestroyed()) return W.bar;
  const b = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'composer-preload.js'), partition: 'app', ...PREFS } });
  b.setBackgroundColor(bg());
  const wc = b.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const own = (e, url) => { if (!isComposer(e.url || url)) e.preventDefault(); };
  wc.on('will-navigate', own); wc.on('will-redirect', own);
  keys(wc, W); menuFor(wc, null, W);
  wc.loadFile(composerFile).then(() => barThread(W), () => { });
  W.bar = b;
  return b;
}
function barThread(W) {
  if (!alive(W) || !W.bar || W.bar.webContents.isDestroyed()) return;
  const v = W.views.get(W.chosen.id);
  W.bar.webContents.send('thread', v ? lib.threadOf(v.webContents.getURL()) : '');
  devPush(W);
}
// The key file: { v: 1, enc (safeStorage locked it), store (the backend that did, on Linux), key (the private key, PKCS8,
// base64) }, only the owner's to read. On Linux with no keyring Electron falls back to a fixed password ("basic_text"): that
// is no lock, so it's written down as such and never called a keychain. The Mac doesn't use its keychain at all while the
// app is ad-hoc signed: each update changes the signature, so macOS would ask for the login password before every read of
// the key (a dialog to click, and on a runner with no one to answer it, a hang). There the file's mode keeps it, in the
// owner's account, out of the agents' reach (they run as another user, in the Hive's VM); a signed build can switch it on. A file that can't be read is set aside (with the
// time, so a second one doesn't overwrite the first) and a new key made, to be pinned again; a keychain that is locked just
// now (a start at login before it opens) is not a bad file, so then there's no key until it opens and nothing is replaced.
let dev = null, devWhy = '';
const keyFile = () => path.join(app.getPath('userData'), 'device-key.json');
const keyStore = () => { if (process.platform === 'darwin') return 'file'; try { return process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : 'os'; } catch { return 'unknown'; } };
const useKeychain = () => process.platform !== 'darwin';
const keyLocked = () => { const b = keyStore(); return b !== 'basic_text' && b !== 'unknown' && b !== 'file'; };
function deviceKey() {
  if (dev) return dev;
  const f = keyFile();
  if (fs.existsSync(f)) {
    let j = null, plainKey = null;
    try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { }
    if (j && j.enc && typeof j.key === 'string') {
      try { plainKey = safeStorage.decryptString(Buffer.from(j.key, 'base64')); }
      catch (e) {
        if (!safeStorage.isEncryptionAvailable()) { devWhy = 'locked'; log('device key: the keychain is not open yet (' + e.message + '); nothing replaced'); return null; }
      }
    } else if (j) plainKey = j.key;
    dev = plainKey == null ? null : lib.deviceKey(plainKey);
    if (dev) { devWhy = ''; return dev; }
    const bad = f + '.bad-' + new Date().toISOString().replace(/[:.]/g, '-');
    try { fs.renameSync(f, bad); } catch { }
    log('device key unreadable: set aside as ' + path.basename(bad) + ', a new one made (it needs pinning again)');
    devWhy = 'new';
  }
  const k = lib.newDeviceKey(), store = keyStore();
  let enc = false, key = k.pkcs8;
  try { if (useKeychain() && safeStorage.isEncryptionAvailable()) { key = safeStorage.encryptString(k.pkcs8).toString('base64'); enc = true; } } catch { }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  try { fs.unlinkSync(f + '.new'); } catch { }   // a leftover would keep its own mode: write a fresh one, the owner's only
  fs.writeFileSync(f + '.new', JSON.stringify({ v: 1, enc, store, key }) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(f + '.new', f);
  log('device key made, ' + lib.keyFingerprint(k.key) + (enc && keyLocked() ? ', locked by the OS keychain' : ', not locked by a keychain (' + (enc ? store : 'none') + '): only the file\'s mode keeps it'));
  return dev = k;
}
const publicKey = () => { try { return deviceKey().key; } catch (e) { log('device key: ' + e.message); return null; } };
// The signed post, to the Hive's own address, in its session (so its sign-in cookie goes with it).
function postSigned(h, url, body, header) {
  const raw = Buffer.isBuffer(body);   // a file's bytes (step 5), or the signed post
  return new Promise(done => {
    let q, out = '', end = false;
    const fin = r => { if (!end) { end = true; clearTimeout(tm); done(r); } };
    const tm = setTimeout(() => { try { q.abort(); } catch { } fin({ ok: false, unsure: true, why: "The Hive didn't answer. Try again." }); }, raw ? 300000 : 15000);
    try { q = net.request({ url, method: 'POST', session: sessionFor(h), useSessionCookies: true, redirect: 'error' }); }
    catch (e) { return fin({ ok: false, why: "Couldn't reach the Hive." }); }
    q.setHeader('content-type', raw ? 'application/octet-stream' : 'application/json');
    q.setHeader(header, '1');
    q.on('response', r => {
      r.on('data', d => { if (out.length < 4096) out += d; });
      r.on('end', () => {
        let j = {}; try { j = JSON.parse(out); } catch { }
        if (r.statusCode >= 200 && r.statusCode < 300) return fin({ ok: true, id: typeof j.id === 'string' ? j.id.slice(0, 40) : '', ref: typeof j.ref === 'string' ? j.ref.slice(0, 400) : '' });
        fin({ ok: false, status: r.statusCode, unsent: r.statusCode === 401, unsure: r.statusCode >= 500, said: typeof j.error === 'string', why: 'The Hive said: ' + (typeof j.error === 'string' ? lib.plain(j.error).replace(/\s+/g, ' ') : 'no (' + r.statusCode + ')').slice(0, 160) });   // its words, marked as its
      });
      r.on('error', () => fin({ ok: false, unsure: true, why: "The Hive's answer broke off." }));
    });
    q.on('error', e => fin({ ok: false, unsent: lib.notSent(e && e.message), unsure: !lib.notSent(e && e.message), why: "Couldn't reach the Hive." }));
    q.end(raw ? body : JSON.stringify(body));
  });
}
// The rail: one tile per Hive (the one this window shows marked), and + for Connect. Names are sent as text, drawn as text.
const COLORS = ['#2f62c9', '#0f7a65', '#8a3fb8', '#b4461b', '#0e6f8a', '#6b6f1a'];
const placeOf = h => h.kind === 'other' ? h.user + "'s Hive on this computer" : hostOf(h.saved.url);
function where(h) {
  const s = health(h), more = s === 'signin' ? ' · sign in needed' : s === 'down' ? ' · not answering' : '';
  if (h.kind === 'other') return 'On this computer · ' + h.user + more;
  return h === local ? (hiveUrl ? 'On this computer' + more : 'On this computer, not running') : hostOf(h.saved.url) + more;
}
// App layer, step 4: 'ok' (reachable), 'signin' (sign-in needed), 'down' (can't reach), '' (not asked yet). The latest inbox
// answer says it; before one, a window's failed load.
function health(h) {
  if (h.signin) return 'signin';
  if (h === local && !hiveUrl) return 'down';
  const st = inbox.get(h.id);
  return (st && st.reach) || (h.down ? 'down' : '');
}
function rail(W) {
  const mac = process.platform === 'darwin';
  sendTo(W, 'rail', { show: many(), folded: folded(), list: hives().map((h, i) => ({ id: h.id, name: h.name, ini: ([...String(h.name).trim()][0] || '?').toUpperCase(), local: h === local,
    where: where(h), health: health(h), current: h === W.chosen, icon: icons[h.id] || null, count: countOf(h), key: i < 9 ? (mac ? '⌘' : 'Ctrl+') + (i + 1) : '',
    color: h === local ? '#f5b800' : COLORS[hives().filter(x => x !== local).indexOf(h) % COLORS.length], ink: h === local ? '#1a1a1a' : '#ffffff' })) });
}
// Each Hive's icon (step 8b), kept in icons.json beside hives.json as {id: data: address}: the picture its page names as its icon,
// taken inline or fetched from that same Hive in its own session (so with its sign-in), no redirects, 10 s, 256 KB at most.
// The Hive's built-in mark or no icon gives the tile its letter again; a failed fetch keeps the icon it had.
let icons = {};
const iconTry = new Map();   // a count per Hive, so an older fetch that ends late doesn't overwrite a newer answer
const iconsFile = () => path.join(app.getPath('userData'), 'icons.json');
function loadIcons() {
  try { icons = lib.validIcons(JSON.parse(fs.readFileSync(iconsFile(), 'utf8'))); } catch { icons = {}; }
}
function setIcon(id, url) {
  if ((icons[id] || null) === (url || null)) return;
  if (url) icons[id] = url; else delete icons[id];
  const tmp = iconsFile() + '.tmp';
  try { fs.writeFileSync(tmp, JSON.stringify(icons), { mode: 0o600 }); fs.renameSync(tmp, iconsFile()); } catch (e) { log('icons.json not saved: ' + e.message); }
  for (const W of all()) rail(W);
}
function takeIcon(h, wc, urls) {
  const n = (iconTry.get(h.id) || 0) + 1; iconTry.set(h.id, n);
  const p = lib.pickIcon(urls, h.same);
  if (!p) return;
  if (p.kind !== 'fetch') return setIcon(h.id, p.kind === 'data' ? p.url : null);
  wc.session.fetch(p.url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
    .then(async r => r.status === 200 && Number(r.headers.get('content-length') || 0) <= lib.ICON_MAX
      ? lib.iconData(r.headers.get('content-type'), Buffer.from(await r.arrayBuffer())) : null)
    .then(d => { if (d && iconTry.get(h.id) === n && hiveById(h.id)) setIcon(h.id, d); }, e => log('icon not fetched from ' + hostOf(p.url) + ': ' + e.message));
}
const hostOf = u => { try { return new URL(u).host; } catch { return ''; } };
function closeView(W, id) {
  const v = W.views.get(id);
  if (!v) return;
  W.views.delete(id); W.recent = W.recent.filter(x => x !== id);
  if (alive(W)) try { W.bw.contentView.removeChildView(v); } catch { }
  setImmediate(() => { try { if (!v.webContents.isDestroyed()) v.webContents.close(); } catch { } });
}
// A window keeps the views of the last three Hives it showed; an older one goes, unless it is playing sound or was let
// use the microphone (a call in it goes on).
const heard = new WeakSet();
function trim(W) {
  for (const id of W.recent.slice(3)) {
    const v = W.views.get(id);
    if (v && !(v.webContents.isCurrentlyAudible() || heard.has(v.webContents))) closeView(W, id);
  }
}

// At each launch, and once a day while the app keeps running (it starts at login and stays in the tray, so a Mac that is rarely
// logged out would otherwise never hear of a release), ask the site (and only the site) which app is current. A newer one is said
// on the setup screen and, once per version, in a system notification that opens the download page. Nothing installs itself.
// The daily asks add `?running=1` and nothing else, so the site's launch count can leave them out.
const NEWER_EVERY_MS = () => Number(process.env.HIVE_APP_NEWER_EVERY_MS) || 24 * 3600 * 1000;
let newerTimer = null;
function checkNewerDaily() { if (!newerTimer) newerTimer = setInterval(() => checkNewer(true), NEWER_EVERY_MS()); }
function checkNewer(running = false) {
  // Chromium's own fetch: it goes through the system's proxy and certificates as the browser does. No redirects, 10 s in all, 4 KB.
  // A failed or late first ask is logged and tried once more (a fresh Windows profile's first fetch can wait on proxy discovery:
  // run 46270513677 asked nothing within 10 s, and the silent catch left no trace).
  const { net } = require('electron');
  const t0 = Date.now();
  // A re-check while running also says so in its user agent: the site's counts can't see a query string, and these are not launches.
  const ask = ms => net.fetch(lib.SITE + '/app-version.json' + (running ? '?running=1' : ''), { redirect: 'error', signal: AbortSignal.timeout(ms), cache: 'no-store',
    ...(running ? { headers: { 'User-Agent': app.userAgentFallback + ' HiveAppRunning/1' } } : {}) });
  ask(10000)
    .catch(e => { log(`version check failed after ${Date.now() - t0} ms: ${String(e).slice(0, 200)}; trying once more`); return ask(20000); })
    .then(r => r.status === 200 && Number(r.headers.get('content-length') || 0) <= 4000 ? r.text() : '')
    .then(b => {
      const v = b.length <= 4000 ? lib.newerApp(app.getVersion(), b) : null;
      if (!v) return;
      newer = v; log('update notice ' + v);
      sendAll('newer', v);
      const seenFile = path.join(app.getPath('userData'), 'newer-seen.txt');
      let seen = ''; try { seen = fs.readFileSync(seenFile, 'utf8').trim(); } catch { }
      if (seen === v) return;
      // Marked seen only once the notification has really shown, so a launch where it couldn't show tries again next time.
      const mark = () => { try { fs.writeFileSync(seenFile, v); } catch { } };
      const { Notification } = require('electron');
      if (process.env.HIVE_APP_TEST === '1') { mark(); return; }
      if (!Notification.isSupported()) { log('notification not supported'); return; }
      shown = new Notification({ title: 'A newer Hive app is available', body: `Version ${v}. Click to open the download page.` });
      // Said in the log either way, so a report (and the Windows runner's toast test) shows whether it really appeared.
      shown.on('show', () => { log('notification shown ' + v); mark(); });
      shown.on('failed', (e, err) => log('notification failed: ' + String(err).slice(0, 300)));
      shown.on('click', () => { external(lib.downloadPage('update')); shown = null; });
      shown.on('close', () => { shown = null; });
      shown.show();
    })
    .catch(e => log(`version check failed after ${Date.now() - t0} ms: ${String(e).slice(0, 200)}`));
}

// How the first screen ended, counted (Windows opens that never reached an install, 2026-11-28: nobody could tell Not now from
// a closed window). A launch that shows the first screen asks the site once more when it ends: lib.firstScreenUrl, one of five
// words in the path and nothing else, through the same fetch as the version check. Once a launch; the answer is ignored.
// The word waits in hives.json (firstScreen) until it is sent: 'left' from the moment the screen shows, then how it ended. A
// computer shut down on the first screen (Windows ends the app without a before-quit) leaves it there, and the next launch says it.
let firstScreen = '', firstSent = null;   // '' not shown, 'shown' showing, 'ended' told
function firstShown() {
  if (firstScreen || !all().some(W => W.chosen === local && !W.aside)) return;
  firstScreen = 'shown';
  store.extra.firstScreen = 'left'; saveHives();
}
function firstAsk(how) {
  const { net } = require('electron');
  return net.fetch(lib.firstScreenUrl(how), { redirect: 'error', signal: AbortSignal.timeout(3000), cache: 'no-store' }).then(r => r.arrayBuffer());
}
// At launch, before this launch's own first screen: what the last one couldn't say. Tried once, then forgotten.
function firstLeft() {
  const how = store.extra.firstScreen;
  if (how === undefined) return;
  delete store.extra.firstScreen; saveHives();
  if (!lib.firstScreenUrl(how)) return;
  log('first screen last time: ' + how);
  firstAsk(how).catch(() => { });
}
function firstEnded(how) {
  if (firstScreen !== 'shown') return;
  firstScreen = 'ended';
  log('first screen ' + how);
  store.extra.firstScreen = how; saveHives();
  firstSent = firstAsk(how).then(() => { delete store.extra.firstScreen; saveHives(); }).catch(() => { }).finally(() => { firstSent = null; });
}

// How each install the app ran ended, counted (2026-12-04: an outside Mac's Hive ran but never checked in, and nothing said
// whether the install stopped or setup was left): one of four words in the path, once per run; the answer is ignored.
function installEnded(how) {
  const url = lib.installEndUrl(how);
  if (!url || quitting) return;   // the app quitting killed the installer: a cancel, not a stop
  log('install end ' + how);
  const { net } = require('electron');
  net.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000), cache: 'no-store' })
    .then(r => r.arrayBuffer(), () => { }).catch(() => { });
}

// How the first open after an install the app ran ended (SETUP-STARTED.md part A): lib.openEndUrl, asked once per install.
let openPing = false;
function openEnded(how) {
  if (!openPing || quitting) return;
  openPing = false;
  log('open after install ' + how);
  const { net } = require('electron');
  net.fetch(lib.openEndUrl(how), { redirect: 'error', signal: AbortSignal.timeout(3000), cache: 'no-store' })
    .then(r => r.arrayBuffer(), () => { }).catch(() => { });
}
// The first screen's "Tell Hive's makers how far setup gets" box: kept for the whole run and passed to every installer the
// setup screen starts (Install, Accept and install, Try again, Repair), as HIVE_SETUP_CHECKIN. null until the screen says.
let setupCheckin = null;

// Finds the Hive and shows it (in every window on it); the setup screen if there's none or it won't start.
let sorry = '';
let skipVirt = false;   // the person said virtualization is on already: the installer's check is left out
const upNow = () => (process.env.HIVE_APP_TEST === '1' && Number(process.env.HIVE_APP_UPTIME)) || require('os').uptime();
async function open(installed = false, key = null) {
  const cmd = localCommand();
  if (!cmd && !busy && !child) {
    const m = store.extra.restart, then = lib.afterRestart(m, Date.now(), upNow());
    if (then && m.skip) skipVirt = true;
    if (then === 'wait') return void await (m.virt ? showSetup('virt', m.virt) : showSetup('restart', 'again'));
    if (then === 'go') {
      log('the computer has restarted: the install carries on');
      // Kept until the install ends, so one cut off in the middle carries on too; n stops it going round for ever.
      m.n = (m.n || 0) + 1; saveHives();
      if (typeof m.checkin === 'boolean') setupCheckin = m.checkin;
      return void await install(!!m.accept);
    }
    if (m) { delete store.extra.restart; saveHives(); }
  }
  if (!cmd) { await showSetup('welcome'); firstShown(); lookForOld(); return void lookInWsl(); }
  await showSetup('starting');
  let url = key || cmd.url || null, said = '';
  if (cmd.keep && kept !== cmd.keep.args.join(' ')) {
    kept = cmd.keep.args.join(' ');
    try { spawn(cmd.keep.file, cmd.keep.line, { cwd: cmd.keep.cwd, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' })
      .on('error', () => { kept = ''; }).on('exit', () => { kept = ''; }).unref(); } catch { kept = ''; }   // cmd.exe ends at once; the next open starts another, which ends by itself while one runs
  }
  if (!url) {
    // A Mac's or Windows' Linux system can take a couple of minutes to wake after a boot.
    const ask = async () => { const t0 = Date.now(), r = await run(cmd, null, 240000);
      if (!lib.localUrl(r.text)) log(`hive ${cmd.args.join(' ')} ended ${r.code} after ${Math.round((Date.now() - t0) / 1000)} s with no address: ${lib.redact(lib.plain(r.text)).trim().split('\n').pop().slice(0, 300)}`);
      return r; };
    let r = await ask();
    if (!lib.localUrl(r.text) && lib.vmSshDown(process.platform, r.text)) {
      log("the Hive's VM refused ssh, so the app restarts the VM once");
      await run({ file: cmd.file, args: ['vm', 'stop'] }, null, 120000);
      r = await ask();
    }
    // Right after an install the Mac's VM can be between states for a moment, so `hive web` ends at once with only Lima's
    // start warning (run 46299043631, 19 s after the install; the next open of the same Hive worked). Like the installer,
    // ask again for a minute before saying it didn't start. Only then: a Hive that won't start at any other time says so at once.
    for (let i = 0; installed && process.platform === 'darwin' && !lib.localUrl(r.text) && i < 6; i++) {
      await new Promise(res => setTimeout(res, 10000));
      r = await ask();
    }
    url = lib.localUrl(r.text); said = lib.redact(lib.plain(r.text)).trim();
  }
  if (!url) return showSetup('nostart', said.slice(-2000));
  url = lib.pin(url);
  sorry = "The Hive's app didn't answer. " + (cmd.url ? 'It runs in another account of this machine: start it there (sudo -iu hive hive open --print), then try again.' : '');
  if (!await answers(url, cmd.url ? 4000 : Number(process.env.HIVE_APP_ANSWER_MS) || 90000)) return showSetup('nostart', sorry);
  // The address is the key. It goes only to a server that shows it already has it; anything else on that port gets nothing.
  if (!await proves(url)) return showSetup('nostart', "What answers on the Hive's address didn't show that it is the Hive, so the app didn't sign in to it. If the Hive on this computer is an older one, " + (cmd.distro ? 'the install line, run in ' + cmd.distro + ',' : 'Repair') + " brings it up to date. If not, another program may be using the Hive's port.");
  // Under a user of its own (Linux), its launcher's address holds no key: until this app has signed in once, say how.
  if (cmd.url && !key && await signedOut(url)) return lock(cmd.url, '');
  hiveUrl = url;
  log('opened the Hive');
  watch(); inboxSoon();
  for (const W of all()) { closeView(W, local.id); if (W.chosen === local) openLocal(W); else rail(W); }
}
// Does the Hive at this address turn this app away? Only a clear no counts; anything else opens it as before.
async function signedOut(url) {
  try { return (await sessionFor(local).fetch(new URL(url).origin + '/api/inbox?limit=5&brief=1', { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) })).status === 401; } catch { return false; }
}
// The Hive that the install line made under a user of its own, and this app has no sign-in for it yet. Root's tool gives it after
// the system's password box (pkexec); or the person runs the line the screen shows and pastes the address it prints.
let locked = null, unlocking = false;
function lock(at, why) {
  const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  locked = { at, why, user: lib.launcherUser(read(process.env.HIVE_APP_PORTS || '/var/lib/hive/ports'), read(process.env.HIVE_APP_PASSWD || '/etc/passwd'), at) };
  return showSetup('locked');
}
ipcMain.on('unlock', async e => {
  if (!fromSetup(e) || !locked || localState[0] !== 'locked' || unlocking || busy || child) return;
  const { at, user } = locked; unlocking = true;
  try {
    const x = await run(lib.adminCommand(process.platform, process.env, ['open', user]), null, 300000), u = x.code === 0 ? lib.localUrl(x.text) : null;
    log('hive-admin open ' + user + ': ' + x.code + (u ? '' : ' ' + lib.redact(lib.plain(x.text)).trim().slice(-300)));
    if (!u) return void await lock(at, x.code === 126 ? 'The password box was closed.' : "Your system couldn't ask for the password here. Use the line below.");
    if (!lib.sameHive(lib.pin(u), lib.pin(at))) return void await lock(at, "The address it gave is another Hive's. Use the line below.");
    await open(false, u);
  } finally { unlocking = false; }
});
ipcMain.on('unlock-with', async (e, text) => {
  if (!fromSetup(e) || !locked || localState[0] !== 'locked' || unlocking || busy || child) return;
  const { at } = locked, u = lib.localUrl(String(text).slice(0, 2000)); unlocking = true;
  try {
    if (!u || !new URL(u).hash || !lib.sameHive(lib.pin(u), lib.pin(at))) return void await lock(at, "That isn't the address the line prints. Copy the whole of it: it starts with http:// and has a # in it.");
    await open(false, u);
  } finally { unlocking = false; }
});
// The local Hive in this window: its sign-in address, or a page of it a link asked for.
// A first load that never settles (seen on Windows CI: the view never commits and nothing more happens) is not left hanging:
// after HIVE_APP_LOAD_MS the app says in its log what it saw and tries again in a fresh view, twice, then shows the screen that
// says the Hive didn't answer. A log line that never comes means the app itself was stuck (board 111014537970, k3461).
const LOAD_MS = () => Number(process.env.HIVE_APP_LOAD_MS) || 30000;
function openLocal(W, at, tries = 0) {
  const v = viewFor(W, local), u = hiveUrl, wc = v.webContents;
  const mine = () => alive(W) && W.views.get(local.id) === v && hiveUrl === u;
  display(W);
  log('loading the Hive' + (tries ? ' (try ' + (tries + 1) + ')' : ''));
  let done = false;
  const late = setTimeout(async () => {
    if (done || !mine()) return;
    const shown = wc.isDestroyed() ? 'gone' : wc.getURL() ? 'a page' : 'nothing';
    const up = await answers(u, 4000);
    if (done || !mine()) return;
    log('the Hive took over ' + LOAD_MS() / 1000 + ' s to load (the view shows ' + shown + '; the Hive ' + (up ? 'answers' : "doesn't answer") + ')');
    if (tries < 2 && up) {
      closeView(W, local.id);
      try { sessionFor(local).closeAllConnections().catch(() => { }); } catch { }
      return void openLocal(W, at, tries + 1).catch(() => { });
    }
    hiveUrl = null; showSetup('nostart', sorry);
  }, LOAD_MS());
  return wc.loadURL(at || u).then(() => { done = true; clearTimeout(late); fails = 0; openEnded('shown'); if (W.chosen === local && W.views.get(local.id) === v) display(W); },
    () => { done = true; clearTimeout(late); if (!mine()) return; hiveUrl = null; showSetup('nostart', sorry); });
}

// While the Hive is showing, ask again now and then: if another program has taken its port (the Hive restarted under the window),
// the windows leave it for the setup screen instead of sending the sign-in cookie on to it.
let watcher = null;
function watch() {
  clearInterval(watcher);
  watcher = setInterval(async () => {
    if (!hiveUrl || !all().some(W => W.views.has(local.id))) return;
    const u = hiveUrl;
    if (await proves(u) || hiveUrl !== u) return;
    hiveUrl = null;
    showSetup('nostart', "The Hive stopped answering at its address (or another program took it), so the app left it. Try again signs in once the Hive answers.");
  }, Number(process.env.HIVE_APP_WATCH_MS) || 30000);
}

// What the installer says goes to the windows on the local Hive.
const sendLocal = (name, ...a) => { for (const W of all()) if (W.chosen === local && !W.aside) sendTo(W, name, ...a); };
async function install(accept) {
  if (child || busy) return;
  busy = { kind: 'install', user: null };   // review row 51: taken before the first await, so a second press can't start another
  try { await installRun(accept); } finally { busy = null; }
}
async function installRun(accept) {
  stepNow = null;
  await showSetup('installing');
  // Redact whole lines: a key split across two chunks would slip past the pattern.
  let pend = '';
  const cmd = lib.installCommand(process.platform, process.env, accept, publicKey(), null, setupCheckin);
  if (skipVirt) cmd.env = { ...cmd.env, HIVE_SKIP_VIRT_CHECK: '1' };
  const r = await run(cmd, s => {
    pend += s;
    const at = lib.installStep(pend);
    if (at && (!stepNow || at.name !== stepNow.name || at.n !== stepNow.n)) { stepNow = at; sendLocal('step', at); }
    const i = Math.max(pend.lastIndexOf('\n'), pend.lastIndexOf('\r'));
    if (i >= 0) { sendLocal('log', lib.redact(lib.plain(pend.slice(0, i + 1)))); pend = pend.slice(i + 1); }
  });
  if (pend) sendLocal('log', lib.redact(lib.plain(pend)));
  child = null;
  let what = lib.installResult(r.code, r.text, process.platform);
  log('installer exit ' + r.code + ' -> ' + what + ': ' + lib.plain(r.text).slice(-1500));
  // "Done" with no Hive to show for it (Windows' installer ends the same way when it stops) is a stop: keep what it said on the screen.
  if (what === 'done' && !lib.openCommand(process.platform, process.env)) what = 'failed';
  installEnded(what === 'virt' ? 'failed' : what);
  // Windows has to restart first, or the person turns virtualization on: what they chose is kept, and the app (it starts at login) carries on by itself.
  const virt = what === 'virt' ? lib.virtNote(r.text) : '', was = store.extra.restart || {};
  if (what === 'restart' || virt) store.extra.restart = { at: Date.now(), up: upNow(), n: (was.virt || '') === virt && was.n || 0, accept: !!accept, checkin: setupCheckin, ...(virt ? { virt, skip: skipVirt } : {}) };
  else if (what !== 'accept') delete store.extra.restart;
  saveHives();
  if (what === 'done') {
    openPing = true;
    // The Hive's id, for the signed bar (step 1); an installer that prints none leaves the bar off.
    const id = lib.hiveIdFrom(r.text);
    if (id) store.extra.localHive = id; else delete store.extra.localHive;
    saveHives();
    return open(true);
  }
  localState = [what, virt];
  sendLocal('state', what, { platform: process.platform, note: virt });
}

// The windows' sizes and places, and the Hive each showed, are kept in the app's own data folder (nothing from the Hive)
// and come back at the next launch: { v: 1, windows: [{ hive, x, y, width, height, maximized }] }, the focused one last.
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function savedWindows() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { }
  return lib.windowsState(saved, screen.getAllDisplays().map(d => d.workArea), hives().map(h => h.id));
}
// Saved when a window opens, changes Hive, moves or resizes (a moment after), and closes; Playwright's close and a
// system shutdown don't always reach before-quit, so nothing waits for the end.
function saveAll(but) {
  if (!started) return;
  const f = front(), list = all().filter(W => W !== but).sort((a, b) => (a === f) - (b === f));
  if (!list.length) return;
  const windows = list.map(W => {
    const b = W.bw;
    if (!b.isMinimized() && !b.isFullScreen()) W.rect = { ...b.getNormalBounds(), maximized: b.isMaximized() };
    return { hive: W.chosen.id, ...(W.rect || {}) };
  });
  try { fs.writeFileSync(stateFile(), JSON.stringify({ v: 1, windows })); } catch { }
}

const PREFS = { contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: !app.isPackaged };
const bg = () => require('electron').nativeTheme.shouldUseDarkColors ? '#111111' : '#ffffff';
// A window on Hive h, at rect (as saved) or a little down from the front one; at, if given, is the page of h to open.
function create(h, rect, at) {
  const f = front(), fb = !rect && f ? f.bw.getNormalBounds() : null;
  const place = rect ? { width: rect.width, height: rect.height, ...('x' in rect ? { x: rect.x, y: rect.y } : {}) }
    : fb ? lib.nextWindow(fb, screen.getDisplayMatching(fb).workArea) : {};
  const bw = new BrowserWindow({
    width: 1280, height: 860, ...place, minWidth: 380, minHeight: 500, title: 'Hive', backgroundColor: bg(),
    // Windows and Linux show the menu bar, since its Hives menu is how you move between Hives (DESIGN-many-hives.md, step 3).
    autoHideMenuBar: false,
    // A Mac can gather the windows as tabs of one (Window > Merge All Windows, or its "prefer tabs" setting).
    ...(process.platform === 'darwin' ? { tabbingIdentifier: 'hive' } : {}),
    icon: path.join(__dirname, 'build', 'icon.png'),
    // The app's own page has a session of its own, in memory: it shares nothing with any Hive.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), partition: 'app', ...PREFS },
  });
  const W = { bw, chosen: h, aside: false, asideState: null, views: new Map(), recent: [], rect: null, tick: null };
  wins.add(W); last = W;
  shownTotal = -1; shownRail = '';   // its rail and (Windows) its taskbar dot are drawn on the next count
  if (rect && rect.maximized) bw.maximize();
  const later = () => { clearTimeout(W.tick); W.tick = setTimeout(saveAll, 500); };
  bw.on('resize', later); bw.on('move', later);
  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) bw.on(ev, () => layout(W));
  bw.on('page-title-updated', e => e.preventDefault());   // the title is the Hive's (display sets it)
  bw.on('focus', () => { if (oldWsl && localState[0] === 'welcome') lookInWsl(); last = W; menu(); devSoon(); inboxSoon(); });
  bw.on('close', () => { clearTimeout(W.tick); if (!quitting) saveAll(all().length > 1 ? W : null); });
  bw.on('closed', () => {
    for (const id of [...W.views.keys()]) closeView(W, id);
    if (W.bar) { const b = W.bar; W.bar = null; setImmediate(() => { try { if (!b.webContents.isDestroyed()) b.webContents.close(); } catch { } }); }
    wins.delete(W);
    if (last === W) last = all().at(-1) || null;
    menu();
  });
  // The app's own page only ever shows itself: every link from it goes to the browser.
  const wc = bw.webContents;
  wc.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  const own = (e, url) => { if (!isSetupUrl(e.url || url)) e.preventDefault(); };
  wc.on('will-navigate', own); wc.on('will-redirect', own);
  menuFor(wc, null, W); keys(wc, W);
  openHive(W, h, at);
  W.recent = [h.id];
  menu(); saveAll();
  bw.loadFile(setupFile).then(() => display(W), () => { });
  return W;
}

// One Hive's page in one window: a view of its own, in the Hive's session, held while the window shows another Hive so
// switching back is instant. Its guards are bound to its Hive and its window.
function viewFor(W, h) {
  const v = new WebContentsView({ webPreferences: { session: sessionFor(h), ...PREFS } });
  v.setBackgroundColor(bg());
  W.views.set(h.id, v); W.recent = [h.id, ...W.recent.filter(x => x !== h.id)];
  const wc = v.webContents;
  guard(wc, h, W); keys(wc, W); menuFor(wc, h, W);
  // The Hive's page hides its own composer when the app's bar is under it: the app says so in the user agent (HiveBar/1), which the
  // dash's boot turns into html.app-bar (contract with the dash's looks, board 1128143557af). Set before the first load.
  // Every Hive view says HiveApp/1: the dash then shows no notices of its own and offers no Web Push, since the app gives them (App layer).
  wc.setUserAgent(lib.appAgent(wc.getUserAgent()));
  if (barMeant(h)) wc.setUserAgent(lib.barAgent(wc.getUserAgent()));
  wc.on('page-favicon-updated', (_e, urls) => takeIcon(h, wc, urls));
  // A Hive that had no inbox to give (not signed in yet, not open yet) is asked again once its page has loaded.
  wc.on('did-finish-load', () => { const st = inbox.get(h.id); if (!st || !st.ok) inboxSoon(true); });
  for (const ev of ['did-navigate', 'did-navigate-in-page']) wc.on(ev, () => { if (W.views.get(h.id) === v && W.chosen === h) barThread(W); });
  wc.on('page-title-updated', (_e, t) => { if (alive(W) && W.chosen === h && !W.aside && W.views.get(h.id) === v) W.bw.setTitle(t || h.name); });
  wc.on('did-fail-load', (_e, code, desc, url, main) => {
    if (!main || code === -3 || W.views.get(h.id) !== v) return;
    if (h === local) {
      // The Hive stopped under the window (an update, a restart): go and find it again rather than show a blank page.
      if (!(hiveUrl && lib.isLocal(url))) return;
      hiveUrl = null;
      // A few tries, then the screen that says so (with Try again and Repair), not a loop.
      if (++fails > 3) { fails = 0; showSetup('nostart', "The Hive's app stopped answering."); } else setTimeout(open, 1500);
      return;
    }
    if (h.kind === 'other') { h.at = null; return otherFailed(W, h, failWords(code, desc)); }
    if (!h.pending) remoteFailed(W, h, failWords(code, desc));
  });
  return v;
}
// Hive h in window W, by its kind: the local one once it has an address, a remote one, another one on this computer.
function openHive(W, h, at) {
  if (h.kind === 'remote') openRemote(W, h, at); else if (h.kind === 'other') openOther(W, h, at); else if (hiveUrl) openLocal(W, at);
}
// Another Hive on this computer (step 8.6): root's tool starts it if it was stopped and gives its address, which, as the
// local Hive's, is used only once what answers there shows it holds the key. On Linux that asks for the admin password.
async function openOther(W, h, at) {
  h.down = false; h.why = '';
  if (!h.at) {
    if (!h.asking) h.asking = (async () => {
      const x = await run(lib.adminCommand(process.platform, process.env, ['open', h.user]), null, 300000);
      const u = x.code === 0 ? lib.localUrl(x.text) : null;
      if (!u) return { why: x.code === 126 || x.code === 127 ? 'The admin prompt was closed.' : h.user + " didn't give its address" + (lib.plain(x.text).trim() ? ': ' + lib.redact(lib.plain(x.text)).trim().slice(-200) : '.') };
      const url = lib.pin(u);
      if (!await answers(url, 30000)) return { why: h.user + " didn't answer at its address." };
      if (!await proves(url)) return { why: "What answers on " + h.user + "'s address didn't show that it is that Hive, so the app didn't sign in to it." };
      return { url };
    })().finally(() => { h.asking = null; });
    display(W);
    const got = await h.asking;
    if (!got.url) return otherFailed(W, h, got.why);
    h.at = got.url;
    log('opened ' + h.user + "'s Hive");
  }
  if (!alive(W) || W.views.has(h.id) || !hives().includes(h)) return;
  const v = viewFor(W, h);
  v.webContents.loadURL(at || h.at).then(() => { if (W.chosen === h && W.views.get(h.id) === v) display(W); }, () => { });
  display(W);
}
function otherFailed(W, h, why) {
  h.down = true; h.why = why;
  log("couldn't open " + h.user + "'s Hive: " + why);
  inboxSoon(true);
  for (const o of all()) { closeView(o, h.id); if (o.chosen === h && !o.aside) display(o); else rail(o); }
}
function otherFrom(s) {
  const h = { id: s.id, kind: 'other', user: s.user, saved: s, name: s.name, at: null, popups: new Set(), down: false, why: '' };
  h.url = () => h.at; h.same = u => !!h.at && lib.sameApp(u, h.at);
  return h;
}
function openRemote(W, h, at) {
  if (h.signin) return;   // its window shows the sign-in screen until a sign-in comes back
  h.down = false; h.why = '';
  const v = viewFor(W, h);
  if (!h.saved.gate) return void v.webContents.loadURL(at || h.saved.url).catch(() => { });   // a failure arrives as did-fail-load
  // Behind a gate: with no sign-in left in its session the window asks for one, rather than load the gate's page.
  gateCookie(h).then(ok => {
    if (!alive(W) || W.views.get(h.id) !== v) return;
    if (ok) v.webContents.loadURL(at || h.saved.url).catch(() => { }); else needSignIn(h);
  });
}
function remoteFailed(W, h, why) {
  h.down = true; h.why = why;
  log('cannot reach ' + hostOf(h.saved.url) + ': ' + why);
  inboxSoon(true);
  closeView(W, h.id);
  if (W.chosen === h && !W.aside) display(W); else rail(W);
}
function failWords(code, desc) {
  const d = (String(desc || '').match(/ERR_[A-Z_]+/) || [''])[0];   // the error's name only: the message carries the address, key and all
  if (/NAME_NOT_RESOLVED|NAME_RESOLUTION/.test(d)) return 'No computer answers to that name. Check the address.';
  if (/CERT|SSL/.test(d)) return "Its certificate isn't one this computer trusts, so the app didn't connect. It has no way to go on anyway.";
  if (/CONNECTION_REFUSED/.test(d)) return 'Nothing answered at that address. The Hive may be stopped.';
  if (/TIMED_OUT|INTERNET_DISCONNECTED|NETWORK_CHANGED|ADDRESS_UNREACHABLE/.test(d)) return "It didn't answer. Check this computer's internet connection.";
  return `It didn't answer (${d || 'error ' + code}).`;
}

// Links that leave a Hive's own app open in the person's browser. The same rules for the Hive's view, for a window its
// page opens, and for where a server sends either of them on. Each guard is bound to its own Hive and window, not to
// whichever Hive the window shows now (DESIGN-many-hives.md R12). W is null for a window the Hive's page opened.
const otherHive = (h, url) => hives().find(o => o !== h && o.url() && o.same(url));
// A page of Hive o, asked for from another Hive's page: in a window already showing o, else in a new one.
function showIn(o, url) {
  const W = [front(), ...all()].find(x => alive(x) && x.chosen === o && !x.aside);
  if (!W) return create(o, null, url);
  const v = W.views.get(o.id);
  if (v) v.webContents.loadURL(url).catch(() => { }); else openHive(W, o, url);
  if (W.bw.isMinimized()) W.bw.restore();
  W.bw.focus();
}
function guard(wc, h, W) {
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (h.same(url)) {
      // A plain link to the Hive's own page (target=_blank, a middle click) opens a window of the app on it; a page the
      // Hive opens as a popup (a sign-in) stays a popup, which keeps the opener's session: the same Hive and no other.
      if (W && (disposition === 'foreground-tab' || disposition === 'background-tab')) { create(h, null, url); return { action: 'deny' }; }
      // Framed, opaque and not on top, whatever the page asked: a popup can't pass for the app's own bar.
      return { action: 'allow', overrideBrowserWindowOptions: { frame: true, transparent: false, alwaysOnTop: false, autoHideMenuBar: true, backgroundColor: bg(), webPreferences: { ...PREFS } } };
    }
    const o = otherHive(h, url);
    if (o) showIn(o, url); else external(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    const u = e.url || url;
    if (h.same(u)) return;
    e.preventDefault();
    const o = otherHive(h, u);
    if (o) showIn(o, u); else external(u);
  });
  wc.on('will-redirect', (e, url, _inPlace, isMain) => {
    const u = e.url || url;
    if (h.same(u)) return;
    e.preventDefault();
    // A remote Hive behind a sign-in gate sends its page to the gate. That isn't the Hive, so the view doesn't follow:
    // the window asks for a sign-in in the browser (a Cloudflare Access gate, step 6), or says where it was sent.
    if (h.kind === 'remote' && (e.isMainFrame ?? isMain) && W && W.views.get(h.id)?.webContents === wc) {
      const at = hostOf(u);
      if (h.pending) h.blocked = at; else gateOrFail(W, h, u);
      return;
    }
    external(u);
  });
  wc.on('did-create-window', w => {
    h.popups.add(w); w.on('closed', () => h.popups.delete(w));
    if (process.platform !== 'darwin') w.removeMenu();
    guard(w.webContents, h, null); keys(w.webContents, null); menuFor(w.webContents, h, null);
  });
}
// Windows and Linux have no View menu, so the keys one would give: zoom, and reload (a Hive's page, not the app's own);
// and those of the Hives menu, which a key in a Hive's page would otherwise not reach: Ctrl+1..9 and Ctrl+Shift+N.
function keys(wc, W) {
  if (process.platform === 'darwin') return;
  wc.on('before-input-event', (e, input) => {
    const a = lib.shortcut(input);
    if (!a) return;
    e.preventDefault();
    const at = alive(W) ? W : front();
    if (a.startsWith('hive:')) { const h = hives()[Number(a.slice(5)) - 1]; if (h && at) choose(at, h); return; }
    if (a === 'newWindow') return void create(at ? at.chosen : local);
    if (a === 'reload') { if (!(alive(W) && wc === W.bw.webContents)) wc.reload(); return; }
    wc.setZoomLevel(a === 'zoomReset' ? 0 : Math.max(-3, Math.min(5, wc.getZoomLevel() + (a === 'zoomIn' ? 0.5 : -0.5))));
    // The app's page zooms with its rail, so the Hive's view beside it moves over.
    if (alive(W) && wc === W.bw.webContents) { layout(W); setTimeout(() => layout(W), 50); }
  });
}
// The right-click menu. With one Hive, as before: copy a link, cut/copy/paste. With many, a link can open in a new window
// of the app (on its own Hive) or in the browser, and this Hive's own links and images can be saved.
function menuFor(wc, h, W) {
  wc.on('context-menu', (_e, p) => {
    const owner = BrowserWindow.fromWebContents(wc) || (alive(W) ? W.bw : null);
    let items;
    if (h && many()) {
      const whereIs = u => h.same(u) ? 'this' : otherHive(h, u) ? 'hive' : 'outside';
      const browser = lib.browserLabel(app.getApplicationNameForProtocol('https://'));
      items = lib.linkMenu(p, whereIs).map(k => {
        if (k === '-') return { type: 'separator' };
        if (k === 'openWindow') return { label: 'Open link in new window', click: () => { const o = h.same(p.linkURL) ? h : otherHive(h, p.linkURL); if (o) create(o, null, p.linkURL); } };
        if (k === 'openBrowser') return { label: browser, click: () => external(p.linkURL) };
        if (k === 'saveLink') return { label: 'Save link as…', click: () => wc.downloadURL(p.linkURL) };
        if (k === 'copyLink') return { label: 'Copy link', click: () => clipboard.writeText(p.linkURL) };
        if (k === 'copyImage') return { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) };
        if (k === 'saveImage') return { label: 'Save image as…', click: () => wc.downloadURL(p.srcURL) };
        return { role: k };
      });
    } else items = lib.contextItems(p).map(k => k === 'copyLink' ? { label: 'Copy link', click: () => clipboard.writeText(p.linkURL) } : { role: k });
    if (items.length) Menu.buildFromTemplate(items).popup(owner ? { window: owner } : {});
  });
}

// The remote Hives, kept in hives.json in the app's own data folder: each one's id, name and address, never its key
// (the key opens the Hive once; after that the sign-in is the cookie in its own session).
let store = lib.parseHives(null), connecting = false;
const partitionDir = id => path.join(app.getPath('userData'), 'Partitions', 'hive-' + id);
const removedIds = () => Array.isArray(store.extra.removed) ? store.extra.removed.filter(id => /^[a-f0-9]{16}$/.test(id)) : [];
function remoteFrom(s) {
  return { id: s.id, kind: 'remote', saved: s, name: s.name, url: () => s.url, same: u => lib.sameHive(u, s.url), popups: new Set(), down: false, why: '' };
}
function loadHives() {
  hivesFile = path.join(app.getPath('userData'), 'hives.json');
  let text = null;
  try { text = fs.readFileSync(hivesFile, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') text = ''; }
  store = lib.parseHives(text);
  if (store.error) log('hives.json: ' + store.error);
  remotes = store.hives.filter(s => s.kind === 'remote').map(remoteFrom);
  // An entry for this account's own Hive (the os user on Linux, hive in the Hive system) is the local one, never a second tile.
  const mine = process.platform === 'linux' ? require('os').userInfo().username : 'hive';
  others = store.hives.filter(s => s.kind === 'local' && s.user !== mine).map(otherFrom);
  // What a removed Hive's session left on disk goes before any session opens on it.
  const gone = removedIds();
  for (const id of gone) try { fs.rmSync(partitionDir(id), { recursive: true, force: true }); } catch (e) { log('left a removed Hive\'s files: ' + e.message); }
  if (gone.length && !store.error) { store.extra.removed = []; saveHives(); }
}
function saveHives() {
  if (store.error || !hivesFile) return;   // a list that couldn't be read is kept as it is, not written over
  store.hives = [...store.hives.filter(s => s.kind !== 'remote' && s.kind !== 'local'), ...others.map(h => h.saved), ...remotes.map(h => h.saved)];
  const tmp = hivesFile + '.tmp';
  try { fs.writeFileSync(tmp, lib.stringifyHives(store), { mode: 0o600 }); fs.renameSync(tmp, hivesFile); } catch (e) { log('hives.json not saved: ' + e.message); }
}

// This window shows Hive h. Its view is opened if the window has none, and the views of Hives it showed long ago go.
function choose(W, h) {
  if (!alive(W) || !h) return;
  W.chosen = h; W.aside = false;
  if (!W.views.has(h.id)) openHive(W, h);
  W.recent = [h.id, ...W.recent.filter(x => x !== h.id)];
  trim(W);
  display(W);
  if (store.extra.last !== h.id) { store.extra.last = h.id; saveHives(); }
  menu(); saveAll();
}
// The app's own Hives and Connect screens, over whichever Hive the window shows (Back returns to it).
const asideList = W => hives().map(h => ({ id: h.id, name: h.name, current: h === W.chosen, where: where(h), remote: h.kind !== 'local', devices: !!pinUrl(h) && lib.HIVE_ID.test(hiveOf(h)) }));
function showAside(W, state) {
  if (!alive(W)) return;
  W.aside = true; W.asideState = state;
  display(W);
  render(W, state, state === 'hives' ? { list: asideList(W), noLocal: !hasLocal(), found: inWsl(), ...(loginCan() ? { login: loginOn() } : {}) } : {});
  menu();
}

async function connect(W, text) {
  if (connecting) return;
  connecting = true;
  try { const why = await connectNow(W, String(text || '').trim().slice(0, 2000)); if (why) sendTo(W, 'connect-error', why); }
  catch (e) { sendTo(W, 'connect-error', "The app couldn't connect: " + String(e.message || e).slice(0, 200)); }
  finally { connecting = false; }
}
async function connectNow(W, t) {
  if (!t) return "Type the Hive's address.";
  if (/^hive:/i.test(t)) {
    const p = lib.pinLink(t);
    if (!p) return "That Hive link isn't whole. Copy the whole hive:// line the installer printed, or ask root for a new one: sudo hive-admin pin-link USER.";
    const why = await connectNow(W, p.url) || await pinKey(W, p);
    if (why && alive(W)) showAside(W, 'connect');   // the Hive's view may be back over the Connect screen: show why over it
    return why;
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = (/^(localhost|127\.|\[::1\])/i.test(t) ? 'http://' : 'https://') + t;
  t = lib.pin(t);
  const a = lib.addressRule(t);
  if (!a.ok) return a.why;
  if (hiveUrl && lib.sameHive(a.url, hiveUrl)) { choose(W, local); return ''; }
  const have = remotes.find(h => lib.sameHive(a.url, h.saved.url));
  if (have) { choose(W, have); return ''; }
  const full = new URL(t); full.search = '';   // the address as typed, #key and all: it is loaded once, never stored
  const s = { id: lib.newId([...remotes.map(h => h.id), ...others.map(h => h.id), ...store.hives.map(x => x.id), ...removedIds()]), kind: 'remote', url: a.url, name: new URL(a.url).hostname, order: remotes.length + 1 };
  const h = remoteFrom(s);
  // A Hive behind a sign-in gate (step 6) is kept at once and signed in to in the browser; its window waits for that.
  let g = null;
  try { g = await gate.probe(sessionFetch(h), a.url); }
  catch (e) { forget(h); store.extra.removed = [...removedIds(), h.id]; saveHives(); log('connect refused ' + hostOf(a.url) + ': ' + e.message); return e.message; }
  if (g) {
    if (!alive(W)) return '';
    s.gate = g; h.signin = true; h.fresh = true;
    keep(W, h, ' (behind a sign-in gate)');
    signIn(h);
    return '';
  }
  // Over plain http (this computer only) the server must first show it holds the key; over https the certificate is the proof.
  if (full.protocol === 'http:' && !await proves(full.href)) return "What answers at that address didn't show it is the Hive with that key, so the app sent it nothing.";
  if (!alive(W)) return '';
  h.pending = true;
  const v = viewFor(W, h);
  let why = '', timer;
  try {
    await Promise.race([v.webContents.loadURL(full.href), new Promise((_r, no) => { timer = setTimeout(() => no(new Error('ERR_TIMED_OUT')), 30000); })]);
  } catch (e) { why = failWords(0, e.code || e.message); }
  clearTimeout(timer);
  if (h.blocked) why = sentOn(h, h.blocked);
  if (!why && !alive(W)) why = 'The window closed.';
  if (why) {
    if (alive(W)) closeView(W, h.id);
    forget(h);
    store.extra.removed = [...removedIds(), h.id]; saveHives();
    log('connect refused ' + hostOf(a.url) + ': ' + why);
    return why;
  }
  h.pending = false;
  keep(W, h, '');
  return '';
}
// The one-time pin link (SIGNED-FROM-START.md, step 3). The app sends its device key to root's pinner through the Hive's
// /api/pin, with a MAC only the link's holder can make; the token itself is never sent, and the link goes into no log. The
// answer counts only with root's MAC under the same token, so a page can't pretend the key was pinned. A pinned Hive's id
// (proved by that MAC) is kept with it, so its signed bar knows which Hive it signs for.
async function pinKey(W, p) {
  const d = deviceKey();
  if (!d) return devWhy === 'locked' ? "Your keychain isn't open yet, so the app has no key to pin. Open it, then open the link again." : "The app has no device key to pin.";
  const at = new URL(p.url);
  if (!await proves(p.url)) return "What answers at that address didn't show it is the Hive with that key, so the app sent it nothing.";
  const got = await pinPost(p.url, { ...lib.pinRequest(p.pin, p.hive, d.key), name: lib.deviceName(require('os').hostname()) });   // the name only labels it in Devices; the mac covers hive and key
  if (!got) { log('pin link: no answer from ' + at.host); return "The Hive didn't pass the link on to its pinner. It needs an update: sudo ./install.sh on the server."; }
  if (got.ok !== true) { const why = String(got.why || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 200); log('pin link refused: ' + why); return 'The Hive\'s pinner refused the link: ' + why; }
  if (!lib.pinProofOk(p.pin, p.hive, d.key, got)) { log('pin link: an answer without root\'s proof from ' + at.host); return "The answer didn't come from the server's root pinner, so the app doesn't count its key as pinned."; }
  const h = hiveUrl && lib.sameHive(p.url, hiveUrl) ? local : remotes.find(x => lib.sameHive(p.url, x.saved.url));
  if (h) gotHiveId(h, p.hive);
  log('pinned this device (' + got.fp + ') for Hive ' + p.hive.slice(0, 8) + ' at ' + at.host);
  return '';
}
// One request to root's pinner through the Hive's /api/pin (the dash relays it only from this computer, so only a Hive at a
// local address, its own or one reached through a tunnel). Its answer, or null.
function pinPost(url, req) {
  let at; try { at = new URL(url); } catch { return Promise.resolve(null); }
  const body = JSON.stringify(req);
  return new Promise(res => {
    const q = require('http').request({ host: '127.0.0.1', port: at.port, path: '/api/pin', method: 'POST', timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Hive-Dash': '1', 'X-H2-Dash': '1' } }, r => {
      let b = ''; r.setEncoding('utf8');
      r.on('data', x => { b += x; if (b.length > 65536) { q.destroy(); res(null); } });
      r.on('end', () => { try { const j = r.statusCode === 200 ? JSON.parse(b) : null; res(j && typeof j === 'object' && typeof j.ok === 'boolean' ? j : null); } catch { res(null); } }); r.on('error', () => res(null));
    });
    q.on('error', () => res(null)); q.on('timeout', () => { q.destroy(); res(null); });
    q.end(body);
  });
}
const pinUrl = h => { const u = h === local ? hiveUrl : h && h.saved && h.saved.url; return u && lib.isLocal(u) ? u : ''; };
const pinWhy = got => got ? String(got.why || 'no reason given').replace(/[\u0000-\u001f]/g, ' ').slice(0, 160) : "the Hive didn't pass it on (it may need sudo ./install.sh to update)";

// Approve a device (SIGNED-FROM-START.md, step 4). Each Hive a window shows is polled through root's pinner. On a device whose
// key isn't pinned for it, the app asks (committing to a random n), waits for a pinned device's r, then reveals n, and its bar
// shows the code. On a pinned device the app opens each new ask with its own random r, and once the ask's n is in, its bar
// shows the Approve card with the same code. Only the code is for the owner to compare; the name is the asker's own word.
// The pinner checks everything; the app just never signs an approval it didn't draw. State lives only while the app runs.
const devState = new Map();   // hive id -> { mine: 'pinned' | 'asking' | 'removed' | '', why, code, n, c, cards, opened: {fp: {c, r}}, dismissed: Set }
const SHAPE = { key: /^[A-Za-z0-9_-]{87}$/, c: /^[a-f0-9]{64}$/, r: /^[a-f0-9]{32}$/, n: /^[a-f0-9]{32}$/, fp: /^[a-f0-9]{20}$/ };
const shaped = (a, ks) => a && typeof a === 'object' && ks.every(k => typeof a[k] === 'string' && SHAPE[k].test(a[k]));
let devTimer = null, devBusy = false, devNext = 0;
function devSoon() { devNext = 0; if (!devTimer) devTimer = setInterval(devTick, 1000); setImmediate(devTick); }
async function devTick() {
  if (devBusy || Date.now() < devNext) return;
  const shown = [...new Set(all().filter(W => alive(W) && barWanted(W) && W.views.get(W.chosen.id)).map(W => W.chosen))];
  const ids = [...new Set(all().filter(W => alive(W) && !W.aside && W.views.get(W.chosen.id) && !barMeant(W.chosen) && pinUrl(W.chosen)).map(W => W.chosen))];
  if (!shown.length && !ids.length) { clearInterval(devTimer); devTimer = null; return; }
  devBusy = true;
  try { for (const h of ids) await devId(h); for (const h of shown) await devOne(h); }
  catch (e) { log('approve: ' + e.message); }
  finally {
    devBusy = false;
    // Quick while something is under way (an ask, a card), slow while nothing is.
    const busy = [...devState.values()].some(s => s.mine === 'asking' || Object.keys(s.opened).length);
    devNext = Date.now() + (busy ? 3000 : Number(process.env.HIVE_APP_DEV_MS) || 15000);   // the tests shorten the slow wait
  }
}
// A Hive with no id yet: ask the Hive for it, once a run, and give its open pages the bar.
const idAsked = new Set();
async function devId(h) {
  if (idAsked.has(h)) return;
  idAsked.add(h);
  const got = await pinPost(pinUrl(h), { op: 'id' });
  if (!got || got.ok !== true || !lib.HIVE_ID.test(got.hive || '') || barMeant(h)) return;
  log('Hive id ' + got.hive.slice(0, 8) + ' from ' + (h === local ? 'this computer\'s Hive' : hostOf(h.saved.url)) + ' (its own word)');
  gotHiveId(h, got.hive);
}
// A Hive's id is known now: keep it, and its open pages get the bar (told in the user agent, so they hide their own composer).
function gotHiveId(h, hive) {
  if (h === local) store.extra.localHive = hive; else h.saved.hive = hive;
  saveHives();
  for (const W of all()) {
    const v = W.views.get(h.id), wc = v && v.webContents;
    if (wc && !wc.isDestroyed() && barMeant(h) && !/\bHiveBar\//.test(wc.getUserAgent())) {
      const again = () => {
        if (wc.isDestroyed() || /\bHiveBar\//.test(wc.getUserAgent())) return;
        wc.setUserAgent(lib.barAgent(wc.getUserAgent()));
        let u = null; try { u = new URL(wc.getURL()); } catch { }
        if (u && u.pathname === '/login') wc.loadURL(u.origin + '/'); else wc.reload();   // the sign-in page, with its key gone from the hash, would ask again
      };
      // A new user agent or a reload would abort a first load still under way, which reads as a Hive that didn't answer: wait for it.
      if (wc.isLoading() || !wc.getURL()) wc.once('did-stop-loading', again); else again();
    }
    display(W);
  }
}
async function devOne(h) {
  const url = pinUrl(h), hive = hiveOf(h);
  let d = null; try { d = deviceKey(); } catch (e) { log('device key: ' + e.message); }
  if (!url || !d) return;
  const st = devState.get(hive) || { mine: '', why: '', code: '', n: '', c: '', cards: [], opened: {}, dismissed: new Set() };
  devState.set(hive, st);
  const L = await pinPost(url, { op: 'list', hive });
  if (!L || L.ok !== true || !Array.isArray(L.asks) || !Array.isArray(L.keys)) {   // no step 4 there yet: the bar signs as before
    if (st.mine) { st.mine = ''; st.cards = []; devPushAll(h); }
    return;
  }
  const fp = lib.keyFingerprint(d.key), me = L.keys.find(k => k && k.fp === fp), was = JSON.stringify([st.mine, st.why, st.code, st.cards.map(c => c.fp + c.code)]);
  if (me && !me.revoked) {
    if (st.mine === 'asking') log('this device is approved for Hive ' + hive.slice(0, 8));
    Object.assign(st, { mine: 'pinned', why: '', code: '', n: '', c: '' });
    const asks = L.asks.filter(a => shaped(a, ['fp', 'key', 'c']) && a.fp !== fp && lib.keyFingerprint(a.key) === a.fp);
    for (const f of Object.keys(st.opened)) if (!asks.some(a => a.fp === f && a.c === st.opened[f].c)) delete st.opened[f];   // approved, gone, or asked again
    for (const a of asks) {
      if (a.r || st.dismissed.has(a.fp + a.c)) continue;
      const r = lib.hex32(), got = await pinPost(url, { op: 'challenge', hive, fp: a.fp, r });
      if (got && got.ok === true) { st.opened[a.fp] = { c: a.c, r }; log('opened the ask of device ' + a.fp); }
    }
    st.cards = asks.filter(a => shaped(a, ['r', 'n']) && st.opened[a.fp] && st.opened[a.fp].r === a.r && st.opened[a.fp].c === a.c && !st.dismissed.has(a.fp + a.c) && lib.approveCommit(a.key, a.n) === a.c)
      .map(a => ({ fp: a.fp, name: lib.deviceName(a.name), code: lib.approveCode(hive, a.key, a.c, a.r, a.n), req: { hive, key: a.key, c: a.c, r: a.r, n: a.n } }));
  } else if (me) {
    Object.assign(st, { mine: 'removed', why: '', code: '', cards: [] });
  } else {
    st.cards = [];
    const a = L.asks.find(x => x && x.fp === fp);
    if (!a || !st.n || a.c !== st.c) {   // not asking yet, or the ask ran out (10 min), or it's from before the app started
      st.n = lib.hex32(); st.c = lib.approveCommit(d.key, st.n); st.code = '';
      const got = await pinPost(url, { op: 'ask', hive, key: d.key, c: st.c, name: lib.deviceName(require('os').hostname()) });
      if (got && got.ok === true && got.pinned) st.mine = 'pinned';
      else if (got && got.ok === true) { st.mine = 'asking'; st.why = ''; log('asked to be approved for Hive ' + hive.slice(0, 8)); }
      else { st.mine = 'asking'; st.why = pinWhy(got); st.n = ''; }
    } else if (shaped(a, ['r']) && !a.n) {
      const got = await pinPost(url, { op: 'reveal', hive, fp, n: st.n });
      if (got && got.ok === true) { st.code = lib.approveCode(hive, d.key, st.c, a.r, st.n); st.why = ''; } else st.why = pinWhy(got);
    } else if (shaped(a, ['r'])) st.code = lib.approveCode(hive, d.key, st.c, a.r, st.n);   // always from this device's own n, never the list's
    else st.code = '';
  }
  if (JSON.stringify([st.mine, st.why, st.code, st.cards.map(c => c.fp + c.code)]) !== was) devPushAll(h);
}
function devPush(W) {
  if (!alive(W) || !W.bar || W.bar.webContents.isDestroyed()) return;
  const st = devState.get(hiveOf(W.chosen));
  W.bar.webContents.send('device', st ? { mine: st.mine, why: st.why, code: st.code, cards: st.cards.map(c => ({ fp: c.fp, name: c.name, code: c.code })) } : { mine: '', why: '', code: '', cards: [] });
}
const devPushAll = h => { for (const W of all()) if (W.chosen === h) devPush(W); };

// A Hive just connected to joins the list, and window W shows it.
function keep(W, h, note) {
  remotes.push(h);
  // Connected with no Hive on this computer (the welcome's "somewhere else"): nothing is installed, and the windows that
  // were offering to set one up go to this Hive. Setting one up later is on the Hives screen.
  const none = !hasLocal() || (!hiveUrl && !child && !localCommand());
  if (none) store.extra.noLocal = true;
  saveHives();
  log('connected ' + hostOf(h.saved.url) + note + (none ? ' (no Hive on this computer)' : ''));
  choose(W, h);
  if (none) for (const o of all()) if (o !== W && o.chosen === local) choose(o, h);
  // The other windows' rails gain the new Hive (and the rail shows, now that there are two).
  for (const o of all()) if (o !== W) { if (o.aside) rail(o); else display(o); }
}

// Sign-in gates (DESIGN-many-hives.md step 6). A Hive behind Cloudflare Access is signed in to in the person's own
// browser (gate.js). The token that comes back becomes the CF_Authorization cookie in that Hive's session only, and when
// it runs out the windows on that Hive ask for a sign-in again. The token itself is never logged or kept anywhere else.
// Words for a Hive whose page sends the app on to another address. The app never follows it, as that address isn't the
// Hive the person added; the person can add it themselves if it is theirs.
const sentOn = (h, at) => `${hostOf(h.saved.url)} sends the app on to ${at}, another address, so the app stopped there. If your Hive is at ${at}, connect to that instead: Hives…, then Connect to a Hive….`;
// A request through a Hive's own session (its name lookup, proxy and certificate rules) for gate.js. No cookies go with
// it, and a redirect is answered, not followed (Electron's own fetch refuses that).
function sessionFetch(h) {
  return (url, o = {}) => new Promise((res, rej) => {
    const q = net.request({ url, method: o.method || 'GET', session: sessionFor(h), redirect: 'manual', credentials: 'omit', useSessionCookies: false });
    for (const [k, v] of Object.entries(o.headers || {})) q.setHeader(k, v);
    const done = (status, headers, body) => res({ status, ok: status >= 200 && status < 300, text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => Buffer.from(body),
      headers: { get: n => { const v = headers[String(n).toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : String(v); } } });
    q.on('redirect', (status, _m, _to, headers) => { q.abort(); done(status, headers, ''); });
    q.on('response', r => {
      const bits = []; let n = 0;
      r.on('data', d => { n += d.length; if (n > 1 << 20) { q.abort(); rej(new Error('answer too long')); } else bits.push(d); });
      r.on('end', () => done(r.statusCode, r.headers, Buffer.concat(bits).toString('utf8'))); r.on('error', rej);
    });
    q.on('error', rej);
    q.end();
  });
}
const gateOrigin = h => new URL(h.saved.url).origin;
// True when the Hive's session holds a sign-in with time left; it sets the timer for when that runs out.
async function gateCookie(h) {
  let c = [];
  try { c = await sessionFor(h).cookies.get({ url: gateOrigin(h) + '/', name: 'CF_Authorization' }); } catch { }
  const exp = Math.max(0, ...c.map(x => x.expirationDate || 0));
  if (!(exp > Date.now() / 1000 + 10)) return false;
  runsOut(h, exp);
  return true;
}
function runsOut(h, exp) {
  clearTimeout(h.expiry);
  // (a timer can't wait past about 24 days; a longer sign-in is looked at again then)
  const ms = Math.min(exp * 1000 - Date.now(), 2 ** 31 - 1);
  h.expiry = setTimeout(() => { if (exp * 1000 - Date.now() > 1000) return runsOut(h, exp); log('sign-in to ' + hostOf(h.saved.url) + ' ran out'); needSignIn(h); }, Math.max(0, ms));
}
// Every window on Hive h shows its sign-in screen (its views go: without a sign-in they would show the gate's page).
function needSignIn(h) {
  if (!remotes.includes(h)) return;
  h.signin = true;
  // A sign-in the gate no longer takes goes too, so the next open doesn't try it again.
  sessionFor(h).cookies.remove(gateOrigin(h) + '/', 'CF_Authorization').catch(() => { });
  for (const W of all()) { closeView(W, h.id); if (W.chosen === h && !W.aside) display(W); else rail(W); }
}
// A Hive that sent its page somewhere else: if that is a Cloudflare Access gate, sign in to it; else say where it went.
async function gateOrFail(W, h, to) {
  const at = hostOf(to);
  // Only a gate's own sign-in page means the sign-in is missing or turned away. A gated address that, once signed in,
  // forwards to another one (h2.ihsan.cc forwards to dash.ihsan.cc) is not asked again: each sign-in would lead back here.
  let where = ''; try { where = new URL(to).pathname; } catch { }
  if (!where.startsWith('/cdn-cgi/access/')) return remoteFailed(W, h, sentOn(h, at));
  let g = null;
  try { g = await gate.probe(sessionFetch(h), h.saved.url); } catch (e) { return remoteFailed(W, h, e.message); }
  if (!g) return remoteFailed(W, h, sentOn(h, at));
  if (!h.saved.gate || h.saved.gate.aud !== g.aud || h.saved.gate.team !== g.team) { h.saved.gate = g; saveHives(); }
  needSignIn(h);
}
// Opens the sign-in in the browser and waits for it; once it is back the windows on h load the Hive. Asked again while
// waiting, it opens the same page again.
async function signIn(h) {
  if (h.gateRun) return void external(h.gateRun.url);
  const run = h.gateRun = { stop: new AbortController(), url: '' };
  h.why = '';
  const redo = () => { for (const W of all()) { if (W.chosen === h && !W.aside) display(W); else rail(W); } };
  try {
    const f = sessionFetch(h);
    // The gate is asked again first: its keys or its app may have changed since, and an address no longer gated just opens.
    const g = await gate.probe(f, h.saved.url);
    if (run.stop.signal.aborted) return;
    if (!g) { h.signin = false; h.gateRun = null; delete h.saved.gate; saveHives(); return void reopen(h); }
    if (JSON.stringify(g) !== JSON.stringify(h.saved.gate)) { h.saved.gate = g; saveHives(); }
    const a = gate.ask(h.saved.url, g);
    run.url = a.url;
    redo();
    log('sign-in to ' + hostOf(h.saved.url) + ' opened in the browser');
    if (process.env.HIVE_APP_TEST === '1' && process.env.HIVE_GATE_BROWSER) fs.writeFileSync(process.env.HIVE_GATE_BROWSER, a.url);   // the test plays the browser
    external(a.url);
    const got = await gate.wait(f, g, a, run.stop.signal);
    if (!got || run.stop.signal.aborted) return;
    const https = new URL(h.saved.url).protocol === 'https:';
    // Host-only (no domain), HttpOnly, Secure over https, and gone when the token runs out.
    await sessionFor(h).cookies.set({ url: gateOrigin(h) + '/', name: 'CF_Authorization', value: got.token, httpOnly: true, secure: https, sameSite: 'lax', expirationDate: got.exp });
    log('signed in to ' + hostOf(h.saved.url) + ' for ' + Math.round((got.exp - Date.now() / 1000) / 60) + ' min');
    h.signin = false; h.fresh = false; h.gateRun = null;
    runsOut(h, got.exp);
    reopen(h);
  } catch (e) {
    if (run.stop.signal.aborted) return;
    h.why = String(e.message || e).slice(0, 300);
    log('sign-in to ' + hostOf(h.saved.url) + ' stopped: ' + h.why);
  } finally {
    if (h.gateRun === run) { h.gateRun = null; redo(); }
  }
}
function stopSignIn(h) {
  if (!h.gateRun) return;
  h.gateRun.stop.abort(); h.gateRun = null;
  for (const W of all()) { if (W.chosen === h && !W.aside) display(W); else rail(W); }
}
// The windows on h load it again (after a sign-in, or when it turned out to have no gate after all).
function reopen(h) {
  for (const W of all()) {
    if (W.chosen !== h) { rail(W); continue; }
    closeView(W, h.id); openRemote(W, h);
    if (!W.aside) display(W); else rail(W);
  }
}
// What a Hive's session holds (its sign-in, its stored pages) goes when the Hive is removed; its folder goes at the next start.
function forget(h) {
  const s = session.fromPartition('persist:hive-' + h.id);
  for (const p of [s.clearStorageData(), s.clearCache(), s.clearAuthCache()]) Promise.resolve(p).catch(() => { });
}
// quiet: the Hives screen keeps what it shows (a removal's own status line) and only its list of Hives is redrawn.
function removeHive(id, quiet) {
  const h = [...remotes, ...others].find(r => r.id === id);
  if (!h) return;
  remotes = remotes.filter(r => r !== h); others = others.filter(r => r !== h);
  stopSignIn(h); clearTimeout(h.expiry);
  if (!remotes.length) delete store.extra.noLocal;   // with no Hive left, the window offers the choice again
  for (const w of [...h.popups]) try { w.close(); } catch { }
  for (const W of all()) {
    closeView(W, h.id);
    if (W.chosen === h) { W.chosen = home(); if (!W.views.has(W.chosen.id)) openHive(W, W.chosen); }
  }
  forget(h); iconTry.delete(h.id); setIcon(h.id, null);
  keptSave(outbox.filter(k => k.to !== h.id));
  store.extra.removed = [...removedIds(), h.id];
  if (store.extra.last === h.id) store.extra.last = home().id;
  saveHives();
  log('removed ' + (h.kind === 'other' ? h.user + "'s Hive (it stays on this computer)" : hostOf(h.saved.url)));
  for (const W of all()) { if (quiet && W.aside && W.asideState === 'hives') { display(W); sendTo(W, 'hive-list', asideList(W)); } else if (W.aside) showAside(W, W.asideState); else display(W); }
  menu(); saveAll();
}
// A tile's own menu (a right click on the rail): open it in a new window; a remote one can be removed, once confirmed.
async function tileMenu(W, id) {
  const h = hiveById(id);
  if (!h || !alive(W)) return;
  const items = [{ label: 'Open in new window', click: () => create(h) }];
  if (h.kind !== 'local') items.push({ type: 'separator' }, { label: `Remove ${h.name}…`, click: async () => {
    const r = await dialog.showMessageBox(W.bw, { type: 'warning', buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1, message: `Remove ${h.name}?`,
      detail: h.kind === 'other' ? 'The app forgets this Hive and its sign-in. The Hive itself stays on this computer: Open on its row in Hives… shows it again.' : 'The app forgets this Hive and its sign-in on this computer. The Hive itself is not changed: you can connect to it again with its address.' });
    if (r.response === 0) removeHive(h.id);
  } });
  Menu.buildFromTemplate(items).popup({ window: W.bw });
}

// The Hives menu: one entry per Hive (the front window's is checked), New Window, then Connect and Manage.
// Ctrl+1..9 reach the first nine; on Windows and Linux keys() catches them in the pages, so the menu only shows them.
// The same items open from the rail's Menu button (step 8c), for window W, with the sidebar's fold at the end.
function hivesItems(f) {
  const mac = process.platform === 'darwin';
  const act = fn => () => { const W = alive(f) ? f : front(); if (W) fn(W); else fn(create(home())); };
  const item = (h, i) => ({ id: 'hive-' + h.id, label: h.name.replace(/&/g, '&&'), type: 'radio', checked: !!f && h === f.chosen && !f.aside,
    ...(i < 9 ? { accelerator: 'CmdOrCtrl+' + (i + 1), registerAccelerator: mac } : {}), click: act(W => choose(W, h)) });
  return [...hives().map(item), { type: 'separator' },
    { id: 'hives-post', label: 'New Post…', ...(quickKey ? { accelerator: QUICK_KEY, registerAccelerator: false } : {}), click: () => quickOpen(alive(f) ? f : null) },
    { id: 'hives-post-key', label: `${mac ? 'Cmd' : 'Ctrl'}+Shift+Space Opens a New Post Anywhere`, type: 'checkbox', checked: !store.extra.quickKeyOff, click: m => quickKeySet(m.checked) },
    { id: 'hives-new-window', label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', registerAccelerator: mac, click: () => create((alive(f) ? f : front())?.chosen || local) },
    { type: 'separator' },
    { id: 'hives-connect', label: 'Connect to a Hive…', click: act(W => showAside(W, 'connect')) },
    { id: 'hives-manager', label: 'Manage Hives…', click: act(W => showAside(W, 'hives')) },
    ...(many() ? [{ type: 'separator' }, { id: 'hives-sidebar', label: 'Show Hives Sidebar', type: 'checkbox', checked: !folded(), click: () => fold(!folded()) }] : [])];
}
function menu() {
  const mac = process.platform === 'darwin';
  const list = { label: mac ? 'Hives' : '&Hives', submenu: hivesItems(front()) };
  // Help: where the Hive lives and where to ask (12-02: an outside Mac reached a running Hive and stopped in setup, with nowhere it could ask).
  const help = { label: mac ? 'Help' : '&Help', role: 'help', submenu: [
    { id: 'help-github', label: 'The Hive on GitHub', click: () => external('https://github.com/ihsan-sa/hive') },
    { id: 'help-ask', label: 'Stuck? Ask in GitHub Discussions', click: () => external('https://github.com/ihsan-sa/hive/discussions') }] };
  // No View menu on the Mac: its Reload would skip the guards.
  Menu.setApplicationMenu(Menu.buildFromTemplate(mac ? [{ role: 'appMenu' }, { role: 'editMenu' }, list, { role: 'windowMenu' }, help] : [list, help]));
}
// The rail folded to a strip (it opens again on a click on the strip) or open, in every window; kept for the next start.
function fold(on) {
  if (folded() === !!on) return;
  if (on) store.extra.railFolded = true; else delete store.extra.railFolded;
  saveHives();
  for (const W of all()) { rail(W); layout(W); }
  menu();
}
// The Menu button's menu, under the button (x, y in the page's pixels); the tests read what it held.
function mainMenu(W, x, y) {
  if (!alive(W)) return;
  const items = hivesItems(W), z = W.bw.webContents.getZoomFactor();
  const m = Menu.buildFromTemplate(items);
  if (process.env.HIVE_APP_TEST === '1') globalThis.lastMainMenu = { ids: items.filter(i => i.id).map(i => i.id), menu: m };
  m.popup({ window: W.bw, x: Math.round(x * z), y: Math.round(y * z) });
}

// App layer, step 1 (goals.md): notices and counts from every Hive on the rail, not just the one in view. Each Hive with an address
// is asked for its inbox in its own session (so with its own sign-in), every 60 s and when a window comes to the front. The page never
// calls the app. A new unread post gives one system notice (none while a focused window shows that Hive); its click opens that thread
// in that Hive. The counts go on the rail's tiles and the dock, taskbar or launcher. State lives only while the app runs.
const inbox = new Map();   // hive id -> { seen: Set | null, unread, ok: bool | null (an inbox came), reach: health's word, at }
let inboxTimer = null, inboxBusy = false, inboxLast = 0;
const INBOX_MS = () => Number(process.env.HIVE_APP_INBOX_MS) || 60000;   // the tests shorten it
const inboxNotices = new Set();   // kept so a click still arrives (as shown, above)
function inboxBase(h) {
  if (h === local) return hiveUrl;
  if (h.kind === 'remote') return h.signin ? null : h.saved.url;
  return h.at;   // another Hive on this computer: once a window has opened it
}
function inboxSoon(force) {
  if (!inboxTimer) inboxTimer = setInterval(() => inboxTick(), INBOX_MS());
  if (force || Date.now() - inboxLast > 15000) setImmediate(() => inboxTick());
}
let inboxAgain = false;
async function inboxTick() {
  if (inboxBusy) { inboxAgain = true; return; }
  inboxBusy = true; inboxLast = Date.now();
  remindTick().catch(e => log('setup reminder: ' + e.message));
  try { await Promise.all(hives().map(h => inboxAsk(h))); }
  finally { inboxBusy = false; inboxShow(); if (inboxAgain) { inboxAgain = false; setImmediate(() => inboxTick()); } }
}
const inboxRuns = new Map();   // one ask per Hive at a time
function inboxAsk(h) {
  let p = inboxRuns.get(h.id);
  if (!p) { p = inboxOne(h).catch(e => log('inbox ' + h.id.slice(0, 8) + ': ' + e.message)).finally(() => inboxRuns.delete(h.id)); inboxRuns.set(h.id, p); }
  return p;
}
async function inboxOne(h) {
  const base = inboxBase(h);
  const st = inbox.get(h.id) || { seen: null, unread: 0, ok: null, at: 0 };
  inbox.set(h.id, st);
  if (!base) { st.unread = 0; st.reach = null; return; }
  let o; try { o = new URL(base).origin; } catch { return; }
  let got = null, why = '', reach = 'down', silent = false;
  try {
    const r = await sessionFor(h).fetch(o + '/api/inbox?limit=5&brief=1', { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const len = Number(r.headers.get('content-length') || 0);
    // Any answer but a server's or its proxy's failure means it is there (an older Hive has no inbox).
    reach = r.status === 401 || r.status === 403 ? 'signin' : r.status >= 500 ? 'down' : 'ok';
    if (r.status !== 200) why = 'answered ' + r.status;
    else if (len > 64000) why = 'answer too long';
    else { const b = await r.text(); if (b.length <= 64000) { try { got = lib.inboxRead(JSON.parse(b)); } catch { } } if (!got) why = 'answer not an inbox'; }
  } catch (e) {
    why = String(e.message || e).slice(0, 120); silent = true;
    if (h.kind === 'remote' && h.saved.gate && !(await gateCookie(h))) reach = 'signin';   // the gate sends an unsigned ask away
  }
  if (!hives().includes(h)) return void inbox.delete(h.id);
  st.reach = reach; st.silent = reach === 'down' && silent;
  const was = st.ok;
  st.ok = !!got; st.at = Date.now();
  // Said in the log only when it changes, so a Hive that is down for a day doesn't fill it.
  if (was !== st.ok) log('inbox ' + (h === local ? "this computer's Hive" : h.kind === 'other' ? h.user + "'s Hive" : hostOf(h.saved.url)) + (got ? ' answers' : ': ' + why));
  if (got) keptFlush(h).catch(e => log('kept post: ' + e.message));
  if (!got) { st.unread = 0; return; }
  st.unread = got.unread;
  const { fresh, seen } = lib.inboxNews(st.seen, got);
  st.seen = seen;
  const looking = all().some(W => W.chosen === h && !W.aside && W.bw.isFocused() && !W.bw.isMinimized());
  if (!looking) for (const p of fresh) notice(h, o, p);
}
// The setup reminder (SETUP-REMIND.md): this computer's Hive left before Finish gets one notice, once, a day after the app first
// saw it so, while no window shows it. Read from its /api/app at most once an hour off the inbox tick; the tests shorten both.
const REMIND_MS = () => Number(process.env.HIVE_APP_REMIND_MS) || lib.REMIND_AFTER;
const REMIND_EVERY_MS = () => Number(process.env.HIVE_APP_REMIND_EVERY_MS) || 3600 * 1000;
let remindLast = 0, remindBusy = false, remindNote = null;
async function remindTick() {
  if (store.extra.remindedSetup || remindBusy || !hiveUrl || store.error) return;
  if (Date.now() - remindLast < REMIND_EVERY_MS()) return;
  remindBusy = true; remindLast = Date.now();
  try {
    let o; try { o = new URL(hiveUrl).origin; } catch { return; }
    const r = await sessionFor(local).fetch(o + '/api/app', { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (r.status !== 200 || Number(r.headers.get('content-length') || 0) > 64000) return;
    const b = await r.text(); if (b.length > 64000) return;
    let v; try { v = JSON.parse(b); } catch { return; }
    const setup = lib.setupState(v);
    if (setup === null || store.extra.remindedSetup) return;
    const looking = all().some(W => W.chosen === local && !W.aside && W.bw.isFocused() && !W.bw.isMinimized());
    const st = { since: store.extra.setupFalseSince, reminded: !!store.extra.remindedSetup };
    const { since, fire } = lib.setupRemind(st, setup, Date.now(), looking, REMIND_MS());
    if (setup === false && since !== store.extra.setupFalseSince) { store.extra.setupFalseSince = since; saveHives(); log('setup left before Finish'); }
    if (fire) remindShow();
  } finally { remindBusy = false; }
}
function remindShow() {
  const mark = () => { if (!store.extra.remindedSetup) { store.extra.remindedSetup = Date.now(); saveHives(); } };
  const click = () => showApp(local);
  if (testing()) { (globalThis.said = globalThis.said || []).push({ title: lib.REMIND_TITLE, body: lib.REMIND_BODY, click }); mark(); log('setup reminder shown'); return; }
  const { Notification } = require('electron');
  if (!Notification.isSupported()) return void log('notification not supported');
  const n = new Notification({ title: lib.REMIND_TITLE, body: lib.REMIND_BODY });
  remindNote = n;   // kept so its click still arrives
  // Marked only once it has really shown, so a launch where it couldn't show tries again at the next look.
  n.on('show', () => { mark(); log('setup reminder shown'); });
  n.on('failed', (_e, err) => { remindNote = null; log('setup reminder failed: ' + String(err).slice(0, 200)); });
  n.on('click', () => { remindNote = null; click(); });
  n.on('close', () => { remindNote = null; });
  n.show();
}
function noticeKeep(n) {
  inboxNotices.add(n);
  for (const o of inboxNotices) { if (inboxNotices.size <= 50) break; inboxNotices.delete(o); }   // a toast that timed out says nothing
}
function notice(h, origin, p) {
  const title = (many() ? h.name + ': ' : '') + (p.name || 'A new post');
  const url = lib.noticeUrl(origin, p);   // a sign-in post opens Accounts with the sign-in started
  const click = () => openThread(h, url);
  if (process.env.HIVE_APP_TEST === '1') { (globalThis.notices = globalThis.notices || []).push({ hive: h.id, id: p.id, title, body: p.text, click }); log('notice ' + h.id.slice(0, 8) + ' ' + p.id); return; }
  const { Notification } = require('electron');
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body: p.text || '' });
  noticeKeep(n);
  n.on('click', () => { inboxNotices.delete(n); click(); });
  n.on('close', () => inboxNotices.delete(n));
  n.on('failed', (_e, err) => { inboxNotices.delete(n); log('notice failed: ' + String(err).slice(0, 200)); });
  n.show();
}
// A notice's click: the thread in that Hive, in a window showing it, else the front window switches to it (or a new one opens).
function openThread(h, url) {
  if (!hives().includes(h) || !url) return;
  const W = all().find(x => x.chosen === h && !x.aside) || front();
  if (!W) return void create(h, null, url);
  if (W.chosen !== h || W.aside) { W.chosen = h; W.aside = false; }
  const v = W.views.get(h.id);
  if (v) v.webContents.loadURL(url).catch(() => { }); else openHive(W, h, url);
  W.recent = [h.id, ...W.recent.filter(x => x !== h.id)]; trim(W);
  display(W); menu(); saveAll();
  if (W.bw.isMinimized()) W.bw.restore();
  W.bw.show(); W.bw.focus(); app.focus({ steal: true });
  setTimeout(() => inboxSoon(true), 3000);   // the post read there comes off the count
}
// The counts: each tile's (rail) and the app's in all (the dock or launcher; on Windows a dot over the taskbar button).
const countOf = h => { const s = inbox.get(h.id); return s && s.ok ? s.unread : 0; };
let shownTotal = -1, shownRail = '';
function inboxShow() {
  const sig = JSON.stringify(hives().map(h => [h.id, countOf(h), health(h)]));
  if (sig !== shownRail) { shownRail = sig; for (const W of all()) rail(W); }
  const n = hives().reduce((a, h) => a + countOf(h), 0);
  trayShow();
  if (n === shownTotal) return;
  shownTotal = n;
  if (process.env.HIVE_APP_TEST === '1') globalThis.badge = n;
  if (process.platform === 'win32') {
    for (const W of all()) try { W.bw.setOverlayIcon(n ? overlayDot() : null, n ? lib.countText(n) + ' unread' : ''); } catch { }
  } else {
    try { app.setBadgeCount(n); } catch { }   // the Mac dock; on Linux, a launcher that reads Unity's count
  }
}
let dot = null;
function overlayDot() {
  if (dot) return dot;
  const { nativeImage } = require('electron');
  const z = 16, b = Buffer.alloc(z * z * 4);
  for (let y = 0; y < z; y++) for (let x = 0; x < z; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5), i = (y * z + x) * 4;
    if (d <= 7.5) { b[i] = 0x2b; b[i + 1] = 0x2b; b[i + 2] = 0xd9; b[i + 3] = 255; }   // BGRA: a red dot
  }
  return (dot = nativeImage.createFromBitmap(b, { width: z, height: z }));
}

// App layer, step 2 (goals.md): the tray icon (the Mac's menu bar) lists each Hive with its count. While it can be seen,
// closing the last window leaves the app running there, so notices keep coming; Quit is in its menu.
let tray = null, trayWas = '';
const testing = () => process.env.HIVE_APP_TEST === '1';
// Linux shows a tray icon only where something hosts them (stock GNOME has nothing that does): the D-Bus name says so.
function trayHosted() {
  if (testing() && process.env.HIVE_APP_TRAY) return Promise.resolve(process.env.HIVE_APP_TRAY === '1');
  if (process.platform !== 'linux') return Promise.resolve(true);
  const ask = (file, args, yes) => new Promise(done => require('child_process').execFile(file, args, { timeout: 3000 }, (e, out) => done(e ? null : yes.test(out))));
  const name = 'org.kde.StatusNotifierWatcher';
  return ask('gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.NameHasOwner', name], /true/)
    .then(a => a !== null ? a : ask('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.NameHasOwner', 'string:' + name], /boolean true/))
    .then(a => a === true);
}
function trayStart() {
  if (testing() && process.env.HIVE_APP_TRAY === '0') return;
  try {
    const { Tray, nativeImage } = require('electron');
    const z = process.platform === 'darwin' ? 18 : process.platform === 'win32' ? 16 : 22;
    const full = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    const img = full.resize({ width: z, height: z, quality: 'best' });
    img.addRepresentation({ scaleFactor: 2, width: z * 2, height: z * 2, buffer: full.resize({ width: z * 2, height: z * 2, quality: 'best' }).toPNG() });
    tray = new Tray(img);
    if (process.platform !== 'darwin') tray.on('click', () => showApp());   // the Mac's click opens the menu
    trayShow();
  } catch (e) { tray = null; log('no tray: ' + e.message); }
}
function trayShow() {
  if (!tray || tray.isDestroyed()) return;
  const list = hives().map(h => ({ h, n: countOf(h) })), total = list.reduce((a, x) => a + x.n, 0);
  const said = JSON.stringify(list.map(x => [x.h.id, x.h.name, x.n]));
  if (said === trayWas) return;
  trayWas = said;
  const items = [...list.map(({ h, n }) => ({ id: 'tray-' + h.id, label: lib.trayLabel(h.name, n), click: () => showApp(h) })),
    { type: 'separator' }, { id: 'tray-post', label: 'New Post…', ...(quickKey ? { accelerator: QUICK_KEY, registerAccelerator: false } : {}), click: () => quickOpen() },
    { id: 'tray-open', label: 'Open Hive', click: () => showApp() }, { id: 'tray-quit', label: 'Quit Hive', click: () => app.quit() }];
  const m = Menu.buildFromTemplate(items), tip = total ? `Hive: ${lib.countText(total)} unread` : 'Hive';
  tray.setContextMenu(m); tray.setToolTip(tip);
  if (process.platform === 'darwin') tray.setTitle(lib.countText(total));
  if (testing()) globalThis.tray = { menu: m, tip, items: items.filter(i => i.id).map(i => [i.id, i.label]) };
}
// A window on screen again, from the tray: the one closed last if none is open; on Hive h if one was picked.
function showApp(h) {
  if (!started) return;
  let W = front();
  if (!W) {
    if (h) W = create(h);
    else { for (const s of savedWindows()) create(s.hive ? hiveById(s.hive) : home(), s.rect); W = front(); }
  } else if (h) choose(W, h);
  if (!W) return;
  if (W.bw.isMinimized()) W.bw.restore();
  W.bw.show(); W.bw.focus();
  if (process.platform === 'darwin') app.focus({ steal: true });
}
// The last window has closed. The app stays only where the tray can bring it back; while the first screen is still up, or an
// installer is running, closing still quits (and stops the installer), as before.
async function lastClosed() {
  const stay = !!tray && !child && firstScreen !== 'shown' && await trayHosted();
  if (all().length) return;
  if (stay) log('window closed; still running in the tray'); else app.quit();
}

// Start at login: on from the first start; the switch is on the Hives screen. The system holds the setting (so turning it off
// there sticks): Mac and Windows login items, Linux ~/.config/autostart. A test or dev run registers nothing with Mac or
// Windows, which would start it at the person's next login.
const autostartFile = () => path.join(process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config'), 'autostart', 'hive-app.desktop');
const loginCan = () => app.isPackaged || testing();
const autostartText = () => { try { return fs.readFileSync(autostartFile(), 'utf8'); } catch { return null; } };
function loginOn() {
  if (process.platform === 'linux') { const t = autostartText(); return t !== null && !lib.autostartOff(t); }
  if (testing()) return !!globalThis.loginItem;
  const s = app.getLoginItemSettings();
  return !!(process.platform === 'win32' ? s.executableWillLaunchAtLogin ?? s.openAtLogin : s.openAtLogin);
}
function setLogin(on) {
  if (!loginCan()) return;
  try {
    if (process.platform === 'linux') {
      if (on) { fs.mkdirSync(path.dirname(autostartFile()), { recursive: true }); fs.writeFileSync(autostartFile(), lib.autostartEntry(process.env.APPIMAGE || process.execPath)); }
      else fs.rmSync(autostartFile(), { force: true });
    }
    if (testing()) globalThis.loginItem = !!on;
    else if (process.platform !== 'linux') app.setLoginItemSettings({ openAtLogin: !!on });
  } catch (e) { log('start at login: ' + e.message); }
}
function loginStart() {
  if (!loginCan()) return;
  if (!store.extra.autostartSet) { setLogin(true); store.extra.autostartSet = true; saveHives(); return; }
  // A moved AppImage: the Linux file follows it. Anything the person turned off stays off.
  if (process.platform === 'linux' && loginOn()) setLogin(true);
}

// Every session is set up before anything loads in it (DESIGN-many-hives.md R1). sessionFor(hive) gives that Hive its own
// rules: the microphone (calls), notifications and the clipboard for its own pages only, and its files saved to Downloads.
// Any session it didn't set up (one Electron or a page makes on its own) refuses every permission and every download.
const PERMS = ['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'];
const setUp = new WeakSet();
app.on('session-created', s => {
  s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  s.setPermissionCheckHandler(() => false);
  s.on('will-download', (_e, item) => { if (!setUp.has(s)) item.cancel(); });
});
function sessionFor(hive) {
  // The first local Hive keeps the default session, so today's people keep their sign-in and the page's stored state (R11).
  const s = hive.first ? session.defaultSession : session.fromPartition('persist:hive-' + hive.id);
  if (setUp.has(s)) return s;
  const ok = (wc, perm, origin) => {
    const at = hive.url(), u = origin || (wc && wc.getURL()) || '';
    // Once the app gives this Hive's notices (its inbox answers), its page may not show its own: an older dash doesn't know HiveApp/1.
    if (perm === 'notifications' && (inbox.get(hive.id) || {}).ok) return false;
    return !!at && hive.same(u) && PERMS.includes(perm);
  };
  s.setPermissionRequestHandler((wc, perm, cb, d) => {
    const yes = ok(wc, perm, d && d.requestingUrl);
    if (yes && perm === 'media' && wc) heard.add(wc);   // a call: its view is kept when the window moves on (trim)
    cb(yes);
  });
  s.setPermissionCheckHandler((wc, perm, origin) => ok(wc, perm, origin));
  // A file the Hive page offers is saved to Downloads under its own name, with no dialog and nothing opened in the window.
  s.on('will-download', (_e, item, wc) => {
    const at = hive.url();
    if (!at || !hive.same(item.getURL())) return item.cancel();
    const dir = (process.env.HIVE_APP_TEST && process.env.HIVE_APP_DOWNLOADS) || app.getPath('downloads');
    try { fs.mkdirSync(dir, { recursive: true }); } catch { }
    const dest = lib.downloadPath(dir, item.getFilename(), fs.existsSync);
    item.setSavePath(dest);
    log('download ' + path.basename(dest));
    // A file link opened in a new tab (target=_blank) made a window of its own, which the download leaves empty: it closes (k3280).
    const W = wc && !wc.isDestroyed() && !wc.getURL() && all().find(x => x.views.size === 1 && x.views.get(hive.id)?.webContents === wc);
    if (W) setImmediate(() => { if (alive(W)) W.bw.close(); });
  });
  setUp.add(s);
  return s;
}
// A certificate the system doesn't trust is refused, with no "continue anyway" (R2), and no client certificate is ever
// sent (R3): Electron would otherwise pick the first one in the store by itself.
app.on('certificate-error', (_e, _wc, url, err, _cert, cb) => { log('certificate refused ' + lib.redact(String(url).split(/[?#]/)[0]) + ': ' + err); cb(false); });
app.on('select-client-certificate', (e, _wc, _url, _list, cb) => { e.preventDefault(); cb(); });

// A message from a window's own app page: that window, or nothing for any other sender.
const fromSetup = e => (e.senderFrame && isSetupUrl(e.senderFrame.url) && all().find(W => e.sender === W.bw.webContents)) || null;
ipcMain.on('install', (e, accept, checkin) => { if (fromSetup(e)) { if (typeof checkin === 'boolean') setupCheckin = checkin; firstEnded('install'); install(accept); } });
// The first screen's Open on a Hive found in the person's own WSL, and the way back from it: the choice is dropped, that Hive isn't touched.
ipcMain.on('open-found', e => { if (!fromSetup(e) || !wslFound || busy || child) return; store.extra.wslHive = wslFound; delete store.extra.noLocal; saveHives(); firstEnded('found'); open(); });
ipcMain.on('forget-found', e => {
  const W = fromSetup(e); if (!W || !inWsl() || busy || child) return;
  delete store.extra.wslHive; delete store.extra.localHive; saveHives();
  log('the Hive in WSL is no longer the one here');
  hiveUrl = null; wslFound = null; clearInterval(watcher);
  if (W.chosen !== local || W.aside) choose(W, local);
  open();
});
// The restart screen's button. With /t 0 Windows closes programs the ordinary way: one with unsaved work can still stop it.
ipcMain.on('restart-pc', e => {
  if (!fromSetup(e) || localState[0] !== 'restart') return;
  log('restart asked');
  if (process.env.HIVE_APP_TEST === '1') { globalThis.restartAsked = true; return; }
  if (process.platform !== 'win32') return;
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'shutdown.exe');
  spawn(exe, ['/r', '/t', '0'], { windowsHide: true, stdio: 'ignore' }).on('error', x => log('restart: ' + x.message)).on('exit', c => { if (c) log('restart: shutdown.exe ended ' + c); });
});
// The virtualization screen: Windows' own page with the restart into the firmware menu, and the install without the check for it.
ipcMain.on('recovery-settings', e => {
  if (!fromSetup(e) || localState[0] !== 'virt') return;
  log('recovery settings asked');
  if (process.env.HIVE_APP_TEST === '1') { globalThis.recoveryAsked = true; return; }
  if (process.platform === 'win32') shell.openExternal('ms-settings:recovery').catch(x => log('recovery settings: ' + x.message));
});
ipcMain.on('virt-is-on', e => { if (!fromSetup(e) || localState[0] !== 'virt') return; skipVirt = true; install(false); });
ipcMain.on('retry', e => { if (fromSetup(e)) open(); });
// A path from the Hives screen: just the text, no log.
ipcMain.on('copy-text', (e, text) => { if (fromSetup(e)) clipboard.writeText(String(text).slice(0, 4096)); });
ipcMain.on('copy', (e, text) => { if (fromSetup(e)) clipboard.writeText(lib.redact(text).slice(0, 200000) + '\n\nApp log (latest):\n' + lib.tailLog(logFile())); });
ipcMain.on('version', e => { e.returnValue = fromSetup(e) ? app.getVersion() : ''; });
ipcMain.on('download', e => { if (fromSetup(e)) external(lib.downloadPage('update')); });   // the setup screen's "newer app" link
// The Intel app on an Apple chip Mac runs under Rosetta: it works, but its first start is slower (96 s against 3 s on the
// runner), so the setup screen says the Apple chip download is there and links to the download page.
ipcMain.on('rosetta', e => { e.returnValue = !!fromSetup(e) && process.platform === 'darwin' && !!app.runningUnderARM64Translation; });
ipcMain.on('chip-download', e => { if (fromSetup(e)) external(lib.downloadPage()); });
// The composer bar's send (signed from the start, step 1): only from a window's own bar page, only to the local Hive it
// sits under, and only into the thread the bar showed when the owner pressed send.
const barSender = e => e.senderFrame && isComposer(e.senderFrame.url) && all().find(x => x.bar && e.sender === x.bar.webContents);
ipcMain.handle('bar-send', async (e, text, thread) => {
  const W = barSender(e);
  if (!W) return { ok: false, why: 'Not from the bar.' };
  const bad = badWords(text);
  if (bad) return { ok: false, why: bad };
  const h = W.chosen, v = W.views.get(h.id);
  if (!barWanted(W) || !v) return { ok: false, why: "The Hive isn't open." };
  const now = v ? lib.threadOf(v.webContents.getURL()) : '';
  if (String(thread || '') !== now) { barThread(W); return { ok: false, why: 'The thread changed. Check it and send again.' }; }
  return sendOrKeep(h, text, now);
});
// What's wrong with the words, before anything is signed.
function badWords(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > lib.WORDS_MAX || !text.isWellFormed()) return 'Nothing to send, or too long.';
  if (lib.hiddenChars(text)) return 'It has hidden characters (bidi or zero-width) in it. Take them out, or type it.';
  return '';
}
// The owner's words, signed with this device's key as it is sent, into one Hive's thread ('' a new one).
async function signAndPost(h, text, now, files) {
  let body;
  let key = null; try { key = deviceKey(); } catch (err) { log('bar key: ' + err.message); }
  if (!key) return { ok: false, later: true, why: devWhy === 'locked' ? 'Your keychain is locked. Unlock it and send again.' : "Couldn't sign it." };
  // The dash strips the text before it checks the signature (dash.py person_post), so sign the stripped words or a trailing newline breaks it.
  let url; try { url = new URL(h === local ? hiveUrl : h.saved.url).origin + '/api/post'; } catch { return { ok: false, why: "The Hive's address is wrong." }; }
  // A released Hive's dialect first. A 403 may be the other dashboard turning the header away before it reads anything: sign for that one.
  let r;
  for (const d of lib.DIALECTS) {
    try { body = lib.signPost(key, { hive: hiveOf(h), thread: now, words: text.trim(), tag: d.tag }); }
    catch (err) { log('bar sign: ' + err.message); return { ok: false, why: "Couldn't sign it." }; }
    if (files) body.files = files;   // what was uploaded (step 5); the signature is over the words, as the dash's own composer's is
    const got = await postSigned(h, url, body, d.header);
    if (!r || got.said || got.status !== 403) r = got;   // the other dashboard's bare 403 doesn't hide the first one's reason
    if (got.status !== 403) break;
  }
  if (!r.ok && devWhy === 'new') r.why += ' (This app made a new key after its old one could not be read, so the Hive needs it pinned again.)';
  log('post ' + (r.ok ? 'sent' : 'refused: ' + r.why) + (now ? ' to thread ' + now : ' to a new thread'));
  return r;
}
// App layer, step 4 (goals.md): a post typed while its Hive can't be reached (or needs a sign-in) is kept on this computer in
// kept-posts.json, only the owner's to read, and signed and sent when the Hive answers again. Where the keychain locks the
// device key it locks this file too, and an unlocked one is not taken: otherwise writing a file would get words signed. Only a
// post that surely didn't arrive is sent by itself. Any other failure holds it, and the quick composer gives it back.
let outbox = [], keptShut = false;
const flushing = new Set();
const keptFile = () => path.join(app.getPath('userData'), 'kept-posts.json');
const sealed = () => { try { return useKeychain() && keyLocked() && safeStorage.isEncryptionAvailable(); } catch { return false; } };
function loadKept() {
  keptShut = false; outbox = [];
  let raw; try { raw = fs.readFileSync(keptFile(), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') { keptShut = true; log('kept posts not read: ' + e.message); } return; }
  try {
    const j = JSON.parse(raw);
    if (j.enc) outbox = lib.keptRead(JSON.parse(safeStorage.decryptString(Buffer.from(j.data, 'base64'))));
    else if (!sealed()) outbox = lib.keptRead(j.data);
    else {
      const aside = keptFile().replace(/\.json$/, '.unlocked-' + Date.now() + '.json');
      try { fs.renameSync(keptFile(), aside); log('kept posts: an unlocked file was not taken; moved to ' + path.basename(aside)); }
      catch (e) { keptShut = true; log('kept posts: an unlocked file was not taken nor moved: ' + e.message); }
    }
  } catch (e) { keptShut = true; log('kept posts not read (left as they are): ' + e.message); }   // a keychain not open yet
}
// False when the list couldn't be written: then nothing changes.
function keptSave(list) {
  if (keptShut) loadKept();
  if (keptShut) return false;
  const f = keptFile(), tmp = f + '.tmp';
  try {
    const enc = sealed(), data = enc ? safeStorage.encryptString(JSON.stringify(list)).toString('base64') : list;
    try { fs.unlinkSync(tmp); } catch { }
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, enc, data }) + '\n', { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, f);
  } catch (e) { log('kept posts not saved: ' + e.message); return false; }
  outbox = list;
  return true;
}
const keptDrop = id => { if (outbox.some(k => k.id === id)) keptSave(outbox.filter(k => k.id !== id)); };
const away = h => ['down', 'signin'].includes(health(h));
// Not tried: a Hive whose inbox got no answer at all (a 5xx or a sign-in page there says nothing about /api/post).
const silent = h => health(h) === 'down' && (h === local && !hiveUrl || !!(inbox.get(h.id) || {}).silent);
async function sendOrKeep(h, text, thread) {
  if (away(h)) { await inboxAsk(h); inboxShow(); }   // it may be back
  let r = null;
  if (!silent(h)) {
    r = await signAndPost(h, text, thread);
    if (r.ok) { keptFlush(h).catch(e => log('kept post: ' + e.message)); return r; }
    if (!r.unsent) return r;
    inboxSoon(true);
  }
  if (keptShut) loadKept();
  const same = k => k.to === h.id && k.thread === thread && k.text === text.trim() && !k.held;
  const item = { id: lib.newId(), to: h.id, hive: hiveOf(h), thread, text: text.trim(), held: '' };
  if (!outbox.some(same) && !(outbox.length < lib.KEPT_MAX && keptSave([...outbox, item]))) return r || { ok: false, why: "Couldn't reach the Hive, and couldn't keep the post. Your text is still here." };
  log('post kept: ' + (health(h) === 'signin' ? 'sign-in needed' : "the Hive can't be reached"));
  return { ok: false, kept: true, why: health(h) === 'signin' ? `Kept on this computer. It's sent, signed, once you sign in to ${h.name}.` : `Kept on this computer. It's sent, signed, when ${h.name} answers again.` };
}
// The kept posts for Hive h, oldest first, now that it answers.
async function keptFlush(h) {
  if (flushing.has(h.id)) return;
  if (keptShut) loadKept();
  flushing.add(h.id);
  try {
    for (;;) {
      const k = outbox.find(x => x.to === h.id && !x.held);
      if (!k || !hives().includes(h)) return;
      const r = k.hive === hiveOf(h) ? await signAndPost(h, k.text, k.thread) : { ok: false, why: 'This is another Hive than the one it was typed for.' };
      if (r.unsent || r.later) return;
      if (!outbox.some(x => x.id === k.id)) continue;
      // A thread's post that failed has no composer to come back to, so it comes back as a new post that names its thread.
      const why = r.ok ? '' : (r.unsure ? r.why.replace(' Try again.', '') + ' It may have arrived: look before you send it again.' : String(r.why)).slice(0, 300);
      const held = r.ok ? null : { ...k, thread: '', text: k.thread ? `(for thread ${k.thread}) ${k.text}` : k.text, held: why };
      if (!keptSave(held ? outbox.map(x => (x.id === k.id ? held : x)) : outbox.filter(x => x.id !== k.id))) {
        if (r.ok) outbox = outbox.filter(x => x.id !== k.id);   // sent: never signed and sent again, even if the file still lists it
        return;
      }
      if (held) say(`A kept post to ${h.name} wasn't sent`, 'Click to see it. ' + held.held, () => quickOpen());
      else say(`Sent to ${h.name}`, 'The post kept on this computer: ' + lib.plain(k.text).replace(/\s+/g, ' ').slice(0, 100), () => openThread(h, k.thread ? lib.threadUrl(new URL(inboxBase(h)).origin, k.thread) : inboxBase(h)));
    }
  } finally { flushing.delete(h.id); }
}
// A system notice of the app's own.
function say(title, body, click) {
  if (testing()) return void (globalThis.said = globalThis.said || []).push({ title, body, click });
  const { Notification } = require('electron');
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  noticeKeep(n);
  n.on('click', () => { inboxNotices.delete(n); click(); });
  n.on('close', () => inboxNotices.delete(n));
  n.show();
}
// App layer, step 3 (goals.md): a system-wide shortcut (and the tray and Hives menus) opens a small composer of its own,
// composer.html?quick, for a new thread in a Hive picked there. Signed as it is sent, like the bar's.
const QUICK_KEY = 'CommandOrControl+Shift+Space';
let quick = null, quickKey = false, quickFrom = '';
// App layer, step 5 (goals.md): files dropped on a Hive's rail icon are uploaded to that Hive through the dashboard's own
// upload, and the quick composer opens with them attached, for the words they are posted (and signed) with. The drop is the
// person's explicit choice (DESIGN-many-hives.md rule 6). An upload that is never posted is deleted by the Hive after a day.
let dropped = null;   // { to: the Hive's id, files: [{name, ref}], busy, why }
const DROP_FILES = 10, DROP_BYTES = 32 * 2 ** 20;   // a larger file goes through the Hive's page, which sends it in pieces
async function uploadFile(h, file) {
  const name = path.basename(file), no = why => ({ ok: false, name, why: `${name}: ${why}` });
  let bytes;
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile()) return no('only files can be dropped, not folders.');
    if (!st.size) return no('the file is empty.');
    if (st.size > DROP_BYTES) return no("over 32 MB. Add it from the Hive's own page.");
    bytes = await fs.promises.readFile(file);
  } catch { return no("couldn't be read."); }
  let url; try { url = new URL(h === local ? hiveUrl : h.saved.url).origin + '/api/upload?name=' + encodeURIComponent(name.toWellFormed()); } catch { return no("couldn't reach the Hive."); }
  let r;
  for (const d of lib.DIALECTS) {
    const got = await postSigned(h, url, bytes, d.header);
    if (!r || got.said || got.status !== 403) r = got;
    if (got.status !== 403) break;
  }
  if (r.status === 401) inboxSoon(true);
  return r.ok && r.ref ? { ok: true, name, ref: r.ref } : no(r.ok ? "the Hive didn't take it." : r.why);
}
async function dropFiles(h, paths) {
  if (!quickHives().includes(h)) return say(`Files weren't sent to ${h.name}`, 'Open that Hive in the app first, then drop them again.', () => { });
  if (dropped && dropped.to !== h.id && (dropped.busy || dropped.files.length)) {
    const o = hiveById(dropped.to);
    quickOpen();
    return say(`Files weren't sent to ${h.name}`, `The new post already has files for ${o ? o.name : 'another Hive'}. Send or close it first, then drop these again.`, () => quickOpen());
  }
  if (!dropped || dropped.to !== h.id) dropped = { to: h.id, files: [], busy: 0, why: '' };
  const d = dropped;
  d.why = ''; d.busy++; quickOpen();
  for (const file of paths) {
    if (dropped !== d) return;
    if (d.files.length >= DROP_FILES) { d.why = `Only ${DROP_FILES} files go with one post.`; break; }
    const r = await uploadFile(h, file);
    log('drop ' + (r.ok ? 'uploaded a file' : 'failed'));
    if (r.ok) d.files.push({ name: r.name, ref: r.ref }); else d.why = r.why;
    if (dropped === d) quickPush();
  }
  d.busy--;
  if (dropped === d) quickPush();
}
const quickHives = () => hives().filter(h => lib.HIVE_ID.test(hiveOf(h)) && !h.pending);   // one that is away too: its post is kept
function quickState() {
  const list = quickHives(), f = front();
  if (dropped && !list.some(h => h.id === dropped.to)) dropped = null;
  const pick = [dropped && hiveById(dropped.to), hiveById(quickFrom), hiveById(store.extra.quickHive), f && f.chosen].find(h => h && list.includes(h)) || list[0];
  const files = dropped && { to: dropped.to, names: dropped.files.map(x => x.name), busy: dropped.busy > 0, why: dropped.why };
  const back = !dropped && outbox.find(k => k.held && !k.thread && list.some(h => h.id === k.to));   // a kept post that wasn't sent comes back here
  return { hives: list.map(h => ({ id: h.id, name: h.name })), pick: pick ? pick.id : '', files, back: back ? { id: back.id, to: back.to, text: back.text, why: back.held } : null };
}
function quickPush() { if (alive({ bw: quick })) quick.webContents.send('quick', quickState()); }
// from: the Hive window the person was in when they pressed the shortcut (or used its Hives menu); a tray click has none.
function quickOpen(from) {
  if (!started) return;
  if (alive({ bw: quick })) { quickPush(); quick.show(); quick.focus(); }
  else {
    quickFrom = from && alive(from) && !from.aside && from.chosen ? from.chosen.id : '';
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, width = Math.min(600, area.width), height = 190;
    const bw = quick = new BrowserWindow({
      width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 4),
      title: 'New post', useContentSize: true, backgroundColor: bg(), alwaysOnTop: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      icon: path.join(__dirname, 'build', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'composer-preload.js'), partition: 'app', ...PREFS },
    });
    if (process.platform !== 'darwin') bw.removeMenu();
    const wc = bw.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const own = (e, url) => { if (!isComposer(e.url || url)) e.preventDefault(); };
    wc.on('will-navigate', own); wc.on('will-redirect', own);
    menuFor(wc, null, null);
    bw.on('page-title-updated', e => e.preventDefault());
    bw.on('closed', () => { if (quick === bw) { quick = null; dropped = null; quickFrom = ''; } });
    bw.loadFile(composerFile, { query: { quick: '1' } }).then(() => { quickPush(); wc.focus(); }, () => { });
  }
  if (process.platform === 'darwin') app.focus({ steal: true });
}
// The system may refuse the shortcut (another app holds it, or a Wayland desktop gives apps none): the menus still open it.
// It is held from every other app, so the person can turn it off (the Hives menu); the New Post items stay.
function quickKeyOn() {
  quickKey = false;
  if (store.extra.quickKeyOff) return;
  try { quickKey = globalShortcut.register(QUICK_KEY, () => quickOpen(all().find(W => alive(W) && W.bw.isFocused()))); } catch (e) { log('shortcut: ' + e.message); }
  if (!quickKey) log('the shortcut for a new post could not be registered');
}
function quickKeySet(on) {
  store.extra.quickKeyOff = !on; saveHives();
  try { globalShortcut.unregister(QUICK_KEY); } catch { }
  quickKeyOn(); trayWas = ''; trayShow(); menu();
  log('shortcut for a new post ' + (quickKey ? 'on' : 'off'));
}
function quickStart() {
  quickKeyOn();
  if (testing()) globalThis.quickPost = { key: QUICK_KEY, open: quickOpen, set: quickKeySet };
  menu();
}
const quickSender = e => !!(e.senderFrame && isComposer(e.senderFrame.url) && alive({ bw: quick }) && e.sender === quick.webContents);
ipcMain.handle('quick-send', async (e, text, id, back) => {
  if (!quickSender(e)) return { ok: false, why: 'Not from the composer.' };
  const bad = badWords(text);
  if (bad) return { ok: false, why: bad };
  const h = quickHives().find(x => x.id === String(id));
  if (!h) { quickPush(); return { ok: false, why: "That Hive isn't there to post to. Check the one picked and send again." }; }
  const d = dropped;
  if (d && d.busy) return { ok: false, why: 'Still uploading the files.' };
  if (d && d.to !== h.id) return { ok: false, why: 'The files were dropped on another Hive.' };
  // A post with files is sent now or not at all: it isn't kept, since the Hive drops an upload after a day.
  const r = d && d.files.length ? await signAndPost(h, text, '', d.files.map(x => x.ref)) : await sendOrKeep(h, text, '');
  if (r.ok || r.kept) {
    if (dropped === d) dropped = null;
    if (back) keptDrop(String(back));
    if (store.extra.quickHive !== h.id) { store.extra.quickHive = h.id; saveHives(); }
  }
  return r;
});
ipcMain.on('quick-close', (e, drop) => { if (!quickSender(e)) return; if (drop) keptDrop(String(drop)); quick.close(); });
// Approve (step 4): only from a window's own bar, only a card that bar is showing now, with the code it showed. The app signs
// the ask exactly as it drew it; the pinner checks the rest (this device pinned, the commitment, the time, the nonce).
ipcMain.handle('bar-approve', async (e, fp, code) => {
  const W = barSender(e);
  if (!W || !barWanted(W)) return { ok: false, why: 'Not from the bar.' };
  const h = W.chosen, st = devState.get(hiveOf(h)), url = pinUrl(h);
  const card = st && st.mine === 'pinned' && st.cards.find(c => c.fp === String(fp) && c.code === String(code));
  if (!card || !url) return { ok: false, why: 'That ask is gone. Ask again on the new device.' };
  let d = null; try { d = deviceKey(); } catch { }
  if (!d) return { ok: false, why: devWhy === 'locked' ? 'Your keychain is locked. Unlock it and approve again.' : "Couldn't sign it." };
  const got = await pinPost(url, lib.approveRequest(d, card.req));
  if (got && got.ok === true) {
    st.cards = st.cards.filter(c => c !== card); delete st.opened[card.fp];
    log('approved device ' + card.fp + ' for Hive ' + card.req.hive.slice(0, 8));
    devPushAll(h); devSoon();
    return { ok: true };
  }
  log('approve refused: ' + pinWhy(got));
  return { ok: false, why: "The Hive's pinner refused it: " + pinWhy(got) };
});
ipcMain.on('bar-dismiss', (e, fp) => {
  const W = barSender(e), st = W && devState.get(hiveOf(W.chosen)), card = st && st.cards.find(c => c.fp === String(fp));
  if (!card) return;
  st.dismissed.add(card.fp + card.req.c); st.cards = st.cards.filter(c => c !== card);
  log('dismissed the ask of device ' + card.fp);
  devPushAll(W.chosen);
});
// The setup screen asks once its listener is up, so a notice that arrived while the page was loading isn't lost.
ipcMain.on('newer?', e => { if (fromSetup(e) && newer) e.sender.send('newer', newer); });
// Close (Not now, Don't install) closes this window; with it the last, the app.
ipcMain.on('quit', e => { const W = fromSetup(e); if (!W) return; firstEnded('notnow'); if (all().length > 1) W.bw.close(); else app.quit(); });
// Many Hives (steps 3 and 4): connect by address, open, remove, the rail, and the app's own screens for them.
const hiveById = id => hives().find(h => h.id === String(id));
ipcMain.on('connect', (e, text) => { const W = fromSetup(e); if (W) connect(W, text); });
ipcMain.on('open-hive', (e, id) => { const W = fromSetup(e), h = W && hiveById(id); if (h) choose(W, h); });
ipcMain.on('rail-pick', (e, id) => { const W = fromSetup(e), h = W && hiveById(id); if (h) choose(W, h); });
ipcMain.on('rail-drop', (e, id, paths) => {
  const W = fromSetup(e), h = W && hiveById(id);
  if (h && Array.isArray(paths)) dropFiles(h, paths.filter(p => typeof p === 'string' && path.isAbsolute(p)).slice(0, DROP_FILES + 1)).catch(err => log('drop: ' + err.message));
});
ipcMain.on('tile-menu', (e, id) => { const W = fromSetup(e); if (W) tileMenu(W, String(id)); });
ipcMain.on('main-menu', (e, x, y) => { const W = fromSetup(e); if (W) mainMenu(W, Math.max(0, Number(x) || 0), Math.max(0, Number(y) || 0)); });
ipcMain.on('rail-fold', (e, on) => { if (fromSetup(e)) fold(!!on); });
ipcMain.on('new-window', e => { const W = fromSetup(e); if (W) create(W.chosen); });
ipcMain.on('remove-hive', (e, id) => { if (fromSetup(e)) removeHive(String(id)); });
// The devices pinned for a Hive (step 4), from root's pinner, and Remove, which this device signs. The pinner refuses removing
// the last one, and a removal from a device that isn't pinned itself.
ipcMain.handle('devices', async (e, id) => {
  const h = fromSetup(e) && hiveById(id), url = h && pinUrl(h), hive = h && hiveOf(h);
  if (!url || !lib.HIVE_ID.test(hive)) return { ok: false, why: 'Devices show only for a Hive on this computer, or one reached through a tunnel.' };
  const L = await pinPost(url, { op: 'list', hive });
  if (!L || L.ok !== true || !Array.isArray(L.keys)) return { ok: false, why: "Couldn't list them: " + pinWhy(L) };
  let mine = ''; try { const d = deviceKey(); if (d) mine = lib.keyFingerprint(d.key); } catch { }
  const keys = L.keys.filter(k => shaped(k, ['fp'])), nameOf = fp => { const k = keys.find(x => x.fp === fp); return k && lib.deviceName(k.name) || fp; };
  const by = b => /^approved:[a-f0-9]{20}$/.test(b) ? 'approved from ' + (b.slice(9) === mine ? 'this device' : nameOf(b.slice(9))) : b === 'pin-link' ? 'by its pin link' : '';
  return { ok: true, keys: keys.map(k => ({ fp: k.fp, device: lib.deviceName(k.name), revoked: !!k.revoked,
    at: String(k.at || '').slice(0, 10).replace(/[^0-9-]/g, ''), by: by(String(k.by || '')), me: k.fp === mine })) };
});
// Step 8.1: the Hives on this computer, for the manager's "On this computer" group: each one's user, state, version and
// where its files are. Windows and the Mac ask root's tool in their Linux system; Linux reads the port list with no prompt.
ipcMain.handle('local-hives', async e => fromSetup(e) ? localHives() : { ok: false, why: '' });
async function localHives() {
  const plat = process.platform;
  let r;
  if (plat === 'linux') {
    const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
    const dir = process.env.HIVE_DIR || path.join(process.env.HOME || require('os').homedir(), 'hive');
    let own = null;
    if (fs.existsSync(path.join(dir, '.hive-installed'))) {
      let port = null;
      try { port = Number(new URL(hiveUrl).port) || null; } catch { }
      if (!port) try { port = Number(JSON.parse(read(path.join(dir, '.h2', 'web.json'))).port) || null; } catch { }
      own = { user: require('os').userInfo().username, home: dir, port };
    }
    // A Hive installed earlier with a user of its own, which this app opens through its launcher's address (review row 50).
    let herePort = null;
    if (!own) { const oc = lib.openCommand(plat, process.env); try { herePort = oc && oc.url ? Number(new URL(oc.url).port) || null : null; } catch { } }
    r = lib.linuxHives(read(process.env.HIVE_APP_PORTS || '/var/lib/hive/ports'), read(process.env.HIVE_APP_PASSWD || '/etc/passwd'), own, herePort);
    await Promise.all(r.hives.map(async h => { h.state = h.port ? (await portOpen(h.port) ? 'running' : 'stopped') : 'unknown'; }));
    for (const h of r.hives) if (!h.here) h.mem = lib.cgroupMem(process.env.HIVE_APP_CGROUP || '/sys/fs/cgroup', h.uid, read);   // step 8.5
  } else {
    if (!lib.openCommand(plat, process.env)) return { ok: true, hives: [], mac: plat === 'darwin' };
    const x = await run(lib.adminCommand(plat, process.env, ['list', '--json']), null, 30000);
    if (x.code !== 0) { log('hive-admin list: ' + x.code + ' ' + lib.redact(x.text).slice(-300)); return { ok: false, why: "Couldn't ask the Hive system for its Hives" + (plat === 'darwin' ? ". If its VM is stopped, open a Hive to start it." : '.') }; }
    r = lib.parseAdminList(x.text.slice(x.text.indexOf('{')));
  }
  if (r.error) return { ok: false, why: r.error };
  const mine = h => plat === 'linux' ? !!h.here : h.user === 'hive';
  // Step 8.5: each Hive's memory use, and on the Mac and Windows the Hive system's own (a VM or WSL the Hives share).
  const sys = r.system && plat !== 'linux' ? { used: lib.memText(r.system.total - r.system.available), total: lib.memText(r.system.total) } : null;
  return { ok: true, mac: plat === 'darwin', system: sys, hives: r.hives.map(h => ({ user: h.user, home: h.home, state: busy && busy.kind === 'install' && h.user === busy.user ? 'installing' : h.state, version: h.version, port: h.port, mem: lib.memText(h.mem), files: lib.filesPath(plat, h), here: mine(h), manage: lib.manageable(h.user), power: !(plat === 'linux' && mine(h)) && !(busy && busy.kind === 'install' && h.user === busy.user) && h.state !== 'installing' })) };
}
// Step 8.5: Open folder on one Hive's row (DESIGN-many-hives.md, "Open folder"). Linux: its home, in the file manager, when
// this account may read it (repair makes other Hives' homes private, and then it says so and points to the Files page).
// Windows: Explorer acts as root inside the Hive system, so its folder is never opened there; a copy of its projects (no
// links, no node_modules, .git or .env files, nothing else from its home) comes out as that Hive's user into
// %LOCALAPPDATA%\Hive\folders\USER, read-only, and that copy opens. The Mac shares no folder: its Files page.
// Step 8.6: Open on a row. This account's own Hive is the local one; another is kept in the list as {kind: 'local', user}
// (once: Open again shows the same one) and opens through root's tool. The window shows it in place of the manager.
ipcMain.handle('open-local', async (e, user) => {
  const W = fromSetup(e);
  if (!W) return { ok: false, why: '' };
  user = String(user || '').trim();
  const r = await localHives();
  if (!r.ok) return r;
  const x = r.hives.find(y => y.user === user);
  if (!x) return { ok: false, why: 'There is no Hive called ' + user + ' on this computer.' };
  if (x.state === 'installing') return { ok: false, why: user + ' is still installing; wait for it to finish.' };
  const mine = process.platform === 'linux' ? !!x.here : user === 'hive';
  if (mine) { if (!hasLocal()) return { ok: false, why: '' }; choose(W, local); return { ok: true }; }
  let h = others.find(o => o.user === user);
  if (!h) {
    if (store.error) return { ok: false, why: "The list of Hives couldn't be read, so the app can't add one to it." };
    const s = { id: lib.newId([...remotes.map(o => o.id), ...others.map(o => o.id), ...store.hives.map(o => o.id), ...removedIds()]), kind: 'local', user, name: user, order: hives().length + 1 };
    const v = lib.validHive(s);
    if (!v) return { ok: false, why: "That Hive's name isn't one the app can keep." };
    h = otherFrom(v); others.push(h); store.hives.push(v); saveHives();
    log('added ' + user + "'s Hive on this computer");
  } else if (h.down) h.at = null;   // a Hive that didn't answer is asked for its address again
  choose(W, h);
  return { ok: true };
});
const FOLDER_MAX = 2e9;   // a bigger copy stops and says so
ipcMain.handle('open-folder', async (e, user) => {
  if (!fromSetup(e)) return { ok: false, why: '' };
  user = String(user || '').trim();
  const r = await localHives();
  if (!r.ok) return r;
  const h = r.hives.find(x => x.user === user);
  if (!h) return { ok: false, why: 'There is no Hive called ' + user + ' on this computer.' };
  const files = "Open " + user + " and use its Files page.";
  if (!h.files) return { ok: false, why: user + "'s files are inside the Hive system. " + files };
  const open = async dir => {
    if (process.env.HIVE_APP_TEST === '1') { log('open folder ' + user + ' ' + path.basename(dir)); return { ok: true, dir }; }
    const err = await shell.openPath(dir);
    return err ? { ok: false, why: "Couldn't open the folder: " + err } : { ok: true, dir };
  };
  if (process.platform === 'linux') {
    try { fs.accessSync(h.files, fs.constants.R_OK | fs.constants.X_OK); } catch { return { ok: false, why: user + "'s folder belongs to its own user, so your account can't open it. " + files }; }
    return open(h.files);
  }
  if (process.platform !== 'win32') return { ok: false, why: files };
  if (folderUser) return { ok: false, why: 'Wait for ' + folderUser + "'s folder first." };
  folderUser = user;
  try {
    const base = path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'), 'Hive', 'folders'), dest = path.join(base, user);
    const sys32 = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32');
    if (fs.existsSync(dest)) { await run({ file: path.join(sys32, 'attrib.exe'), args: ['-R', path.join(dest, '*'), '/S', '/D'] }, null, 60000); fs.rmSync(dest, { recursive: true, force: true, maxRetries: 3 }); }
    fs.mkdirSync(dest, { recursive: true });
    let said = '';
    const why = await new Promise(resolve => {
      const env = { ...process.env, WSL_UTF8: '1' };
      const src = spawn('wsl.exe', ['-d', 'Hive', '-u', user, '--exec', 'sh', '-c', lib.FOLDER_SCRIPT, 'sh', h.home], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const sink = spawn(path.join(sys32, 'tar.exe'), ['-xf', '-', '-C', dest], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
      let n = 0, done = 0, codes = [];
      const end = (i, c) => { codes[i] = c; if (++done === 2) resolve(n > FOLDER_MAX ? user + "'s projects are too big to copy here. " + files : codes[0] !== 0 ? (n ? "Couldn't copy all of " + user + "'s projects. " : user + ' has no projects folder yet, or the Hive system is stopped. ') + files : codes[1] !== 0 ? "Couldn't copy " + user + "'s projects: " + lib.plain(said).slice(-200) : null); };
      src.stdout.on('data', d => { n += d.length; if (n > FOLDER_MAX) { try { src.kill(); } catch { } } else sink.stdin.write(d); });
      src.stdout.on('end', () => sink.stdin.end());
      sink.stdin.on('error', () => { });
      src.stderr.on('data', d => { said += d; }); sink.stderr.on('data', d => { said += d; });
      src.on('error', () => end(0, -1)); sink.on('error', () => end(1, -1));
      src.on('close', c => end(0, c)); sink.on('close', c => end(1, c));
    });
    if (why) { log('open folder ' + user + ': ' + lib.redact(lib.plain(why + ' ' + said)).slice(-300)); return { ok: false, why }; }
    await run({ file: path.join(sys32, 'attrib.exe'), args: ['+R', path.join(dest, '*'), '/S'] }, null, 60000);
    const o = await open(path.join(dest, 'projects'));
    return o.ok ? { ...o, copy: true } : o;
  } catch (x) { return { ok: false, why: "Couldn't copy " + user + "'s projects: " + String(x.message || x) }; } finally { folderUser = null; }
});
let folderUser = null;
// Step 8.2: New Hive (a user of its own, checked here) and Repair one, which run the installer with that Hive's user, one
// install at a time (DESIGN-many-hives.md, "One install at a time"). What it prints goes to the asking window's
// manager as it comes; the answer says how it ended: done, accept (it showed its warning and wants a yes) or failed.
// Review row 51: one manager job at a time (an install, a stop or start, a removal), taken before the first await.
let busy = null, quitAnyway = false;   // { kind: 'install' | 'power' | 'remove', user }
const busyWhy = () => !busy ? null : busy.kind === 'install' ? 'Wait for ' + (busy.user || 'the Hive') + ' to finish installing, then press it again.'
  : busy.kind === 'remove' ? 'Wait for ' + busy.user + ' to be removed first.' : 'Wait for ' + busy.user + ' first.';
// Review row 52: a Hive made outside the app whose user name the installers don't take: listed and opened, not managed here.
const notManaged = user => user + ' was made outside the app with a name it can\'t manage. Repair or remove it with the terminal line on ' + lib.SITE.replace(/^https:\/\//, '') + '.';
ipcMain.handle('local-job', async (e, kind, user, accept) => {
  const W = fromSetup(e);
  if (!W || !['new', 'repair'].includes(kind)) return { ok: false, why: '' };
  user = String(user || '').trim();
  if (busy || child) return { ok: false, why: busyWhy() || 'Wait for the Hive to finish installing, then press it again.' };
  busy = { kind: 'install', user: null };
  let moved = false;
  try {
    const r = await localHives();
    if (!r.ok) return r;
    const have = r.hives.find(h => h.user === user);
    if (kind === 'new') {
      const taken = r.hives.map(h => h.user);
      if (process.platform === 'linux') try { for (const l of fs.readFileSync(process.env.HIVE_APP_PASSWD || '/etc/passwd', 'utf8').split('\n')) taken.push(l.split(':')[0]); } catch { }
      const bad = lib.hiveUserName(user, taken);
      if (bad) return { ok: false, why: bad };
    } else if (!have) return { ok: false, why: 'There is no Hive called ' + user + ' on this computer.' };
    if (have && have.here) { moved = true; return { ok: true, moved: true }; }   // the Hive this app opens: its own screen
    if (!lib.manageable(user)) return { ok: false, why: notManaged(user) };
    busy.user = user;
    let pend = '', x;
    const say = t => sendTo(W, 'job-log', user, lib.redact(lib.plain(t)));
    try {
      x = await run(lib.installCommand(process.platform, process.env, !!accept, null, user), t => {
        pend += t; const i = Math.max(pend.lastIndexOf('\n'), pend.lastIndexOf('\r'));
        if (i >= 0) { say(pend.slice(0, i + 1)); pend = pend.slice(i + 1); }
      });
    } finally { child = null; }
    if (pend) say(pend);
    const what = lib.installResult(x.code, x.text, process.platform);
    log('install ' + kind + ' ' + user + ' exit ' + x.code + ' -> ' + what + ': ' + lib.plain(x.text).slice(-800));
    return { ok: true, result: what };
  } finally {
    busy = null;
    if (moved) install(!!accept);   // after the lock is let go: install() takes its own
  }
});
// Step 8.3: Stop and Start one Hive with root's tool (hive-admin stop|start USER: its systemd user manager and linger), on
// Linux through the admin prompt. Not while an install runs, and not the Hive in this account on Linux (root doesn't run
// it). The list says running once its web app answers, so this waits up to half a minute for the state to change.
ipcMain.handle('local-power', async (e, verb, user) => {
  if (!fromSetup(e) || !['stop', 'start'].includes(verb)) return { ok: false, why: '' };
  user = String(user || '').trim();
  if (busy || child) return { ok: false, why: busyWhy() || 'Wait for the Hive to finish installing, then press it again.' };
  busy = { kind: 'power', user };
  try {
    const r = await localHives();
    if (!r.ok) return r;
    const h = r.hives.find(x => x.user === user);
    if (!h || !h.power) return { ok: false, why: 'There is no Hive called ' + user + ' that this can stop or start.' };
    const x = await run(lib.adminCommand(process.platform, process.env, [verb, user]), null, 60000);
    log('hive-admin ' + verb + ' ' + user + ': ' + x.code + ' ' + lib.redact(lib.plain(x.text)).slice(-300));
    if (x.code !== 0) return { ok: false, why: lib.powerWhy(verb, user, x.code, x.text) };
    const want = verb === 'stop' ? 'stopped' : 'running';
    for (let i = 0; i < 15; i++) {
      const l = await localHives(), now = l.ok && l.hives.find(y => y.user === user);
      if (now && now.state === want) return { ok: true, state: want };
      await new Promise(res => setTimeout(res, 2000));
    }
    return { ok: true, state: 'slow' };
  } finally { busy = null; }
});
// Step 8.4: Remove one Hive, keeping its projects, notes and board in hive-kept-DATE in the person's home (DESIGN-many-hives.md,
// "Removing a Hive keeps what you pick"). The person types the Hive's name; that name goes to the uninstaller as HIVE_CONFIRM,
// which changes nothing unless it is this Hive's. Not while an install, a stop or start or another removal runs, and not the Hive
// this app opens (its own uninstall line takes that one, with the app). The answer names the kept folder.
let lastKept = null;   // the folder the last removal kept things in: the only one Open folder opens
// Review row 49: only a real folder named like the uninstallers' own, right in the home, whatever the output said.
function keptFolder(p) {
  // The home the uninstallers name: $HOME (on Windows PowerShell's, the profile folder; HOME there only when set, as the tests do).
  const k = [process.env.HOME, require('os').homedir()].filter(Boolean).map(h => lib.keptPath(p, h, process.platform)).find(Boolean);
  if (!k) return null;
  try { const st = fs.lstatSync(k); return st.isDirectory() && !st.isSymbolicLink() ? k : null; } catch { return null; }
}
ipcMain.on('open-kept', e => {
  if (!fromSetup(e) || !lastKept) return;
  const k = keptFolder(lastKept);
  if (!k) return log('open kept: ' + path.basename(String(lastKept)) + ' is not a kept folder');
  if (process.env.HIVE_APP_TEST === '1') return log('open kept ' + path.basename(k));
  shell.openPath(k);
});
ipcMain.handle('local-remove', async (e, user, typed) => {
  const W = fromSetup(e);
  if (!W) return { ok: false, why: '' };
  user = String(user || '').trim();
  if (String(typed || '').trim() !== user) return { ok: false, why: 'Type ' + user + ' to remove it.' };
  if (busy || child) return { ok: false, why: busyWhy() || 'Wait for the Hive to finish installing, then press it again.' };
  busy = { kind: 'remove', user };
  try {
    const r = await localHives();
    if (!r.ok) return r;
    const h = r.hives.find(x => x.user === user);
    if (!h) return { ok: false, why: 'There is no Hive called ' + user + ' on this computer.' };
    if (h.here) return { ok: false, why: user + ' is the Hive this app opens; its uninstall takes the app too, so it is not removed from here.' };
    if (!lib.manageable(user)) return { ok: false, why: notManaged(user) };
    // Review row 53: on Windows and the Mac the Hives share one Linux system, and removing the last one removes it all.
    if (process.platform !== 'linux' && r.hives.length === 1) return { ok: false, why: user + " is the only Hive in the Hive system, so removing it would remove the whole system. Use the uninstall line on " + lib.SITE.replace(/^https:\/\//, '') + ' for that.' };
    const say = t => sendTo(W, 'job-log', user, lib.redact(lib.plain(t)));
    const x = await run(lib.removeCommand(process.platform, process.env, user), say, 600000, false);   // not `child`: quit asks first (row 54)
    const res = lib.removeResult(x.code, x.text);
    if (res.ok && res.kept) { lastKept = keptFolder(res.kept); if (!lastKept) { log('remove ' + user + ': ignored a kept folder that is not one: ' + lib.redact(res.kept).slice(0, 200)); res.kept = null; } else res.kept = lastKept; }
    const o = res.ok && others.find(x => x.user === user);   // it is gone from this computer: off the rail too
    if (o) removeHive(o.id, true);
    log('remove ' + user + ' exit ' + x.code + ': ' + lib.redact(lib.plain(x.text)).slice(-600));
    return res;
  } finally { busy = null; }
});
// Whether something takes connections on this computer's port p.
function portOpen(p) {
  return new Promise(res => {
    const s = require('net').connect({ host: '127.0.0.1', port: p, timeout: 1500 });
    s.on('connect', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); s.on('timeout', () => { s.destroy(); res(false); });
  });
}
ipcMain.handle('remove-device', async (e, id, fp) => {
  const h = fromSetup(e) && hiveById(id), url = h && pinUrl(h), hive = h && hiveOf(h);
  if (!url || !lib.HIVE_ID.test(hive) || !SHAPE.fp.test(String(fp))) return { ok: false, why: "Can't remove it from here." };
  let d = null; try { d = deviceKey(); } catch { }
  if (!d) return { ok: false, why: devWhy === 'locked' ? 'Your keychain is locked. Unlock it and try again.' : "Couldn't sign it." };
  const got = await pinPost(url, lib.revokeRequest(d, { hive, fp: String(fp) }));
  if (got && got.ok === true) { log('removed device ' + fp + ' from Hive ' + hive.slice(0, 8)); devSoon(); return { ok: true }; }
  return { ok: false, why: "The Hive's pinner refused it: " + pinWhy(got) };
});
ipcMain.on('browser-hive', e => { const W = fromSetup(e); if (W && W.chosen.kind === 'remote') external(W.chosen.saved.url); });
ipcMain.on('hives', e => { const W = fromSetup(e); if (W) showAside(W, 'hives'); });
ipcMain.on('connect-screen', e => { const W = fromSetup(e); if (W) { firstEnded('connect'); showAside(W, 'connect'); } });
ipcMain.on('back', e => { const W = fromSetup(e); if (W) { W.aside = false; display(W); menu(); } });
ipcMain.on('retry-hive', e => { const W = fromSetup(e); if (W) choose(W, W.chosen); });
// A gated Hive's sign-in screen (step 6): sign in in the browser (again, while waiting, opens the page again), or stop waiting.
ipcMain.on('sign-in', e => { const W = fromSetup(e); if (W && W.chosen.kind === 'remote' && W.chosen.signin) signIn(W.chosen); });
ipcMain.on('cancel-sign-in', e => { const W = fromSetup(e); if (W && W.chosen.kind === 'remote') stopSignIn(W.chosen); });
// Set up a Hive on this computer after all (the Hives screen): the local Hive is back in the list and this window shows its setup.
ipcMain.on('set-login', (e, on) => {
  const W = fromSetup(e); if (!W) return;
  setLogin(!!on); log('start at login ' + (loginOn() ? 'on' : 'off'));
  sendTo(W, 'login', loginOn());
});
ipcMain.on('setup-local', e => {
  const W = fromSetup(e); if (!W) return;
  delete store.extra.noLocal; saveHives();
  log('set up a Hive on this computer');
  choose(W, local);
  for (const o of all()) if (o !== W) { if (o.aside) rail(o); else display(o); }
});

// Windows ties notifications (and their clicks) to the Start menu shortcut by this ID; it must match the installer's appId.
if (process.platform === 'win32') app.setAppUserModelId('cc.ihsan.hive');
// hive:// links (the installer's one-time pin link) open the app: on the Mac as open-url, elsewhere as an argument to a
// second start (or the first). The link is never logged.
const linkArg = argv => (argv || []).map(String).find(a => /^hive:\/\//i.test(a)) || '';
let linkWaiting = '';
async function openLink(url) {
  if (!started) { linkWaiting = url; return; }
  const W = front() || create(home());
  if (W.bw.isMinimized()) W.bw.restore();
  W.bw.focus();
  showAside(W, 'connect');
  for (let i = 0; i < 100 && alive(W) && (W.bw.webContents.isLoading() || !isSetup(W.bw.webContents)); i++) await new Promise(r => setTimeout(r, 100));
  connect(W, url);
}
if (app.isPackaged) app.setAsDefaultProtocolClient('hive');   // not from a test or dev run, which would claim hive:// for itself
app.on('open-url', (e, url) => { e.preventDefault(); openLink(url); });
if (!app.requestSingleInstanceLock()) app.quit();
else {
  linkWaiting = linkArg(process.argv.slice(1));
  app.on('second-instance', (_e, argv) => {
    const link = linkArg(argv);
    if (link) return void openLink(link);
    showApp();
  });
  app.whenReady().then(() => {
    loadHives(); loadIcons(); loadKept(); sessionFor(local);
    // The windows open as they were left, each on its Hive; a window saved before there were many shows the Hive shown last.
    const lastRemote = remotes.find(h => h.id === store.extra.last);
    for (const s of savedWindows()) create(s.hive ? hiveById(s.hive) : lastRemote || home(), s.rect);
    started = true; saveAll();
    quickStart(); trayStart(); loginStart();
    firstLeft(); open(); checkNewer(); checkNewerDaily(); inboxSoon(true);
    if (linkWaiting) { const l = linkWaiting; linkWaiting = ''; openLink(l); }
    app.on('activate', () => { if (!all().length) showApp(); });
  });
  // Closing the last window leaves the app in the tray (lastClosed). The Hive itself runs in the background either way.
  app.on('window-all-closed', () => { lastClosed(); });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); });
  app.on('before-quit', e => {
    // Closed with the first screen still up: said too, and the quit waits for it (3 s at most).
    firstEnded('closed');
    if (firstSent) { e.preventDefault(); firstSent.then(() => app.quit()); return; }
    // Review row 54: a removal stopped partway can leave a Hive half gone, so quitting then asks first (once).
    if (busy && busy.kind === 'remove' && !quitAnyway) {
      e.preventDefault();
      const u = busy.user;
      log('quit asked while ' + u + ' is being removed');
      if (process.env.HIVE_APP_TEST === '1') return;
      dialog.showMessageBox({ type: 'warning', buttons: ['Wait', 'Quit anyway'], defaultId: 0, cancelId: 0, message: u + ' is still being removed.', detail: 'Quitting now stops the removal partway. Wait for it to finish, then quit.' })
        .then(({ response }) => { if (response === 1) { quitAnyway = true; app.quit(); } });
      return;
    }
    quitting = true; saveAll();
    if (child) { try { process.platform === 'win32' ? child.kill() : process.kill(-child.pid); } catch { } }
  });
}
