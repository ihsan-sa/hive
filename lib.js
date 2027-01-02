// What differs between the three systems, kept apart from Electron so it can be tested with plain node.
// The app holds no Hive logic of its own: it runs the same installers as the one-line install, and asks the installed
// Hive for its address with `hive open --print`. So a new Hive version needs no new app.
'use strict';
const path = require('path');
const fs = require('fs');

const SITE = process.env.HIVE_SITE || 'https://hivelab.ca';

// WSL stops a system about 15 s after the last wsl.exe on it ends, so the app leaves one running, which outlives the app.
// `start /b` in a hidden cmd.exe is the way that holds the system up and shows nothing: `conhost --headless` ends at once when an
// app with no console starts it (run 52534237009), and wsl.exe started detached puts a black window on the screen (52537977002).
// args are what wsl.exe gets; line is the whole command line, to be passed as it is (a distro's name is WSL_DISTRO, so no % or quote).
// The lock in the Linux home makes a second one end by itself, so app starts don't pile up. cwd is Windows' own folder: a
// process sitting in the app's folder would block its update and removal.
const WSL_STAY = 'command -v flock >/dev/null || exec sleep infinity; exec flock -n ~/.hive-app-keep sleep infinity';
function wslKeep(env, at) {
  const cwd = path.win32.join(env.windir || env.SystemRoot || 'C:\\Windows', 'System32');
  const args = [...at, '--exec', 'sh', '-c', WSL_STAY];
  const line = `"start "" /b "${path.win32.join(cwd, 'wsl.exe')}" ${args.map(a => /^[\w.~-]+$/.test(a) ? a : `"${a}"`).join(' ')}"`;
  return { file: path.win32.join(cwd, 'cmd.exe'), args, line: ['/d', '/s', '/c', line], cwd };
}

// The command that starts the Hive if it's stopped and prints its sign-in address. null: no Hive found on this machine.
function openCommand(platform, env, exists = fs.existsSync, read = p => fs.readFileSync(p, 'utf8')) {
  if (platform === 'win32') {
    // The installer leaves hive.cmd here once the Hive system exists.
    const cmd = path.win32.join(env.LOCALAPPDATA || '', 'Hive', 'bin', 'hive.cmd');
    if (!env.LOCALAPPDATA || !exists(cmd)) return null;
    // The installer's own icon starts a hidden process that keeps the system up; so does the app.
    const keep = wslKeep(env, ['-d', 'Hive', '-u', 'hive']);
    return { file: 'wsl.exe', args: ['-d', 'Hive', '-u', 'hive', '--cd', '~', '--', 'bash', '-lc', 'hive open --print'], env: { WSL_UTF8: '1' }, keep };
  }
  const home = env.HOME || '';
  if (platform === 'darwin') {
    const h = path.posix.join(home, '.hive', 'bin', 'hive');
    // Not `open`: the Mac command's `open` shows the address in the browser and prints nothing. `web` starts the VM and prints it.
    return exists(h) ? { file: h, args: ['web'] } : null;
  }
  // Linux, in this account: the Hive's own home is ~/hive (or HIVE_DIR), with its command inside.
  const dir = env.HIVE_DIR || path.posix.join(home, 'hive');
  const own = path.posix.join(dir, '.local', 'bin', 'hive');
  if (exists(path.posix.join(dir, '.hive-installed')) && exists(own)) {
    // The same surroundings the installer gives the Hive's commands (its in_hive): its own home, its own config, its command first.
    return {
      file: own, args: ['open', '--print'],
      env: { HOME: dir, PATH: path.posix.join(dir, '.local', 'bin') + ':' + (env.PATH || '/usr/local/bin:/usr/bin:/bin'), ...(env.XDG_RUNTIME_DIR ? {} : { XDG_RUNTIME_DIR: '/run/user/' + uid() }) },
      unset: ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'CLAUDE_CONFIG_DIR'],
    };
  }
  // Linux, installed earlier under a user of its own: that account can't be asked without sudo, but its launcher holds the address.
  // The menu entry names it itself (older installs) or starts hive-launch.sh beside it, which does (core dist/get.sh, launcher).
  const data = env.XDG_DATA_HOME || path.posix.join(home, '.local', 'share'), desk = path.posix.join(data, 'applications', 'hive.desktop'), launch = path.posix.join(data, 'hive-launch.sh');
  if (exists(desk)) {
    let m = null;
    try {
      const said = read(desk);
      m = /^Exec=xdg-open (http:\/\/localhost:\d+\/)\s*$/m.exec(said);
      if (!m && said.split(/\r?\n/).includes('Exec=' + launch)) m = /^exec xdg-open (http:\/\/localhost:\d+\/)\s*$/m.exec(read(launch));
    } catch { }
    if (m) return { url: m[1] };
  }
  return null;
}

