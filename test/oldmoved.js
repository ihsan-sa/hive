// node test/oldmoved.js PATH-TO-APP OUT-DIR : on a throwaway Linux machine where test/oldhive.sh made an old Hive (v0.x) in this
// account: Install in the packaged app must stop at the accept screen naming the old Hive and changing nothing, and after Accept
// the new Hive opens with the old one's project in it, and the old folder is still there. Prints `ok old hive moved linux`.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
if (process.env.HIVE_APP_REAL !== '1' || process.platform !== 'linux' || !process.argv[3]) { console.error('usage: HIVE_APP_REAL=1 node test/oldmoved.js PATH-TO-APP OUT-DIR (on a throwaway machine)'); process.exit(2); }
const { _electron } = require('playwright-core'), quit = require('./quit');
const [bin, out] = process.argv.slice(2), home = os.homedir(), sleep = ms => new Promise(r => setTimeout(r, ms));
const quiet = s => String(s).replace(/#[A-Za-z0-9_-]{8,}/g, '#KEY'), need = (ok, what) => { if (!ok) throw new Error(what); };
const olds = () => fs.readdirSync(home).filter(n => /^hive-old-/.test(n)), list = d => { try { return fs.readdirSync(d).join(' '); } catch { return 'nothing'; } };
// Every file of the old folder with its size and time, so "nothing changed" and "still there" are read off the disk.
const tree = d => execFileSync('sh', ['-c', 'cd "$1" && find . -type f ! -name v2-import -printf "%p %s %T@\\n" | sort', '-', d], { encoding: 'utf8' });
let app, page;
(async () => {
  const before = tree(path.join(home, 'hive'));
  app = await _electron.launch({ executablePath: bin, args: ['--no-sandbox'], env: { ...process.env, HIVE_APP_TEST: '1' } });
  for (const end = Date.now() + 60000; !page && Date.now() < end; await sleep(200)) page = app.windows().find(w => w.url().includes('setup.html'));
  const title = () => page.locator('#title').textContent().catch(() => ''), log = () => page.locator('#log').textContent().catch(() => '');
  await page.waitForFunction(() => document.getElementById('title').textContent === 'Set up the Hive', null, { timeout: 60000 });
  console.log('the first screen: ' + (await page.evaluate(() => document.querySelector('main').innerText)).replace(/\s*\n\s*/g, ' / '));
  await page.screenshot({ path: path.join(out, 'oldmoved-1-first.png') });
  await page.getByRole('button', { name: 'Install' }).click();
  for (const end = Date.now() + 15 * 60000; await title() !== 'Before it installs'; await sleep(1000)) {
    if (['The install stopped', "The Hive didn't start"].includes(await title()) || Date.now() > end) throw new Error('before the accept screen: ' + await title() + '\n' + await log()); }
  const said = await log(); await page.screenshot({ path: path.join(out, 'oldmoved-2-accept.png') });
  console.log('the accept screen says:\n' + quiet(said).trim().split('\n').map(l => '  | ' + l).join('\n'));
  need(/Found an old Hive \(v0\.x\)/.test(said) && said.includes(path.join(home, 'hive')), 'the accept screen does not name the old Hive');
  need(await page.evaluate(() => document.querySelector('#log').scrollTop) === 0 && !/HIVE_ACCEPT/.test(said), 'the accept screen opens past its first line, or tells of a terminal setting');
  need(tree(path.join(home, 'hive')) === before && !olds().length && !fs.existsSync(path.join(home, 'old-hive-called')), 'something changed before Accept');
  console.log('nothing changed up to here');
  await page.getByRole('button', { name: 'Accept and install' }).click();
  let text = '', w = null;
  for (const end = Date.now() + 40 * 60000; !w; await sleep(1000)) {
    text = await log() || text; w = app.windows().find(p => /^http:\/\/(localhost|127\.0\.0\.1):\d+\/(?!login\b)/.test(p.url()));
    if (!w && (['The install stopped', "The Hive didn't start"].includes(await title()) || Date.now() > end)) throw new Error('after Accept: ' + await title() + '\n' + text); }
  await sleep(5000); await w.screenshot({ path: path.join(out, 'oldmoved-3-hive.png') }).catch(() => { });
  console.log('the installer said of the old Hive:\n' + quiet(text).split('\n').filter(l => /old/i.test(l)).map(l => '  | ' + l.trim()).join('\n'));
  const neu = path.join(home, 'hive'), old = olds().map(n => path.join(home, n))[0];
  console.log('the new Hive at ' + neu + ', its projects: ' + list(path.join(neu, 'projects')) + '; the old folder: ' + old + ', its projects: ' + list(path.join(old || '', 'projects')));
  need(fs.readFileSync(path.join(neu, 'projects/garden/plan.txt'), 'utf8') === 'rows of beans\n', 'the project is not in the new Hive');
  need(/beans by June/.test(fs.readFileSync(path.join(neu, 'projects/garden/goals.md'), 'utf8')), 'its goals did not come');
  need(fs.existsSync(path.join(neu, 'kb/old-hive/beans.md')), 'the note did not come');
  need(old && tree(old) === before, 'the old folder is not as it was');
  const st = await w.evaluate(() => fetch('/api/inbox?limit=5&brief=1').then(r => r.status)); need(st === 200, 'the window is not signed in: ' + st);
  let has = false; for (let i = 0; i < 20 && !has; i++, await sleep(1000)) has = (await w.evaluate(() => document.body.innerText)).includes('garden');
  console.log('the Hive in the window ' + (has ? 'shows' : 'does not show') + ' the project garden on its first page');
  await quit(app); console.log('ok old hive moved linux'); process.exit(0);
})().catch(async e => { console.error('FAILED', quiet(e.message)); try { await page.screenshot({ path: path.join(out, 'oldmoved-failed.png') }); } catch { } process.exit(1); });
