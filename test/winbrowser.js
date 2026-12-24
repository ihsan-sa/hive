// What a Windows visitor's browser does with Hive-Setup.exe: Edge and Chrome, as installed on the runner, open the live
// download page, once by a real click on the Windows button and once through the home page's ?get= link (which starts the
// file with no click on that page). On the live page Edge must be handed Hive-Setup.zip and finish it, and Setup must open
// from inside it (page change of 0.3.6); Chrome gets the .exe. Each round prints the browser's own words for the download, whether the file was
// finished or held, and saves screenshots. Then the finished file is opened the way a double-click does.
// With WINBROWSER_KINDS set to a folder, it opens each file in that folder instead (the same installer as .exe, .zip and
// .msi), from a stand-in for the site on this machine: the browser is told that hivelab.ca is here, so it judges the files
// under the site's own name. The .exe is the control: the comparison counts only if Edge holds it here as it does live.
// Windows runner only; it records what happened and fails when no browser could be driven, or the control was not held.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const SITE = process.env.HIVE_SITE || 'https://hivelab.ca', LIVE = 'Hive-Setup.exe';
const KINDS = process.env.WINBROWSER_KINDS || '';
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

async function round(b, how, port, FILE = LIVE, extra = []) {
  const tag = `winbrowser-${os.arch()}-${b.name}-${how}${extra.length ? path.extname(FILE) : ''}`;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-')), down = path.join(home, 'down');
  fs.mkdirSync(path.join(home, 'Default'), { recursive: true }); fs.mkdirSync(down);
  fs.writeFileSync(path.join(home, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: down, prompt_for_download: false } }));
  const start = how === 'get' ? `${SITE}/download/?get=${LIVE}` : `${SITE}/download/`;
  // On the live site, keep this test out of the visit count: the counter's host doesn't resolve (12-23: 8 of 14 "visits" were this test).
  const quiet = extra.length ? [] : ['--host-resolver-rules=MAP static.cloudflareinsights.com ~NOTFOUND'];
  const child = spawn(b.exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${home}`, '--no-first-run', '--force-renderer-accessibility', '--no-default-browser-check', '--window-size=1000,740', '--window-position=0,0', ...extra, ...quiet, start], { stdio: 'ignore' });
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
    if (!extra.length && b.name === 'edge' && how === 'click' && !fs.existsSync(path.join(down, FILE))) {     // held: walk its popup to Keep
      try { console.log(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'winkeep.ps1'), shots, tag, down], { encoding: 'utf8', timeout: 180000 }).trim()); }
      catch (e) { console.log('keep: failed: ' + String(e.stdout || '') + String(e.message).slice(0, 400)); }
      files = fs.readdirSync(down).map(f => `${f} ${fs.statSync(path.join(down, f)).size}`);
    }
    const help = (await c.send('Runtime.evaluate', { returnByValue: true, expression: `(document.getElementById('help-win') || {}).open` })).result.value;
    let words = '';
    try {
      const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${b.page}`, { method: 'PUT' })).json();
      const d = await connect(t.webSocketDebuggerUrl); await wait(4000);
      words = (await d.send('Runtime.evaluate', { returnByValue: true, expression: DEEP })).result.value;
      screen(tag + '-list'); d.close();
    } catch (e) { words = 'could not read the downloads page: ' + e.message; }
    c.close();
    const done = fs.existsSync(path.join(down, FILE));
    console.log(`browser ${b.name} ${how} ${FILE} (${os.arch()}): ${done ? 'finished' : files.length ? 'HELD' : 'NOTHING DOWNLOADED'}; folder: ${files.join(', ') || 'empty'}; steps open on the page: ${help}`);
    console.log(`  its words: ${String(words).slice(0, 1500)}`);
    return { ok: true, file: done ? path.join(down, FILE) : null };
  } catch (e) { screen(tag + '-failed'); console.log(`browser ${b.name} ${how} (${os.arch()}): not driven: ${e.message}`); return { ok: false }; }
  finally { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { } await wait(2000); }
}

// The stand-in site: https on this machine with a throwaway certificate, one page with a button for each file.
async function standIn() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-')), key = path.join(dir, 'k.pem'), crt = path.join(dir, 'c.pem');
  const ssl = find('Git\\usr\\bin\\openssl.exe') || 'openssl';
  execFileSync(ssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=hivelab.ca', '-keyout', key, '-out', crt], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  const files = fs.readdirSync(KINDS).sort();
  const srv = require('https').createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(crt) }, (q, a) => {
    const f = files.find(f => q.url === '/downloads/' + f);
    if (f) {
      a.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename=${f}`, 'Content-Length': fs.statSync(path.join(KINDS, f)).size });
      return fs.createReadStream(path.join(KINDS, f)).pipe(a);
    }
    if (!q.url.startsWith('/download/')) { a.writeHead(404); return a.end(); }
    a.writeHead(200, { 'Content-Type': 'text/html' });
    a.end(`<!doctype html><title>Download</title><div id="buttons">${files.map(f => `<p><a href="/downloads/${f}">${f}</a></p>`).join('')}</div>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { files, flags: [`--host-resolver-rules=MAP hivelab.ca:443 127.0.0.1:${srv.address().port}`, '--ignore-certificate-errors'] };
}
// From the open .zip to Hive Setup, with every warning and press on the way. True when Setup came up.
function setupFromZip(name) {
  let out = '';
  try { out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'winzip.ps1'), shots, `winbrowser-${os.arch()}-zip-${name}`], { encoding: 'utf8', timeout: 240000 }).trim(); }
  catch (e) { out = 'zip: failed: ' + String(e.stdout || '') + String(e.message).slice(0, 400); }
  console.log(`setup from the .zip ${name} fetched:\n${out}`);
  ps(`Get-Process | Where-Object { $_.MainWindowTitle -match '^Hive Setup' -or $_.Name -match '^Hive' } | Stop-Process -Force; (New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }`);
  return / Hive Setup is open /.test(out);
}
async function open(file, name) {
  console.log(`${path.basename(file)} mark of the web: ` + ps(`(Get-Content -LiteralPath '${file}' -Stream Zone.Identifier) -join ' '`));
  spawn('explorer.exe', [file], { stdio: 'ignore' }); await wait(15000);
  screen(`winbrowser-${os.arch()}-open${name}`);
  console.log('after a double-click: ' + ps(`(Get-Process | Where-Object { $_.MainWindowTitle -or $_.Name -match 'smartscreen|Hive|msiexec' } | ForEach-Object { $_.Name + ' [' + $_.MainWindowTitle + ']' }) -join ', '`));
}

