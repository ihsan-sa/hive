// node test/wslfound.js save | node test/wslfound.js PATH-TO-APP-EXE : on a throwaway Windows machine only (a CI runner), with
// the real wsl.exe. `save` copies the installed Hive's Linux system; after test/remove.js has removed the Hive, the copy goes
// back in under another name, as a Linux system of the person's own that has a Hive in it, and the packaged app must find it,
// offer it on its first screen, open it, and open it again at the next start. Prints `ok wsl found win32`.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
if (process.env.HIVE_APP_REAL !== '1' || process.platform !== 'win32' || !process.argv[2]) { console.error('usage: HIVE_APP_REAL=1 node test/wslfound.js save|PATH-TO-APP-EXE (on a throwaway Windows machine)'); process.exit(2); }
const lib = require('../lib'), NAME = 'Ubuntu-Mine', tar = path.join(os.tmpdir(), 'hive-wslfound.tar');
const wsl = (args, ms = 10 * 60000) => { const r = spawnSync('wsl.exe', args, { env: { ...process.env, WSL_UTF8: '1' }, encoding: 'utf8', timeout: ms }); if (r.status !== 0) throw new Error(`wsl ${args.join(' ')}: ${r.status} ${r.stdout} ${r.stderr}`); return r.stdout; };
if (process.argv[2] === 'save') { wsl(['--export', 'Hive', tar]); console.log('saved', fs.statSync(tar).size); process.exit(0); }
const { _electron } = require('playwright-core'), quit = require('./quit'), bin = process.argv[2];
const answer = c => { const r = spawnSync(c.file, c.args, { env: { ...process.env, ...c.env }, encoding: 'utf8', timeout: 120000 }); return `${r.stdout}${r.stderr}`; };
let dir = '';
(async () => {
  wsl(['--import', NAME, path.join(os.tmpdir(), 'ubuntu-mine'), tar]);
  if (lib.openCommand('win32', process.env)) throw new Error("the app's own Hive is still installed");
  const names = lib.wslDistros(spawnSync(lib.wslListCommand(process.env).file, lib.wslListCommand(process.env).args, { encoding: 'utf8' }).stdout);
  console.log('Linux systems the registry names:', names.join(' '));
  if (!names.includes(NAME)) throw new Error('the registry question missed ' + NAME);
  const launch = async () => {
    const app = await _electron.launch({ executablePath: bin, args: [], env: { ...process.env, HIVE_APP_TEST: '1' } });
    dir = await app.evaluate(({ app: a }) => a.getPath('userData'));
    let page = null;
    for (const end = Date.now() + 60000; !page && Date.now() < end; await new Promise(r => setTimeout(r, 200))) page = app.windows().find(w => w.url().includes('setup.html'));
    return { app, page };
  };
  // What the machine shows each second while a Hive opens, printed only if it didn't: is the Linux system up, does the port answer.
  const sample = async (app, t0) => {
    const run = String(spawnSync('wsl.exe', ['-l', '--running', '-q'], { env: { ...process.env, WSL_UTF8: '1' }, encoding: 'utf8', timeout: 20000 }).stdout).includes(NAME) ? 'up' : 'down';
    const port = await fetch('http://localhost:8077/', { redirect: 'manual', signal: AbortSignal.timeout(3000) }).then(r => r.status, e => (e.cause && e.cause.code) || e.name);
    const pages = await Promise.all(app.windows().map(async w => w.url().split('#')[0].slice(-60) + ' [' + await Promise.race([w.evaluate(() => document.readyState + ', ' + document.title + ', ' + document.body.innerText.length + ' letters, #main ' + !!document.querySelector('#main')), new Promise(r => setTimeout(r, 2000, 'no answer'))]).catch(e => String(e.message).split('\n')[0]) + ']'));
    return `+${((Date.now() - t0) / 1000).toFixed(0)}s system ${run}, port ${port}, ${pages.join(' ')}`;
  };
  const up = () => String(spawnSync('wsl.exe', ['-l', '--running', '-q'], { env: { ...process.env, WSL_UTF8: '1' }, encoding: 'utf8' }).stdout).includes(NAME);
  // WSL stops a system 15 s after its last process ends, and the app asks its Hive every 30 s: open for 40 s is open.
  const stays = async (app, page, p, t0) => {
    const seen = [];
    for (const end = Date.now() + 40000; Date.now() < end; await new Promise(r => setTimeout(r, 4000))) {
      seen.push(await sample(app, t0));
      if (!up() || p.isClosed()) throw new Error('the Hive stopped after it opened\n' + seen.join('\n') + '\n' + await page.locator('#log').textContent().catch(() => ''));
    }
    return p.url().split('#')[0];
  };
  // Windows on the screen that belong to a console or to wsl.
  const consoles = () => String(spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -match '^(wsl|wslhost|conhost|OpenConsole|WindowsTerminal|cmd)$' } | ForEach-Object { $_.ProcessName + ' ' + $_.Id }"], { encoding: 'utf8' }).stdout).trim().split(/\r?\n/).filter(Boolean);
  const keepers = () => Number(String(spawnSync('wsl.exe', ['-d', NAME, '--exec', 'sh', '-c', "pgrep -fxc 'sleep infinity'"], { encoding: 'utf8' }).stdout).trim());
  const opened = async (app, page) => {
    const t0 = Date.now(), seen = [];
    for (const end = Date.now() + 4 * 60000; Date.now() < end; await new Promise(r => setTimeout(r, 1000))) {
      const p = app.windows().find(w => /^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(w.url()));
      if (p && await p.$('#main').catch(() => null)) return stays(app, page, p, t0);
      const t = await page.locator('#title').textContent().catch(() => '');
      if (seen.length < 60) seen.push(await sample(app, t0));
      if (t === "The Hive didn't start") throw new Error(seen.join('\n') + '\n' + t + ': ' + await page.locator('#log').textContent());
    }
    throw new Error("the Hive didn't open");
  };
  let { app, page } = await launch();
  await page.locator('#already').waitFor({ timeout: 3 * 60000 });
  fs.mkdirSync('test/shots', { recursive: true });
  await page.screenshot({ path: 'test/shots/real-win32-found.png' });
  if (!(await page.locator('#already').locator('..').textContent()).includes(NAME)) throw new Error('the card names another system');
  await page.getByRole('button', { name: 'Open it' }).click();
  const before = consoles();
  console.log('opened', await opened(app, page));
  const extra = consoles().filter(c => !before.includes(c));
  if (extra.length) throw new Error('a console window is on the screen: ' + extra.join(', '));
  await quit(app);
  await new Promise(r => setTimeout(r, 25000));
  if (!up()) throw new Error('the Hive stopped when the app quit');
  ({ app, page } = await launch());
  console.log('second start', await opened(app, page));
  console.log('processes keeping it up:', keepers());
  if (keepers() !== 1) throw new Error('not one process keeps it up');
  await quit(app);
  // The other kind, a Hive in the person's own account (~/hive): the question and the open command through the real wsl.exe,
  // against a stand-in hive command there that says how it was called.
  fs.writeFileSync(path.join(os.tmpdir(), 'own.sh'), 'set -e\nmkdir -p ~/hive/.local/bin\nprintf \'#!/bin/sh\\necho "called $* home $HOME"\\n\' > ~/hive/.local/bin/hive\nchmod +x ~/hive/.local/bin/hive\ntouch ~/hive/.hive-installed\n');
  const r = spawnSync('wsl.exe', ['-d', NAME, '--exec', 'sh', '-s'], { input: fs.readFileSync(path.join(os.tmpdir(), 'own.sh')), encoding: 'utf8' });
  if (r.status !== 0) throw new Error('stand-in: ' + r.stdout + r.stderr);
  if (!lib.wslSaid(answer(lib.wslAsk(NAME)), 'hive-own')) throw new Error('own account: not found: ' + answer(lib.wslAsk(NAME)));
  const said = answer(lib.wslHiveCommand(process.env, { distro: NAME, user: '' }));
  if (!/^called open --print home \S+\/hive\s*$/m.test(said)) throw new Error('own account: ' + said);
  console.log('own account:', said.trim());
  // The window list above can see one: a console opened on purpose shows in it.
  const had = consoles(); spawnSync('cmd.exe', ['/c', 'start', 'cmd.exe', '/k', 'title seen'], { timeout: 20000 });
  await new Promise(r => setTimeout(r, 3000));
  console.log('window list control:', consoles().filter(c => !had.includes(c)).join(', ') || 'BLIND, so the console window check says nothing');
  console.log('ok wsl found win32');
})().catch(e => {
  console.error('FAILED', e.message || e);
  try { console.error("the app's log:\n" + fs.readFileSync(path.join(dir, 'app.log'), 'utf8').slice(-3000)); } catch { }
  process.exitCode = 1;
}).finally(() => { spawnSync('wsl.exe', ['--unregister', NAME]); fs.rmSync(tar, { force: true }); process.exit(); });
