// Old and new together (DESIGN-many-hives.md, step 9): a packaged app against a real Hive release's own web app.
//   HIVE_APP_BIN=/path/to/hive-app HIVE_REL=/path/to/hive-release-checkout xvfb-run -a node test/compat.js
// Linux only. Its own file, not a part of e2e.js: e2e is about this source against a stand-in Hive; this takes a build and a
// release that already shipped. The release's `hive` and dash run from a throwaway home on a spare port; systemctl and pkexec
// are stand-ins that do nothing, the dash's pinner port is closed, and no user bus is passed on, so no Hive on this machine is touched.
// Checks: the app finds the local Hive, signs in and shows its web app; a post reaches the board. An app with the signed bar
// posts through it and the release's own checker takes the signature; an older one posts through the page, which keeps its composer.
// Prints `ok compat`.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { _electron } = require('playwright-core');

const bin = process.env.HIVE_APP_BIN, rel = process.env.HIVE_REL && path.resolve(process.env.HIVE_REL);
if (process.platform !== 'linux' || !bin || !rel) { console.error('Linux: HIVE_APP_BIN=APP HIVE_REL=RELEASE-DIR xvfb-run -a node test/compat.js'); process.exit(2); }
const WAIT = 30000;
const scratch = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'hive-app-compat-'));
const home = path.join(scratch, 'home'), hive = path.join(home, 'hive'), fake = path.join(scratch, 'bin'), word = path.join(scratch, 'word');
const run = path.join(scratch, 'run');
const HIVE = crypto.randomBytes(16).toString('hex');
let dash = null, app = null, dashSaid = '';

