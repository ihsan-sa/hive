// The composer bar's bridge (signed from the start, step 1): only the app's own composer.html gets it. The Hive's page has
// no preload at all, so it can't reach the bar, and main.js checks the sender again before it signs anything.
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'file:') contextBridge.exposeInMainWorld('bar', {
  send: (text, thread) => ipcRenderer.invoke('bar-send', String(text), String(thread || '')),
  onThread: fn => ipcRenderer.on('thread', (_e, t) => fn(String(t || ''))),
  onDevice: fn => ipcRenderer.on('device', (_e, d) => fn(d && typeof d === 'object' ? d : {})),
  approve: (fp, code) => ipcRenderer.invoke('bar-approve', String(fp), String(code)),
  dismiss: fp => ipcRenderer.send('bar-dismiss', String(fp)),
  // The quick composer's own (composer.html?quick): the Hives it can post to, a new thread in one, and closing itself.
  onQuick: fn => ipcRenderer.on('quick', (_e, s) => fn(s && typeof s === 'object' ? s : {})),
  quickSend: (text, hive, back) => ipcRenderer.invoke('quick-send', String(text), String(hive), String(back || '')),
  close: drop => ipcRenderer.send('quick-close', String(drop || '')),
});
