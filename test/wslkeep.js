// HIVE_APP_REAL=1 node test/wslkeep.js : on a throwaway Windows machine, after `test/wslfound.js save` and test/remove.js. Does the
// hidden process the app starts (lib.wslHiveCommand's keep) hold a Linux system up by itself? The installer starts one of its
// own for the app's Hive, so there the app's is never alone. Each way gets a stopped system and 28 s
// (WSL stops an idle one after about 15). `conhost --headless wsl.exe` ended at once here, so it held nothing (run 52534237009). It also
// lists the console windows each way puts on the screen; `cmd start /b` is the other way to start it without one.
const os = require('os'), path = require('path'), { spawn, spawnSync } = require('child_process');
if (process.env.HIVE_APP_REAL !== '1' || process.platform !== 'win32') { console.error('usage: HIVE_APP_REAL=1 node test/wslkeep.js (on a throwaway Windows machine)'); process.exit(2); }
const { consoles, since, control } = require('./consoles');
const lib = require('../lib'), NAME = 'Keep-Test', env = { ...process.env, WSL_UTF8: '1' };
const wsl = (...a) => spawnSync('wsl.exe', a, { env, encoding: 'utf8', timeout: 5 * 60000 });
const up = () => String(wsl('-l', '--running', '-q').stdout).split(/\r?\n/).some(l => l.trim() === NAME);
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const i = wsl('--import', NAME, path.join(os.tmpdir(), 'keep-test'), path.join(os.tmpdir(), 'hive-wslfound.tar'));
  if (i.status !== 0) throw new Error('import: ' + i.stdout + i.stderr);
  const k = lib.wslHiveCommand(process.env, { distro: NAME, user: 'hive' }).keep;
  const ways = {
    'nothing': null,
    'app': () => spawn(k.file, k.args, { cwd: k.cwd, detached: true, windowsHide: true, stdio: 'ignore' }),
    'cmd start /b': () => spawn('cmd.exe', ['/d', '/s', '/c', `"start "" /b "${k.file}" ${k.args.map(a => /[ ;>|&]/.test(a) ? `"${a}"` : a).join(' ')}"`], { cwd: k.cwd, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' }),
  };
  await control();
  for (const [name, start] of Object.entries(ways)) {
    wsl('--terminate', NAME); await wait(1000);
    let ended = '';
    const before = consoles();
    if (start) { const p = start(), t = Date.now(); p.on('exit', c => { ended = ` its process ended ${c} after ${((Date.now() - t) / 1000).toFixed(1)} s;`; }); p.on('error', e => { ended = ' ' + e.message + ';'; }); }
    await wait(1500);
    wsl('-d', NAME, '--exec', 'true');   // the app's own question, which wakes the system and ends
    const seen = [];
    for (const t0 = Date.now(); Date.now() - t0 < 28000; await wait(4000)) seen.push(up() ? 'up' : 'down');
    console.log(`keep [${name}]:${ended} ${seen.join(' ')}; console windows: ${since(before).join(', ') || 'none'}`);
  }
})().catch(e => { console.error('FAILED', e.message || e); process.exitCode = 1; }).finally(() => { wsl('--unregister', NAME); process.exit(); });