// Windows: a Hive the person installed earlier with the one line inside a Linux system of their own (Ubuntu in WSL). hive.cmd
// isn't there for it, so the app looks: which Linux systems this account has (from the registry, which starts none of them and
// needs no WSL), then two short questions in each. Nothing runs as root. The scripts hold no quotes: wsl.exe splits its own line.
const wslListCommand = env => ({ file: path.win32.join(env.windir || env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'),
  args: ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss', '/s', '/v', 'DistributionName'] });
const WSL_DISTRO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function wslDistros(text) {
  const names = [...String(text).matchAll(/^\s*DistributionName\s+REG_SZ\s+(.*?)\s*$/gm)].map(m => m[1]);
  return [...new Set(names)].filter(n => WSL_DISTRO.test(n) && !/^(hive$|docker-desktop|rancher-desktop|podman-)/i.test(n)).slice(0, 8);
}
// The accounts the install line makes for a Hive: hive, or the next free one when that is somebody's (core dist/get.sh, other_account).
const WSL_USERS = ['hive', 'myhive', 'myhive-b', 'myhive-c'];
// hive-old: the old Hive (v0.x), by the installer's own marks (get.sh, OLD_PROBE): its program, or its folder when that hasn't been copied yet.
const WSL_ASK = '[ -e $HOME/hive/.hive-installed ] && [ -x $HOME/hive/.local/bin/hive ] && echo hive-own; '
  + `for u in ${WSL_USERS.join(' ')}; do id $u >/dev/null 2>&1 && echo hive-user-$u; done; `
  + 'for b in hive hive-v0; do [ ! -L $HOME/.local/bin/$b ] && grep -aqs hive-standalone-build $HOME/.local/bin/$b && echo hive-old; done; '
  + 'for r in $HOME/hive $HOME/hive-old-*; do [ ! -e $r/.hive-installed ] && [ ! -e $r/.hive-account ] && ! grep -qsx done $r/.hive/v2-import && { [ -e $r/.hive/events.jsonl ] || [ -e $r/.hive/config.json ]; } && echo hive-old; done; exit 0';
const WSL_ASK_USER = '[ -e $HOME/.hive-installed ] && echo hive-installed; exit 0';
const wslAsk = (distro, user) => ({ file: 'wsl.exe', args: ['-d', distro, ...(user ? ['-u', user] : []), '--exec', 'sh', '-c', user ? WSL_ASK_USER : WSL_ASK], env: { WSL_UTF8: '1' } });
// What a question's answer says, by whole lines: a login message or a warning around them says nothing.
const wslSaid = (text, word) => String(text).split(/\r?\n/).some(l => l.trim() === word);
// user '': the Hive in the person's own account there (~/hive); one of WSL_USERS: one with a user of its own.
const validWslHive = w => !!w && typeof w === 'object' && typeof w.distro === 'string' && WSL_DISTRO.test(w.distro) && !/^hive$/i.test(w.distro) && (w.user === '' || WSL_USERS.includes(w.user));
// The same surroundings the installer gives that Hive's commands (its in_hive), as for a Linux account's own Hive above.
const WSL_OPEN_OWN = 'H=$HOME/hive; PATH=$H/.local/bin:$PATH; HOME=$H; : ${XDG_RUNTIME_DIR:=/run/user/$(id -u)}; export HOME PATH XDG_RUNTIME_DIR; unset XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_STATE_HOME CLAUDE_CONFIG_DIR; cd; exec hive open --print';
function wslHiveCommand(env, w) {
  if (!validWslHive(w)) return null;
  const at = ['-d', w.distro, ...(w.user ? ['-u', w.user] : [])];
  return { file: 'wsl.exe', args: [...at, ...(w.user ? ['--cd', '~', '--exec', 'bash', '-lc', 'hive open --print'] : ['--exec', 'sh', '-c', WSL_OPEN_OWN])], env: { WSL_UTF8: '1' }, distro: w.distro,
    keep: wslKeep(env, at) };
}

// Windows: the old Hive (v0.x), a program of its own under Programs, and the folder it worked in. The same test as the installer's
// (core dist/get.ps1, $oldDirs and $oldRoot), so the first screen can say what Install will do to it. Only reads. null: none here.
// pending: an earlier install stopped while moving it, and the next one carries on without asking again.
const OLD_MARK = 'hive-standalone-build';
async function fileHas(file, word) {   // in pieces: the program is tens of MB
  let h; try { h = await fs.promises.open(file, 'r'); } catch { return false; }
  try {
    const b = Buffer.alloc(1 << 20), keep = word.length - 1; let had = 0;
    for (;;) {
      const { bytesRead } = await h.read(b, had, b.length - had, null);
      if (!bytesRead) return false;
      const n = had + bytesRead;
      if (b.subarray(0, n).includes(word, 0, 'latin1')) return true;
      had = Math.min(keep, n); b.copy(b, 0, n - had, n);
    }
  } catch { return false; } finally { await h.close().catch(() => { }); }
}
async function oldHive(env) {
  const local = env.LOCALAPPDATA, home = env.USERPROFILE;
  if (!local || !home) return null;
  const read = f => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim(); } catch { return ''; } };
  let program = false;
  for (const n of ['hive', 'hive-v0']) program = program || await fileHas(path.join(local, 'Programs', n, n + '.exe'), OLD_MARK);
  for (const r of [read(path.join(local, 'Hive', 'old-hive-root')), env.APPDATA ? read(path.join(env.APPDATA, 'hive', 'workspace')) : '', path.join(home, 'hive')]) {
    if (!r || !['events.jsonl', 'config.json'].some(n => fs.existsSync(path.join(r, '.hive', n)))) continue;
    const st = read(path.join(r, '.hive', 'v2-import'));
    if (st !== 'done') return { program, folder: r, pending: st === 'pending' };
  }
  return program ? { program, folder: '', pending: false } : null;
}

// The installer for this system: the same script the site's one line runs. accept: the person pressed "Accept and install".
// user (step 8.2): another Hive on this computer, with a user of its own, to set up or repair (HIVE_USER); the caller has
// checked the name (hiveUserName). Windows and the Mac pass it to their installer, which runs as root in the Hive system;
// Linux runs the root install through pkexec, which clears the environment, so each value goes through env.
// checkin: the first screen's "Tell Hive's makers how far setup gets" box (SETUP-STARTED.md), true or false; anything else
// (an install from the Hives screen or a Repair after a relaunch, which never showed the box) passes nothing, and the
// installer then keeps what the Hive already has. Nothing also means the app's own environment's HIVE_SETUP_CHECKIN goes.
function installCommand(platform, env, accept, key, user, checkin) {
  const cmd = installCommandFor(platform, env, accept, key, user, checkin);
  if (typeof checkin !== 'boolean') cmd.unset = [...(cmd.unset || []), 'HIVE_SETUP_CHECKIN'];
  return cmd;
}
function installCommandFor(platform, env, accept, key, user, checkin) {
  const add = { HIVE_REPORT: env.HIVE_REPORT || '0', HIVE_FROM_APP: '1' };
  if (typeof checkin === 'boolean') add.HIVE_SETUP_CHECKIN = checkin ? '1' : '0';
  if (user != null && !/^[a-z][a-z0-9-]{0,20}$/.test(String(user))) throw new Error('bad Hive user');
  if (user) add.HIVE_USER = String(user);
  if (accept) add.HIVE_ACCEPT = '1';
  // The app's own public key, for the installer to pin as root (signed from the start, step 2); today's installers ignore it.
  if (key && /^[A-Za-z0-9_-]{87}$/.test(key)) add.HIVE_APP_KEY = key;
  if (platform === 'win32') {
    const ps = path.win32.join(env.windir || env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    // On an ARM PC this app runs translated, and Windows tells a translated program (and what it starts) that the chip is an Intel one.
    // The installer picks the Hive's Linux system by that, so it is told the machine's own answer, which Windows keeps here.
    const chip = "$a = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment' -ErrorAction SilentlyContinue).PROCESSOR_ARCHITECTURE; if ($a) { $env:PROCESSOR_ARCHITECTURE = $a }; ";
    return { file: ps, args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', chip + `try { $s = irm ${SITE}/install.ps1 } catch { Write-Host "Couldn't reach ${SITE}. Check the internet connection, then try again."; exit 1 }; iex $s`], env: add,
      // Started from PowerShell 7, the app would hand Windows' own PowerShell the newer one's module folders, and it then can't find its own commands (Get-FileHash).
      unset: ['PSModulePath'] };
  }
  // To a file first: a failed curl piped into sh looks like success.
  const get = name => `f=$(mktemp) && curl -fsSL ${SITE}/${name} -o "$f" || { echo "Couldn't reach ${SITE}. Check the internet connection, then try again."; exit 1; }; `;
  if (platform === 'darwin') {
    if (user) return { file: '/bin/sh', args: ['-c', get('install-mac.sh') + 'sh "$f"; c=$?; rm -f "$f"; exit $c'], env: { ...add, HIVE_MAC_TEST: '1' } };
    // The Mac install is still a test build, and says so unless told the person knows. The app's first screen says it.
    return { file: '/bin/sh', args: ['-c', diskCheck() + get('install-mac.sh') + 'sh "$f"; c=$?; rm -f "$f"; exit $c'], env: { ...add, HIVE_MAC_TEST: '1' } };
  }
  if (user) {
    // Root downloads the installer itself; the one prompt is pkexec's. Only curl is needed first: root's installer adds the rest.
    const vars = Object.entries({ ...add, HIVE_NO_LAUNCHER: '1' }).map(([k, v]) => k + '=' + v);
    const script = 'command -v curl >/dev/null 2>&1 || { echo "The Hive needs curl first. Open a terminal and run:  sudo apt install curl"; exit 1; }; ' + get('install.sh') + 'sh "$f"; c=$?; rm -f "$f"; exit $c';
    return { file: 'pkexec', args: ['/usr/bin/env', ...vars, '/bin/sh', '-c', script], env: {} };
  }
  // Linux: in this account, which needs no password. The launcher icon is the app itself, so the installer's own is skipped.
  // The installer can't add what it needs (no sudo), and a missing curl would read as "no internet": say what to do instead.
  const need = 'm=""; for t in curl git python3; do command -v $t >/dev/null 2>&1 || m="$m $t"; done; [ -z "$m" ] || { echo "The Hive needs these first:$m"; echo "Open a terminal and run:  sudo apt install$m"; echo "(on Fedora: sudo dnf install$m). Then press Try again."; exit 1; }; ';
  return { file: '/bin/sh', args: ['-c', need + get('install.sh') + 'sh "$f" --this-account; c=$?; rm -f "$f"; exit $c'], env: { ...add, HIVE_NO_LAUNCHER: '1' } };
}

// The Mac install needs about 15 GB free in the home folder; said in plain words before anything is downloaded.
// HIVE_MIN_FREE_GB changes the number (the tests use it).
function diskCheck() {
  return 'need=${HIVE_MIN_FREE_GB:-15}; free=$(df -Pk "$HOME" 2>/dev/null | awk \'NR==2{print int($4/1048576)}\'); '
    + 'if [ ! -d "$HOME/.hive/lima/hive" ] && [ -n "$free" ] && [ "$free" -lt "$need" ]; then echo "There is not enough free disk space for the Hive: it needs about $need GB and this Mac has $free GB free."; echo "Free up some space (empty the Bin, remove large files), then press Try again."; exit 1; fi; ';
}

// Windows' installer on virtualization (core/dist/get.ps1). off: the PC says it's off, before anything was downloaded.
// start: WSL couldn't start a virtual machine, so it is that or a Windows feature.
function virtNote(text) {
  return /Virtualization is turned off on this PC/.test(text) ? 'off' : /Windows can't start the Hive's system/.test(text) ? 'start' : '';
}

// What the installer's output and exit code mean for the screen.
//   done: installed. accept: it showed its warning and wants a yes. restart: Windows must restart first. failed: anything else.
//   virt: this PC can't start a virtual machine; virtNote says which of Windows' installer's two stops it was.
function installResult(code, text, platform) {
  // Windows' installer ends with code 0 whatever happened, so the words decide.
  if (/HIVE_ACCEPT=1/.test(text) && /nothing changed/i.test(text)) return 'accept';
  if (/Restart Windows, then/i.test(text)) return 'restart';
  if (virtNote(text)) return 'virt';
  // ... and on Windows only its last line says it got to the end (a repair that stopped must not read as done).
  if (platform === 'win32') return /The Hive is installed/.test(text) ? 'done' : 'failed';
  if (code === 0) return 'done';
  return 'failed';
}

// Step 8.4: remove one Hive with the site's own uninstaller (DESIGN-many-hives.md, "Removing a Hive keeps what you pick").
// Its projects, notes and board are copied or moved out to hive-kept-DATE in the person's home first (Hive-kept-DATE on
// Windows), and the uninstallers delete nothing if that fails. HIVE_CONFIRM is the name the person typed: it stands in for
// "Type delete", which needs a terminal, and the uninstaller changes nothing unless it is this Hive's name.
const KEEP_ALL = 'projects,notes,board';
function removeCommand(platform, env, user) {
  if (!/^[a-z][a-z0-9-]{0,20}$/.test(String(user || ''))) throw new Error('bad Hive user');
  const add = { HIVE_USER: String(user), HIVE_KEEP: KEEP_ALL, HIVE_CONFIRM: String(user), HIVE_FROM_APP: '1' };
  if (platform === 'win32') {
    const ps = path.win32.join(env.windir || env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { file: ps, args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `try { $s = irm ${SITE}/uninstall.ps1 } catch { Write-Host "Couldn't reach ${SITE}. Check the internet connection, then try again."; exit 1 }; iex $s`], env: add, unset: ['PSModulePath'] };
  }
  const get = name => `f=$(mktemp) && curl -fsSL ${SITE}/${name} -o "$f" || { echo "Couldn't reach ${SITE}. Check the internet connection, then try again."; exit 1; }; `;
  if (platform === 'darwin') return { file: '/bin/sh', args: ['-c', get('uninstall-mac.sh') + 'sh "$f"; c=$?; rm -f "$f"; exit $c'], env: add };
  // Linux: root's uninstaller, through the one admin prompt; pkexec tells it who asked (PKEXEC_UID), whose home gets what stays.
  const vars = Object.entries(add).map(([k, v]) => k + '=' + v);
  return { file: 'pkexec', args: ['/usr/bin/env', ...vars, '/bin/sh', '-c', get('uninstall.sh') + 'sh "$f"; c=$?; rm -f "$f"; exit $c'], env: {} };
}
// How a removal ended: { ok, kept } where kept is the folder that holds what stayed (or null), or { ok: false, why }.
// Windows' uninstaller ends with code 0 whatever happened, so its words decide; "Removed" is printed only once the Hive went.
function removeResult(code, text) {
  const t = plain(String(text || ''));
  // The last such line: the uninstaller prints its own at the end, after anything the Hive's own files could have printed.
  const kept = ([...t.matchAll(/^Kept in (.+): [a-z ,]+\.\s*$/gm)].pop() || [])[1] || null;
  // "Removed" when other Hives stay; on the Mac, removing the last one takes the VM too and ends "gone from this Mac".
  if (code === 0 && /^(Removed\b|The Hive is gone from this Mac\.)/m.test(t)) return { ok: true, kept };
  if (code === 126 || code === 127) return { ok: false, why: 'Nothing changed: the admin prompt was closed.' };
  const last = t.split(/\r?\n/).map(l => l.trim()).filter(Boolean).pop() || '';
  return { ok: false, why: (last.replace(/^hive: /, '') || "The uninstaller stopped") + (kept ? ' Kept in ' + kept + '.' : '') };
}

// Review row 49: the only folder Open folder may open after a removal is one the uninstallers make: hive-kept-DATE (Hive-kept-DATE
// on Windows) right in the person's home. Anything else the output named is ignored (main also checks it is a real folder).
function keptPath(p, home, platform) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (typeof p !== 'string' || !p || !home || !P.isAbsolute(p) || /[\u0000-\u001f]/.test(p)) return null;
  const n = P.normalize(p);
  const same = (a, b) => platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  if (!same(P.dirname(n), P.normalize(home).replace(/[\\/]+$/, '')) || !/^[Hh]ive-kept-[0-9]{8}(-[0-9]{1,4})?$/.test(P.basename(n))) return null;
  return n;
}
// Review row 52: the user names the app's install and remove take (hiveUserName's shape). A Hive made outside the app can
// have another (with _, or longer); it is listed and opens, but its Repair and Remove are the terminal's.
const manageable = u => /^[a-z][a-z0-9-]{0,20}$/.test(String(u || ''));

// The first http address in what `hive open --print` said, and only a local one: the window must never be sent elsewhere.
// A Mac's VM can show Running while its ssh refuses every connection (Intel CI, runs 46252262867 and 46253581330, after the
// Hive had opened fine minutes before), so `hive web` fails at once. A restart of the VM brings ssh back, as the Mac installer
// already does after an install (core dist/get-mac.sh).
function vmSshDown(platform, text) {
  return platform === 'darwin' && /ssh: connect to host \S+ port \d+: Connection refused/.test(String(text));
}
function localUrl(text) {
  for (const line of String(text).split(/\r?\n/)) {
    const l = line.trim();
    if (isLocal(l)) return l;
  }
  return null;
}
// "localhost" can mean two addresses, and the Hive listens on one of them (127.0.0.1). The window would try the other (::1) first,
// where another account's program could sit and pass the proof question on to the real Hive. So the app only ever uses the one the Hive holds.
function pin(u) {
  try { const x = new URL(u); if (x.hostname === 'localhost' || x.hostname === '[::1]') x.hostname = '127.0.0.1'; return x.href; } catch { return u; }
}
function isLocal(u) {
  try { const x = new URL(u); return x.protocol === 'http:' && (x.hostname === 'localhost' || x.hostname === '127.0.0.1'); } catch { return false; }
}
// The address carries the key after its #. Before the window is sent there, whatever answers on that port has to show it
// already holds the key: it is asked for a mark only the key can make, for a question made up this moment and for this port
// (so an answer fetched from a Hive on another port doesn't fit). Another program on the port can't make it, and is never sent the key.
function proofAsk(url, nonce) {
  const u = new URL(url), key = u.hash.slice(1);
  if (!key) return null;   // no key in the address: nothing to guard
  return { ask: `${u.origin}/api/proof?n=${nonce}`, want: require('crypto').createHmac('sha256', key).update(`proof:${u.port}:${nonce}`).digest('hex') };
}
function proofOk(want, got) {
  const a = Buffer.from(String(want)), b = Buffer.from(String(got).trim());
  return a.length === b.length && require('crypto').timingSafeEqual(a, b);
}
// Same app (same host and port) as the Hive's address: such links stay in the window, all others go to the browser.
function sameApp(u, base) {
  try { return isLocal(u) && new URL(u).port === new URL(base).port; } catch { return false; }
}
// The address is the key to the Hive, so it never goes on the screen or in a log.
function redact(text) {
  return String(text)
    .replace(/(https?:\/\/[^\s\/#]+\/login\/?#)\S+/g, '$1…')
    .replace(/(hive:\/\/[^\s\/#]+\/?#)\S+/gi, '$1…')
    .replace(/((?:key|token|secret|password|authorization)["']?\s*[:=]\s*(?:bearer\s+)?["']?)[A-Za-z0-9_\-.~+\/]{8,}=*/gi, '$1…');
}
// Installers draw progress with carriage returns and colour codes; the screen wants plain lines.
// A line redrawn in place (a download's progress bar) keeps only its last drawing.
// The step an installer is on, from what it printed last: { n, of, name }, or null when this text names none.
// Windows and Linux (get.ps1 Step, get.sh step) print "[2/5] Name " when a step starts, then dots on the same line, and end the line
// only when the step does; so the last, unfinished line counts too. The Mac's script has no numbers: its three long parts are known by their first words.
const MAC_STEPS = [[/^Getting Lima\b/, 'Getting Lima, which runs the Linux VM'], [/^Making the Linux VM\b/, 'Making the Linux VM'], [/^Installing the Hive in the VM\b/, 'Installing the Hive in the VM']];
function installStep(text) {
  for (const l of plain(text).split(/[\r\n]+/).reverse()) {
    const m = /^\[(\d{1,2})\/(\d{1,2})\] (\S.*?)(?= \.| {2}|\s*$)/.exec(l);
    if (m && +m[1] >= 1 && +m[1] <= +m[2]) return { n: +m[1], of: +m[2], name: redact(m[3]).slice(0, 100) };
    const k = MAC_STEPS.find(s => s[0].test(l));
    if (k) return { n: 0, of: 0, name: k[1] };
  }
  return null;
}
function plain(text) { return String(text).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[^\n\r]*\r(?!\n)/g, ''); }
function uid() { try { return require('os').userInfo().uid; } catch { return 1000; } }

// Windows and Linux have no View menu: these keys do what it would, and the Hives menu's keys. input: Electron's before-input-event data.
function shortcut(i) {
  if (!i || i.type !== 'keyDown' || i.alt) return null;
  if (i.key === 'F5') return 'reload';
  if (!(i.control || i.meta)) return null;
  const k = String(i.key).toLowerCase();
  // The Hives menu's keys (a page's keys don't reach the menu bar): Ctrl+1..9 shows a Hive, Ctrl+Shift+N opens a window.
  if (/^[1-9]$/.test(k) && !i.shift) return 'hive:' + k;
  if (k === 'n' && i.shift) return 'newWindow';
  if (k === 'r') return 'reload';
  if (k === '=' || k === '+') return 'zoomIn';
  if (k === '-' || k === '_') return 'zoomOut';
  if (k === '0') return 'zoomReset';
  return null;
}

// A saved window rectangle, if it is sane and still on a screen (a monitor may have been unplugged since); otherwise null.
function windowState(saved, displays) {
  if (!saved || typeof saved !== 'object') return null;
  const n = k => Number.isFinite(saved[k]) ? Math.round(saved[k]) : null;
  const w = n('width'), h = n('height'), x = n('x'), y = n('y');
  if (w === null || h === null || w < 380 || h < 500 || w > 10000 || h > 10000) return null;
  const out = { width: w, height: h };
  if (x !== null && y !== null) {
    // At least a 100 x 50 piece of it must lie on some screen, or the person couldn't reach it.
    const on = (displays || []).some(d => Math.min(x + w, d.x + d.width) - Math.max(x, d.x) >= 100 && Math.min(y + h, d.y + d.height) - Math.max(y, d.y) >= 50);
    if (on) { out.x = x; out.y = y; }
  }
  if (saved.maximized === true) out.maximized = true;
  return out;
}

// Where a new window goes: step px down and right of the front window f, made smaller so it still fits the screen's work
// area wa (a window as big as the screen would be pushed straight back on top of the first, run 46288611203). If even the
// smallest window (380 x 500) can't fit there, it starts again at the work area's corner.
function nextWindow(f, wa, step = 28) {
  const x = f.x + step, y = f.y + step;
  if (!wa) return { x, y, width: f.width, height: f.height };
  const width = Math.min(f.width, wa.x + wa.width - x), height = Math.min(f.height, wa.y + wa.height - y);
  if (width >= 380 && height >= 500) return { x, y, width, height };
  return { x: wa.x, y: wa.y, width: Math.min(f.width, wa.width), height: Math.min(f.height, wa.height) };
}

// The app's own log (in its data folder): redacted lines, one file kept as .1 once it passes max bytes.
function appendLog(file, text, max = 1000000) {
  const fs = require('fs');
  try {
    try { if (fs.statSync(file).size > max) fs.renameSync(file, file + '.1'); } catch { }
    fs.appendFileSync(file, new Date().toISOString() + ' ' + redact(String(text)).replace(/\s*\n\s*/g, ' | ').slice(0, 4000) + '\n');
  } catch { }
}
function tailLog(file, bytes = 20000) {
  try { const b = require('fs').readFileSync(file, 'utf8'); return b.slice(-bytes); } catch { return ''; }
}

// Where a download goes: the folder, the file's own name (no path parts, nothing hidden), and "name (1).ext" if that exists.
function downloadPath(dir, name, exists) {
  const path = require('path');
  let base = path.basename(String(name || '').replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').trim() || 'download';
  const ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
  let out = path.join(dir, base);
  for (let i = 1; exists(out) && i < 1000; i++) out = path.join(dir, `${stem} (${i})${ext}`);
  return out;
}

// The site says which app is current in /app-version.json ({"version": "1.2.3"}). Returns that version when it is newer than
// this app's, else null (a missing, odd or older file says nothing). Only plain x.y.z numbers count on the site's side.
// The site must serve the file itself with a 200: a redirect reads as no file.
function newerApp(mine, text) {
  let v; try { v = JSON.parse(String(text)).version; } catch { return null; }
  const num = x => /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(String(x)) ? String(x).split('.').map(Number) : null;
  const a = num(String(mine).replace(/-.*$/, '')), b = num(v);   // a test build (1.2.0-beta.1) compares as 1.2.0
  if (!a || !b) return null;
  for (let i = 0; i < 3; i++) if (b[i] !== a[i]) return b[i] > a[i] ? v : null;
  return null;
}
// The setup reminder (SETUP-REMIND.md): one notice, once, for this computer's Hive when its setup was left before Finish.
// setupState reads the Hive's /api/app: false only when its settings say setup_done is exactly false (a fresh install's mark,
// core install.sh), true for anything else a Hive says (finished, no settings, an older Hive the dash reads as finished), and
// null for an answer that isn't the Hive's (no settings key at all: not signed in, or not a Hive).
const REMIND_AFTER = 24 * 3600 * 1000;
function setupState(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || !('settings' in v)) return null;
  const s = v.settings;
  return !(s && typeof s === 'object' && s.setup_done === false);
}
// One look: st is what the app keeps ({since: when it first saw setup left, reminded}), setup what setupState said, looking
// whether a focused, unminimized window shows that Hive. Returns the since to keep (the first sighting; a clock that went back
// starts it again) and whether to show the notice now. Never fires twice, never before a whole `after` of setup left.
function setupRemind(st, setup, now, looking, after = REMIND_AFTER) {
  const kept = Number.isFinite(st && st.since) && st.since > 0 ? st.since : 0;
  if ((st && st.reminded) || setup !== false) return { since: kept, fire: false };
  const since = kept && kept <= now ? kept : now;
  return { since, fire: now - since >= after && !looking };
}
const REMIND_TITLE = 'Your Hive is waiting for you';
const REMIND_BODY = "Your Hive's setup isn't finished yet. Click to pick up where you left off. This note won't come again.";
// The page's #update part says how to update on each system; the update notice opens there.
// How the app's first screen ended, as the address the app asks once (main.js firstEnded): one of six words, nothing else.
// found: the Hive already in the person's own WSL was opened. left: the app was gone with the screen still up (a shutdown), said by the next launch.
const FIRST_ENDS = ['install', 'connect', 'notnow', 'closed', 'left', 'found'];
const firstScreenUrl = how => FIRST_ENDS.includes(how) ? SITE + '/app-first/' + how : null;
// An install that stopped for a Windows restart, or for virtualization, carries on by itself at the next start (main.js, open). saved: what was
// kept when the installer said so, { at, up, n, accept, checkin, and for virtualization virt and skip }: the time, the computer's uptime in seconds and how often it has carried on.
//   go: the computer has restarted since. wait: it hasn't (Windows' Shut down can keep the system's state, and its uptime runs on).
//   '': nothing kept, kept over 14 days, or already carried on twice, so the first screen comes back instead of a loop of installs.
const RESTART_DAYS = 14, RESTART_TRIES = 2;
function afterRestart(saved, now, up) {
  if (!saved || !Number.isFinite(saved.at) || !Number.isFinite(saved.up) || now - saved.at > RESTART_DAYS * 86400000 || (saved.n || 0) >= RESTART_TRIES) return '';
  return up < saved.up || now - up * 1000 > saved.at ? 'go' : 'wait';
}
// How an install the app ran ended, as the address the app asks once per run (main.js installRun): installResult's four
// words and nothing else. The app runs installers with HIVE_REPORT=0, so without this a stop after the first screen is silent.
const INSTALL_ENDS = ['done', 'failed', 'accept', 'restart'];
const installEndUrl = how => INSTALL_ENDS.includes(how) ? SITE + '/app-install/' + how : null;
// How the first open after an install the app ran ended (SETUP-STARTED.md part A): the Hive's page loaded, or the "didn't
// start" screen. Two words and nothing else, asked once; a stall before the setup page loads shows here and nowhere else.
const OPEN_ENDS = ['shown', 'nostart'];
const openEndUrl = how => OPEN_ENDS.includes(how) ? SITE + '/app-open/' + how : null;
const downloadPage = part => SITE + '/download' + (part ? '#' + part : '');

// The right-click menu: with no menu Electron shows none, so selected text, a sign-in link or a box couldn't be copied with the mouse.
// Returns the items to show for a context-menu event's params: 'copyLink' for a web link, the edit roles for a box, 'copy' for selected text.
function contextItems(p) {
  const out = [];
  if (/^https?:\/\//i.test(p.linkURL || '')) out.push('copyLink');
  if (p.isEditable) out.push('cut', 'copy', 'paste', 'selectAll');
  else if ((p.selectionText || '').trim()) out.push('copy');
  return out;
}


// ---- Many Hives (DESIGN-many-hives.md, step 1): plain logic, not used by main.js yet. ----

// Where a Hive may live. https anywhere; plain http only on a literal loopback address (127.0.0.0/8 or ::1), since
// on any other network the key and the cookie would cross it in the clear. No user:password@ in the address.
// Returns { ok, url, why }: url is the address cut to what is stored (origin and path, no query, no #key).
function addressRule(text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { return { ok: false, why: "That isn't a web address." }; }
  if (u.username || u.password) return { ok: false, why: 'An address with a name and password in it is not accepted.' };
  if (!u.hostname) return { ok: false, why: "That isn't a web address." };
  if (u.protocol === 'http:') {
    if (!loopbackHost(u.hostname)) return { ok: false, why: 'Plain http is only for this computer (127.0.0.1). Use the https:// address.' };
  } else if (u.protocol !== 'https:') return { ok: false, why: 'Only https:// addresses (or http:// on this computer).' };
  u.hash = ''; u.search = '';
  if (/\/login\/?$/.test(u.pathname)) u.pathname = '/';
  return { ok: true, url: u.href };
}
function loopbackHost(h) {
  if (h === '[::1]') return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  return !!m && m.slice(1).every(x => Number(x) <= 255);
}
// Same Hive: the same scheme, host and port as the Hive's own address, exactly (no subdomains, no other port).
function sameHive(u, base) {
  try { return new URL(u).origin === new URL(base).origin; } catch { return false; }
}
// A Hive's id: 16 random hex, never one already used.
function newId(used = [], rand = n => require('crypto').randomBytes(n)) {
  const seen = new Set(used);
  for (let i = 0; i < 100; i++) { const id = rand(8).toString('hex'); if (/^[a-f0-9]{16}$/.test(id) && !seen.has(id)) return id; }
  throw new Error('no free id');
}
// The Linux user name for a new local Hive: lower-case letters, digits and -, starting with a letter, at most 21
// long, not a name the system already uses or keeps for itself. Returns null when it's fine, else why not.
const RESERVED_USERS = new Set(['root', 'daemon', 'bin', 'sys', 'sync', 'games', 'man', 'lp', 'mail', 'news', 'uucp', 'proxy',
  'www-data', 'backup', 'list', 'irc', 'gnats', 'nobody', 'nogroup', 'messagebus', 'syslog', 'ubuntu', 'admin', 'sudo', 'lima', 'docker']);
function hiveUserName(name, taken = []) {
  const n = String(name);
  if (!/^[a-z][a-z0-9-]{0,20}$/.test(n)) return 'Use lower-case letters, digits and -, starting with a letter, at most 21 long.';
  if (n.endsWith('-')) return "It can't end with -.";
  if (RESERVED_USERS.has(n) || /^systemd-/.test(n)) return 'That name belongs to the system.';
  if (taken.includes(n)) return 'There is already a user with that name.';
  return null;
}
// One saved Hive, or null if it can't be trusted. Unknown fields are kept, so an older app keeps what a newer one wrote.
function validHive(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h)) return null;
  if (typeof h.id !== 'string' || !/^[a-f0-9]{16}$/.test(h.id)) return null;
  const name = typeof h.name === 'string' ? h.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) : '';
  const out = { ...h, name };
  if (h.kind === 'remote') {
    const a = addressRule(h.url);
    if (!a.ok) return null;
    out.url = a.url;
    if (!name) out.name = new URL(a.url).hostname;
    // Its sign-in gate (step 6), kept only in the one form the app reads; any other gate field is dropped.
    if (h.hive !== undefined && !(typeof h.hive === 'string' && HIVE_ID.test(h.hive))) delete out.hive;   // its id, from a pin link root answered
    if (h.gate !== undefined) { const g = require('./gate').validGate(h.gate); if (g) out.gate = g; else delete out.gate; }
  } else if (h.kind === 'local') {
    if (typeof h.user !== 'string' || !/^[a-z_][a-z0-9_-]{0,31}$/.test(h.user)) return null;
    if (!name) out.name = h.user === 'hive' ? 'Hive' : h.user;
  } else return null;
  out.order = Number.isFinite(h.order) ? h.order : 0;
  if (h.lastOpened !== undefined && !Number.isFinite(h.lastOpened)) delete out.lastOpened;
  return out;
}
// hives.json as read. A missing file means the first run (only the local Hive); a file that can't be read gives
// { error } and an empty list, and the caller keeps the file rather than writing over it.
function parseHives(text) {
  if (text === null || text === undefined) return { v: 1, hives: [], extra: {} };
  let d;
  try { d = JSON.parse(String(text)); } catch { return { v: 1, hives: [], extra: {}, error: "The list of Hives couldn't be read." }; }
  if (!d || typeof d !== 'object' || !Array.isArray(d.hives)) return { v: 1, hives: [], extra: {}, error: "The list of Hives couldn't be read." };
  if (d.v !== 1) return { v: d.v, hives: [], extra: {}, error: 'The list of Hives was written by a newer app. Update the app to see it.' };
  const { v, hives, ...extra } = d;
  const ids = new Set(), list = [];
  let dropped = 0;
  for (const h of hives) { const x = validHive(h); if (!x || ids.has(x.id)) { dropped++; continue; } ids.add(x.id); list.push(x); }
  list.sort((a, b) => a.order - b.order);
  return { v: 1, hives: list, extra, dropped };
}
// `hive-admin list --json` as the manager reads it (run as root in the Hive system): the Hives there, each with its user,
// home, port, version, state, update state and memory use (mem, bytes), and the system's own memory (system: total and
// available bytes; on the Mac and Windows the VM's). Anything malformed is dropped rather than shown; a newer format says so.
const ADMIN_STATES = new Set(['running', 'stopped', 'installing']);
function parseAdminList(text) {
  let d;
  try { d = JSON.parse(String(text)); } catch { return { hives: [], error: "The Hive system's list of Hives couldn't be read." }; }
  if (!d || typeof d !== 'object' || !Array.isArray(d.hives)) return { hives: [], error: "The Hive system's list of Hives couldn't be read." };
  if (d.v !== 1) return { hives: [], error: 'The Hive system is newer than this app. Update the app to manage its Hives.' };
  const str = v => (typeof v === 'string' && v.length < 2000 ? v : null);
  const bytes = v => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  const seen = new Set(), hives = [];
  let dropped = 0;
  for (const h of d.hives) {
    if (!h || typeof h !== 'object' || typeof h.user !== 'string' || !/^[a-z_][a-z0-9_-]{0,31}$/.test(h.user) || seen.has(h.user)
      || typeof h.home !== 'string' || !h.home.startsWith('/')) { dropped++; continue; }
    seen.add(h.user);
    const u = h.update && typeof h.update === 'object' ? h.update : {};
    hives.push({
      user: h.user, home: h.home,
      port: Number.isInteger(h.port) && h.port > 0 && h.port < 65536 ? h.port : null,
      version: str(h.version),
      state: ADMIN_STATES.has(h.state) ? h.state : 'unknown',
      mem: bytes(h.mem), ...(Number.isInteger(h.uid) && h.uid >= 0 ? { uid: h.uid } : {}),
      update: { tag: str(u.tag), newest: str(u.newest), failed: Array.isArray(u.failed) ? u.failed.map(str).filter(Boolean) : [],
        error: str(u.error), checked: Number.isFinite(u.checked) ? u.checked : null },
    });
  }
  const sys = d.system && typeof d.system === 'object' ? d.system : null;
  const system = sys && bytes(sys.total) && bytes(sys.available) !== null && sys.available <= sys.total ? { total: sys.total, available: sys.available } : null;
  return { hives, dropped, system };
}
// Step 8.5, Windows' Open folder: run as that Hive's user in its Linux system with its home as $1, this writes a tar of its
// projects to stdout: files and folders only (no links, which could point anywhere), without node_modules, .git or .env files.
const FOLDER_SCRIPT = 'cd "$1" && [ -d projects ] && find projects \\( -name node_modules -o -name .git -o -name ".env*" \\) -prune -o \\( -type f -o -type d \\) -print0 | tar --null --no-recursion -T - -cf -';
// Memory as the manager says it: "312 MB", "1.4 GB"; nothing known says nothing.
function memText(b) {
  if (!Number.isSafeInteger(b) || b < 0) return '';
  if (b < 1e9) return Math.max(1, Math.round(b / 1e6)) + ' MB';
  return (b / 1e9).toFixed(1).replace(/\.0$/, '') + ' GB';
}
// Linux: what a Hive's user slice holds now (the same file hive-admin reads; the cgroup tree is readable by anyone).
// The Hive in this account shares the person's own slice, so it has no figure of its own.
function cgroupMem(root, uid, read) {
  if (!Number.isInteger(uid) || uid < 0) return null;
  const t = read(path.posix.join(root, 'user.slice', 'user-' + uid + '.slice', 'memory.current'));
  return /^\d{1,15}\s*$/.test(t || '') ? Number(t) : null;
}
// Root's tool in the Hive system (core's install.sh writes it): how the app asks it. Windows and the Mac reach root in
// their Linux system with no prompt (wsl -u root; the VM's own user has sudo). On Linux root means the system's admin
// prompt, so the list there is read without it (linuxHives) and only changes ask.
const ADMIN_TOOL = '/usr/local/sbin/hive-admin';   // its name in every public release (core's own tree calls it h2-admin)
function adminCommand(platform, env, args) {
  if (platform === 'win32') return { file: 'wsl.exe', args: ['-d', 'Hive', '-u', 'root', '--exec', ADMIN_TOOL, ...args], env: { WSL_UTF8: '1' } };
  const home = env.HOME || '';
  if (platform === 'darwin') return { file: path.posix.join(home, '.hive', 'lima-dist', 'bin', 'limactl'), args: ['shell', '--workdir', '/', 'hive', 'sudo', ADMIN_TOOL, ...args], env: { LIMA_HOME: path.posix.join(home, '.hive', 'lima') } };
  return { file: 'pkexec', args: [ADMIN_TOOL, ...args] };
}
// Why `hive-admin stop|start USER` didn't: the admin prompt closed (pkexec 126/127), or what root's tool said, in words.
function powerWhy(verb, user, code, text) {
  if (code === 126 || code === 127) return 'Nothing changed: the admin prompt was closed.';
  const t = plain(String(text || ''));
  if (/still installing/.test(t)) return user + ' is still installing; wait for it to finish.';
  if (/not a Hive here/.test(t)) return user + ' is not a Hive on this computer.';
  return "Couldn't " + verb + ' ' + user + (/usage|unknown/i.test(t) ? ': its Hive system is older than this app; repair it first.' : '.');
}
// Linux, with no prompt: the port list (root writes it, anyone may read it) names each Hive with a user of its own and its
// port, the passwd file gives its home, and own is the Hive installed in this account (~/hive), when there is one. In the
// shape `hive-admin list --json` prints, so the same parser checks it; nothing here says whether a Hive runs (main asks its port).
function linuxHives(ports, passwd, own, herePort) {
  const homes = new Map(), uids = new Map();
  for (const l of String(passwd || '').split('\n')) { const w = l.split(':'); if (w.length >= 6) { homes.set(w[0], w[5]); if (/^\d+$/.test(w[2])) uids.set(w[0], Number(w[2])); } }
  const list = [];
  for (const l of String(ports || '').split('\n')) {
    const w = l.trim().split(/\s+/);
    if (w.length === 2 && /^[0-9]{1,5}$/.test(w[1]) && homes.has(w[0]) && !(own && w[0] === own.user)) list.push({ user: w[0], home: homes.get(w[0]), port: Number(w[1]), state: 'unknown', ...(uids.has(w[0]) ? { uid: uids.get(w[0]) } : {}) });
  }
  const r = parseAdminList(JSON.stringify({ v: 1, hives: list }));
  // Review row 50: a Hive with a user of its own that this app opens (its launcher's address, herePort) is this app's Hive too.
  if (!own && Number.isInteger(herePort)) for (const h of r.hives) if (h.port === herePort) { h.here = true; break; }
  // The Hive in this account is listed whatever the login name looks like (review row 56: j.smith is a login name but not a
  // Hive user name); a name the list can't show plainly reads "this account".
  if (own) {
    const name = String(own.user || '');
    r.hives.unshift({ user: /^[A-Za-z0-9._][A-Za-z0-9._-]{0,31}$/.test(name) ? name : 'this account', home: String(own.home || ''),
      port: Number.isInteger(own.port) && own.port > 0 && own.port < 65536 ? own.port : null, version: null, state: 'unknown', mem: null, here: true,
      update: { tag: null, newest: null, failed: [], error: null, checked: null } });
  }
  return r;
}
// Linux: the user of the Hive this app opens by its launcher's address (a user of its own), for the one question root's tool
// answers with its sign-in and for the line the person can run instead. An install with no port list is the first one: hive.
function launcherUser(ports, passwd, url) {
  let port = null; try { port = Number(new URL(url).port) || null; } catch { }
  const h = linuxHives(ports, passwd, null, port).hives.find(x => x.here);
  return h ? h.user : 'hive';
}
// Where a local Hive's files are, as the person's own computer names them (DESIGN-many-hives.md, "Where a Hive's
// projects live"): inside the Hive WSL system on Windows, its home on Linux. The Mac shares no folder with its VM, so
// there it is null and the manager offers the Hive's own Files page.
function filesPath(platform, h) {
  if (!h || typeof h.home !== 'string' || !h.home.startsWith('/') || h.home.split('/').includes('..')) return null;
  if (platform === 'darwin') return null;
  if (platform === 'win32') return '\\\\wsl.localhost\\Hive' + h.home.replace(/\/+$/, '').replace(/\//g, '\\');
  return h.home.replace(/(.)\/+$/, '$1');
}
function stringifyHives(state) {
  const hives = (state.hives || []).map(validHive).filter(Boolean);
  return JSON.stringify({ ...(state.extra || {}), v: 1, hives }, null, 1) + '\n';
}
// The open windows, as saved. The old file was one rectangle ({x, y, width, height, maximized}): it becomes one window
// on the local Hive. The new one is { v: 1, windows: [{ hive, x, y, width, height, maximized }] }. A window whose Hive
// is gone opens on the local Hive; at most 12 come back; with none, one window opens.
function windowsState(saved, displays, ids = []) {
  const known = new Set(ids);
  const list = saved && typeof saved === 'object' && Array.isArray(saved.windows) ? saved.windows : saved && typeof saved === 'object' && 'width' in saved ? [saved] : [];
  const out = [];
  for (const w of list.slice(0, 12)) {
    if (!w || typeof w !== 'object') continue;
    out.push({ hive: typeof w.hive === 'string' && known.has(w.hive) ? w.hive : null, rect: windowState(w, displays) });
  }
  return out.length ? out : [{ hive: null, rect: null }];
}
// The right-click menu once there are many Hives (DESIGN-many-hives.md, "Open in new tab"). where(url) says where a URL
// points: 'this' (this window's Hive), 'hive' (another Hive in the list) or 'outside'. Returns item names in order; '-'
// separates groups. Saving goes only through this Hive's own session, so only this Hive's files are offered.
function linkMenu(p, where) {
  const web = u => /^https?:\/\//i.test(u || '');
  const groups = [];
  if (web(p.linkURL)) {
    const w = where(p.linkURL), g = [];
    if (w === 'this' || w === 'hive') g.push('openWindow');
    g.push('openBrowser');
    if (w === 'this') g.push('saveLink');
    g.push('copyLink');
    groups.push(g);
  }
  if (p.mediaType === 'image' && web(p.srcURL)) groups.push(where(p.srcURL) === 'this' ? ['copyImage', 'saveImage'] : ['copyImage']);
  const edit = p.isEditable ? ['cut', 'copy', 'paste', 'selectAll'] : (p.selectionText || '').trim() ? ['copy'] : [];
  if (edit.length) groups.push(edit);
  return groups.flatMap((g, i) => i ? ['-', ...g] : g);
}
// The menu's words for opening a link outside: the default browser's own name when the system gives one.
function browserLabel(name) {
  const n = String(name || '').replace(/\.(app|exe|desktop)$/i, '').replace(/[\u0000-\u001f]/g, '').trim();
  return n && n.length <= 40 ? `Open link in ${n}` : 'Open link in your browser';
}
// The proof a Hive gives that it holds the key, tied to the whole origin (scheme, host and port) as well as the moment.
function proofString(origin, nonce) { return `proof:${origin}:${nonce}`; }

// A Hive's icon on its rail tile (step 8b): the picture its own page names as its icon (the logo set in its Settings).
// pickIcon(urls, same) says what to do with the page's icon list: {kind: 'none'} for no icon or the Hive's built-in mark (the
// tile keeps its letter), {kind: 'data', url} for a picture given inline, {kind: 'fetch', url} for one to fetch from that same
// Hive, or null for nothing usable (the tile keeps what it had). iconData turns what was fetched into a data: address.
const ICON_MAX = 256 * 1024;
const ICON_TYPE = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;
// The built-in mark (the page drew it because no logo is set) means no icon. The stock icon files come before the page's own
// script runs, and on pages with no sign-in yet, so they say nothing: the tile keeps what it had.
const builtInIcon = u => { let d = u; try { d = decodeURIComponent(u); } catch { } return d.startsWith('data:') && d.includes('M781 389.2'); };
const stockIcon = u => /^https?:/i.test(u) && /\/(icons\/[a-z0-9-]+\.png|favicon\.ico)(\?|#|$)/.test(u);
function pickIcon(urls, same) {
  const u = (Array.isArray(urls) ? urls : []).find(x => typeof x === 'string' && x);
  if (!u || builtInIcon(u)) return { kind: 'none' };
  if (stockIcon(u)) return null;
  if (/^data:/i.test(u)) {
    const m = /^data:([^;,]*)[;,]/i.exec(u);
    return m && ICON_TYPE.test(m[1].toLowerCase()) && u.length <= ICON_MAX * 2 ? { kind: 'data', url: u } : null;
  }
  try { if (!/^https?:$/.test(new URL(u).protocol) || !same(u)) return null; } catch { return null; }
  return { kind: 'fetch', url: u };
}
function iconData(type, buf) {
  const t = String(type || '').split(';')[0].trim().toLowerCase();
  if (!ICON_TYPE.test(t) || !buf || !buf.length || buf.length > ICON_MAX) return null;
  return `data:${t};base64,${Buffer.from(buf).toString('base64')}`;
}
// icons.json as read back: only Hive ids and only picture addresses, anything else dropped.
function validIcons(d) {
  const out = {};
  if (!d || typeof d !== 'object' || Array.isArray(d)) return out;
  for (const [id, u] of Object.entries(d)) if (/^(local|[a-f0-9]{16})$/.test(id) && typeof u === 'string' && pickIcon([u], () => false)?.kind === 'data') out[id] = u;
  return out;
}

// Signed from the start (projects/word-shell/SIGNED-FROM-START.md, step 1). The app holds one device key (P-256) in the owner's
// own account and signs what the owner types in its own composer bar, which the Hive's page can't read or fill. The signed
// bytes name the Hive (its id, made at install), the thread, the time and a nonce, so a post can't be copied to another Hive
// or sent twice. The fields and the signature are as the dashboard's sign.js gives them (raw key, r||s), at version 2.
const crypto = require('crypto');
const SIG_TAG = 'h2-post-v2', SIG_WINDOW = 300, WORDS_MAX = 20000;
// The two names a Hive's dashboard goes by: a released Hive's (core/dist/export.sh renames H2's at release) and H2's own. Each
// has its header and the tag its checker expects under a signature; a dashboard answers the other's header with 403, unread.
const DIALECTS = [{ header: 'X-Hive-Dash', tag: 'hive-post-v2' }, { header: 'X-H2-Dash', tag: SIG_TAG }];
const HIVE_ID = /^[a-f0-9]{32}$/;
// The token the app adds to the local Hive view's user agent when its signed bar sits under the page (the dash hides its own composer).
const BAR_UA = 'HiveBar/1';
const barAgent = ua => (String(ua || '').split(/\s+/).includes(BAR_UA) ? String(ua) : `${String(ua || '').trim()} ${BAR_UA}`.trim());
// App layer, step 1: every Hive view says HiveApp/1, so the dash (html.in-app) drops its own notices and Web Push offer: the app gives them.
const APP_UA = 'HiveApp/1';
const appAgent = ua => (String(ua || '').split(/\s+/).includes(APP_UA) ? String(ua) : `${String(ua || '').trim()} ${APP_UA}`.trim());
// A Hive's /api/inbox?limit=5&brief=1 answer, checked: {unread, items: [{id, thread, name, text, read}]}, or null for anything else
// (a sign-in page, an older dash's error). Text from the Hive is cut short and stripped of control characters; it is only ever shown as text.
const flat = (x, n) => String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
function inboxRead(j) {
  if (!j || typeof j !== 'object' || !Number.isInteger(j.unread) || j.unread < 0 || !Array.isArray(j.items)) return null;
  const items = j.items.slice(0, 50).filter(p => p && typeof p === 'object' && typeof p.id === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(p.id))
    .map(p => ({ id: p.id, thread: typeof p.thread === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(p.thread) ? p.thread : '', name: flat(p.name, 80), text: flat(p.text, 120), read: p.read === true }));
  return { unread: Math.min(j.unread, 99999), items };
}
// The posts in an answer that earn a notice: unread and not in seen (the ids the app has met on that Hive). seen null is the
// first answer since the app started: what was already there gets a count, not a notice. Returns { fresh, seen } (seen updated, kept small).
function inboxNews(seen, got) {
  const ids = got.items.map(p => p.id);
  if (!seen) return { fresh: [], seen: new Set(ids) };
  const fresh = got.items.filter(p => !p.read && !seen.has(p.id));
  const next = new Set([...seen, ...ids]);
  return { fresh, seen: next.size > 500 ? new Set([...next].slice(-250)) : next };
}
// The Hive page's address for a thread (the dash opens #comms/<thread>), from the Hive's own address.
function threadUrl(base, thread) {
  let o; try { o = new URL(base).origin; } catch { return null; }
  return o + '/' + (thread ? '#comms/' + encodeURIComponent(thread) : '');
}
// Where a notice's click goes: a post saying Claude rejected a login opens Accounts with the sign-in started
// (the dash's #settings/accounts/signin), not the thread that only names the page. The two openings are the starter's
// auth_watch wording (core/starter.py); an owner signed out for weeks never found Settings > Accounts (hive-gtm funnel_gaps 2026-12-20).
const SIGNIN_POST = /^(Sign in again to Claude|Still signed out of Claude)\b/;
function noticeUrl(base, p) {
  if (p && SIGNIN_POST.test(p.text || '')) { let o; try { o = new URL(base).origin; } catch { return null; } return o + '/#settings/accounts/signin'; }
  return threadUrl(base, p && p.thread);
}
// The app's count on the dock, taskbar or launcher: the unread posts across Hives, '99+' past that.
const countText = n => (n > 99 ? '99+' : n > 0 ? String(n) : '');
const b64u = b => Buffer.from(b).toString('base64url');
function signedBytes(f, words, tag = SIG_TAG) { return Buffer.from([tag, f.at, f.nonce, f.hive, f.thread, f.reply_to, words].join('\n')); }
// A new device key, as {pkcs8 (base64), key (the raw public key, base64url)}.
function newDeviceKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { pkcs8: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), key: rawKey(publicKey) };
}
function rawKey(pub) { const j = pub.export({ format: 'jwk' }); return b64u(Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')])); }
// The device key read back: {pkcs8, key} with the public key taken again from the private one, or null.
function deviceKey(pkcs8) {
  try { const k = crypto.createPrivateKey({ key: Buffer.from(String(pkcs8), 'base64'), format: 'der', type: 'pkcs8' }); if (k.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return null; return { pkcs8: String(pkcs8), key: rawKey(crypto.createPublicKey(k)) }; } catch { return null; }
}
const keyFingerprint = key => crypto.createHash('sha256').update(Buffer.from(key, 'base64url')).digest('hex').slice(0, 20);
// The body the app posts: {text, thread, reply_to, sig}. at and nonce are given by the tests only.
function signPost(dev, { hive, thread = '', reply_to = '', words, at = new Date().toISOString(), nonce = b64u(crypto.randomBytes(16)), tag = SIG_TAG }) {
  for (const v of [hive, thread, reply_to, at, nonce]) if (typeof v !== 'string' || v.includes('\n')) throw new Error('a signed field is not one line');
  if (typeof words !== 'string' || !words.isWellFormed()) throw new Error('the words are not well-formed text');   // lone surrogates would all sign as U+FFFD
  const f = { v: 2, key: dev.key, at, nonce, hive, thread, reply_to, n: Buffer.byteLength(words) };   // n: the words' length in UTF-8 bytes, the same count in every language
  const pk = crypto.createPrivateKey({ key: Buffer.from(dev.pkcs8, 'base64'), format: 'der', type: 'pkcs8' });
  f.s = b64u(crypto.sign('sha256', signedBytes(f, words, tag), { key: pk, dsaEncoding: 'ieee-p1363' }));
  return { text: words, thread, reply_to, sig: f };
}
// What a Hive's checker says of a posted body: {ok: true, fp} or {ok: false, why}. o: {hive (its id), pinned (raw keys),
// seen (a Set of nonces already used), now (ms), tag (the dialect's; H2's if none)}. The caller adds the nonce to seen once the post is kept.
function checkPost(body, o) {
  const no = why => ({ ok: false, why });
  const s = body && body.sig, text = body && body.text;
  if (!s || typeof s !== 'object' || s.v !== 2 || typeof text !== 'string') return no('not signed');
  for (const k of ['key', 'at', 'nonce', 'hive', 'thread', 'reply_to', 's']) if (typeof s[k] !== 'string' || s[k].includes('\n')) return no('the signature is not in the expected form');
  if (!text.isWellFormed() || s.n !== Buffer.byteLength(text) || !text.length || text.length > WORDS_MAX) return no('the signed length does not fit the text');
  if (s.hive !== o.hive) return no('signed for another Hive');
  if (s.thread !== String(body.thread ?? '') || s.reply_to !== String(body.reply_to ?? '')) return no('signed for another thread');
  const t = Date.parse(s.at);
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(s.at) || !(Math.abs(o.now - t) <= SIG_WINDOW * 1000)) return no('signed too long ago, or the clocks differ');
  let good = false, raw;
  try {
    raw = Buffer.from(s.key, 'base64url');
    if (raw.length !== 65 || raw[0] !== 4) return no('the key is not a P-256 key');
    const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33)) }, format: 'jwk' });
    good = crypto.verify('sha256', signedBytes(s, text, o.tag), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s.s, 'base64url'));
  } catch { return no('the signature cannot be read'); }
  if (!good) return no('the signature does not match the words');
  if (o.seen.has(s.nonce)) return no('a copy: this signature was used before');
  if (!o.pinned.includes(s.key)) return no('the key is not pinned');
  return { ok: true, fp: keyFingerprint(s.key) };
}
// The thread the Hive's page has open (its address ends #comms/<thread>), or '' for none.
function threadOf(url) {
  const m = /#comms\/([^/?#]*)$/.exec(String(url));
  if (!m) return '';
  try { const t = decodeURIComponent(m[1]); return /^[A-Za-z0-9_.-]{1,64}$/.test(t) ? t : ''; } catch { return ''; }
}
// The Hive's id as its installer prints it ("Hive id: <32 hex>"), or null.
// Two different ids in one run (something the installer ran printed its own) give none: the bar stays off rather than sign for
// a Hive it can't be sure of.
function hiveIdFrom(text) {
  const ids = new Set([...plain(String(text)).matchAll(/^Hive id: ([a-f0-9]{32})\s*$/gm)].map(m => m[1]));
  return ids.size === 1 ? [...ids][0] : null;
}
// The one-time pin link (SIGNED-FROM-START.md, step 3) that root's installer prints for a Hive on a server:
// hive://localhost:PORT/#s=SECRET&pin=TOKEN&hive=HIVEID. Only the app opens hive://, so a browser (whose key would come from
// the Hive's own page) can't spend it. Returns { url (the usual sign-in address, http://127.0.0.1:PORT/#SECRET), pin, hive }, or null.
const PIN_TAG = 'hive-pin-v1', PIN_OK_TAG = 'hive-pin-v1-ok';
function pinLink(text) {
  const m = /^hive:\/\/(localhost|127\.0\.0\.1):(\d{2,5})\/?#(.*)$/i.exec(String(text).trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 65535) return null;
  const f = {};
  for (const part of m[3].split('&')) { const i = part.indexOf('='); if (i < 1 || part.slice(0, i) in f) return null; f[part.slice(0, i)] = part.slice(i + 1); }
  if (Object.keys(f).sort().join() !== 'hive,pin,s') return null;
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(f.s) || !/^[A-Za-z0-9_-]{32,128}$/.test(f.pin) || !HIVE_ID.test(f.hive)) return null;
  return { url: `http://127.0.0.1:${Number(m[2])}/#${f.s}`, pin: f.pin, hive: f.hive };
}
const pinMac = (pin, ...parts) => crypto.createHmac('sha256', crypto.createHash('sha256').update(pin).digest()).update(parts.join('\n')).digest('hex');
// What the app sends root's pinner (through the Hive's /api/pin): its key, with a MAC only the link's holder can make, so a
// relay can't put another key in. The token itself is never sent.
const pinRequest = (pin, hive, key) => ({ hive, key, mac: pinMac(pin, PIN_TAG, hive, key) });
// True only if the answer is root's: it pinned this key (its fingerprint) for this Hive, with a MAC under the same token.
function pinProofOk(pin, hive, key, a) {
  if (!a || a.ok !== true || typeof a.fp !== 'string' || typeof a.proof !== 'string' || a.fp !== keyFingerprint(key)) return false;
  const want = Buffer.from(pinMac(pin, PIN_OK_TAG, hive, a.fp)), got = Buffer.from(a.proof);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
// Approve a device (SIGNED-FROM-START.md, step 4), as core dist/hive_pin.py checks it. The new device B commits to n before a
// pinned device A picks r; both show approveCode, and the owner approves on A only if the two match. Posts sign bytes that begin
// SIG_TAG, never these tags, so a post signature can't stand in for an approval.
const APPROVE_TAG = 'hive-approve-v1', COMMIT_TAG = 'hive-approve-commit-v1', REVOKE_TAG = 'hive-revoke-v1';
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hex32 = () => crypto.randomBytes(16).toString('hex');
const approveCommit = (key, n) => sha([COMMIT_TAG, key, n].join('\n'));
const approveCode = (hive, key, c, r, n) => String(BigInt('0x' + sha([APPROVE_TAG, hive, key, c, r, n].join('\n'))) % 1000000n).padStart(6, '0');
function signWith(dev, parts) {
  for (const v of parts) if (typeof v !== 'string' || v.includes('\n')) throw new Error('a signed field is not one line');
  const pk = crypto.createPrivateKey({ key: Buffer.from(dev.pkcs8, 'base64'), format: 'der', type: 'pkcs8' });
  return b64u(crypto.sign('sha256', Buffer.from(parts.join('\n')), { key: pk, dsaEncoding: 'ieee-p1363' }));
}
// A's approval of the ask {key, c, r, n} it challenged. at and nonce are given by the tests only.
function approveRequest(dev, { hive, key, c, r, n, at = new Date().toISOString(), nonce = b64u(crypto.randomBytes(16)) }) {
  return { op: 'approve', hive, key, c, r, n, at, nonce, by: dev.key, s: signWith(dev, [APPROVE_TAG, hive, key, c, r, n, at, nonce]) };
}
function revokeRequest(dev, { hive, fp, at = new Date().toISOString(), nonce = b64u(crypto.randomBytes(16)) }) {
  return { op: 'revoke', hive, fp, at, nonce, by: dev.key, s: signWith(dev, [REVOKE_TAG, hive, fp, at, nonce]) };
}
// The device name B gives (its own word, never checked): printable, one line, at most 40 characters.
const deviceName = s => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(HIDDEN_ALL, '').slice(0, 40);

// Characters that change what a text shows without showing themselves (bidi controls, zero-width marks): the bar won't sign
// text holding them, since what the owner reads may not be what gets signed.
const HIDDEN = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;
const hiddenChars = text => HIDDEN.test(String(text));
const HIDDEN_ALL = new RegExp(HIDDEN.source, 'g');

// App layer, step 2 (goals.md): the tray menu's line for a Hive, and Linux's start-at-login file (the desktop autostart
// spec). TryExec makes a removed app's leftover file do nothing; Exec quotes the path as the spec asks.
const trayLabel = (name, n) => (n > 0 ? `${name} (${countText(n)} unread)` : name).replace(/&/g, '&&');
function autostartEntry(exe) {
  const value = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
  const quoted = '"' + String(exe).replace(/["`$\\]/g, '\\$&') + '"';
  return ['[Desktop Entry]', 'Type=Application', 'Name=Hive', 'Comment=Start Hive when you log in', `TryExec=${value(exe)}`, `Exec=${value(quoted.replace(/%/g, '%%'))}`, 'Terminal=false', ''].join('\n');
}
const autostartOff = text => /^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(String(text));

// App layer, step 4: a network error that comes before anything is sent, so sending again can't post twice.
const notSent = m => /\bERR_(CONNECTION_REFUSED|CONNECTION_TIMED_OUT|CONNECTION_FAILED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE)\b/.test(String(m));
// The posts kept for later (kept-posts.json), checked: {id, to (the app's entry), hive, thread, text, held (why it waits for the owner)}.
const KEPT_MAX = 50;
function keptRead(list) {
  const str = (x, n) => typeof x === 'string' && x.length <= n;
  return (Array.isArray(list) ? list : []).filter(k => k && str(k.id, 64) && k.id && str(k.to, 64) && str(k.hive, 32) && HIVE_ID.test(k.hive)
    && str(k.thread, 64) && /^[A-Za-z0-9_.-]*$/.test(k.thread) && str(k.text, WORDS_MAX) && k.text.trim() && !hiddenChars(k.text) && str(k.held, 300)).slice(0, KEPT_MAX)
    .map(k => ({ id: k.id, to: k.to, hive: k.hive, thread: k.thread, text: k.text, held: k.held }));
}

module.exports = { afterRestart, virtNote, REMIND_AFTER, setupState, setupRemind, REMIND_TITLE, REMIND_BODY, notSent, KEPT_MAX, keptRead, trayLabel, autostartEntry, autostartOff, DIALECTS, APPROVE_TAG, COMMIT_TAG, REVOKE_TAG, hex32, approveCommit, approveCode, approveRequest, revokeRequest, deviceName, PIN_TAG, PIN_OK_TAG, pinLink, pinRequest, pinProofOk, FIRST_ENDS, firstScreenUrl, OPEN_ENDS, openEndUrl, INSTALL_ENDS, installEndUrl, SIG_TAG, HIVE_ID, BAR_UA, barAgent, APP_UA, appAgent, inboxRead, inboxNews, threadUrl, noticeUrl, countText, WORDS_MAX, newDeviceKey, deviceKey, keyFingerprint, signPost, checkPost, threadOf, hiveIdFrom, hiddenChars, ICON_MAX, pickIcon, iconData, validIcons, parseAdminList, FOLDER_SCRIPT, memText, cgroupMem, ADMIN_TOOL, adminCommand, powerWhy, linuxHives, launcherUser, filesPath, linkMenu, browserLabel, addressRule, sameHive, newId, hiveUserName, validHive, parseHives, stringifyHives, windowsState, proofString, newerApp, contextItems, downloadPage, downloadPath, appendLog, tailLog, diskCheck, windowState, nextWindow, shortcut, SITE, openCommand, wslListCommand, wslDistros, wslAsk, WSL_USERS, wslSaid, validWslHive, wslHiveCommand, oldHive, vmSshDown, installCommand, installStep, installResult, KEEP_ALL, removeCommand, removeResult, keptPath, manageable, localUrl, isLocal, pin, proofAsk, proofOk, sameApp, redact, plain };
