// What a Windows visitor's browser does with Hive-Setup.exe: Edge and Chrome, as installed on the runner, open the live
// download page, once by a real click on the Windows button and once through the home page's ?get= link (which starts the
// file with no click on that page). Each round prints the browser's own words for the download, whether the file was
// finished or held, and saves screenshots. Then the finished file is opened the way a double-click does. Windows runner
// only; it records what happened and fails only when no browser could be driven at all.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const SITE = process.env.HIVE_SITE || 'https://hivelab.ca', FILE = 'Hive-Setup.exe';
const ONLY = process.env.WINBROWSER_ONLY || '';     // 'edge:click' runs that one round
const shots = path.join(__dirname, 'shots'); fs.mkdirSync(shots, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
const find = tail => pf.map(p => path.join(p, tail)).find(p => fs.existsSync(p));
const browsers = [
  { name: 'edge', exe: find('Microsoft\\Edge\\Application\\msedge.exe'), page: 'edge://downloads/all' },
  { name: 'chrome', exe: find('Google\\Chrome\\Application\\chrome.exe'), page: 'chrome://downloads' },
];
function ps(script) {
  try { return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 60000 }).trim(); }
  catch (e) { return 'powershell failed: ' + String(e.message).split('\n')[0]; }
}
const screen = name => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save('${path.join(shots, name + '.png')}')`);

function connect(url) {
  return new Promise((ok, no) => {
    const ws = new WebSocket(url), open = new Map(); let id = 0;
    ws.onopen = () => ok({
      send: (method, params = {}) => new Promise((res, rej) => {
        const n = ++id; open.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params }));
        setTimeout(() => { if (open.delete(n)) rej(new Error(method + ' timed out')); }, 20000);
      }),
      close: () => ws.close(),
    });
    ws.onerror = () => no(new Error('no DevTools socket'));
    ws.onmessage = m => { const d = JSON.parse(m.data), p = open.get(d.id); if (p) { open.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } };
  });
}
// All text a page shows, through its shadow roots (the browsers' own downloads pages are built of them).
const DEEP = `(() => { const out = []; const go = n => { if (n.nodeType === 3) { const t = n.textContent.trim(); const p = n.parentElement; if (t && !(p && /^(STYLE|SCRIPT)$/.test(p.tagName)) && (!p || !p.checkVisibility || p.checkVisibility())) out.push(t); } if (n.shadowRoot) go(n.shadowRoot); for (const c of n.childNodes) go(c); }; go(document.body || document); return out.join(' | '); })()`;

async function round(b, how, port) {
  const tag = `winbrowser-${os.arch()}-${b.name}-${how}`;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-')), down = path.join(home, 'down');
  fs.mkdirSync(path.join(home, 'Default'), { recursive: true }); fs.mkdirSync(down);
  fs.writeFileSync(path.join(home, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: down, prompt_for_download: false } }));
  const start = how === 'get' ? `${SITE}/download/?get=${FILE}` : `${SITE}/download/`;
  const child = spawn(b.exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${home}`, '--no-first-run', '--force-renderer-accessibility', '--no-default-browser-check', '--window-size=1000,740', '--window-position=0,0', start], { stdio: 'ignore' });
  try {
    let tab;
    for (let i = 0; i < 60 && !tab; i++) { await wait(1000); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('/download/')); } catch { } }
    if (!tab) throw new Error('the download page never opened');
    const c = await connect(tab.webSocketDebuggerUrl);
    await wait(4000);
    if (how === 'click') {
      const r = (await c.send('Runtime.evaluate', { returnByValue: true, expression: `(() => { const a = document.querySelector('#buttons a[href$="${FILE}"]'); a.scrollIntoView({ block: 'center' }); const q = a.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; })()` })).result.value;
      for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, ...r, button: 'left', clickCount: 1 });
    }
    let files = [], same = 0, last = '';
    for (let i = 0; i < 90 && same < 10; i++) {     // until the folder has stood still for 10 s with something in it, or 90 s
      await wait(1000);
      files = fs.readdirSync(down).map(f => `${f} ${fs.statSync(path.join(down, f)).size}`);
      same = files.length && files.join() === last ? same + 1 : 0; last = files.join();
      if (i === 4) screen(tag + '-early');
    }
    screen(tag);
    if (b.name === 'edge' && how === 'click' && !fs.existsSync(path.join(down, FILE))) {     // held: walk its popup to Keep
      try { console.log(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'winkeep.ps1'), shots, tag, down], { encoding: 'utf8', timeout: 180000 }).trim()); }
      catch (e) { console.log('keep: failed: ' + String(e.stdout || '') + String(e.message).slice(0, 400)); }
      files = fs.readdirSync(down).map(f => `${f} ${fs.statSync(path.join(down, f)).size}`);
    }
    const help = (await c.send('Runtime.evaluate', { returnByValue: true, expression: `document.getElementById('help-win').open` })).result.value;
    let words = '';
    try {
      const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${b.page}`, { method: 'PUT' })).json();
      const d = await connect(t.webSocketDebuggerUrl); await wait(4000);
      words = (await d.send('Runtime.evaluate', { returnByValue: true, expression: DEEP })).result.value;
      screen(tag + '-list'); d.close();
    } catch (e) { words = 'could not read the downloads page: ' + e.message; }
    c.close();
    const done = fs.existsSync(path.join(down, FILE));
    console.log(`browser ${b.name} ${how} (${os.arch()}): ${done ? 'finished' : files.length ? 'HELD' : 'NOTHING DOWNLOADED'}; folder: ${files.join(', ') || 'empty'}; steps open on the page: ${help}`);
    console.log(`  its words: ${String(words).slice(0, 1500)}`);
    return { ok: true, file: done ? path.join(down, FILE) : null };
  } catch (e) { screen(tag + '-failed'); console.log(`browser ${b.name} ${how} (${os.arch()}): not driven: ${e.message}`); return { ok: false }; }
  finally { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { } await wait(2000); }
}

(async () => {
  if (process.platform !== 'win32') { console.log('winbrowser: a Windows runner only'); return; }
  console.log(ps(`(Get-CimInstance Win32_OperatingSystem).Caption; 'SmartScreen for apps: ' + (Get-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer).SmartScreenEnabled; 'policy EnableSmartScreen: ' + (Get-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System -ErrorAction SilentlyContinue).EnableSmartScreen; 'Edge policy: ' + ((Get-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge -ErrorAction SilentlyContinue) | Out-String).Trim(); 'Smart App Control state (0 off, 1 on, 2 evaluation): ' + (Get-ItemProperty HKLM:\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState`));
  // The hosted Windows 11 desktop sits under its first-sign-in privacy page; close it so the browser can be seen.
  console.log('closed first-sign-in: ' + ps(`Get-Process WWAHost,UserOOBEBroker,SystemSettings -ErrorAction SilentlyContinue | ForEach-Object { $_.Name; Stop-Process -Id $_.Id -Force }`));
  let port = 9330, driven = 0, file = null;
  for (const b of browsers) {
    if (!b.exe) { console.log(`browser ${b.name}: not on this runner`); continue; }
    console.log(`${b.name} ${ps(`(Get-Item '${b.exe}').VersionInfo.ProductVersion`)}`);
    for (const how of ['click', 'get']) { if (ONLY && ONLY !== `${b.name}:${how}`) continue; const r = await round(b, how, port++); if (r.ok) driven++; file = file || r.file; }
  }
  if (file) {
    console.log('mark of the web: ' + ps(`(Get-Content -LiteralPath '${file}' -Stream Zone.Identifier) -join ' '`));
    spawn('explorer.exe', [file], { stdio: 'ignore' }); await wait(15000);
    screen(`winbrowser-${os.arch()}-open`);
    console.log('after a double-click: ' + ps(`(Get-Process | Where-Object { $_.MainWindowTitle -or $_.Name -match 'smartscreen|Hive' } | ForEach-Object { $_.Name + ' [' + $_.MainWindowTitle + ']' }) -join ', '`));
  }
  if (!driven) { console.log('FAILED winbrowser: no browser could be driven'); process.exit(1); }
  console.log(`ok winbrowser ${driven} rounds`);
  process.exit(0);
})();
