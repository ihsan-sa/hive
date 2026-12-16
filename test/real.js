// node test/real.js PATH-TO-PACKAGED-APP : the real thing, on a throwaway machine only (a CI runner). With no Hive on the
// machine, the packaged app runs the site's real installer, shows its warning, takes the yes, and ends in the Hive's own
// web app in the window. It installs a Hive into this account, so it refuses to run unless HIVE_APP_REAL=1.
const fs = require('fs');
const path = require('path');
const { _electron } = require('playwright-core');
const quit = require('./quit');
const bin = process.argv[2];
if (process.env.HIVE_APP_REAL !== '1' || !bin || !fs.existsSync(bin)) { console.error('usage: HIVE_APP_REAL=1 node test/real.js PATH-TO-APP-EXECUTABLE (on a throwaway machine)'); process.exit(2); }
let logText = '';
// The app's own page (setup.html) is the window's; each Hive shows in a view over it (DESIGN-many-hives.md), so what the
// window shows is its top view's address, and the Hive's page is the Playwright page at that address.
async function ownPage(app) {
  for (const end = Date.now() + 60000; Date.now() < end; await new Promise(r => setTimeout(r, 200))) {
    const p = app.windows().find(w => w.url().includes('setup.html'));
    if (p) return p;
  }
  return app.firstWindow();
}
// Signed from the start, step 2: the installer pinned, as root, the key the app handed it, under the Hive id the app kept.
// The app's side: hives.json's localHive and the fingerprint its log wrote when it made the key. Root's side: pins.json,
// read as root where the Hive runs (this machine, the Windows Linux system "Hive", or the Mac's VM "hive").
async function pinsCheck(dir) {
  const { execFileSync } = require('child_process');
  // Linux: the app installs in this account (--this-account, no root), and root pins nothing for such a Hive (get.sh says its
  // posts can't be proved). The Hive with a user of its own (pkexec) is pinned; e2e's link tests cover the pin itself there.
  if (process.platform === 'linux') { console.log('install pins app key linux: not checked, the app installs in this account, which root never pins'); return; }
  const hive = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'hives.json'), 'utf8')).localHive || ''; } catch { return ''; } })();
  const fp = (/device key made, ([0-9a-f]{20})/.exec(fs.readFileSync(path.join(dir, 'app.log'), 'utf8')) || [])[1] || '';
  const file = '/var/lib/hive-word/hive/pins.json';
  const cmd = process.platform === 'win32' ? ['wsl.exe', ['-d', 'Hive', '-u', 'root', '--', 'cat', file]]
    : process.platform === 'darwin' ? [path.join(require('os').homedir(), '.hive/lima-dist/bin/limactl'), ['shell', '--workdir', '/', 'hive', 'sudo', 'cat', file]]
      : ['sudo', ['cat', file]];
  let pins = null;
  // The Mac's VM lives in the app's own LIMA_HOME (lib.adminCommand); without it limactl looks in ~/.lima and finds no "hive"
  // (Intel runner, run 46567851827).
  const env = { ...process.env, ...(process.platform === 'darwin' ? { LIMA_HOME: path.join(require('os').homedir(), '.hive/lima') } : {}) };
  try { pins = JSON.parse(execFileSync(cmd[0], cmd[1], { encoding: 'utf8', timeout: 60000, env }).replace(/\0/g, '')); } catch (e) { throw new Error(`install pins app key: root's ${file} unreadable: ${e.message}`); }
  const k = pins.keys && pins.keys[fp];
  if (!/^[0-9a-f]{32}$/.test(hive) || pins.hive !== hive) throw new Error(`install pins app key: the app kept Hive id "${hive}", root's pins say "${pins.hive}"`);
  if (!fp || !k || k.revoked || k.device !== 'app' || require('crypto').createHash('sha256').update(Buffer.from(k.key, 'base64url')).digest('hex').slice(0, 20) !== fp)
    throw new Error(`install pins app key: the app's key ${fp || '(none in its log)'} isn't pinned as the app's: ${JSON.stringify(pins.keys)}`);
  console.log(`ok install pins app key ${process.platform}: Hive id ${hive} kept by the app and root alike, the app's key ${fp} pinned by root`);
}
const frontPage = (app, at) => app.windows().find(p => at && p.url().split('#')[0] === at);
(async () => {
  const env = { ...process.env, HIVE_APP_TEST: '1' };
  const app = await _electron.launch({ executablePath: bin, args: process.platform === 'linux' ? ['--no-sandbox'] : [], env });
  const page = await ownPage(app);
  const title = () => page.evaluate(() => document.querySelector('#title')?.textContent || '').catch(() => '');
  const where = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => (w.contentView.children.at(-1)?.webContents ?? w.webContents).getURL().split('#')[0])[0] || '');
  const shot = (n, p = page) => p.screenshot({ path: `test/shots/real-${process.platform}-${n}.png` }).catch(() => { });
  fs.mkdirSync('test/shots', { recursive: true });
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive', null, { timeout: 60000 });
  await page.getByRole('button', { name: 'Install' }).click();
  const end = Date.now() + (+process.env.HIVE_REAL_MINUTES || 70) * 60000; let accepted = false, last = '';
  // if the app goes away mid-install, say how it ended and what the installer had printed up to then
  app.process().on('exit', (code, sig) => console.log(new Date().toISOString(), `the app's process ended: code ${code}, signal ${sig}`));
  for (;;) {
    logText = await page.locator('#log').textContent({ timeout: 3000 }).catch(() => logText);
    const at = await where();
    if (/^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(at)) break;
    const t = await title();
    if (t !== last) { console.log(new Date().toISOString(), t); last = t; }
    if (t === 'Before it installs' && !accepted) { accepted = true; await shot('accept'); await page.getByRole('button', { name: 'Accept and install' }).click(); }
    else if (['The install stopped', "The Hive didn't start", 'Restart Windows'].includes(t) || Date.now() > end) {
      await shot('stopped');
      // the app's own log says how each ask for the Hive ended
      const appLog = await app.evaluate(({ app: a }) => a.getPath('userData')).then(d => fs.readFileSync(path.join(d, 'app.log'), 'utf8')).catch(e => 'no app log: ' + e.message);
      console.log("the app's log:\n" + String(appLog).slice(-4000));
      throw new Error(`ended at "${t}":\n` + await page.locator('#log').textContent().catch(() => ''));
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  const hp = frontPage(app, await where()) || page;
  await hp.waitForLoadState('load').catch(() => { });
  await new Promise(r => setTimeout(r, 5000));
  // the Hive may still be moving between its own pages (a redirect or reload after load), and content() throws while it navigates: ask again for up to 30 s
  let html = '';
  for (let i = 0; ; i++) {
    try { html = await hp.content(); break; }
    catch (e) { if (i >= 14 || !/navigating/.test(e.message)) throw e; await hp.waitForLoadState('load').catch(() => { }); await new Promise(r => setTimeout(r, 2000)); }
  }
  await shot('hive', hp);
  if (html.length < 500) throw new Error('the Hive\'s page is nearly empty: ' + html);
  console.log(`ok real ${process.platform}: the window shows ${await where()} (${await hp.title()})`);
  // The installer's own words, so the run shows which path it took (on Windows: "Getting Ubuntu" means it built its own Linux system).
  console.log('the installer said:\n' + logText.split('\n').map(l => l.trim()).filter(l => l && l.length < 160).slice(-40).join('\n'));
  await pinsCheck(await app.evaluate(({ app: a }) => a.getPath('userData')));
  await quit(app);
  // Second launch: the Hive is installed now, so the app must go straight to it, never showing the install step.
  const app2 = await _electron.launch({ executablePath: bin, args: process.platform === 'linux' ? ['--no-sandbox'] : [], env });
  const page2 = await ownPage(app2);
  const where2 = () => app2.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => (w.contentView.children.at(-1)?.webContents ?? w.webContents).getURL().split('#')[0])[0] || '');
  const end2 = Date.now() + 3 * 60000; let sawSetup = false;
  for (;;) {
    const t2 = await page2.evaluate(() => document.querySelector('#title')?.textContent || '').catch(() => '');
    if (t2 === 'Set up the Hive' || t2 === 'Before it installs') sawSetup = true;
    const at2 = await where2();
    if (/^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(at2)) { console.log(`ok second launch ${process.platform}: straight to ${at2}${sawSetup ? ' (but the install step showed first)' : ''}`); if (sawSetup) throw new Error('second launch showed the install step'); break; }
    if (Date.now() > end2) throw new Error(`second launch ended at "${t2}" (${at2})`);
    await new Promise(r => setTimeout(r, 1000));
  }
  await quit(app2);
  process.exit(0);
})().catch(e => { console.error('FAILED', e.message || e); console.error('the installer\'s output up to then:\n' + logText.slice(-6000)); process.exit(1); });
