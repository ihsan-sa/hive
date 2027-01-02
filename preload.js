// Only the setup screen gets this bridge: the web app's pages get nothing, and main.js checks the sender again before acting.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
if (location.protocol === 'file:') contextBridge.exposeInMainWorld('hive', {
  // checkin: the first screen's box, true or false; left out on the later buttons, which reuse what it said.
  install: (accept, checkin) => ipcRenderer.send('install', !!accept, typeof checkin === 'boolean' ? checkin : null),
  openFound: () => ipcRenderer.send('open-found'),
  forgetFound: () => ipcRenderer.send('forget-found'),
  restartPc: () => ipcRenderer.send('restart-pc'),
  recoverySettings: () => ipcRenderer.send('recovery-settings'),
  virtIsOn: () => ipcRenderer.send('virt-is-on'),
  retry: () => ipcRenderer.send('retry'),
  // Linux: the Hive here has a user of its own. Sign in through the system's password box, or with the address its line prints.
  unlock: () => ipcRenderer.send('unlock'),
  unlockWith: address => ipcRenderer.send('unlock-with', String(address)),
  copy: text => ipcRenderer.send('copy', String(text)),
  copyText: text => ipcRenderer.send('copy-text', String(text)),
  version: ipcRenderer.sendSync('version'),
  quit: () => ipcRenderer.send('quit'),
  download: () => ipcRenderer.send('download'),
  rosetta: ipcRenderer.sendSync('rosetta'),
  chipDownload: () => ipcRenderer.send('chip-download'),
  askNewer: () => ipcRenderer.send('newer?'),
  // Many Hives: connect by address, open or remove one by its id, and the app's own screens for them.
  connect: address => ipcRenderer.send('connect', String(address)),
  openHive: id => ipcRenderer.send('open-hive', String(id)),
  removeHive: id => ipcRenderer.send('remove-hive', String(id)),
  devices: id => ipcRenderer.invoke('devices', String(id)),
  removeDevice: (id, fp) => ipcRenderer.invoke('remove-device', String(id), String(fp)),
  localHives: () => ipcRenderer.invoke('local-hives'),
  // Step 8.2: kind 'new' or 'repair', for the Hive with that user; accept: the person said yes to the installer's warning.
  localJob: (kind, user, accept) => ipcRenderer.invoke('local-job', String(kind), String(user), !!accept),
  localPower: (verb, user) => ipcRenderer.invoke('local-power', String(verb), String(user)),
  localRemove: (user, typed) => ipcRenderer.invoke('local-remove', String(user), String(typed)),
  openKept: () => ipcRenderer.send('open-kept'),
  // Step 8.5: open one local Hive's folder (Linux: its home; Windows: a read-only copy of its projects).
  openFolder: user => ipcRenderer.invoke('open-folder', String(user)),
  openLocal: user => ipcRenderer.invoke('open-local', String(user)),
  browserHive: () => ipcRenderer.send('browser-hive'),
  hives: () => ipcRenderer.send('hives'),
  setupLocal: () => ipcRenderer.send('setup-local'),
  setLogin: on => ipcRenderer.send('set-login', !!on),
  connectScreen: () => ipcRenderer.send('connect-screen'),
  back: () => ipcRenderer.send('back'),
  retryHive: () => ipcRenderer.send('retry-hive'),
  // A Hive behind a sign-in gate (step 6): sign in in the browser, or stop waiting for it.
  signIn: () => ipcRenderer.send('sign-in'),
  cancelSignIn: () => ipcRenderer.send('cancel-sign-in'),
  // The rail (step 4): show a Hive in this window, its tile's menu, and a new window.
  railPick: id => ipcRenderer.send('rail-pick', String(id)),
  tileMenu: id => ipcRenderer.send('tile-menu', String(id)),
  newWindow: () => ipcRenderer.send('new-window'),
  // Step 8c: the rail's Menu button (the Hives menu, under it) and its fold.
  mainMenu: (x, y) => ipcRenderer.send('main-menu', Number(x), Number(y)),
  railFold: on => ipcRenderer.send('rail-fold', !!on),
  on: (name, fn) => ipcRenderer.on(name, (_e, ...a) => fn(...a)),
});
// App layer, step 5: files dropped on a Hive's rail icon go to that Hive. The paths are read here, from a real drop only
// (a File a page script made has none), so the page never handles them; main.js checks the sender and the Hive.
if (location.protocol === 'file:') {
  const tile = e => (e.target instanceof Element ? e.target.closest('nav#rail .tile') : null);
  const files = e => !!(e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'));
  const mark = t => { for (const m of document.querySelectorAll('nav#rail .tile.drop')) if (m !== t) m.classList.remove('drop'); if (t) t.classList.add('drop'); };
  const over = e => { if (!files(e)) return; e.preventDefault(); const t = tile(e); e.dataTransfer.dropEffect = t ? 'copy' : 'none'; mark(t); };
  addEventListener('dragenter', over, true);
  addEventListener('dragover', over, true);
  addEventListener('dragleave', e => { if (!e.relatedTarget) mark(null); }, true);
  addEventListener('drop', e => {
    if (!files(e)) return;
    e.preventDefault(); mark(null);
    const t = tile(e);
    if (!t || !e.isTrusted) return;
    const paths = Array.from(e.dataTransfer.files, f => webUtils.getPathForFile(f)).filter(Boolean);
    if (paths.length) ipcRenderer.send('rail-drop', t.id.replace(/^tile-/, ''), paths);
  }, true);
}
