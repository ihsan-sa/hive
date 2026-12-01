// Only the setup screen gets this bridge: the web app's pages get nothing, and main.js checks the sender again before acting.
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'file:') contextBridge.exposeInMainWorld('hive', {
  install: accept => ipcRenderer.send('install', !!accept),
  retry: () => ipcRenderer.send('retry'),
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
