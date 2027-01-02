// node test/logic.test.js : the per-system choices, with no Electron.
const assert = require('assert');
const lib = require('../lib');
const has = (...paths) => p => paths.includes(p);
let n = 0; const t = (name, fn) => { fn(); n++; };

t('windows: no Hive', () => assert.strictEqual(lib.openCommand('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, has()), null));
t('windows: Hive', () => {
  const c = lib.openCommand('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, has('C:\\Users\\a\\AppData\\Local\\Hive\\bin\\hive.cmd'));
  assert.strictEqual(c.file, 'wsl.exe'); assert.deepStrictEqual(c.args.slice(0, 4), ['-d', 'Hive', '-u', 'hive']); assert.strictEqual(c.args.at(-1), 'hive open --print');
});
t('new window: down and right of the front one, inside the screen', () => {
  const wa = { x: 0, y: 25, width: 1024, height: 684 };
  assert.deepStrictEqual(lib.nextWindow({ x: 100, y: 100, width: 600, height: 500 }, wa), { x: 128, y: 128, width: 600, height: 500 });
  assert.deepStrictEqual(lib.nextWindow({ x: 0, y: 25, width: 1024, height: 684 }, wa), { x: 28, y: 53, width: 996, height: 656 });
  assert.deepStrictEqual(lib.nextWindow({ x: 600, y: 200, width: 424, height: 509 }, wa), { x: 0, y: 25, width: 424, height: 509 });
  assert.deepStrictEqual(lib.nextWindow({ x: 10, y: 10, width: 800, height: 600 }), { x: 38, y: 38, width: 800, height: 600 });
});
t('bar agent: HiveBar/1 added once', () => {
  assert.strictEqual(lib.barAgent('Mozilla/5.0 Chrome/1'), 'Mozilla/5.0 Chrome/1 HiveBar/1');
  assert.strictEqual(lib.barAgent('Mozilla/5.0 HiveBar/1'), 'Mozilla/5.0 HiveBar/1');
  assert.strictEqual(lib.barAgent(''), 'HiveBar/1');
});
t('app agent: HiveApp/1 added once, beside HiveBar/1', () => {
  assert.strictEqual(lib.appAgent('Mozilla/5.0 Chrome/1'), 'Mozilla/5.0 Chrome/1 HiveApp/1');
  assert.strictEqual(lib.appAgent('Mozilla/5.0 HiveApp/1'), 'Mozilla/5.0 HiveApp/1');
  assert.strictEqual(lib.appAgent(''), 'HiveApp/1');
  assert.strictEqual(lib.barAgent(lib.appAgent('M/5')), 'M/5 HiveApp/1 HiveBar/1');
});
t('inbox: only a well-formed answer, its words flattened and cut', () => {
  for (const bad of [null, 'x', [], {}, { unread: -1, items: [] }, { unread: 1.5, items: [] }, { unread: 1, items: {} }, { unread: '2', items: [] }]) assert.strictEqual(lib.inboxRead(bad), null, JSON.stringify(bad));
  const got = lib.inboxRead({ unread: 2, items: [
    { id: 'a1', thread: 't1', name: 'Build‮', at: 'x', read: false, text: 'line\none ' + 'x'.repeat(300) },
    { id: 'bad id', thread: 't', text: '' }, { id: 'b2', thread: '../x', read: 1, text: 7 }, 'junk'] });
  assert.strictEqual(got.unread, 2);
  assert.deepStrictEqual(got.items.map(p => p.id), ['a1', 'b2']);
  assert.strictEqual(got.items[0].name, 'Build'); assert.ok(!/\n/.test(got.items[0].text)); assert.strictEqual(got.items[0].text.length, 120);
  assert.strictEqual(got.items[1].thread, ''); assert.strictEqual(got.items[1].read, false); assert.strictEqual(got.items[1].text, '7');
});
t('inbox: the first answer is the baseline, then one notice per new unread post', () => {
  const a = { unread: 1, items: [{ id: 'p1', read: false }] };
  let r = lib.inboxNews(null, a);
  assert.deepStrictEqual(r.fresh, []); assert.ok(r.seen.has('p1'));
  r = lib.inboxNews(r.seen, { unread: 3, items: [{ id: 'p3', read: false }, { id: 'p2', read: true }, { id: 'p1', read: false }] });
  assert.deepStrictEqual(r.fresh.map(p => p.id), ['p3']);
  assert.deepStrictEqual(lib.inboxNews(r.seen, { unread: 2, items: [{ id: 'p3', read: false }] }).fresh, [], 'a post is said once');
  let seen = new Set(); for (let i = 0; i < 600; i++) seen = lib.inboxNews(seen, { unread: 0, items: [{ id: 'q' + i, read: true }] }).seen;
  assert.ok(seen.size <= 500 && seen.has('q599'), 'seen stays small and keeps the newest');
});
t('inbox: the starter\'s daily "Still signed out" post to the person is one notice, its text intact', () => {
  // A Windows Hive can't reach the screen from WSL, so this app is its only notice (core starter.py auth_watch retell, 2026-12-10).
  const txt = 'Still signed out of Claude: account work has been rejected for 3 days and 1 agent is waiting. Settings > Accounts. To see this on your screen, not only here: the Hive desktop app, hivelab.ca/download/';
  let r = lib.inboxNews(null, lib.inboxRead({ unread: 0, items: [] }));
  const got = lib.inboxRead({ unread: 1, items: [{ id: '12101000aaaa', thread: '1210100abc', name: 'starter', text: txt, read: false }] });
  r = lib.inboxNews(r.seen, got);
  assert.strictEqual(r.fresh.length, 1); assert.ok(r.fresh[0].text.startsWith('Still signed out of Claude'));
  assert.deepStrictEqual(lib.inboxNews(r.seen, got).fresh, [], 'the next poll: no second notice');
  const next = lib.inboxRead({ unread: 2, items: [{ id: '12111000bbbb', thread: '1211100abc', name: 'starter', text: txt.replace('3 days', '4 days'), read: false }, got.items[0]] });
  assert.deepStrictEqual(lib.inboxNews(r.seen, next).fresh.map(p => p.id), ['12111000bbbb'], 'the next day\'s post: one more');
});
t('inbox: a sign-in post\'s notice opens Accounts with the sign-in started, any other post its thread', () => {
  const at = 'http://127.0.0.1:5000/login#KEY', acc = 'http://127.0.0.1:5000/#settings/accounts/signin';
  assert.strictEqual(lib.noticeUrl(at, { thread: 't1', text: 'Sign in again to Claude: 3 agents are waiting. Settings > Accounts.' }), acc);
  assert.strictEqual(lib.noticeUrl(at, { thread: 't1', text: 'Still signed out of Claude: account main has been rejected for 3 days. Settings > Accounts.' }), acc);
  assert.strictEqual(lib.noticeUrl(at, { thread: 't1', text: 'Signed in again. 2 agents carry on.' }), 'http://127.0.0.1:5000/#comms/t1', 'signed back in: the thread');
  assert.strictEqual(lib.noticeUrl(at, { thread: 't1', text: 'Why does it say Sign in again to Claude?' }), 'http://127.0.0.1:5000/#comms/t1', 'only a post that opens with it');
  assert.strictEqual(lib.noticeUrl('nope', { thread: 't1', text: 'Sign in again to Claude' }), null);
});
t('inbox: a thread address on the Hive itself; the count text', () => {
  assert.strictEqual(lib.threadUrl('http://127.0.0.1:5000/login#KEY', 'ab_1'), 'http://127.0.0.1:5000/#comms/ab_1');
  assert.strictEqual(lib.threadUrl('https://h.example/x', ''), 'https://h.example/');
  assert.strictEqual(lib.threadUrl('nope', 't'), null);
  assert.deepStrictEqual([0, 1, 99, 100].map(lib.countText), ['', '1', '99', '99+']);
});
t('tray: a Hive line with its count; start at login on Linux', () => {
  assert.strictEqual(lib.trayLabel('Work & co', 0), 'Work && co');
  assert.strictEqual(lib.trayLabel('Work', 120), 'Work (99+ unread)');
  const e = lib.autostartEntry('/home/a b/Hive $x 50%.AppImage');
  assert.ok(e.startsWith('[Desktop Entry]\nType=Application\n'));
  assert.ok(e.includes('\nTryExec=/home/a b/Hive $x 50%.AppImage\n'), e);
  assert.ok(e.includes('\nExec="/home/a b/Hive \\\\$x 50%%.AppImage"\n'), e);
  assert.ok(!lib.autostartEntry('/x\nExec=evil').includes('\nExec=evil'), 'a path cannot add a line');
  assert.ok(!lib.autostartOff(e) && lib.autostartOff(e + 'Hidden=true\n') && lib.autostartOff('X-GNOME-Autostart-enabled=false\n'));
});
t('update notice: only a newer x.y.z from the version file', () => {
  assert.strictEqual(lib.newerApp('0.1.0', '{"version":"0.2.0"}'), '0.2.0');
  assert.strictEqual(lib.newerApp('0.1.0', '{"version":"0.1.10"}'), '0.1.10');
  assert.strictEqual(lib.newerApp('0.10.0', '{"version":"0.9.9"}'), null);
  assert.strictEqual(lib.newerApp('0.1.0', '{"version":"0.1.0"}'), null);
  assert.strictEqual(lib.newerApp('0.2.0-beta.1', '{"version":"0.2.1"}'), '0.2.1');
  assert.strictEqual(lib.newerApp('0.2.0-beta.1', '{"version":"0.2.0"}'), null);
  assert.strictEqual(lib.newerApp('0.1.0', '{"version":"999999.999999.999999"}'), '999999.999999.999999');
  assert.strictEqual(lib.newerApp('0.1.0', '{"version":"1000000.0.0"}'), null);
  for (const mine of ['', 'x', '1.0']) assert.strictEqual(lib.newerApp(mine, '{"version":"9.9.9"}'), null, mine);
  for (const bad of ['', 'nope', '{}', '{"version":"1.0"}', '{"version":"1.0.0-beta"}', '{"version":"<b>9.9.9</b>"}', '{"version":9}']) assert.strictEqual(lib.newerApp('0.1.0', bad), null, bad);
  assert.ok(lib.downloadPage().startsWith(lib.SITE + '/'));
  assert.strictEqual(lib.downloadPage('update'), lib.SITE + '/download#update');
  console.log('ok update notice logic');
});
t('mac', () => {
  assert.strictEqual(lib.openCommand('darwin', { HOME: '/Users/a' }, has()), null);
  assert.deepStrictEqual(lib.openCommand('darwin', { HOME: '/Users/a' }, has('/Users/a/.hive/bin/hive')), { file: '/Users/a/.hive/bin/hive', args: ['web'] });
});
t('linux: this account', () => {
  const c = lib.openCommand('linux', { HOME: '/home/a' }, has('/home/a/hive/.hive-installed', '/home/a/hive/.local/bin/hive'));
  assert.strictEqual(c.file, '/home/a/hive/.local/bin/hive'); assert.strictEqual(c.env.HOME, '/home/a/hive');
});
t('linux: the Hive gets its own surroundings, as the installer gives it', () => {
  const c = lib.openCommand('linux', { HOME: '/home/a', PATH: '/usr/bin', XDG_CONFIG_HOME: '/home/a/.config' }, has('/home/a/hive/.hive-installed', '/home/a/hive/.local/bin/hive'));
  assert.strictEqual(c.env.PATH, '/home/a/hive/.local/bin:/usr/bin');
  assert.ok(c.unset.includes('XDG_CONFIG_HOME') && c.unset.includes('CLAUDE_CONFIG_DIR'));
  assert.match(c.env.XDG_RUNTIME_DIR, /^\/run\/user\/-?\d+$/);
});
t('step 8.2: another Hive\'s install passes only its user, and Linux runs it as root through pkexec', () => {
  const w = lib.installCommand('win32', {}, false, null, 'hive-new'); assert.strictEqual(w.env.HIVE_USER, 'hive-new');
  const m = lib.installCommand('darwin', {}, false, null, 'hive-new'); assert.strictEqual(m.env.HIVE_USER, 'hive-new'); assert.ok(!/HIVE_MIN_FREE_GB/.test(m.args[1]), 'no disk check: the VM is there');
  const l = lib.installCommand('linux', { HIVE_REPORT: '1' }, true, null, 'hive-work');
  assert.strictEqual(l.file, 'pkexec'); assert.strictEqual(l.args[0], '/usr/bin/env');
  for (const v of ['HIVE_USER=hive-work', 'HIVE_ACCEPT=1', 'HIVE_REPORT=1', 'HIVE_FROM_APP=1', 'HIVE_NO_LAUNCHER=1']) assert.ok(l.args.includes(v), v);
  assert.ok(!l.args.at(-1).includes('--this-account') && l.args.at(-1).includes('/install.sh'), 'the root install');
  assert.strictEqual(lib.installCommand('linux', {}, false).env.HIVE_USER, undefined, 'the own Hive passes none');
  for (const bad of ['Root', 'a b', 'x;rm', '-x', '']) assert.throws(() => lib.installCommand('linux', {}, false, null, bad), bad);
});
t('windows: the installer runs without another PowerShell\'s module folders', () => assert.deepStrictEqual(lib.installCommand('win32', { windir: 'C:\\Windows' }, false).unset, ['PSModulePath', 'HIVE_SETUP_CHECKIN']));
t('windows: the installer is told the machine\'s own chip, not the one a translated app sees', () => {
  const c = lib.installCommand('win32', { windir: 'C:\\Windows' }, false).args.at(-1);
  assert.match(c, /^\$a = \(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'[^;]*\)\.PROCESSOR_ARCHITECTURE; if \(\$a\) \{ \$env:PROCESSOR_ARCHITECTURE = \$a \}; try \{ \$s = irm \S+\/install\.ps1 \} catch \{[^}]*Couldn.t reach[^}]*\}; iex \$s$/);
});
t('proof: the mark only the key can make, for this port and this question', () => {
  const mark = (key, port, n) => require('crypto').createHmac('sha256', key).update(`proof:${port}:${n}`).digest('hex');
  const p = lib.proofAsk('http://localhost:8077/login#KEY', 'nonce-nonce-nonce');
  assert.strictEqual(p.ask, 'http://localhost:8077/api/proof?n=nonce-nonce-nonce');
  assert.ok(!p.ask.includes('KEY'), 'the question never carries the key');
  assert.ok(lib.proofOk(p.want, mark('KEY', 8077, 'nonce-nonce-nonce') + '\n'));
  assert.ok(!lib.proofOk(p.want, mark('KEY', 8078, 'nonce-nonce-nonce')), 'a Hive on another port');
  assert.ok(!lib.proofOk(p.want, mark('KEY', 8077, 'another-question')), 'an old answer');
  assert.ok(!lib.proofOk(p.want, mark('OTHER', 8077, 'nonce-nonce-nonce')), 'another key');
  assert.ok(!lib.proofOk(p.want, '') && !lib.proofOk(p.want, 'no'));
  assert.strictEqual(lib.proofAsk('http://localhost:8077/', 'n'), null);
});
t('the app uses only the address the Hive listens on, never the other "localhost"', () => {
  assert.strictEqual(lib.pin('http://localhost:8077/login#KEY'), 'http://127.0.0.1:8077/login#KEY');
  assert.strictEqual(lib.pin('http://[::1]:8077/'), 'http://127.0.0.1:8077/');
  assert.strictEqual(lib.pin('http://127.0.0.1:8077/login#KEY'), 'http://127.0.0.1:8077/login#KEY');
  assert.ok(lib.sameApp('http://127.0.0.1:8077/thread', lib.pin('http://localhost:8077/login#KEY')));
});
t('windows: the Hive system is kept awake', () => {
  const c = lib.openCommand('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', windir: 'C:\\Windows' }, () => true);
  assert.strictEqual(c.keep.file, 'C:\\Windows\\System32\\cmd.exe'); assert.strictEqual(c.keep.cwd, 'C:\\Windows\\System32');
  assert.deepStrictEqual(c.keep.args.slice(0, 7), ['-d', 'Hive', '-u', 'hive', '--exec', 'sh', '-c']);
  assert.deepStrictEqual(c.keep.line, ['/d', '/s', '/c', `"start "" /b "C:\\Windows\\System32\\wsl.exe" -d Hive -u hive --exec sh -c "${c.keep.args[7]}""`]);
});
t('linux: a missing curl or git is named, not called a bad connection', () => {
  if (process.platform === 'win32') return;   // runs the Linux line itself, which needs sh
  const c = lib.installCommand('linux', { HOME: '/home/a' }, false);
  const r = require('child_process').spawnSync('/bin/sh', ['-c', c.args[1]], { env: { PATH: '/nonexistent' }, encoding: 'utf8' });
  assert.strictEqual(r.status, 1); assert.match(r.stdout, /needs these first: curl git python3/); assert.match(r.stdout, /sudo apt install curl git python3/);
});
t('linux: half an install is no install', () => assert.strictEqual(lib.openCommand('linux', { HOME: '/home/a' }, has('/home/a/hive/.local/bin/hive')), null));
t('linux: own user, by its launcher', () => {
  const d = '/home/a/.local/share/applications/hive.desktop';
  assert.deepStrictEqual(lib.openCommand('linux', { HOME: '/home/a' }, has(d), () => '[Desktop Entry]\nExec=xdg-open http://localhost:8077/\nIcon=hive\n'), { url: 'http://localhost:8077/' });
  assert.strictEqual(lib.openCommand('linux', { HOME: '/home/a' }, has(d), () => 'Exec=xdg-open http://evil.example/\n'), null);
  assert.strictEqual(lib.openCommand('linux', { HOME: '/home/a' }, has(d), () => 'Exec=/home/a/.local/bin/hive open\n'), null);
  // Since core d19fc16f the entry starts a script beside it, which opens this app when it is installed: the address is in the script.
  const l = '/home/a/.local/share/hive-launch.sh', sh = x => `#!/bin/sh\n# made by the Hive install\nfor a in /opt/Hive/hive-app /usr/bin/hive-app; do [ -x "$a" ] && exec "$a"; done\nexec ${x}\n`;
  const ask = (entry, script) => lib.openCommand('linux', { HOME: '/home/a' }, has(d), f => f === d ? `[Desktop Entry]\nExec=${entry}\nIcon=hive\n` : f === l ? script : assert.fail('read ' + f));
  assert.deepStrictEqual(ask(l, sh('xdg-open http://localhost:8078/')), { url: 'http://localhost:8078/' });
  assert.strictEqual(ask(l, sh('xdg-open http://evil.example/')), null);
  assert.strictEqual(ask(l, sh('/home/a/.local/bin/hive open')), null);
  assert.strictEqual(ask('/tmp/hive-launch.sh', sh('xdg-open http://localhost:8078/')), null, 'only the script the installer wrote');
});
t('install commands', () => {
  const w = lib.installCommand('win32', { windir: 'C:\\Windows' }, false);
  assert.ok(w.file.endsWith('powershell.exe')); assert.ok(w.args.at(-1).includes('/install.ps1 }')); assert.strictEqual(w.env.HIVE_ACCEPT, undefined);
  assert.strictEqual(lib.installCommand('win32', {}, true).env.HIVE_ACCEPT, '1');
  const m = lib.installCommand('darwin', {}, false); assert.ok(m.args[1].includes('/install-mac.sh')); assert.strictEqual(m.env.HIVE_MAC_TEST, '1');
  const l = lib.installCommand('linux', {}, true); assert.ok(l.args[1].includes('--this-account')); assert.strictEqual(l.env.HIVE_NO_LAUNCHER, '1'); assert.strictEqual(l.env.HIVE_REPORT, '0');
});
t('install results', () => {
  // The step an install is on: named as it starts, on a line not ended yet.
  const at = t => { const s = lib.installStep(t); return s && `${s.n}/${s.of} ${s.name}`; };
  assert.strictEqual(at('[1/6] Getting Ubuntu (about 350 MB) ....\r\n[2/6] Preparing the Hive system '), '2/6 Preparing the Hive system');
  assert.strictEqual(at('[2/6] Preparing the Hive system .....'), '2/6 Preparing the Hive system');
  assert.strictEqual(at('[1/3] Getting the Hive  Trying again in 10 s. '), '1/3 Getting the Hive');
  assert.strictEqual(at('[2/3] Installing Claude Code in /home/a.b/hive ..'), '2/3 Installing Claude Code in /home/a.b/hive');
  assert.strictEqual(at('Making the Linux VM: 4 CPUs, up to 8 GB of memory. The first time downloads about 600 MB...\ntime="x"'), '0/0 Making the Linux VM');
  for (const t of ['', 'Setting up the Hive\n', '[7/6] Past the end ', 'see [1/2] in the log', '[1/2'] ) assert.strictEqual(at(t), null, t);
  assert.strictEqual(lib.installResult(1, "there's no terminal to ask you on, and nothing changed. If you accept the above, set HIVE_ACCEPT=1"), 'accept');
  assert.strictEqual(lib.installResult(0, 'Nothing changed. To accept with no question, set HIVE_ACCEPT=1'), 'accept');
  assert.strictEqual(lib.installResult(0, 'WSL is installed. Restart Windows, then run the same line again.'), 'restart');
  const off = 'Virtualization is turned off on this PC, and the Hive needs it. Nothing was downloaded or changed.', cant = "Windows can't start the Hive's system, because virtualization is off or a Windows feature it needs is.";
  assert.deepStrictEqual([off, cant].map(s => [lib.installResult(0, s, 'win32'), lib.virtNote(s)]), [['virt', 'off'], ['virt', 'start']]);
  assert.strictEqual(lib.virtNote('curl: (6)'), '');
  assert.strictEqual(lib.installEndUrl('virt'), null, 'sent as failed (main.js installRun)');
  assert.strictEqual(lib.installResult(0, 'The Hive is installed.'), 'done');
  assert.strictEqual(lib.installResult(1, 'curl: (6)'), 'failed');
  // Windows' installer ends 0 whatever happened: only its last line means done (a repair that stopped has hive.cmd already).
  assert.strictEqual(lib.installResult(0, 'Step 3\nCould not download the system.', 'win32'), 'failed');
  assert.strictEqual(lib.installResult(0, 'The Hive is installed. This address is the key', 'win32'), 'done');
});
t('an install carries on after a Windows restart', () => {
  const day = 86400000, at = 100 * day, kept = { at, up: 5000, n: 0 }, f = lib.afterRestart;
  assert.strictEqual(f(kept, at + 60000, 5060), 'wait', 'reopened with no restart');
  assert.strictEqual(f(kept, at + 3600000, 8600), 'wait', 'shut down and on again with the uptime running on');
  assert.strictEqual(f(kept, at + 120000, 30), 'go', 'restarted');
  assert.strictEqual(f(kept, at + 2 * day, 9000), 'go', 'restarted two days ago, up longer than before');
  assert.strictEqual(f(kept, at - 3600000, 30), 'go', 'restarted, and the clock set back');
  assert.strictEqual(f({ ...kept, n: 1 }, at + 120000, 30), 'go');
  assert.strictEqual(f({ ...kept, n: 2 }, at + 120000, 30), '', 'not round for ever');
  assert.strictEqual(f(kept, at + 15 * day, 30), '', 'too old');
  for (const bad of [undefined, null, {}, 'x', { at: 'x', up: 1 }, { at }]) assert.strictEqual(f(bad, at, 30), '');
});
console.log('ok an install carries on after a Windows restart');
t('remove one Hive (step 8.4)', () => {
  const l = lib.removeCommand('linux', {}, 'hive-work');
  assert.strictEqual(l.file, 'pkexec'); assert.strictEqual(l.args[0], '/usr/bin/env');
  for (const v of ['HIVE_USER=hive-work', 'HIVE_CONFIRM=hive-work', 'HIVE_KEEP=projects,notes,board', 'HIVE_FROM_APP=1']) assert.ok(l.args.includes(v), v);
  assert.ok(l.args.at(-1).includes('/uninstall.sh'));
  const m = lib.removeCommand('darwin', {}, 'hive-work'); assert.ok(m.args[1].includes('/uninstall-mac.sh')); assert.strictEqual(m.env.HIVE_CONFIRM, 'hive-work');
  const w = lib.removeCommand('win32', { windir: 'C:\\Windows' }, 'hive-work'); assert.ok(w.file.endsWith('powershell.exe')); assert.ok(w.args.at(-1).includes('/uninstall.ps1 }')); assert.strictEqual(w.env.HIVE_KEEP, lib.KEEP_ALL);
  for (const bad of ['', 'Hive', 'a b', '-x', 'a;rm']) assert.throws(() => lib.removeCommand('linux', {}, bad), /bad Hive user/);
  assert.deepStrictEqual(lib.removeResult(0, 'Keeping\nRemoved hive-work.\nKept in /home/me/hive-kept-2026-11-30: projects, notes and board.\n'), { ok: true, kept: '/home/me/hive-kept-2026-11-30' });
  assert.deepStrictEqual(lib.removeResult(0, 'Removed hive-work.\r\nKept in C:\\Users\\me\\hive-kept: projects.\r\n'), { ok: true, kept: 'C:\\Users\\me\\hive-kept' });
  assert.strictEqual(lib.removeResult(0, 'HIVE_CONFIRM names x, not hive-work. Nothing changed.').ok, false, "Windows ends 0: no Removed line, not removed");
  assert.deepStrictEqual(lib.removeResult(126, ''), { ok: false, why: 'Nothing changed: the admin prompt was closed.' });
  assert.deepStrictEqual(lib.removeResult(1, 'Keeping\nhive: could not copy, so nothing was removed\n'), { ok: false, why: 'could not copy, so nothing was removed' });
  // Review rows 49 and 51: the uninstaller's own Kept line is the last; the Mac's last Hive ends "gone from this Mac".
  assert.deepStrictEqual(lib.removeResult(0, 'Kept in /etc: projects.\nRemoved hive-work.\nKept in /home/me/hive-kept-20261130: projects.\n'), { ok: true, kept: '/home/me/hive-kept-20261130' });
  assert.deepStrictEqual(lib.removeResult(0, 'Kept in /Users/me/hive-kept-20261130: projects.\nThe Hive is gone from this Mac.\n'), { ok: true, kept: '/Users/me/hive-kept-20261130' });
  // Only hive-kept-DATE right in the home opens.
  assert.strictEqual(lib.keptPath('/home/me/hive-kept-20261130', '/home/me', 'linux'), '/home/me/hive-kept-20261130');
  assert.strictEqual(lib.keptPath('/home/me/hive-kept-20261130-2', '/home/me/', 'linux'), '/home/me/hive-kept-20261130-2');
  for (const bad of ['/etc', '/home/me', '/home/me/x/hive-kept-20261130', '/home/me/hive-kept-20261130/../../etc', '/home/other/hive-kept-20261130', 'hive-kept-20261130', '/home/me/hive-kept-x', '/home/me/hive-kept-20261130\n', null, ''])
    assert.strictEqual(lib.keptPath(bad, '/home/me', 'linux'), null, String(bad));
  assert.strictEqual(lib.keptPath('C:\\Users\\Me\\Hive-kept-20261130', 'c:\\users\\me', 'win32'), 'C:\\Users\\Me\\Hive-kept-20261130');
  assert.strictEqual(lib.keptPath('C:\\Windows\\Hive-kept-20261130', 'C:\\Users\\me', 'win32'), null);
  // Row 52: the names the app's install and remove take.
  for (const u of ['hive', 'hive-work', 'a1']) assert.ok(lib.manageable(u), u);
  for (const u of ['', 'Hive', 'hive_x', 'j.smith', '-x', 'a'.repeat(22), 'a;rm', null]) assert.ok(!lib.manageable(u), String(u));
});
t('addresses', () => {
  assert.strictEqual(lib.localUrl('warning\r\nhttp://localhost:8077/login#abc\r\n'), 'http://localhost:8077/login#abc');
  assert.strictEqual(lib.localUrl('https://evil.example/\n'), null);
  assert.strictEqual(lib.localUrl('http://localhost.evil.example:8077/\n'), null);
  assert.strictEqual(lib.localUrl("The web app isn't set up"), null);
  // The Intel runner's `hive web` when the VM's ssh was down (run 46253581330): only a Mac restarts its VM for it.
  const refused = 'time="2026-11-29T11:08:13Z" level=warning msg="provisioning scripts should not reference the LIMA_CIDATA variables"\nssh: connect to host 127.0.0.1 port 49753: Connection refused\n';
  assert.ok(lib.vmSshDown('darwin', refused));
  assert.ok(!lib.vmSshDown('linux', refused));
  assert.ok(!lib.vmSshDown('darwin', 'curl: (7) Failed to connect to 127.0.0.1 port 8077: Connection refused'));
  assert.ok(lib.sameApp('http://localhost:8077/t/1', 'http://localhost:8077/login#x'));
  assert.ok(!lib.sameApp('http://localhost:9000/', 'http://localhost:8077/login#x'));
  assert.ok(!lib.sameApp('https://example.com/', 'http://localhost:8077/'));
  assert.strictEqual(lib.redact('open http://localhost:8077/login#SECRETKEY now'), 'open http://localhost:8077/login#… now');
  assert.strictEqual(lib.plain('\x1b[32mok\x1b[0m\rnext'), 'next');
  assert.strictEqual(lib.plain('a\r\nb\n 10%\r 50%\r100%\nc'), 'a\r\nb\n100%\nc');
});
t('pin link: the one-time link root prints, and nothing like it', () => {
  const S = 'S'.repeat(43), P = 'p'.repeat(43), H = 'a'.repeat(32);
  assert.deepStrictEqual(lib.pinLink(`hive://localhost:8091/#s=${S}&pin=${P}&hive=${H}`), { url: `http://127.0.0.1:8091/#${S}`, pin: P, hive: H });
  assert.deepStrictEqual(lib.pinLink(` hive://127.0.0.1:8091#hive=${H}&s=${S}&pin=${P}\n`).url, `http://127.0.0.1:8091/#${S}`);
  for (const bad of [`hive://evil.example:8091/#s=${S}&pin=${P}&hive=${H}`, `http://localhost:8091/#s=${S}&pin=${P}&hive=${H}`,
    `hive://localhost:8091/#s=${S}&pin=${P}`, `hive://localhost:8091/#s=${S}&pin=${P}&hive=${H}&x=1`, `hive://localhost:8091/#s=${S}&s=${S}&pin=${P}&hive=${H}`,
    `hive://localhost:8091/#s=${S}&pin=short&hive=${H}`, `hive://localhost:8091/#s=${S}&pin=${P}&hive=${H.toUpperCase()}`, `hive://localhost:99999/#s=${S}&pin=${P}&hive=${H}`,
    `hive://user@localhost:8091/#s=${S}&pin=${P}&hive=${H}`, `hive://localhost:8091/x#s=${S}&pin=${P}&hive=${H}`, ''])
    assert.strictEqual(lib.pinLink(bad), null, bad);
  assert.strictEqual(lib.redact(`open hive://localhost:8091/#s=${S}&pin=${P}&hive=${H} now`), 'open hive://localhost:8091/#… now');
});
t('pin request: a MAC over the key, and root\'s proof checked', () => {
  const crypto = require('crypto'), P = 'p'.repeat(43), H = 'b'.repeat(32), dev = lib.newDeviceKey(), other = lib.newDeviceKey();
  const k = crypto.createHash('sha256').update(P).digest(), mac = (...x) => crypto.createHmac('sha256', k).update(x.join('\n')).digest('hex');
  const r = lib.pinRequest(P, H, dev.key);
  assert.deepStrictEqual(r, { hive: H, key: dev.key, mac: mac('hive-pin-v1', H, dev.key) });   // as core dist/hive_pin.py checks it
  assert.ok(!JSON.stringify(r).includes(P));
  const fp = lib.keyFingerprint(dev.key), good = { ok: true, fp, proof: mac('hive-pin-v1-ok', H, fp) };
  assert.ok(lib.pinProofOk(P, H, dev.key, good));
  assert.ok(!lib.pinProofOk(P, H, other.key, good));                                   // root pinned another key
  assert.ok(!lib.pinProofOk(P, 'c'.repeat(32), dev.key, good));                        // for another Hive
  assert.ok(!lib.pinProofOk('q'.repeat(43), H, dev.key, good));                        // a page that never had the token
  assert.ok(!lib.pinProofOk(P, H, dev.key, { ...good, ok: false }) && !lib.pinProofOk(P, H, dev.key, { ok: true, fp }) && !lib.pinProofOk(P, H, dev.key, null));
  assert.ok(!lib.pinProofOk(P, H, dev.key, { ...good, proof: good.proof.slice(1) }));
});
t('approve a device: the same commitment, code and signed bytes as core\'s pinner', () => {
  const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
  const pin = [path.join(__dirname, '../../../core/dist/hive_pin.py'), path.join(require('os').homedir(), 'core/dist/hive_pin.py')].find(f => fs.existsSync(f));
  const H = 'e'.repeat(32), a = lib.newDeviceKey(), b = lib.newDeviceKey(), n = lib.hex32(), r = lib.hex32(), c = lib.approveCommit(b.key, n);
  assert.match(c, /^[a-f0-9]{64}$/); assert.match(n, /^[a-f0-9]{32}$/);
  const code = lib.approveCode(H, b.key, c, r, n);
  assert.match(code, /^\d{6}$/);
  assert.notStrictEqual(lib.approveCode(H, b.key, c, lib.hex32(), n), code);   // warden: B given another r shows another code
  const q = lib.approveRequest(a, { hive: H, key: b.key, c, r, n }), v = lib.revokeRequest(a, { hive: H, fp: lib.keyFingerprint(b.key) });
  assert.deepStrictEqual(Object.keys(q), ['op', 'hive', 'key', 'c', 'r', 'n', 'at', 'nonce', 'by', 's']);
  assert.ok(!lib.signPost(a, { hive: H, words: 'x' }).sig.s.startsWith('hive-') && lib.SIG_TAG !== lib.APPROVE_TAG);
  assert.strictEqual(lib.deviceName('Sam\u202e\u0007\'s phone' + 'x'.repeat(60)).length, 40);
  if (!pin) return console.log('  (core\'s hive_pin.py not here: checked in core instead)');
  const py = `import sys,json;sys.path.insert(0,sys.argv[1]);import hive_pin as h;q,v,c,code,n,r=json.loads(sys.stdin.read())
m=lambda *p:"\\n".join(p).encode()
print(json.dumps([h.commit(q["key"],n)==c, h.code(q["hive"],q["key"],c,r,n)==code,
 h.verify(q["by"],m(h.APPROVE,q["hive"],q["key"],c,r,n,q["at"],q["nonce"]),q["s"]), h.verify(v["by"],m(h.REVOKE,v["hive"],v["fp"],v["at"],v["nonce"]),v["s"])]))`;
  const out = execFileSync('python3', ['-I', '-c', py, path.dirname(pin)], { input: JSON.stringify([q, v, c, code, n, r]) }).toString();
  assert.deepStrictEqual(JSON.parse(out), [true, true, true, true]);
});
t('saved Hives: a remote Hive keeps its id only as 32 hex', () => {
  const base = { id: '0123456789abcdef', kind: 'remote', url: 'http://127.0.0.1:8091/' };
  assert.strictEqual(lib.validHive({ ...base, hive: 'd'.repeat(32) }).hive, 'd'.repeat(32));
  assert.ok(!('hive' in lib.validHive({ ...base, hive: 'D'.repeat(32) })) && !('hive' in lib.validHive({ ...base, hive: 5 })));
});
console.log(`ok ${n} tests`);

// Keys for zoom and reload where there is no menu.
{
  const k = (key, o = {}) => lib.shortcut({ type: 'keyDown', key, ...o });
  assert.strictEqual(k('r', { control: true }), 'reload'); assert.strictEqual(k('F5'), 'reload');
  assert.strictEqual(k('=', { control: true }), 'zoomIn'); assert.strictEqual(k('-', { control: true }), 'zoomOut'); assert.strictEqual(k('0', { control: true }), 'zoomReset');
  assert.strictEqual(k('r'), null); assert.strictEqual(k('-', { control: true, alt: true }), null);
  assert.strictEqual(lib.shortcut({ type: 'keyUp', key: 'r', control: true }), null);
  // The Hives menu's keys: Ctrl (or Cmd) + 1..9 and Ctrl+Shift+N; not with Shift on a digit, not bare.
  assert.strictEqual(k('1', { control: true }), 'hive:1'); assert.strictEqual(k('9', { meta: true }), 'hive:9');
  assert.strictEqual(k('3'), null); assert.strictEqual(k('3', { control: true, shift: true }), null);
  assert.strictEqual(k('N', { control: true, shift: true }), 'newWindow'); assert.strictEqual(k('n', { control: true }), null);
  console.log('ok shortcuts logic');
t('right-click menu: link, box, selection', () => {
  assert.deepStrictEqual(lib.contextItems({ linkURL: 'https://auth.openai.com/codex/device', selectionText: '' }), ['copyLink']);
  assert.deepStrictEqual(lib.contextItems({ linkURL: 'javascript:alert(1)', selectionText: 'x' }), ['copy']);
  assert.deepStrictEqual(lib.contextItems({ isEditable: true, selectionText: '' }), ['cut', 'copy', 'paste', 'selectAll']);
  assert.deepStrictEqual(lib.contextItems({ selectionText: 'ABCD-EFGH' }), ['copy']);
  assert.deepStrictEqual(lib.contextItems({ selectionText: '  ' }), []);
  console.log('ok right-click menu logic');
});
  const scr = [{ x: 0, y: 0, width: 1920, height: 1080 }];
  assert.deepStrictEqual(lib.windowState({ x: 10, y: 20, width: 900, height: 700 }, scr), { width: 900, height: 700, x: 10, y: 20 });
  assert.deepStrictEqual(lib.windowState({ x: 5000, y: 20, width: 900, height: 700 }, scr), { width: 900, height: 700 }, 'off every screen: size only');
  assert.strictEqual(lib.windowState({ width: 10, height: 10 }, scr), null);
  assert.strictEqual(lib.windowState('x', scr), null);
  console.log('ok window state logic');
}

// Mac: short on disk space is said before the install starts.
{
  const { spawnSync } = require('child_process');
  if (process.platform !== 'win32') { // no /bin/sh on Windows; the check only runs on Macs
  const run = gb => spawnSync('/bin/sh', ['-c', lib.diskCheck() + 'echo passed'], { env: { ...process.env, HIVE_MIN_FREE_GB: String(gb) }, encoding: 'utf8' });
  const low = run(99999999); assert.strictEqual(low.status, 1); assert.match(low.stdout, /not enough free disk space/); assert.ok(!/passed/.test(low.stdout));
  const ok = run(0); assert.strictEqual(ok.status, 0); assert.match(ok.stdout, /passed/);
  assert.match(lib.installCommand('darwin', {}, false).args[1], /^need=\$\{HIVE_MIN_FREE_GB:-15\}/);
  assert.ok(!/free=/.test(lib.installCommand('linux', {}, false).args[1]));
  }
  console.log('ok disk space');
}
{
  const P = n => require('path').join('/dl', n);
  const d = '/dl', none = () => false;
  assert.strictEqual(lib.downloadPath(d, '../../etc/passwd', none), P('passwd'));
  assert.strictEqual(lib.downloadPath(d, 'a\\b\\c.txt', none), P('c.txt'));
  assert.strictEqual(lib.downloadPath(d, '.bashrc', none), P('bashrc'));
  assert.strictEqual(lib.downloadPath(d, '', none), P('download'));
  assert.strictEqual(lib.downloadPath(d, 'x.pdf', p => p === P('x.pdf')), P('x (1).pdf'));
  console.log('ok download name');
}

// site name matches the one the site's own install/uninstall lines use
{
  const { SITE } = require('../lib');
  if (!process.env.HIVE_SITE) assert.strictEqual(SITE, 'https://hivelab.ca');
  console.log('ok site name');
}

// How the first screen ended: one of six words in the path, nothing else (main.js firstEnded; installs.py counts them)
{
  const { firstScreenUrl, FIRST_ENDS, SITE } = require('../lib');
  assert.deepStrictEqual(FIRST_ENDS, ['install', 'connect', 'notnow', 'closed', 'left', 'found']);
  for (const w of FIRST_ENDS) assert.strictEqual(firstScreenUrl(w), SITE + '/app-first/' + w);
  for (const w of ['', 'Install', 'install?x=1', '../app-version.json', undefined]) assert.strictEqual(firstScreenUrl(w), null, String(w));
  console.log('ok first screen url');
}

// Windows: a Hive already in a Linux system of the person's own (main.js lookInWsl)
{
  const fs = require('fs'), path = require('path'), env = { windir: 'C:\\Windows' }, sp = require('child_process').spawnSync;
  assert.strictEqual(lib.wslListCommand(env).file, 'C:\\Windows\\System32\\reg.exe');
  const reg = ['', 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\{1}', ...['Ubuntu', 'Hive', 'docker-desktop', 'docker-desktop-data', 'Ubuntu-24.04', 'Ubuntu', 'my distro', '-u', 'a&calc'].map(n => '    DistributionName    REG_SZ    ' + n), '', 'End of search: 9 match(es) found.'].join('\r\n');
  assert.deepStrictEqual(lib.wslDistros(reg), ['Ubuntu', 'Ubuntu-24.04'], "the app's own Hive system, Docker's and odd names are left out");
  assert.deepStrictEqual(lib.wslDistros('ERROR: The system was unable to find the specified registry key or value.\r\n'), []);
  for (const a of [lib.wslAsk('Ubuntu'), lib.wslAsk('Ubuntu', 'myhive'), lib.wslHiveCommand(env, { distro: 'Ubuntu', user: '' }), lib.wslHiveCommand(env, { distro: 'Ubuntu', user: 'hive' })])
    assert.ok(a.file === 'wsl.exe' && a.args[1] === 'Ubuntu' && !/["'\\]/.test(a.args.join(' ')), 'no quotes for wsl.exe to split: ' + a.args.join(' '));
  assert.ok(lib.wslSaid('Welcome\r\nhive-own\r\n', 'hive-own') && !lib.wslSaid('no hive-own here', 'hive-own'));
  for (const w of [null, {}, 'Ubuntu', { distro: 'Hive', user: '' }, { distro: '-u', user: '' }, { distro: 'Ubuntu', user: 'root' }, { distro: 'Ubuntu' }]) assert.strictEqual(lib.wslHiveCommand(env, w), null, JSON.stringify(w));
  const c = lib.wslHiveCommand(env, { distro: 'Ubuntu', user: 'hive' });
  assert.deepStrictEqual(c.args.slice(0, 4), ['-d', 'Ubuntu', '-u', 'hive']); assert.strictEqual(c.distro, 'Ubuntu');
  assert.deepStrictEqual(c.keep.args.slice(0, 7), ['-d', 'Ubuntu', '-u', 'hive', '--exec', 'sh', '-c']);
  assert.ok(!/["\\]/.test(c.keep.args.join(' ')), 'no quotes for wsl.exe to split');
  for (const user of lib.WSL_USERS) assert.deepStrictEqual(lib.wslHiveCommand(env, { distro: 'Ubuntu', user }).args.slice(0, 4), ['-d', 'Ubuntu', '-u', user]);
  {   // the same account names the installer offers, when its script is on this machine
    const get = path.join(require('os').homedir(), 'core', 'dist', 'get.sh');
    if (fs.existsSync(get)) assert.deepStrictEqual(['hive', .../for n in (myhive[^;]*); do/.exec(fs.readFileSync(get, 'utf8'))[1].split(' ')], lib.WSL_USERS, 'get.sh other_account');
  }
  if (process.platform === 'linux') {   // two app starts, one process keeping the system up: the second ends at once
    const h = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hive-keep-')), o = { env: { PATH: process.env.PATH, HOME: h }, stdio: 'ignore' }, a = c.keep.args.slice(6);
    const one = require('child_process').spawn('sh', a, { ...o, detached: true });
    sp('sh', ['-c', 'for i in 1 2 3 4 5 6 7 8 9; do [ -e ~/.hive-app-keep ] && ! flock -n ~/.hive-app-keep true && exit 0; sleep 0.2; done; exit 1'], o);
    const two = sp('sh', a, { ...o, timeout: 5000 });
    process.kill(-one.pid); fs.rmSync(h, { recursive: true, force: true });
    assert.ok(two.status === 1 && !two.signal, 'a second keeper ends by itself');
    console.log('ok one keeper');
  }
  if (process.platform !== 'win32') {   // the scripts themselves, by a real sh, in an account with no Hive, half of one, and a whole one
    const h = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hive-wsl-')), sh = a => sp('sh', a.args.slice(a.args.indexOf('-c')), { env: { PATH: process.env.PATH, HOME: h }, encoding: 'utf8' });
    const ask = () => lib.wslSaid(sh(lib.wslAsk('Ubuntu')).stdout, 'hive-own');
    assert.strictEqual(ask(), false);
    fs.mkdirSync(path.join(h, 'hive', '.local', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(h, 'hive', '.local', 'bin', 'hive'), '#!/bin/sh\necho "$HOME $PWD $*"\n', { mode: 0o755 });
    assert.strictEqual(ask(), false, 'half an install is no Hive');
    fs.writeFileSync(path.join(h, 'hive', '.hive-installed'), '');
    assert.strictEqual(ask(), true);
    const r = sh(lib.wslHiveCommand(env, { distro: 'Ubuntu', user: '' }));
    assert.strictEqual(r.stdout.trim(), `${h}/hive ${h}/hive open --print`, r.stderr);
    // The old Hive (v0.x): not the new one's folder, its program by the mark in it, its folder until it has been copied.
    const old = () => lib.wslSaid(sh(lib.wslAsk('Ubuntu')).stdout, 'hive-old'), bin = path.join(h, '.local', 'bin', 'hive'), put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
    put(path.join(h, 'hive', '.hive', 'config.json'), '{}');
    assert.strictEqual(old(), false, "the new Hive's own folder isn't an old one");
    fs.rmSync(path.join(h, 'hive'), { recursive: true });
    put(bin, 'some other program'); assert.strictEqual(old(), false);
    put(bin, Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0]), Buffer.from('hive-standalone-build')])); assert.strictEqual(old(), true, 'its program');
    fs.rmSync(bin); fs.symlinkSync('/nowhere', bin); assert.strictEqual(old(), false); fs.rmSync(bin);
    for (const r of ['hive', 'hive-old-20261227']) {
      put(path.join(h, r, '.hive', 'events.jsonl'), ''); assert.strictEqual(old(), true, r);
      put(path.join(h, r, '.hive', 'v2-import'), 'pending\n'); assert.strictEqual(old(), true, r + ' half copied');
      put(path.join(h, r, '.hive', 'v2-import'), 'done\n'); assert.strictEqual(old(), false, r + ' copied');
    }
    fs.rmSync(h, { recursive: true });
  }
  console.log('ok a Hive in the own WSL');
}

// How an install the app ran ended: installResult's four words in the path, nothing else (main.js installEnded; installs.py counts them)
{
  const { installEndUrl, INSTALL_ENDS, SITE, installResult } = require('../lib');
  assert.deepStrictEqual(INSTALL_ENDS, ['done', 'failed', 'accept', 'restart']);
  for (const w of INSTALL_ENDS) assert.strictEqual(installEndUrl(w), SITE + '/app-install/' + w);
  const said = [[0, '', 'darwin'], [1, '', 'darwin'], [1, 'HIVE_ACCEPT=1 nothing changed', 'linux'], [0, 'Restart Windows, then', 'win32']].map(a => installResult(...a));
  assert.deepStrictEqual(said, INSTALL_ENDS, 'installResult says exactly the four words that are sent');
  for (const w of ['', 'Done', 'done?x=1', '../app-version.json', 'install', undefined]) assert.strictEqual(installEndUrl(w), null, String(w));
  console.log('ok install end url');
}

// The setup check-in (SETUP-STARTED.md): the first screen's box reaches every installer the setup screen starts as
// HIVE_SETUP_CHECKIN=1 or 0, on each system; an install from the Hives screen, which never showed the box, passes nothing.
{
  const { installCommand, openEndUrl, OPEN_ENDS, SITE } = require('../lib');
  for (const pf of ['win32', 'darwin', 'linux']) {
    for (const [box, want] of [[true, '1'], [false, '0']]) for (const accept of [false, true]) {
      const c = installCommand(pf, { windir: 'C:\\Windows', HOME: '/home/a' }, accept, null, null, box);
      assert.strictEqual(c.env.HIVE_SETUP_CHECKIN, want, `${pf} box ${box} accept ${accept}`);
      assert.strictEqual(c.env.HIVE_REPORT, '0', 'next to HIVE_REPORT=0');
    }
    for (const box of [undefined, null, 'yes', 1]) {
      const c = installCommand(pf, { HOME: '/home/a' }, false, null, null, box);
      assert.ok(!('HIVE_SETUP_CHECKIN' in c.env), `${pf} ${box}: nothing passed`);
      // ... not even one the app itself was started with (REVIEW.md 69): it is taken out of the installer's environment.
      assert.ok(c.unset.includes('HIVE_SETUP_CHECKIN'), `${pf} ${box}: the app's own value is unset`);
      if (pf === 'win32') assert.ok(c.unset.includes('PSModulePath'), 'Windows still drops PSModulePath');
    }
    for (const box of [true, false]) assert.ok(!(installCommand(pf, { HOME: '/home/a' }, false, null, null, box).unset || []).includes('HIVE_SETUP_CHECKIN'), `${pf} ${box}: kept`);
  }
  const l = installCommand('linux', {}, false, null, 'hive-work', true);   // pkexec clears the environment: it goes on the command line
  assert.ok(l.args.includes('HIVE_SETUP_CHECKIN=1'), l.args.join(' '));
  assert.ok(!installCommand('linux', {}, false, null, 'hive-work').args.some(a => /SETUP_CHECKIN/.test(a)), 'the Hives screen passes none');
  // The buttons: the first screen's Install sends the box; Accept, each Try again and Repair send none, so main.js reuses what Install said.
  const fs = require('fs'), path = require('path');
  const page = fs.readFileSync(path.join(__dirname, '..', 'setup.html'), 'utf8'), main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const calls = page.match(/hive\.install\([^)]*\)/g);
  assert.deepStrictEqual(calls.sort(), ['hive.install(false)', 'hive.install(false)', 'hive.install(false)', 'hive.install(false)', 'hive.install(false, checkinOn)', 'hive.install(true)'].sort(), calls.join(' '));
  assert.ok(/let checkinOn = true;/.test(page) && /c\.type = 'checkbox'; c\.id = 'checkin'; c\.checked = checkinOn/.test(page), 'ticked by default');
  assert.ok(/Tell Hive's makers how far setup gets\./.test(page) && /even if you then choose to share nothing/.test(page) && /your address isn't kept/.test(page), 'the consent words');
  assert.ok(/ipcMain\.on\('install', \(e, accept, checkin\) => \{ if \(fromSetup\(e\)\) \{ if \(typeof checkin === 'boolean'\) setupCheckin = checkin;/.test(main), 'main keeps the box for the run');
  assert.ok(/installCommand\(process\.platform, process\.env, accept, publicKey\(\), null, setupCheckin\)/.test(main), 'every setup-screen install passes it');
  assert.ok(/install: \(accept, checkin\) => ipcRenderer\.send\('install', !!accept, typeof checkin === 'boolean' \? checkin : null\)/.test(fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8')), 'preload passes only a boolean');
  // The open ping after an install: two words and nothing else.
  assert.deepStrictEqual(OPEN_ENDS, ['shown', 'nostart']);
  for (const w of OPEN_ENDS) assert.strictEqual(openEndUrl(w), SITE + '/app-open/' + w);
  for (const w of ['', 'Shown', 'shown?x=1', '../app-version.json', 'done', undefined]) assert.strictEqual(openEndUrl(w), null, String(w));
  assert.ok(/openPing = true;/.test(main) && /if \(state === 'nostart'\) openEnded\('nostart'\)/.test(main) && /openEnded\('shown'\)/.test(main), 'asked after an install, on load or the didn\'t-start screen');
  console.log('ok setup check-in box and open ping');
}

{
  const { redact } = require('../lib');
  for (const k of ['key=abcd1234efgh5678', 'token: "abcd1234efgh5678"', 'Authorization: Bearer abcd1234efgh5678', 'HIVE_KEY=abcd1234efgh5678']) {
    assert.ok(!/abcd1234efgh5678/.test(redact('before ' + k + ' after')), k);
  }
  assert.strictEqual(redact('Downloading 12 files, key ok'), 'Downloading 12 files, key ok');
  console.log('ok redact keys');
}

{
  const { appendLog, tailLog } = require('../lib');
  const f = require('path').join(require('os').tmpdir(), 'ab190-applog-' + process.pid);
  for (const x of [f, f + '.1']) try { require('fs').unlinkSync(x); } catch { }
  appendLog(f, 'opened http://127.0.0.1:1/login#SECRETKEYVALUE12345\nsecond');
  const got = tailLog(f);
  assert.ok(/opened/.test(got) && !/SECRETKEYVALUE/.test(got) && /\| second/.test(got), 'redacted, one line');
  appendLog(f, 'x'.repeat(100), 50); appendLog(f, 'after', 50);
  assert.ok(require('fs').existsSync(f + '.1'), 'rotated');
  assert.ok(!/opened/.test(tailLog(f)) && /after/.test(tailLog(f)));
  for (const x of [f, f + '.1']) try { require('fs').unlinkSync(x); } catch { }
  console.log('ok app log');
}
{
  // The shell ships no third-party code of its own: Electron and the build tools are dev-only, nothing is bundled from npm at run time.
  const pkg = require('../package.json');
  assert.deepStrictEqual(Object.keys(pkg.dependencies || {}), [], 'no runtime dependencies');
  const sh = require('child_process').spawnSync('npm', ['audit', '--omit=dev', '--audit-level=high'], { cwd: require('path').join(__dirname, '..'), encoding: 'utf8', shell: process.platform === 'win32', timeout: 60000 });
  assert.ok(sh.status === 0 || /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|audit endpoint|network/i.test(sh.stderr + sh.stdout), 'no high-severity advisory in what ships: ' + sh.stdout);
  console.log('ok no runtime deps');
}

// ---- Many Hives, step 1 (DESIGN-many-hives.md) ----
{
  const { parseHives, stringifyHives } = require('../lib');
  const id1 = 'a1b2c3d4e5f60718', id2 = '0123456789abcdef';
  assert.deepStrictEqual(parseHives(null).hives, [], 'no file: first run');
  assert.ok(!parseHives(null).error);
  assert.ok(parseHives('{not json').error, 'broken file says so');
  assert.ok(parseHives('{"hives":{}}').error, 'hives must be a list');
  assert.ok(/newer app/.test(parseHives('{"v":2,"hives":[]}').error), 'a newer file is left alone');
  const text = JSON.stringify({ v: 1, theme: 'dark', hives: [
    { id: id2, kind: 'remote', url: 'https://h2.example.cc/login#SECRETKEY?x', name: '', order: 2, pinned: true },
    { id: id1, kind: 'local', user: 'hive', name: 'Home', order: 1, lastOpened: 5 },
    { id: id1, kind: 'local', user: 'other', order: 3 },                 // the same id twice: the second is dropped
    { id: 'XYZ', kind: 'local', user: 'hive' },                          // bad id
    { id: 'ffffffffffffffff', kind: 'remote', url: 'http://h2.example.cc' }, // plain http off this computer
    { id: 'eeeeeeeeeeeeeeee', kind: 'local', user: 'Root;rm' },           // not a user name
    { id: 'dddddddddddddddd', kind: 'ssh', url: 'https://x.cc' },          // unknown kind
  ] });
  const p = parseHives(text);
  assert.strictEqual(p.dropped, 5);
  assert.deepStrictEqual(p.hives.map(h => h.id), [id1, id2], 'sorted by order');
  assert.strictEqual(p.hives[1].url, 'https://h2.example.cc/', 'no key, no query, no /login kept');
  assert.strictEqual(p.hives[1].name, 'h2.example.cc', 'a remote Hive with no name is called by its host');
  assert.strictEqual(p.hives[1].pinned, true, 'unknown fields are kept');
  const back = stringifyHives(p);
  assert.ok(!/SECRETKEY/.test(back), 'the key is never written');
  const again = parseHives(back);
  assert.deepStrictEqual(again.hives, p.hives, 'round trip');
  assert.strictEqual(again.extra.theme, 'dark', 'unknown top-level fields are kept');
  assert.strictEqual(JSON.parse(back).v, 1);
  const named = parseHives(JSON.stringify({ v: 1, hives: [{ id: id1, kind: 'local', user: 'hive', name: 'a\u0007b\nc' }] }));
  assert.strictEqual(named.hives[0].name, 'abc', 'no control characters in a name');
  console.log('ok hives list');
}
{
  const { addressRule } = require('../lib');
  const ok = u => addressRule(u).ok, url = u => addressRule(u).url;
  assert.strictEqual(url('https://h2.ihsan.cc'), 'https://h2.ihsan.cc/');
  assert.strictEqual(url('  https://h2.ihsan.cc/login#abc  '), 'https://h2.ihsan.cc/');
  assert.strictEqual(url('https://h2.ihsan.cc:8443/hive/?k=1#x'), 'https://h2.ihsan.cc:8443/hive/');
  for (const u of ['http://127.0.0.1:8077', 'http://127.5.6.7:1', 'http://[::1]:8077/']) assert.ok(ok(u), u);
  for (const u of ['http://localhost:8077', 'http://192.168.1.5:8077', 'http://h2.ihsan.cc', 'http://127.0.0.1.evil.cc',
    'http://127.0.0.256', 'http://[::ffff:127.0.0.1]', 'ftp://h2.ihsan.cc', 'file:///etc/passwd', 'javascript:alert(1)',
    'https://user:pw@h2.ihsan.cc', 'https://user@h2.ihsan.cc', 'h2.ihsan.cc', '', 'not a url']) assert.ok(!ok(u), u);
  assert.ok(/https/.test(addressRule('http://h2.ihsan.cc').why), 'says why');
  console.log('ok address rule');
}
{
  const { sameHive, proofString } = require('../lib');
  const base = 'https://h2.ihsan.cc/';
  assert.ok(sameHive('https://h2.ihsan.cc/api/x?y', base));
  assert.ok(sameHive('https://H2.IHSAN.CC:443/', base), 'case and the default port');
  for (const u of ['https://evil.h2.ihsan.cc/', 'https://h2.ihsan.cc.evil.cc/', 'http://h2.ihsan.cc/', 'https://h2.ihsan.cc:8443/', 'https://ihsan.cc/', 'garbage'])
    assert.ok(!sameHive(u, base), u);
  assert.ok(sameHive('http://127.0.0.1:8077/x', 'http://127.0.0.1:8077/') && !sameHive('http://127.0.0.1:8078/', 'http://127.0.0.1:8077/'), 'port counts');
  assert.strictEqual(proofString('https://h2.ihsan.cc', 'n1'), 'proof:https://h2.ihsan.cc:n1');
  assert.notStrictEqual(proofString('http://127.0.0.1:8077', 'n1'), proofString('http://127.0.0.1:8078', 'n1'));
  console.log('ok same hive');
}
{
  const { hiveUserName, newId } = require('../lib');
  for (const n of ['hive', 'work', 'hive-2', 'a', 'w' + '1'.repeat(20)]) assert.strictEqual(hiveUserName(n, []), null, n);
  for (const n of ['', 'Hive', '2hive', 'hive_2', 'hive-', 'w' + '1'.repeat(21), 'a b', 'root', 'www-data', 'systemd-x', 'lima', 'docker', '../x', 'x;rm'])
    assert.ok(hiveUserName(n, []), n);
  assert.ok(/already/.test(hiveUserName('work', ['hive', 'work'])));
  const id = newId([]);
  assert.ok(/^[a-f0-9]{16}$/.test(id));
  let calls = 0;
  const rand = () => Buffer.from(calls++ ? '0102030405060708' : 'a1b2c3d4e5f60718', 'hex');
  assert.strictEqual(newId(['a1b2c3d4e5f60718'], rand), '0102030405060708', 'skips an id already used');
  assert.throws(() => newId(['a1b2c3d4e5f60718'], () => Buffer.from('a1b2c3d4e5f60718', 'hex')));
  console.log('ok hive user name');
}
{
  const { windowsState, windowState } = require('../lib');
  const screens = [{ x: 0, y: 0, width: 1920, height: 1080 }];
  const old = { x: 10, y: 20, width: 1200, height: 800, maximized: true };
  assert.deepStrictEqual(windowsState(old, screens, ['a1b2c3d4e5f60718']), [{ hive: null, rect: windowState(old, screens) }], 'the old single window opens on the local Hive');
  assert.deepStrictEqual(windowsState(null, screens), [{ hive: null, rect: null }], 'nothing saved: one window');
  assert.deepStrictEqual(windowsState('junk', screens), [{ hive: null, rect: null }]);
  const saved = { v: 1, windows: [
    { hive: 'a1b2c3d4e5f60718', x: 0, y: 0, width: 900, height: 700 },
    { hive: 'gone000000000000', x: 5000, y: 5000, width: 900, height: 700 },
    null,
  ] };
  const got = windowsState(saved, screens, ['a1b2c3d4e5f60718']);
  assert.strictEqual(got.length, 2);
  assert.strictEqual(got[0].hive, 'a1b2c3d4e5f60718');
  assert.deepStrictEqual(got[0].rect, { width: 900, height: 700, x: 0, y: 0 });
  assert.strictEqual(got[1].hive, null, 'a removed Hive opens as the local one');
  assert.deepStrictEqual(got[1].rect, { width: 900, height: 700 }, 'off every screen: size kept, place dropped');
  const many = { v: 1, windows: Array.from({ length: 30 }, () => ({ width: 900, height: 700 })) };
  assert.strictEqual(windowsState(many, screens).length, 12, 'at most 12 windows come back');
  console.log('ok window state old shape');
}
{
  const { redact } = require('../lib');
  assert.strictEqual(redact('open https://h2.ihsan.cc/login#SECRETKEY12345 now'), 'open https://h2.ihsan.cc/login#… now');
  assert.strictEqual(redact('open http://[::1]:8077/login/#SECRETKEY12345'), 'open http://[::1]:8077/login/#…');
  console.log('ok redact remote key');
}
{
  const { linkMenu, browserLabel } = require('../lib');
  const where = u => u.startsWith('https://h2.ihsan.cc/') ? 'this' : u.startsWith('http://127.0.0.1:8077/') ? 'hive' : 'outside';
  assert.deepStrictEqual(linkMenu({ linkURL: 'https://h2.ihsan.cc/files/a.pdf' }, where), ['openWindow', 'openBrowser', 'saveLink', 'copyLink']);
  assert.deepStrictEqual(linkMenu({ linkURL: 'http://127.0.0.1:8077/#t' }, where), ['openWindow', 'openBrowser', 'copyLink'], 'another Hive: no save through this one');
  assert.deepStrictEqual(linkMenu({ linkURL: 'https://example.com/' }, where), ['openBrowser', 'copyLink']);
  assert.deepStrictEqual(linkMenu({ linkURL: 'javascript:alert(1)', selectionText: 'x' }, where), ['copy'], 'no menu for a script link');
  assert.deepStrictEqual(linkMenu({ linkURL: 'https://example.com/', mediaType: 'image', srcURL: 'https://h2.ihsan.cc/i.png' }, where),
    ['openBrowser', 'copyLink', '-', 'copyImage', 'saveImage']);
  assert.deepStrictEqual(linkMenu({ mediaType: 'image', srcURL: 'https://cdn.example.com/i.png' }, where), ['copyImage']);
  assert.deepStrictEqual(linkMenu({ isEditable: true }, where), ['cut', 'copy', 'paste', 'selectAll']);
  assert.deepStrictEqual(linkMenu({ selectionText: '  ' }, where), []);
  assert.strictEqual(browserLabel('Google Chrome'), 'Open link in Google Chrome');
  assert.strictEqual(browserLabel('firefox.desktop'), 'Open link in firefox');
  assert.strictEqual(browserLabel(''), 'Open link in your browser');
  assert.strictEqual(browserLabel('x'.repeat(80)), 'Open link in your browser');
  console.log('ok link menu');
}
{
  // A remote Hive's sign-in gate (step 6) is kept only in the form the app reads.
  const { validHive } = require('../lib');
  const base = { id: 'a'.repeat(16), kind: 'remote', url: 'https://h2.example.cc/', name: 'H2' };
  const aud = 'c'.repeat(64);
  assert.deepStrictEqual(validHive({ ...base, gate: { team: 'Team.cloudflareaccess.com', aud, x: 1 } }).gate, { team: 'team.cloudflareaccess.com', aud });
  assert.ok(!('gate' in validHive({ ...base, gate: { team: 'evil.com', aud } })), 'a gate somewhere else is dropped');
  assert.ok(!('gate' in validHive({ ...base, gate: 'x' })));
  assert.ok(!('gate' in validHive(base)));
  console.log('ok saved gate');
}

// ---- Many Hives, step 7d: the list core's `hive-admin list --json` prints ----
{
  const { parseAdminList } = require('../lib');
  // ADMIN_JSON: a file core's test printed, read as the app reads it (dist/test_install.sh writes one).
  const text = process.env.ADMIN_JSON ? require('fs').readFileSync(process.env.ADMIN_JSON, 'utf8') : JSON.stringify({ v: 1, hives: [
    { user: 'hive', home: '/home/hive', port: 8077, version: 'v2.5.1', state: 'running',
      update: { tag: 'v2.5.1', newest: null, failed: [], error: null, checked: 1764200000 } },
    { user: 'hive-work', home: '/home/hive-work', port: 8078, version: 'v2.4.0', state: 'stopped',
      update: { tag: 'v2.4.0', newest: 'v2.5.1', failed: ['v2.5.0'], error: 'services did not come back', checked: 1764200000.5 } },
    { user: 'Bad User', home: '/home/x', port: 1, state: 'running' },        // not a user name: dropped
    { user: 'hive', home: '/home/hive', port: 8077, state: 'running' },       // the same user twice: dropped
    { user: 'odd', home: 'relative', port: 8079, state: 'running' },         // a home that isn't a path: dropped
  ] });
  const r = parseAdminList(text);
  assert.ok(!r.error, r.error);
  const by = Object.fromEntries(r.hives.map(h => [h.user, h]));
  assert.deepStrictEqual(Object.keys(by).sort(), ['hive', 'hive-work'], 'two Hives');
  assert.strictEqual(by.hive.state, 'running');
  assert.ok(Number.isInteger(by.hive.port) && Number.isInteger(by['hive-work'].port) && by.hive.port !== by['hive-work'].port, 'each its own port');
  assert.strictEqual(by['hive-work'].state, 'stopped');
  assert.deepStrictEqual(by['hive-work'].update, { tag: 'v2.4.0', newest: 'v2.5.1', failed: ['v2.5.0'], error: 'services did not come back', checked: 1764200000.5 });
  if (!process.env.ADMIN_JSON) assert.strictEqual(r.dropped, 3, 'malformed entries dropped');
  const odd = parseAdminList(JSON.stringify({ v: 1, hives: [{ user: 'hive', home: '/h', port: 99999, state: 'exploded', version: 7, update: { failed: [1, 'v2.0.1'] } }] })).hives[0];
  assert.deepStrictEqual([odd.port, odd.state, odd.version, odd.update.failed], [null, 'unknown', null, ['v2.0.1']], 'odd fields read as nothing');
  assert.ok(parseAdminList('nope').error && /newer/.test(parseAdminList('{"v":2,"hives":[]}').error) && parseAdminList('{"v":1}').error);
  console.log('ok admin list' + (process.env.ADMIN_JSON ? ' (from core)' : ''));
}
{
  // Step 8.1: the manager's "On this computer" list: how root's tool is asked, Linux's list with no prompt, and each Hive's files path.
  const { adminCommand, linuxHives, launcherUser, filesPath, ADMIN_TOOL } = require('../lib');
  assert.strictEqual(ADMIN_TOOL, '/usr/local/sbin/hive-admin', 'the name public releases install (its H2 name only exists in our own tree)');
  assert.strictEqual(launcherUser('hive 8078\nhive-b 8079\n', 'hive:x:1001:1001::/home/hive:/bin/sh\nhive-b:x:1002:1002::/home/hive-b:/bin/sh\n', 'http://localhost:8079/'), 'hive-b');
  assert.strictEqual(launcherUser('', '', 'http://localhost:8078/'), 'hive', 'no port list: the first install');
  assert.deepStrictEqual(adminCommand('win32', {}, ['list', '--json']), { file: 'wsl.exe', args: ['-d', 'Hive', '-u', 'root', '--exec', ADMIN_TOOL, 'list', '--json'], env: { WSL_UTF8: '1' } });
  const m = adminCommand('darwin', { HOME: '/Users/a' }, ['list', '--json']);
  assert.deepStrictEqual([m.file, m.args.slice(0, 5), m.args.slice(5), m.env.LIMA_HOME], ['/Users/a/.hive/lima-dist/bin/limactl', ['shell', '--workdir', '/', 'hive', 'sudo'], [ADMIN_TOOL, 'list', '--json'], '/Users/a/.hive/lima']);
  assert.strictEqual(adminCommand('linux', {}, ['list']).file, 'pkexec');
  const passwd = 'root:x:0:0:root:/root:/bin/bash\nhive:x:1001:1001::/home/hive:/bin/bash\nhive-work:x:1002:1002::/home/hive-work:/bin/bash\n';
  const L = linuxHives('hive 8077\nhive-work 8078\nghost 8079\nbad\nroot x\n', passwd, { user: 'ann', home: '/home/ann/hive', port: 8090 });
  assert.deepStrictEqual(L.hives.map(h => [h.user, h.home, h.port, !!h.here]), [['ann', '/home/ann/hive', 8090, true], ['hive', '/home/hive', 8077, false], ['hive-work', '/home/hive-work', 8078, false]], 'own Hive first, then each listed user with a home; a user with none is left out');
  assert.deepStrictEqual(linuxHives('', '', null).hives, [], 'no list, no Hive in this account: none');
  // Row 50: with no Hive in this account, the listed Hive this app opens (its launcher's port) is "this one".
  assert.deepStrictEqual(linuxHives('hive 8077\nhive-work 8078\n', passwd, null, 8078).hives.map(h => [h.user, !!h.here]), [['hive', false], ['hive-work', true]]);
  assert.ok(!linuxHives('hive 8077\n', passwd, { user: 'ann', home: '/home/ann/hive', port: 8090 }, 8077).hives.some(h => h.here && h.user === 'hive'), 'an own Hive is the one this app opens');
  // Row 56: an own login name that isn't a Hive user name is still listed, once; the own user in the ports list isn't twice.
  const J = linuxHives('', passwd, { user: 'j.smith', home: '/home/j.smith/hive', port: 8090 }).hives;
  assert.deepStrictEqual(J.map(h => [h.user, h.port, h.here]), [['j.smith', 8090, true]]);
  assert.strictEqual(linuxHives('', '', { user: 'bad name;', home: '/x', port: 1 }).hives[0].user, 'this account');
  const P = passwd + 'ann:x:1000:1000::/home/ann:/bin/bash\n';
  assert.deepStrictEqual(linuxHives('ann 8090\nhive 8077\n', P, { user: 'ann', home: '/home/ann/hive', port: 8090 }).hives.map(h => h.user), ['ann', 'hive']);
  assert.strictEqual(filesPath('win32', { home: '/home/hive-work' }), '\\\\wsl.localhost\\Hive\\home\\hive-work');
  assert.strictEqual(filesPath('linux', { home: '/home/hive-work/' }), '/home/hive-work');
  assert.strictEqual(filesPath('darwin', { home: '/home/hive' }), null, 'the Mac has no path: the Files page');
  assert.strictEqual(filesPath('linux', { home: '/home/../etc' }), null);
  // Step 8.3: Stop and Start go to root's tool the same way, and its refusals come back in words.
  const { powerWhy } = require('../lib');
  assert.deepStrictEqual(adminCommand('linux', {}, ['stop', 'hive-work']), { file: 'pkexec', args: [ADMIN_TOOL, 'stop', 'hive-work'] });
  assert.deepStrictEqual(adminCommand('win32', {}, ['start', 'hive-work']).args.slice(-3), [ADMIN_TOOL, 'start', 'hive-work']);
  assert.match(powerWhy('stop', 'hive-work', 126, ''), /admin prompt was closed/);
  assert.match(powerWhy('start', 'hive-work', 1, 'h2-admin: hive-work is still installing; wait'), /still installing/);
  assert.match(powerWhy('stop', 'bob', 1, 'h2-admin: bob is not a Hive here'), /not a Hive on this computer/);
  assert.match(powerWhy('stop', 'hive-work', 2, 'usage: h2-admin list [--json]'), /older than this app/);
  assert.strictEqual(powerWhy('start', 'hive-work', 1, "h2-admin: couldn't start hive-work"), "Couldn't start hive-work.");
  assert.strictEqual(filesPath('win32', { home: 'home/x' }), null);
  console.log('ok local hives list');
}
{
  // Step 8.5: memory use per Hive (root's list on the Mac and Windows, the cgroup tree on Linux) and the system's, in words.
  const { parseAdminList, linuxHives, memText, cgroupMem } = require('../lib');
  const r = parseAdminList(JSON.stringify({ v: 1, system: { total: 2062999552, available: 1233559552 }, hives: [{ user: 'hive', home: '/home/hive', mem: 327155712 }, { user: 'hive-old', home: '/home/hive-old', mem: -5 }, { user: 'hive-x', home: '/home/hive-x' }] }));
  assert.deepStrictEqual([r.hives.map(h => h.mem), r.system], [[327155712, null, null], { total: 2062999552, available: 1233559552 }]);
  assert.strictEqual(parseAdminList(JSON.stringify({ v: 1, hives: [], system: { total: 5, available: 9 } })).system, null, 'more available than there is: not shown');
  assert.strictEqual(parseAdminList('{"v":1,"hives":[]}').system, null, 'an older h2-admin has no system: none, and its list still reads');
  assert.deepStrictEqual([memText(327155712), memText(1433559552), memText(2e9), memText(12), memText(null), memText(-1)], ['327 MB', '1.4 GB', '2 GB', '1 MB', '', '']);
  const L = linuxHives('hive-work 8078\n', 'hive-work:x:1002:1002::/home/hive-work:/bin/bash\n', { user: 'ann', home: '/home/ann/hive', port: 8090 });
  assert.deepStrictEqual(L.hives.map(h => [h.user, h.uid]), [['ann', undefined], ['hive-work', 1002]], 'the uid from passwd, for its slice; none for the Hive in this account');
  const files = { '/cg/user.slice/user-1002.slice/memory.current': '327155712\n', '/cg/user.slice/user-7.slice/memory.current': 'max\n' };
  const read = f => files[f] || '';
  assert.deepStrictEqual([cgroupMem('/cg', 1002, read), cgroupMem('/cg', 7, read), cgroupMem('/cg', 9, read), cgroupMem('/cg', undefined, read)], [327155712, null, null, null]);
  console.log('ok memory figures');
  if (process.platform !== 'win32') {   // the copy Windows' Open folder makes: files and folders of projects, no links, no node_modules, .git or .env
    const { FOLDER_SCRIPT } = require('../lib'), cp = require('child_process'), os = require('os'), fs = require('fs'), path = require('path');
    const h = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-'));
    for (const d of ['projects/garden/node_modules/x', 'projects/garden/.git', 'projects/garden/docs']) fs.mkdirSync(path.join(h, d), { recursive: true });
    for (const f of ['projects/garden/goals.md', 'projects/garden/docs/a b.md', 'projects/garden/.env', 'projects/garden/.env.local', 'projects/garden/node_modules/x/i.js', 'projects/garden/.git/HEAD', '.secret']) fs.writeFileSync(path.join(h, f), 'x');
    fs.symlinkSync(path.join(h, '.secret'), path.join(h, 'projects/garden/link'));
    const tar = cp.spawnSync('sh', ['-c', FOLDER_SCRIPT, 'sh', h]).stdout;
    const names = cp.spawnSync('tar', ['-tf', '-'], { input: tar, encoding: 'utf8' }).stdout.trim().split('\n').map(n => n.replace(/\/$/, '')).sort();
    assert.deepStrictEqual(names, ['projects', 'projects/garden', 'projects/garden/docs', 'projects/garden/docs/a b.md', 'projects/garden/goals.md']);
    assert.strictEqual(cp.spawnSync('sh', ['-c', FOLDER_SCRIPT, 'sh', path.join(h, 'projects', 'garden')]).status !== 0, true, 'no projects folder: it fails, writing nothing');
    fs.rmSync(h, { recursive: true });
    console.log('ok folder copy leaves out links and secrets');
  }
}
{
  // Step 8b: a Hive's own icon on its rail tile; its built-in mark, or anything that isn't a picture from that Hive, leaves the letter.
  const { pickIcon, iconData, validIcons, ICON_MAX } = require('../lib');
  const same = u => u.startsWith('https://h2.example/');
  assert.deepStrictEqual(pickIcon(['https://h2.example/api/brand/logo?v=17'], same), { kind: 'fetch', url: 'https://h2.example/api/brand/logo?v=17' });
  assert.strictEqual(pickIcon(['https://elsewhere.example/logo.png'], same), null, 'another site\'s picture is not fetched');
  assert.strictEqual(pickIcon(['file:///etc/passwd'], () => true), null);
  assert.deepStrictEqual(pickIcon([], same), { kind: 'none' });
  const mark = 'data:image/svg+xml,' + encodeURIComponent('<svg><path d="M781 389.2l106.6 61.4"/></svg>');
  assert.deepStrictEqual(pickIcon([mark], same), { kind: 'none' }, 'the built-in hex mark keeps the letter');
  assert.strictEqual(pickIcon(['https://h2.example/icons/icon-192.png'], same), null, 'the stock icon (before the page\'s script, or signed out) keeps what the tile had');
  assert.strictEqual(pickIcon(['https://h2.example/favicon.ico'], same), null);
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.deepStrictEqual(pickIcon([png], same), { kind: 'data', url: png });
  assert.strictEqual(pickIcon(['data:text/html,<script>1</script>'], same), null, 'only pictures');
  assert.strictEqual(pickIcon(['data:image/png;base64,' + 'A'.repeat(ICON_MAX * 2)], same), null, 'not a huge one');
  assert.strictEqual(iconData('image/png; charset=binary', Buffer.from([1, 2, 3])), 'data:image/png;base64,AQID');
  assert.strictEqual(iconData('text/html', Buffer.from('x')), null);
  assert.strictEqual(iconData('image/png', Buffer.alloc(ICON_MAX + 1)), null);
  assert.deepStrictEqual(validIcons({ local: png, a1b2c3d4e5f60718: 'https://x/y.png', '../x': png, b1b2c3d4e5f60718: mark }), { local: png }, 'icons.json read back keeps only pictures under Hive ids');
  assert.deepStrictEqual(validIcons([png]), {});
  console.log('ok rail icon choice');
}

t('signed from the start: the device key signs, and a Hive takes only its own fresh, pinned, unchanged posts', () => {
  const { newDeviceKey, deviceKey, signPost, checkPost, keyFingerprint, threadOf, hiveIdFrom, installCommand } = lib;
  const dev = newDeviceKey(), other = newDeviceKey();
  assert.match(dev.key, /^[A-Za-z0-9_-]{87}$/);
  assert.deepStrictEqual(deviceKey(dev.pkcs8), dev, 'the key read back from its file is the same key');
  assert.strictEqual(deviceKey('not a key'), null);
  const H = 'ab'.repeat(16), now = Date.parse('2026-11-27T12:00:00Z'), at = '2026-11-27T12:00:00.000Z';
  const o = (more = {}) => ({ hive: H, pinned: [dev.key], seen: new Set(), now, ...more });
  const b = signPost(dev, { hive: H, thread: 'abc', words: 'Ship it.', at, nonce: 'n1' });
  assert.deepStrictEqual(Object.keys(b), ['text', 'thread', 'reply_to', 'sig']);
  assert.deepStrictEqual(checkPost(b, o()), { ok: true, fp: keyFingerprint(dev.key) });
  const no = (body, more) => checkPost(body, o(more)).why;
  // A released Hive's tag and H2's don't stand in for each other.
  const [pubD, h2D] = lib.DIALECTS;
  assert.deepStrictEqual([pubD.header, pubD.tag, h2D.header, h2D.tag], ['X-Hive-Dash', 'hive-post-v2', 'X-H2-Dash', lib.SIG_TAG]);
  const rel = signPost(dev, { hive: H, words: 'x', at, nonce: 'n0', tag: pubD.tag });
  assert.ok(checkPost(rel, o({ tag: pubD.tag })).ok && !checkPost(rel, o()).ok && !checkPost(b, o({ tag: pubD.tag })).ok);
  const edit = (f, s = {}) => ({ ...b, ...f, sig: { ...b.sig, ...s } });
  assert.strictEqual(no(b, { hive: 'cd'.repeat(16) }), 'signed for another Hive');
  assert.strictEqual(no(b, { seen: new Set(['n1']) }), 'a copy: this signature was used before');
  assert.strictEqual(no(b, { pinned: [other.key] }), 'the key is not pinned');
  assert.strictEqual(no(b, { now: now + 301e3 }), 'signed too long ago, or the clocks differ');
  assert.strictEqual(no(edit({ text: 'Ship it!' })), 'the signature does not match the words');
  assert.strictEqual(no(edit({ text: 'Do not. Ship it.' })), 'the signed length does not fit the text');
  assert.strictEqual(no(edit({ thread: 'xyz' })), 'signed for another thread');
  assert.strictEqual(no(edit({ reply_to: 'p1' })), 'signed for another thread');
  assert.strictEqual(no(edit({}, { thread: 'xyz' })), 'signed for another thread');
  assert.strictEqual(no(edit({}, { key: other.key }), { pinned: [other.key] }), 'the signature does not match the words', 'a pinned key can\'t be swapped onto another\'s signature');
  assert.strictEqual(no(edit({}, { nonce: 'a\nb' })), 'the signature is not in the expected form');
  assert.strictEqual(no({ text: 'x', thread: 'abc' }), 'not signed');
  assert.strictEqual(no(edit({}, { v: 1 })), 'not signed');
  assert.strictEqual(no(edit({}, { s: '%%%' })), 'the signature does not match the words');
  // Newlines in the words are signed as they are; the fields before them can't hold one, so the words can't be shifted.
  const ml = signPost(dev, { hive: H, thread: '', words: 'line one\nline two', at, nonce: 'n2' });
  assert.ok(checkPost(ml, o()).ok);
  const emoji = signPost(dev, { hive: H, words: 'ok 👍 é', at, nonce: 'n3' });
  assert.strictEqual(emoji.sig.n, 10, 'the length is in UTF-8 bytes'); assert.ok(checkPost(emoji, o()).ok);
  // The open thread, from the Hive page's address.
  assert.strictEqual(threadOf('http://127.0.0.1:8077/#comms/111014537970'), '111014537970');
  assert.strictEqual(threadOf('http://127.0.0.1:8077/#comms'), '');
  assert.strictEqual(threadOf('http://127.0.0.1:8077/#comms/a%2Fb'), '', 'only a plain id');
  assert.strictEqual(threadOf('http://127.0.0.1:8077/#comms/%E0%A4'), '');
  assert.strictEqual(hiveIdFrom(`\x1b[1mDone.\x1b[0m\nHive id: ${H}\n`), H);
  assert.strictEqual(hiveIdFrom('Hive id: 1234'), null);
  assert.strictEqual(hiveIdFrom(`Hive id: ${H}\nagain\nHive id: ${H}\n`), H, 'the same id twice is still that id');
  assert.strictEqual(hiveIdFrom(`Hive id: ${'f'.repeat(32)}\nHive id: ${H}\n`), null, 'two different ids give none');
  // The signer itself refuses a field that could shift the words, and text that isn't well formed (lone surrogates).
  assert.throws(() => signPost(dev, { hive: H, thread: 'a\nb', words: 'x' }), /one line/);
  assert.throws(() => signPost(dev, { hive: H, words: 'x', nonce: 'n\n' }), /one line/);
  assert.throws(() => signPost(dev, { hive: undefined, words: 'x' }), /one line/);
  assert.throws(() => signPost(dev, { hive: H, words: 'a\uD800b' }), /well-formed/);
  const lone = signPost(dev, { hive: H, words: 'a\uFFFDb', at, nonce: 'n4' }); lone.text = 'a\uD800b';
  assert.strictEqual(no(lone), 'the signed length does not fit the text', 'a lone surrogate never checks as U+FFFD');
  // Hidden characters (bidi, zero-width) are found; plain text, emoji and accents are not.
  assert.ok(lib.hiddenChars('Ship it.\u202E.ti pihs')); assert.ok(lib.hiddenChars('a\u200Bb')); assert.ok(lib.hiddenChars('\uFEFFx'));
  assert.ok(!lib.hiddenChars('ok 👍 é, line\ntwo'));
  // The installer is handed the public key, never the private one.
  assert.strictEqual(installCommand('linux', {}, false, dev.key).env.HIVE_APP_KEY, dev.key);
  assert.strictEqual(installCommand('win32', {}, false, dev.key).env.HIVE_APP_KEY, dev.key);
  assert.strictEqual(installCommand('linux', {}, false, dev.pkcs8).env.HIVE_APP_KEY, undefined);
  assert.strictEqual(installCommand('linux', {}, false).env.HIVE_APP_KEY, undefined);
  // The same two vectors core's test_signed.py verifies with signed.py v2: if lib.js's signed bytes move, this fails first.
  const VEC = { key: 'BFny6ylgqp9JfxfEHJISa3kbWBaocW4slNb6nxMuJLwrR4gWIB0dUrakyOzhtfFJAiQJR15mqcqokWr0Wn81G4E', hive: '0123456789abcdef0123456789abcdef',
    a: { text: 'Ship the first build.', thread: '', reply_to: '', sig: { v: 2, key: 'BFny6ylgqp9JfxfEHJISa3kbWBaocW4slNb6nxMuJLwrR4gWIB0dUrakyOzhtfFJAiQJR15mqcqokWr0Wn81G4E', at: '2026-11-28T20:00:00.000Z', nonce: 'Qm9vdHN0cmFwTm9uY2UwMQ', hive: '0123456789abcdef0123456789abcdef', thread: '', reply_to: '', n: 21, s: 'OENTrvHhZDr_SCPMwiFTPkw-9v6gsZBJ840rJ0HBl3o44dEQE1__8Ca16ip7LRTRT1Z6FX755JAadhfgV0VBXg' } },
    b: { text: 'line one\nok \u{1F44D} \u00e9', thread: 't1', reply_to: '', sig: { v: 2, key: 'BFny6ylgqp9JfxfEHJISa3kbWBaocW4slNb6nxMuJLwrR4gWIB0dUrakyOzhtfFJAiQJR15mqcqokWr0Wn81G4E', at: '2026-11-28T20:00:01.000Z', nonce: 'U2Vjb25kTm9uY2UtXzAy', hive: '0123456789abcdef0123456789abcdef', thread: 't1', reply_to: '', n: 19, s: 'BHH0iZeJO_rIQyD9hBSvVVsINcf_jbTOPnsNFXLD8ASkR2H7BRmN9F4TMtUsVGqz_UousHeOigcE3nd5x-ns5w' } } };
  for (const k of ['a', 'b']) assert.deepStrictEqual(checkPost(VEC[k], { hive: VEC.hive, pinned: [VEC.key], seen: new Set(), now: Date.parse(VEC[k].sig.at) }), { ok: true, fp: keyFingerprint(VEC.key) }, 'core\'s vector ' + k);
  console.log('ok signed post');
});
{
  assert(lib.notSent('net::ERR_CONNECTION_REFUSED') && lib.notSent('net::ERR_NAME_NOT_RESOLVED'), 'nothing was sent');
  for (const m of ['net::ERR_EMPTY_RESPONSE', 'net::ERR_CONNECTION_RESET', 'net::ERR_TIMED_OUT', '', undefined]) assert(!lib.notSent(m), 'it may have arrived: ' + m);
  const good = { id: 'a', to: 'local', hive: 'a'.repeat(32), thread: '', text: 'hi', held: '' };
  const hid = require('assert');
  hid.deepStrictEqual(lib.keptRead([{ ...good, extra: 1 }, null, { ...good, text: '' }, { ...good, hive: '../x' }, { ...good, thread: 'a/b' }, { ...good, text: 'x\u202ey' }, { ...good, text: 'x'.repeat(lib.WORDS_MAX + 1) }]), [good]);
  assert.strictEqual(lib.keptRead('no').length, 0);
  assert.strictEqual(lib.keptRead(Array(lib.KEPT_MAX + 5).fill(good)).length, lib.KEPT_MAX);
  console.log('ok kept posts read');
}
{
  // The setup reminder (SETUP-REMIND.md): what a Hive's /api/app says, and when the one notice shows.
  const S = lib.setupState;
  assert.strictEqual(S({ settings: { setup_done: false } }), false, 'setup left before Finish');
  for (const v of [{ settings: { setup_done: true } }, { settings: {} }, { settings: null }, { settings: { setup_done: 'false' } }, { settings: { setup_done: 0 } }])
    assert.strictEqual(S(v), true, 'anything else a Hive says is finished: ' + JSON.stringify(v));
  for (const v of [null, undefined, 'x', [], { app: 1 }, 5]) assert.strictEqual(S(v), null, 'not a Hive\'s answer: ' + JSON.stringify(v));
  const H = 3600 * 1000, now = Date.parse('2026-12-13T12:00:00Z'), R = lib.setupRemind;
  assert.strictEqual(lib.REMIND_AFTER, 24 * H);
  assert.deepStrictEqual(R({}, false, now, false), { since: now, fire: false }, 'first sighting starts the day');
  assert.deepStrictEqual(R({ since: now - 23 * H }, false, now, false), { since: now - 23 * H, fire: false }, '23 hours: not yet');
  assert.deepStrictEqual(R({ since: now - 25 * H }, false, now, false), { since: now - 25 * H, fire: true }, '25 hours: shows');
  assert.deepStrictEqual(R({ since: now - 24 * H }, false, now, false), { since: now - 24 * H, fire: true }, 'a whole day: shows');
  assert.deepStrictEqual(R({ since: now - 25 * H }, false, now, true), { since: now - 25 * H, fire: false }, 'not while a window shows it');
  assert.deepStrictEqual(R({ since: now - 25 * H, reminded: true }, false, now, false), { since: now - 25 * H, fire: false }, 'never twice');
  assert.deepStrictEqual(R({ since: now - 25 * H }, true, now, false), { since: now - 25 * H, fire: false }, 'finished: no notice');
  assert.deepStrictEqual(R({ since: now - 25 * H }, null, now, false), { since: now - 25 * H, fire: false }, 'no answer: no notice');
  assert.deepStrictEqual(R({ since: now + 5 * H }, false, now, false), { since: now, fire: false }, 'a clock that went back starts again');
  for (const bad of ['x', -1, NaN, Infinity]) assert.deepStrictEqual(R({ since: bad }, false, now, false), { since: now, fire: false }, 'a bad mark starts again: ' + bad);
  assert.deepStrictEqual(R({ since: now - 2000 }, false, now, false, 1000), { since: now - 2000, fire: true }, 'the tests shorten the day');
  assert(lib.REMIND_TITLE === 'Your Hive is waiting for you' && /won't come again/.test(lib.REMIND_BODY));
  console.log('ok setup reminder');
}
