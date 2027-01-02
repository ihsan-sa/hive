// node test/loginstart.js PATH-TO-APP-EXE : on a throwaway Windows machine only (a CI runner). After a Windows restart the install
// carries on because Windows starts the app at login. A runner can't restart, so this runs the exact command Windows keeps for the
// login, with a kept restart record from before this boot, and waits for the real install to end. Prints `ok login start win32`.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const exe = process.argv[2] && path.resolve(process.argv[2]);
if (process.env.HIVE_APP_REAL !== '1' || process.platform !== 'win32' || !exe) { console.error('usage: HIVE_APP_REAL=1 node test/loginstart.js PATH-TO-APP-EXE (on a throwaway Windows machine)'); process.exit(2); }
const dir = path.join(process.env.APPDATA, 'Hive'), log = path.join(dir, 'app.log'), list = path.join(dir, 'hives.json');
const env = { ...process.env, HIVE_REPORT: '0' }, sleep = ms => new Promise(r => setTimeout(r, ms));
const text = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const until = async (what, f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) { const v = f(); if (v) return v; } throw new Error('no ' + what + ' after ' + ms / 1000 + ' s'); };
const stop = () => spawnSync('taskkill.exe', ['/IM', path.basename(exe), '/F', '/T'], { stdio: 'ignore' });
// Every value under the login key that names this app, as Windows keeps it.
const entry = () => {
  const r = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'], { encoding: 'utf8' });
  const at = String(r.stdout).split(/\r?\n/).map(l => /^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+(.+)$/.exec(l)).filter(m => m && m[2].toLowerCase().includes(path.basename(exe).toLowerCase()));
  return at.length ? at[0][2].trim() : '';
};
(async () => {
  if (entry()) throw new Error('a login entry is there before the app ran');
  spawn(exe, [], { env, detached: true, stdio: 'ignore' }).unref();
  const cmd = await until('login entry', entry, 90000);
  console.log('Windows keeps for the login:', cmd);
  await until('first screen', () => text(log).includes('screen welcome') && text(list), 60000);
  stop(); await sleep(3000);
  const kept = JSON.parse(text(list)), boot = Date.now() - os.uptime() * 1000;
  // What the app keeps when the installer says Restart Windows: asked an hour before this boot, with the check-in box unticked.
  fs.writeFileSync(list, JSON.stringify({ ...kept, restart: { at: boot - 3600000, up: os.uptime() + 86400, n: 0, accept: false, checkin: false } }));
  const from = text(log).length;
  spawn(cmd, { shell: true, cwd: path.join(process.env.SystemRoot, 'System32'), env, detached: true, stdio: 'ignore' }).unref();
  const now = () => text(log).slice(from);
  await until('word that the install carries on', () => now().includes('the install carries on'), 90000);
  console.log(now().split(/\r?\n/).find(l => l.includes('the install carries on')));
  const end = await until('end of the install', () => /installer exit \S+ -> \w+/.exec(now()), 15 * 60000);
  console.log(end[0]);
  if (!end[0].endsWith('done')) throw new Error('the install ended ' + end[0]);
  await until('opened Hive', () => now().includes('opened the Hive'), 4 * 60000);
  if (JSON.parse(text(list)).restart) throw new Error('the restart record is still kept');
  stop();
  console.log('ok login start win32');
  process.exit(0);
})().catch(e => { console.error('FAILED', e); console.error(text(log).split('\n').slice(-40).join('\n')); stop(); process.exit(1); });