const freePort = () => new Promise((res, rej) => { const s = net.createServer().on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
async function until(f, what) {
  for (const end = Date.now() + WAIT; ; await new Promise(r => setTimeout(r, 200))) {
    let got; try { got = await f(); } catch { }
    if (got) return got;
    if (Date.now() > end) throw new Error('never: ' + what);
  }
}
const board = () => { try { return fs.readFileSync(path.join(hive, 'board.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const pages = () => app.windows().map(p => p.url().replace(/#.*/, '#…')).join(' ');

(async () => {
  for (const d of [path.join(hive, '.local', 'bin'), fake, path.join(word, os.userInfo().username), run]) fs.mkdirSync(d, { recursive: true });
  fs.chmodSync(run, 0o700);
  for (const c of ['systemctl', 'pkexec']) fs.writeFileSync(path.join(fake, c), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  // The installed layout: core is the release's root, modules its modules/.
  fs.symlinkSync(rel, path.join(hive, 'core'));
  fs.symlinkSync(path.join(rel, 'modules'), path.join(hive, 'modules'));
  fs.symlinkSync(path.join(hive, 'core', 'hive'), path.join(hive, '.local', 'bin', 'hive'));
  fs.writeFileSync(path.join(word, os.userInfo().username, 'pins.json'), JSON.stringify({ hive: HIVE, keys: {} }));
  const port = await freePort(), origin = `http://127.0.0.1:${port}`;
  const base = { PATH: fake + ':/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', PYTHONDONTWRITEBYTECODE: '1' };
  const dashEnv = { ...base, HOME: hive, HIVE_HOME: hive, HIVE_PORT: String(port), HIVE_PORTS: '/dev/null', HIVE_WORD_DIR: word, HIVE_PIN_PORT: '1', TMPDIR: scratch };
  // Before .hive-installed exists, so that setup never takes itself for a repair of an installed Hive.
  execFileSync('python3', [path.join(hive, 'core', 'hive'), 'web', '--setup'], { env: dashEnv, stdio: 'pipe' });
  fs.writeFileSync(path.join(hive, '.hive-installed'), '');
  const web = JSON.parse(fs.readFileSync(path.join(hive, '.hive', 'web.json'), 'utf8'));
  assert.strictEqual(web.port, port);
  dash = spawn('python3', [path.join(hive, 'modules', 'dash', 'dash.py'), 'serve', '--port', String(port)], { env: dashEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [dash.stdout, dash.stderr]) s.on('data', d => { dashSaid = (dashSaid + d).slice(-4000); });
  await until(async () => (await fetch(`${origin}/api/proof?n=${'0'.repeat(32)}`)).ok, 'the release\'s dash answers');
  assert.strictEqual((await fetch(origin + '/api/inbox?limit=1')).status, 401, 'the dash wants a sign-in');

  const env = {
    ...base, HOME: home, TMPDIR: scratch, DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY || '',
    XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_RUNTIME_DIR: run,
    HIVE_APP_TEST: '1', HIVE_APP_DEV_MS: '1500', HIVE_APP_DOWNLOADS: path.join(home, 'Downloads'), HIVE_SITE: 'http://127.0.0.1:1', HIVE_APP_PORTS: '/dev/null', HIVE_APP_PASSWD: '/dev/null',
  };
  app = await _electron.launch({ executablePath: path.resolve(bin), args: ['--no-sandbox'], env });
  const version = await app.evaluate(({ app }) => app.getVersion());
  // The Hive's page: the app's window itself, or a view over it, by the app's age.
  const page = await until(async () => { for (const p of app.windows()) if (p.url().startsWith(origin + '/') && await p.$('#top').catch(() => null)) return p; }, 'the app shows the Hive\'s web app').catch(e => { throw new Error(e.message + '; windows: ' + pages()); });
  const get = u => page.evaluate(async u => (await fetch(u)).status, u);
  assert.strictEqual(await get('/api/inbox?limit=1'), 200, 'the app is signed in');
  const barred = /\bHiveBar\/1$/.test(await page.evaluate(() => navigator.userAgent));
  const text = `compat ${version} ${crypto.randomBytes(4).toString('hex')}`;
  // An app with composer.html in it has the signed bar; it must show it, not quietly fall back to the page's composer.
  const asar = fs.readFileSync(path.join(path.dirname(path.resolve(bin)), 'resources', 'app.asar'));
  if (asar.includes('composer-preload.js')) {
    const bar = await until(() => app.windows().find(p => /composer\.html$/.test(p.url().split(/[?#]/)[0])), 'the signed bar, once the release told the app its id');
    await until(() => page.evaluate(() => /\bHiveBar\/1$/.test(navigator.userAgent) && document.documentElement.classList.contains('app-bar')), 'the release\'s page hides its composer under the bar');
    await bar.locator('#t').fill(text);
    await bar.locator('#go').click();
    await bar.waitForFunction(() => /Sent|refused|Couldn|changed|said/.test(document.querySelector('#note').textContent));
    assert.strictEqual(await bar.locator('#note').textContent(), 'Sent, signed');
  } else {
    assert.ok(!barred, 'no bar, so the page isn\'t told to hide its composer');
    assert.ok(!await page.evaluate(() => document.documentElement.classList.contains('app-bar')));
    const code = await page.evaluate(async text => (await fetch('/api/post', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hive-Dash': '1' }, body: JSON.stringify({ text }) })).status, text);
    assert.strictEqual(code, 200, 'the release takes the page\'s post');
  }
  const post = await until(() => board().find(p => String(p.text).includes(text)), 'the post is on the release\'s board');
  assert.strictEqual(post.by || post.from || post.author, 'person');
  if (asar.includes('composer-preload.js')) {
    // The release's own checker. "unpinned": the signature fits these words, thread, time and Hive; no root file names a test's key.
    const state = execFileSync('python3', ['-I', '-c', 'import importlib.util,json,sys\ns=importlib.util.spec_from_file_location("signed",sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nprint(m.check(json.loads(sys.stdin.read()),pinned={},hive=sys.argv[2])["state"])',
      path.join(rel, 'signed.py'), HIVE], { input: JSON.stringify(post), env: dashEnv }).toString().trim();
    assert.strictEqual(state, 'unpinned', 'the release reads the app\'s signature as good: ' + JSON.stringify(post));
  }
  console.log(`ok compat (app ${version}, Hive ${path.basename(rel)}, ${asar.includes('composer-preload.js') ? 'signed bar' : 'page composer'})`);
})().catch(e => { console.error(e.stack || e); if (dashSaid) console.error('dash said:\n' + dashSaid); process.exitCode = 1; }).finally(async () => {
  if (process.exitCode) try { console.error('app log:\n' + fs.readFileSync(path.join(home, '.config', 'Hive', 'app.log'), 'utf8').slice(-3000)); } catch (e) { console.error(String(e), fs.readdirSync(path.join(home, '.config'))); }
  if (app) await app.close().catch(() => { });
  if (dash) dash.kill();
  fs.rmSync(scratch, { recursive: true, force: true });
});
