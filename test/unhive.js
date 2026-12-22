// node test/unhive.js : the Hive's own uninstaller as a person runs it, keeping by default, on a real Windows PC or Mac
// (a throwaway CI runner only: it installs a Hive with the site's installer, puts a marker file in each thing that
// should stay, then runs the site's uninstaller answering every "Delete ... too?" with Enter and typing delete).
// Passes when the Hive is gone and every marker is in the kept folder, byte for byte. Needs HIVE_APP_REAL=1.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const lib = require('../lib');
const win = process.platform === 'win32', mac = process.platform === 'darwin';
if (process.env.HIVE_APP_REAL !== '1' || !(win || mac)) { console.error('usage: HIVE_APP_REAL=1 node test/unhive.js (Windows or a Mac, a throwaway machine only)'); process.exit(2); }
const SITE = 'https://hivelab.ca';
const home = os.homedir();
const fail = why => { console.log('FAILED unhive ' + process.platform + ': ' + why); process.exit(1); };
const env = () => { const e = { ...process.env }; for (const k of Object.keys(e)) if (k.toLowerCase() === 'psmodulepath') delete e[k]; return e; };
const ps = path.join(process.env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const lima = path.join(home, '.hive/lima-dist/bin/limactl');
const wslList = () => spawnSync('wsl.exe', ['-l', '-q'], { encoding: 'utf8' }).stdout.replace(/\0/g, '');
// sh in the Hive's own system, as the hive user
function inHive(script) {
  const run = `echo ${Buffer.from(script).toString('base64')} | base64 -d | sh`;
  const [file, args] = win ? ['wsl.exe', ['-d', 'Hive', '-u', 'hive', '--', 'sh', '-c', run]]
    : [lima, ['shell', '--workdir', '/', 'hive', 'sudo', '-u', 'hive', '-H', 'sh', '-c', run]];
  return execFileSync(file, args, { encoding: 'utf8', timeout: 120000, env: { ...env(), LIMA_HOME: path.join(home, '.hive/lima') } }).replace(/\0/g, '');
}
// The uninstaller is fetched before the install: the Intel Mac runner can lose name lookups once the Hive is in.
const name = win ? 'uninstall.ps1' : 'uninstall-mac.sh';
const script = path.join(os.tmpdir(), name);
execFileSync('curl', ['-fsSL', '--retry', '3', '-o', script, `${SITE}/${name}`], { stdio: 'inherit' });

const cmd = lib.installCommand(process.platform, process.env, true);
const e = { ...env(), ...cmd.env };
for (const k of cmd.unset || []) delete e[k];
const inst = spawnSync(cmd.file, cmd.args, { env: e, encoding: 'utf8', input: '', timeout: 75 * 60000, maxBuffer: 64 << 20 });
const log = (inst.stdout || '') + (inst.stderr || '');
console.log(log.replace(/\0/g, '').slice(-6000));
if (lib.installResult(inst.status, log.replace(/\0/g, ''), process.platform) !== 'done') fail(`the install did not finish (exit ${inst.status})`);
console.log('ok unhive installed ' + process.platform);

const marker = 'unhive-' + Date.now();
const files = ['projects/unhive/a.txt', 'kb/unhive.md', 'files/unhive.bin'];
inHive(`cd || exit 1; mkdir -p projects/unhive kb files; ${files.map(f => `printf '%s\\n' '${marker} ${f}' > ${f}`).join('; ')}; printf '%s\\n' '{"id":"${marker}","author":"test","text":"${marker}","thread":"${marker}","ts":"2026-01-01T00:00:00Z"}' >> board.jsonl`);
const before = inHive('cd; cat board.jsonl');
if (!before.includes(marker)) fail('could not put the marker in the board');

let out;
if (win) {
  const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `$s = Get-Content -Raw '${script}'; iex $s`],
    { env: env(), encoding: 'utf8', input: '\r\n\r\n\r\ndelete\r\n', timeout: 20 * 60000 });
  out = ((r.stdout || '') + (r.stderr || '')).replace(/\0/g, '');
  console.log(out);
  if (r.status !== 0) fail('the uninstaller ended ' + r.status);
} else {
  // The Mac uninstaller asks on the terminal (/dev/tty), so it gets a real one, from expect.
  const tcl = path.join(os.tmpdir(), 'unhive.exp');
  fs.writeFileSync(tcl, `set timeout 900\nspawn sh ${script}\nexpect {\n  -re {\\[y/N\\] } { send "\\r"; exp_continue }\n  "Type delete to go ahead: " { send "delete\\r"; exp_continue }\n  timeout { exit 9 }\n  eof\n}\nlassign [wait] p s os code\nexit $code\n`);
  const r = spawnSync('expect', [tcl], { env: env(), encoding: 'utf8', timeout: 20 * 60000 });
  out = (r.stdout || '') + (r.stderr || '');
  console.log(out);
  if (r.status !== 0) fail('the uninstaller ended ' + r.status);
}
// Windows PowerShell does not write Read-Host's prompt to a pipe. There the three questions show by what was read:
// the line that introduces them, then three Enters taken before "delete" reaches the last prompt.
if (win) {
  for (const line of ['Press Enter to keep each one', 'Kept: projects, notes and board']) if (!out.includes(line)) fail('not in the output: ' + line);
} else for (const q of ['your projects (projects)', "the Hive's notes (kb)", 'the board: your chats and their files']) if (!out.includes(`Delete ${q}`)) fail('did not ask: ' + q);

if (win) {
  if (/^Hive\r?$/m.test(wslList())) fail('the Hive Linux system is still there');
  if (fs.existsSync(path.join(process.env.LOCALAPPDATA, 'Hive'))) fail('%LOCALAPPDATA%\\Hive is still there');
} else if (fs.existsSync(path.join(home, '.hive'))) fail('~/.hive (the VM) is still there');
const kept = fs.readdirSync(home).filter(n => (win ? /^Hive-kept-\d{8}(-\d+)?$/ : /^hive-kept-\d{8}(-\d+)?$/).test(n));
if (kept.length !== 1) fail('expected one kept folder, found: ' + kept.join(', '));
const dir = path.join(home, kept[0]);
for (const f of files) {
  const got = fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null;
  if (got !== `${marker} ${f}\n`) fail(`${f} is not in ${kept[0]} as it was`);
}
if (!fs.readFileSync(path.join(dir, 'board.jsonl'), 'utf8').includes(marker)) fail('board.jsonl lost the marker post');
console.log(`ok unhive ${process.platform}: Enter at each question kept projects, notes and board in ${kept[0]}, and the Hive is gone`);
