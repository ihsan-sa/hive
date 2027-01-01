// node test/wslold.js PATH-TO-APP-EXE : on a throwaway Windows machine only (a CI runner), with the real wsl.exe. An ordinary
// Ubuntu of the person's own (Ubuntu's published image, their own account with a sudo password, the Windows drives mounted) has an
// old Hive (v0.x) in it (test/oldhive.sh). The packaged app must show the card that moves it; the line is then copied from the card
// and run at a terminal in that system, its questions answered as a person would; and the same open window must then offer the
// new Hive and open it, with the old one's project in it. Prints `ok old hive moved win32`.
// HIVE_NEXT_INSTALL: a copy of install.sh to run in place of the live one, before that one is out.
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
if (process.env.HIVE_APP_REAL !== '1' || process.platform !== 'win32' || !process.argv[2]) { console.error('usage: HIVE_APP_REAL=1 node test/wslold.js PATH-TO-APP-EXE (on a throwaway Windows machine)'); process.exit(2); }
const { _electron } = require('playwright-core'), quit = require('./quit'), bin = process.argv[2], NAME = 'Ubuntu-Old', tmp = os.tmpdir();
const env = { ...process.env, WSL_UTF8: '1' }, sleep = ms => new Promise(r => setTimeout(r, ms)), quiet = s => String(s).replace(/#[A-Za-z0-9_-]{8,}/g, '#KEY');
const need = (ok, what) => { if (!ok) throw new Error(what); };
const wsl = (args, o = {}) => { const r = spawnSync('wsl.exe', args, { env, encoding: 'utf8', timeout: 10 * 60000, maxBuffer: 1 << 26, ...o }); if (r.status !== 0 && !o.any) throw new Error(`wsl ${args.join(' ').slice(0, 200)}: ${r.status} ${quiet(r.stdout)} ${quiet(r.stderr)}`); return r.stdout; };
const sh = (script, user = 'pat', o = {}) => wsl(['-d', NAME, '-u', user, '--cd', '~', '--exec', 'sh', '-s'], { input: script.replace(/\r/g, ''), ...o });
// A person at a terminal: it types yes at each question and their password when sudo asks. A question it doesn't know ends it.
const TYPIST = `
import os, pty, re, select, sys, time
line, out, seen, end = sys.argv[1], b"", 0, time.time() + 40 * 60
pid, fd = pty.fork()
if pid == 0: os.environ.update(TERM="xterm", HIVE_REPORT="0"); os.execvp("bash", ["bash", "-c", line])
while time.time() < end:
    if not select.select([fd], [], [], 5)[0]: continue
    try: d = os.read(fd, 4096)
    except OSError: break
    if not d: break
    out += d; sys.stdout.buffer.write(d); sys.stdout.buffer.flush(); new = out[seen:]
    if re.search(rb"Type yes to [^\\r\\n]*: $", new): seen = len(out); os.write(fd, b"yes\\n")
    elif re.search(rb"password for pat: ?$", new): seen = len(out); os.write(fd, b"garden\\n")
else: os.kill(pid, 9); print("\\nthe line took over 40 minutes")
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
`;
let app, page;
(async () => {
  spawnSync('wsl.exe', ['--install', '--no-distribution'], { env, encoding: 'utf8', timeout: 10 * 60000 });
  const tar = path.join(tmp, 'ubuntu-old.tar.gz'), site = 'https://cloud-images.ubuntu.com/wsl/releases/24.04/current/', file = 'ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz';
  const got = spawnSync('curl.exe', ['-fsSL', '--retry', '3', '-o', tar, site + file], { encoding: 'utf8', timeout: 15 * 60000 }); need(got.status === 0, 'the Ubuntu download: ' + got.stderr);
  const sums = await fetch(site + 'SHA256SUMS').then(r => r.text()), sum = require('crypto').createHash('sha256').update(fs.readFileSync(tar)).digest('hex');
  need(sums.split('\n').some(l => l.startsWith(sum) && l.trim().endsWith(file)), 'the Ubuntu image does not match its sum');
  wsl(['--import', NAME, path.join(tmp, 'ubuntu-old'), tar, '--version', '2']);
  sh("id pat >/dev/null 2>&1 || useradd -m -s /bin/bash -G sudo pat; echo pat:garden | chpasswd; printf '[boot]\\nsystemd=true\\n[user]\\ndefault=pat\\n' > /etc/wsl.conf", 'root');
  wsl(['--terminate', NAME]);
  for (let i = 0; i < 30 && !/running|degraded/.test(wsl(['-d', NAME, '--exec', 'systemctl', 'is-system-running'], { any: 1 })); i++) await sleep(2000);
  sh('mkdir -p ~/letters; echo mine > ~/letters/one.txt; ls -d /mnt/c/Windows; whoami');   // an ordinary one: it sees the Windows drives
  console.log(sh(fs.readFileSync(path.join(__dirname, 'oldhive.sh'), 'utf8')).trim());
  const tree = d => sh(`cd ${d} && find . -type f ! -name v2-import -printf '%p %s %T@\\n' | sort`), before = tree('~/hive');
  app = await _electron.launch({ executablePath: bin, args: [], env: { ...process.env, HIVE_APP_TEST: '1' } });
  for (const end = Date.now() + 60000; !page && Date.now() < end; await sleep(200)) page = app.windows().find(w => w.url().includes('setup.html'));
  await page.locator('#old-wsl').waitFor({ timeout: 3 * 60000 }); fs.mkdirSync('test/shots', { recursive: true });
  await page.screenshot({ path: 'test/shots/real-win32-old-wsl-1.png' });
  console.log('the card: ' + (await page.locator('#found').innerText()).replace(/\s*\n\s*/g, ' / '));
  await page.getByRole('button', { name: 'Copy the line' }).click(); await sleep(1000);
  let line = (await app.evaluate(({ clipboard }) => clipboard.readText())).trim();
  need(/^curl -fsSL https:\/\/hivelab\.ca\/install\.sh \| /.test(line), 'the copied line: ' + line);
  if (process.env.HIVE_NEXT_INSTALL) { sh('cat > ~/letters/next.sh <<\'HIVE_NEXT\'\n' + fs.readFileSync(process.env.HIVE_NEXT_INSTALL, 'utf8') + '\nHIVE_NEXT\n'); line = line.replace(/^.*? \| /, 'cat ~/letters/next.sh | '); }
  console.log('at a terminal in ' + NAME + ': ' + line);
  const t0 = Date.now(), r = spawnSync('wsl.exe', ['-d', NAME, '--cd', '~', '--exec', 'python3', '-', line], { env, input: TYPIST, encoding: 'utf8', timeout: 45 * 60000, maxBuffer: 1 << 26 });
  console.log(quiet(r.stdout + r.stderr).replace(/\r/g, '').trim().split('\n').map(l => '  | ' + l).join('\n'));
  need(r.status === 0, 'the line ended with ' + r.status); console.log(`the line ran ${Math.round((Date.now() - t0) / 1000)} s`);
  // Back to the window, which was open all along.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].emit('focus'));
  await page.locator('#already').waitFor({ timeout: 2 * 60000 }); await page.screenshot({ path: 'test/shots/real-win32-old-wsl-2.png' });
  console.log('the same window: ' + (await page.locator('#found').innerText()).replace(/\s*\n\s*/g, ' / '));
  await page.getByRole('button', { name: 'Open it' }).click();
  let w = null;
  for (const end = Date.now() + 4 * 60000; !w; await sleep(1000)) {
    w = app.windows().find(p => /^http:\/\/(localhost|127\.0\.0\.1):\d+\/(?!login\b)/.test(p.url()));
    if (w && !await w.$('#main').catch(() => null)) w = null;
    need(w || Date.now() < end, 'the Hive did not open: ' + await page.locator('#title').textContent() + '\n' + await page.locator('#log').textContent().catch(() => '')); }
  const st = await w.evaluate(() => fetch('/api/inbox?limit=5&brief=1').then(x => x.status)); need(st === 200, 'the window is not signed in: ' + st);
  await sleep(3000); await w.screenshot({ path: 'test/shots/real-win32-old-wsl-3.png' }).catch(() => { });
  const neu = sh('d=$(getent passwd hive | cut -d: -f6); cd "$d"; cat projects/garden/plan.txt; grep -h beans projects/garden/goals.md; git -c safe.directory="*" -C projects/garden log --format=%s; ls kb/old-hive', 'root');
  console.log('in the new Hive: ' + neu.trim().replace(/\n/g, ' / '));
  need(/rows of beans/.test(neu) && /beans by June/.test(neu) && /the first plan/.test(neu) && /beans\.md/.test(neu), 'the project, its goals, its history or the note is missing');
  need(tree('~/hive') === before, 'the old folder is not as it was'); need(sh('cat ~/letters/one.txt').trim() === 'mine', 'their own file');
  console.log('the old folder is as it was; the old program ' + (sh('[ ! -e ~/.local/bin/hive ] || head -c 200 ~/.local/bin/hive').includes('hive-standalone-build') ? 'is still there' : 'is gone'));
  await quit(app); console.log('ok old hive moved win32');
})().catch(async e => {
  console.error('FAILED', quiet(e.message || e)); process.exitCode = 1;
  try { await page.screenshot({ path: 'test/shots/real-win32-old-wsl-failed.png' }); console.error("the app's log:\n" + quiet(fs.readFileSync(path.join(await app.evaluate(({ app: a }) => a.getPath('userData')), 'app.log'), 'utf8').slice(-3000))); } catch { }
}).finally(() => { spawnSync('wsl.exe', ['--unregister', NAME]); process.exit(); });