(async () => {
  if (process.platform !== 'win32') { console.log('winbrowser: a Windows runner only'); return; }
  console.log(ps(`(Get-CimInstance Win32_OperatingSystem).Caption; 'SmartScreen for apps: ' + (Get-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer).SmartScreenEnabled; 'policy EnableSmartScreen: ' + (Get-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System -ErrorAction SilentlyContinue).EnableSmartScreen; 'Edge policy: ' + ((Get-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge -ErrorAction SilentlyContinue) | Out-String).Trim(); 'Smart App Control state (0 off, 1 on, 2 evaluation): ' + (Get-ItemProperty HKLM:\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState`));
  // The ARM runner's first sign-in leaves Windows' "Choose privacy settings" page over the whole desktop, on top of every click.
  console.log('first sign-in page: ' + ps(`New-Item -Force HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE | Out-Null; Set-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE DisablePrivacyExperience 1 -Type DWord; $p = Get-Process | Where-Object { $_.Name -match '^(WWAHost|CloudExperienceHost.*|UserOOBEBroker|WebExperienceHost.*)$' }; if ($p) { $p | Stop-Process -Force; 'closed ' + (($p | ForEach-Object Name) -join ', ') } else { 'none' }`));
  await wait(3000); screen(`winbrowser-${os.arch()}-desktop`);
  let port = 9330, driven = 0, file = null; const zips = [], held = [];
  if (KINDS) {
    const site = await standIn(), got = {};
    for (const b of browsers.filter(b => b.exe)) {
      console.log(`${b.name} ${ps(`(Get-Item '${b.exe}').VersionInfo.ProductVersion`)}`);
      for (const f of site.files) { const r = await round(b, 'click', port++, f, site.flags); if (r.ok) driven++; got[`${b.name} ${f}`] = r.file ? 'finished' : r.ok ? 'held' : 'not driven'; if (r.file && b.name === 'edge') file = r.file; if (r.file && f.endsWith('.zip')) zips.push([b.name, r.file]); }
    }
    console.log('kinds: ' + Object.entries(got).map(([k, v]) => `${k} ${v}`).join('; '));
    if (file && !file.endsWith('.zip')) await open(file, path.extname(file));
    let up = 0;
    for (const [name, z] of zips) { await open(z, '.zip-' + name); if (setupFromZip(name)) up++; await wait(3000); }
    console.log(`setup from the .zip: ${up} of ${zips.length} reached Hive Setup`);
    const control = got[`edge ${LIVE}`];
    if (control !== 'held') { console.log(`FAILED kinds: Edge did not hold the .exe here (${control}), so this stand-in is not like the live site`); process.exit(1); }
    console.log(`ok kinds ${driven} rounds`); process.exit(0);
  }
  for (const b of browsers) {
    if (!b.exe) { console.log(`browser ${b.name}: not on this runner`); continue; }
    console.log(`${b.name} ${ps(`(Get-Item '${b.exe}').VersionInfo.ProductVersion`)}`);
    for (const how of ['click', 'get']) { if (ONLY && ONLY !== `${b.name}:${how}`) continue; const want = b.name === 'edge' ? 'Hive-Setup.zip' : LIVE, r = await round(b, how, port++, want); if (r.ok) driven++; if (r.file && r.file.endsWith('.zip')) zips.push([`${b.name}-${how}`, r.file]); else file = file || r.file; if (r.ok && b.name === 'edge' && !r.file) held.push(how); }
  }
  let up = 0;     // the .zip first: the .exe's SmartScreen box stays open and would lie over the .zip's window
  for (const [name, z] of zips.slice(0, 1)) { await open(z, '.zip-' + name); if (setupFromZip(name)) up++; console.log(`setup from the live .zip: ${up ? 'reached Hive Setup' : 'did not reach Hive Setup'}`); }
  if (file) await open(file, '');
  if (held.length) { console.log(`FAILED winbrowser: Edge did not finish Hive-Setup.zip (${held.join(', ')})`); process.exit(1); }
  if (zips.length && !up) { console.log('FAILED winbrowser: Setup did not open from the live .zip'); process.exit(1); }
  if (!driven) { console.log('FAILED winbrowser: no browser could be driven'); process.exit(1); }
  console.log(`ok winbrowser ${driven} rounds`);
  process.exit(0);
})();
