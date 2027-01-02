// xvfb-run -a node test/e2e.js (HIVE_APP_BIN=dist/linux-unpacked/hive-app tests the packaged app): the real app in a real (hidden) window, against a stand-in site and a stand-in Hive.
// Covers: no Hive -> welcome -> installer shows its warning -> accept -> installs -> the web app loads in the window;
// a second start goes straight in; outside links don't load in the window; a Hive that won't start says so.
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron } = require('playwright-core');
const lib = require('../lib.js');

const win = process.platform === 'win32';    // Windows: install.ps1 run by PowerShell, hive.cmd, and wsl.exe (a compiled stand-in on PATH)
const mac = process.platform === 'darwin';   // the Mac installer has no accept step and keeps the Hive's command in ~/.hive/bin
const root = path.join(__dirname, '..');
const home = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'hive-app-e2e-'));
const shots = path.join(root, 'test', 'shots'); fs.mkdirSync(shots, { recursive: true });

// Windows: the Hive's command lives under this LOCALAPPDATA (the real one; the test wipes it at the end and on a failure, so real.js's later run never meets the stand-in).
// (Electron won't start with a different one, so this uses the real one: refuse to touch a person's own machine.)
if (win && !process.env.CI) { console.error('On Windows this test replaces %LOCALAPPDATA%\\Hive: it only runs on a CI runner (CI=1)'); process.exit(2); }
const localApp = process.env.LOCALAPPDATA;
// Signed from the start (step 1): the stand-in installers pin the key the app hands them (in HIVE_APP_KEY) in pins.txt, as
// root will in pins.json, and print the Hive's id; the stand-in Hives check each post against it, as the root checker will.
const HIVE = require('crypto').randomBytes(16).toString('hex'), OTHERHIVE = require('crypto').randomBytes(16).toString('hex');
const pinsFile = path.join(home, 'pins.txt');
const posts = [];   // every post a stand-in Hive was sent: {at (which Hive), body, raw, r (its check), dash (the header it came with)}
// What Windows' installer says when virtualization stops it, word for word (core/dist/get.ps1; checked against it where that file is here).
const STEPS = ['To turn it on:', '  1. In Settings, open System > Recovery (Windows 10: Update & Security > Recovery) and press Restart now under Advanced startup.', '  2. Choose Troubleshoot > Advanced options > UEFI Firmware Settings > Restart.',
  '  3. In the menu that opens, turn on Intel Virtualization Technology (VT-x), or SVM Mode on an AMD PC. Save and exit.', '  4. Back in Windows, run this again.'];
const VIRT = { off: ['Virtualization is turned off on this PC, and the Hive needs it. Nothing was downloaded or changed.', ...STEPS],
  start: ["Windows can't start the Hive's system, because virtualization is off or a Windows feature it needs is.", ...STEPS] };
{ const real = path.join(root, '..', '..', 'core', 'dist', 'get.ps1');
  if (fs.existsSync(real)) { const t = fs.readFileSync(real, 'utf8'); for (const l of [...VIRT.off, ...VIRT.start]) assert.ok(t.includes(l), 'get.ps1 no longer says: ' + l); } }
let h2Dash = false;   // the stand-ins are released Hives; true makes them H2's dashboard
function postsTo(which, hiveId) {
  const nonces = new Set();
  return (req, res) => {
    let b = ''; req.on('data', d => { b += d; });
    req.on('end', () => {
      let body = null; try { body = JSON.parse(b); } catch { }
      const pinned = fs.existsSync(pinsFile) ? [fs.readFileSync(pinsFile, 'utf8').trim()] : [];
      const d = lib.DIALECTS[h2Dash ? 1 : 0], dash = d.header.toLowerCase();
      if (req.headers[dash] !== '1') { res.statusCode = 403; return res.end('{}'); }   // as the dashboards do, before reading it
      const r = lib.checkPost(body, { hive: hiveId, pinned, seen: nonces, now: Date.now(), tag: d.tag });
      if (r.ok) nonces.add(body.sig.nonce);
      posts.push({ at: which, body, raw: b, r, dash });
      res.setHeader('content-type', 'application/json'); res.statusCode = r.ok ? 200 : 403;
      res.end(JSON.stringify(r.ok ? { id: 'p' + posts.length } : { error: r.why }));
    });
  };
}
const localPosts = postsTo('local', HIVE), remotePosts = postsTo('remote', OTHERHIVE);
const rePost = (p, raw) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: p, path: '/api/post', method: 'POST', headers: { 'content-type': 'application/json', 'x-hive-dash': '1' } }, r => { let o = ''; r.on('data', d => { o += d; }); r.on('end', () => ok({ code: r.statusCode, j: JSON.parse(o) })); }); q.on('error', no); q.end(raw); });
const ps1 = () => {
  const bad = (home + '\\broken');
  return `Write-Host "The Hive will run in your own account, as you."
Add-Content -Path '${home}\\checkins' -Value $(if ($env:HIVE_SETUP_CHECKIN) { $env:HIVE_SETUP_CHECKIN } else { '-' })
if ($env:HIVE_ACCEPT -ne '1') { 1..40 | ForEach-Object { Write-Host "  what the agents can reach, line $_" }; Write-Host "there's no terminal to ask you on, and nothing changed. If you accept the above, set HIVE_ACCEPT=1"; return }
if ($env:HIVE_USER) {
  Add-Content -Path '${home}\\jobs' -Value "HIVE_USER=$($env:HIVE_USER)"
  $f = '${home}\\admin.json'; $j = [IO.File]::ReadAllText($f).TrimEnd()
  if (-not $j.Contains('"' + $env:HIVE_USER + '"')) { [IO.File]::WriteAllText($f, $j.Substring(0, $j.Length - 2) + ',{"user":"' + $env:HIVE_USER + '","home":"/home/' + $env:HIVE_USER + '","version":"v2.5.1","state":"running"}]}') }
  Write-Host "Setting up the Hive for $($env:HIVE_USER)"; Write-Host 'The Hive is installed.'; return
}
$n = 0; foreach ($s in 'Getting Ubuntu (about 350 MB)', 'Preparing the Hive system', 'Setting up the Hive, Claude Code and Codex') { $n++; Write-Host "[$n/3] $s " -NoNewline; Start-Sleep -Milliseconds 400; [Console]::Write('..'); Write-Host '' }
if ($env:HIVE_STUB_VIRT -and -not ($env:HIVE_STUB_VIRT -eq 'off' -and $env:HIVE_SKIP_VIRT_CHECK -eq '1')) { ${VIRT.off.concat(VIRT.start).map((l, i) => `if ($env:HIVE_STUB_VIRT -eq '${i < VIRT.off.length ? 'off' : 'start'}') { Write-Host '${l.replace(/'/g, "''")}' }`).join('; ')}; return }
if ($env:HIVE_STUB_RESTART -eq '1') { Write-Host 'WSL is installed. Restart Windows, then run the same line again.'; return }
$b = Join-Path $env:LOCALAPPDATA 'Hive\\bin'
New-Item -ItemType Directory -Force -Path $b | Out-Null
Remove-Item -Force '${bad}' -ErrorAction SilentlyContinue
$cmd = @(
  '@echo off',
  'if exist "${bad}" goto bad',
  'echo http://localhost:${port}/login#SECRETKEY',
  'exit /b 0',
  ':bad',
  'echo The app didn''t start. Look at: systemctl --user status h2-dash',
  'exit /b 1') -join "\`r\`n"
[IO.File]::WriteAllText((Join-Path $b 'hive.cmd'), $cmd + "\`r\`n")
New-Item -ItemType Directory -Force -Path '${home}\\hive' | Out-Null
New-Item -ItemType File -Force -Path '${home}\\hive\\.hive-installed' | Out-Null
Write-Host "The Hive is installed. Open this address: http://localhost:${port}/login#SECRETKEY"
if ($env:HIVE_APP_KEY) { [IO.File]::WriteAllText('${pinsFile}', $env:HIVE_APP_KEY) }
Write-Host "Hive id: ${HIVE}"
`;
};
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/post') return localPosts(req, res);
  if (req.url === '/install.ps1') {
    ps1Asked++;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    return res.end(failInstall ? "Write-Host '[1/3] Downloading the Hive ' -NoNewline\nStart-Sleep -Milliseconds 300\nWrite-Host '..'\nWrite-Host 'could not reach github.com (stub failure)'\nreturn\n" : ps1());
  }
  if ((req.url === '/install.sh' || req.url === '/install-mac.sh') && failInstall) {
    res.end('#!/bin/sh\nprintf "[1/3] Downloading the Hive "\nsleep 0.3\necho ..\necho "could not reach github.com (stub failure)"\nexit 5\n');
  } else if (req.url === '/install.sh' || req.url === '/install-mac.sh') {
    // Stands in for get.sh --this-account: warns, wants HIVE_ACCEPT=1 with no terminal, then makes ~/hive with a hive command.
    // Given HIVE_USER (step 8.2) it stands in for the root install of another Hive: it notes the user in ~/jobs and adds it to
    // the Hive system's list (admin.json on the Mac, the port list and passwd on Linux, where it must run through pkexec as root).
    res.end(`#!/bin/sh
if [ -n "$HIVE_USER" ]; then
  [ "$HIVE_MAC_TEST" = 1 ] || [ "$PKEXEC_UID" = stand-in ] || { echo "expected pkexec"; exit 2; }
  [ "$1" != --this-account ] || { echo "a root install takes no --this-account"; exit 2; }
  if [ "$HIVE_ACCEPT" != 1 ] && [ "$HIVE_MAC_TEST" != 1 ]; then echo "there's no terminal to ask you on, and nothing changed. If you accept the above, set HIVE_ACCEPT=1"; exit 1; fi
  echo "HIVE_USER=$HIVE_USER" >> "$HOME/jobs"
  echo "Setting up the Hive for $HIVE_USER"
  if [ "$HIVE_MAC_TEST" = 1 ]; then
    grep -q "\\"$HIVE_USER\\"" "$HOME/admin.json" || { j=$(sed 's/]}$//' "$HOME/admin.json"); printf '%s,{"user":"%s","home":"/home/%s","version":"v2.5.1","state":"running"}]}\\n' "$j" "$HIVE_USER" "$HIVE_USER" > "$HOME/admin.json"; }
  else
    grep -q "^$HIVE_USER " "$HOME/ports" || { echo "$HIVE_USER 8199" >> "$HOME/ports"; echo "$HIVE_USER:x:1003:1003::/home/$HIVE_USER:/bin/bash" >> "$HOME/passwd"; }
  fi
  echo "The Hive is installed."; exit 0
fi
[ "$HIVE_MAC_TEST" = 1 ] || [ "$1" = --this-account ] || { echo "expected --this-account"; exit 2; }
echo "${'$'}{HIVE_SETUP_CHECKIN:--}" >> "$HOME/checkins"   # what the app passed for the setup check-in box (- for nothing)
echo "The Hive will run in your own account, as you, with its files in $HOME/hive."
if [ "$HIVE_ACCEPT" != 1 ] && [ "$HIVE_MAC_TEST" != 1 ]; then
  if ( : </dev/tty ) 2>/dev/null; then echo "BUG: the app gave the installer a terminal"; exit 3; fi
  n=0; while [ $n -lt 40 ]; do n=$((n + 1)); echo "  what the agents can reach, line $n"; done   # the real one is longer than its box too
  echo "there's no terminal to ask you on, and nothing changed. If you accept the above, set HIVE_ACCEPT=1"; exit 1
fi
[ "$HIVE_NO_LAUNCHER" = 1 ] || [ "$HIVE_MAC_TEST" = 1 ] || { echo "launcher not skipped"; exit 4; }
# The steps as get.sh and get-mac.sh print them: on Linux the name first, dots after it, and the line ended only when the step is.
if [ "$HIVE_MAC_TEST" = 1 ]; then
  for s in 'Getting Lima 2.0.0, which runs the VM...' 'Making the Linux VM: 4 CPUs, up to 8 GB of memory. The first time downloads about 600 MB...' 'Installing the Hive in the VM. This can sit quiet for several minutes, so please leave it running...'; do echo "$s"; sleep 0.4; done
else
  n=0; for s in 'Getting the Hive' 'Installing Claude Code' 'Setting up the Hive and Codex'; do n=$((n + 1)); printf '[%s/3] %s ' "$n" "$s"; sleep 0.4; printf '..'; echo; done
fi
${slowInstall ? 'echo $$ > "$HOME/installer.pid"; sleep 60' : ''}
if [ "$HIVE_STUB_VIRT" = off ] && [ "$HIVE_SKIP_VIRT_CHECK" != 1 ]; then cat <<'V'
${VIRT.off.join('\n')}
V
exit 0; fi
if [ "$HIVE_STUB_VIRT" = start ]; then cat <<'V'
${VIRT.start.join('\n')}
V
exit 0; fi
[ "$HIVE_STUB_RESTART" != 1 ] || { echo "WSL is installed. Restart Windows, then run the same line again."; exit 0; }
if [ "$HIVE_MAC_TEST" = 1 ]; then B="$HOME/.hive/bin"; else B="$HOME/hive/.local/bin"; fi
mkdir -p "$B"
rm -f "$HOME/broken"   # a repair run puts a broken install right
cat > "$B/hive" <<X
#!/bin/sh
[ ! -e "$HOME/broken" ] || { echo "The app didn't start. Look at: systemctl --user status h2-dash"; exit 1; }
echo "http://localhost:${port}/login#SECRETKEY"
X
chmod +x "$B/hive"; touch "$HOME/hive/.hive-installed"
echo "The Hive is installed. Open this address: http://localhost:${port}/login#SECRETKEY"
[ -z "$HIVE_APP_KEY" ] || printf '%s' "$HIVE_APP_KEY" > '${pinsFile}'
echo "Hive id: ${HIVE}"
`);
  } else if (req.url === '/uninstall.sh' || req.url === '/uninstall-mac.sh' || req.url === '/uninstall.ps1') {
    // Step 8.4: stands in for the uninstaller given HIVE_USER, HIVE_KEEP and HIVE_CONFIRM (root's, through pkexec, on Linux).
    // rmstub.js keeps that Hive's home (homes/USER) in the asker's home, then drops it from the lists; failRemove: it can't keep.
    const run = `'${process.execPath}' '${path.join(home, 'rmstub.js')}' '${home}'`;
    if (req.url.endsWith('.ps1')) return res.end(`& ${run} $env:HIVE_USER ${failRemove ? 1 : 0}\nexit $LASTEXITCODE\n`);
    res.end(`#!/bin/sh
[ "$(uname)" = Darwin ] || [ "${'$'}{PKEXEC_UID:-}" = stand-in ] || [ "${'$'}{OS:-}" = Windows_NT ] || { echo "expected pkexec"; exit 2; }
exec ${run} "$HIVE_USER" ${failRemove ? 1 : 0}
`);
  } else if (req.url.startsWith('/api/proof?n=')) {
    // The stand-in Hive holds the key, so it can make the mark. With `impostor` set it is some other program on the Hive's port.
    asked.push(req.url);
    if (impostor === 'down') return req.destroy();
    if (impostor) { res.statusCode = impostor === 'old' ? 404 : 200; return res.end(impostor === 'old' ? 'no' : 'f'.repeat(64)); }
    res.end(require('crypto').createHmac('sha256', 'SECRETKEY').update(`proof:${port}:${req.url.split('n=')[1]}`).digest('hex'));
  } else if (req.url.startsWith('/login') && holdLogin > 0) { holdLogin--;   // left hanging: no answer, no close
  } else if (req.url.startsWith('/login')) { seen.push(req.url); res.setHeader('content-type', 'text/html'); res.end('<title>Hive web app</title><h1 id="app">The web app</h1><a id="out" href="https://example.com/">out</a><a id="in" href="/thread">in</a><a id="away" href="/away">away</a><a id="dl" href="/file.txt" download>file</a>'); }
  else if (req.url.split('?')[0] === '/app-version.json' && appVersion === 'MOVED') { siteAsked.push(req.url); res.statusCode = 302; res.setHeader('location', '/v2.json'); res.end(); }
  else if (req.url === '/v2.json') { res.setHeader('content-type', 'application/json'); res.end('{"version":"99.0.0"}'); }
  else if (req.url.split('?')[0] === '/app-version.json' && !appVersion) { siteAsked.push(req.url); res.statusCode = 404; res.end(); }
  else if (req.url.split('?')[0] === '/app-version.json' && appVersion) { siteAsked.push(req.url + (/ HiveAppRunning\/1$/.test(req.headers['user-agent'] || '') ? ' ua' : '')); res.setHeader('content-type', 'application/json'); res.end(appVersion); }
  else if (req.url.startsWith('/app-first/')) { firstAsked.push(req.url); res.statusCode = 404; res.end(); }   // how the first screen ended (the real site 404s too)
  else if (req.url.startsWith('/app-open/')) { openAsked.push(req.url); res.statusCode = 404; res.end(); }   // whether the Hive opened after an install
  else if (req.url.startsWith('/app-install/')) { installAsked.push(req.url); res.statusCode = 404; res.end(); }   // how an install the app ran ended
  else if (req.url === '/api/app' && setupAnswer) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(setupAnswer)); }
  else if (req.url === '/file.txt') { res.setHeader('content-type', 'text/plain'); res.setHeader('content-disposition', 'attachment; filename="notes.txt"'); res.end('hello from the hive'); }
  else if (req.url === '/away') { res.statusCode = 302; res.setHeader('location', 'https://example.com/'); res.end(); }
  else if (req.url === '/thread') { res.setHeader('content-type', 'text/html'); res.end('<h1 id="thread">A thread</h1>'); }
  else { res.statusCode = 404; res.end('no'); }
});
// A second Hive somewhere else (here another port of this computer), for a window with more than one (DESIGN-many-hives.md, step 3).
// Its key is OTHERKEY. /login signs in with a cookie of its own; its pages show only to that cookie.
let rport = 0; const rseen = [];
const rinbox = { unread: 0, items: [] };   // the other Hive's /api/inbox (App layer): the test posts to the person there
// Its root pinner (SIGNED-FROM-START.md, step 3), as core dist/hive_pin.py answers through /api/pin: 'root' checks the MAC and
// proves the pin under the token; 'fake' says ok with no proof (a page pretending); 'off' is a Hive with no pinner.
const PIN = 'P'.repeat(43), PIN_HIVE = 'f'.repeat(32), pinAsked = []; let rpin = 'off';
function remotePin(req, res) {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    const c = require('crypto'), k = c.createHash('sha256').update(PIN).digest(), mac = (...x) => c.createHmac('sha256', k).update(x.join('\n')).digest('hex');
    let q = {}; try { q = JSON.parse(b); } catch { }
    pinAsked.push({ body: b, dash: req.headers['x-hive-dash'] });
    const fp = q.key ? c.createHash('sha256').update(Buffer.from(q.key, 'base64url')).digest('hex').slice(0, 20) : '';
    res.setHeader('content-type', 'application/json');
    if (q && typeof q === 'object' && 'op' in q) return res.end(JSON.stringify(q.op === 'id' ? (pinId ? { ok: true, hive: PIN_HIVE } : { ok: false, why: 'no id' }) : pinDevice(q)));
    if (rpin === 'fake') return res.end(JSON.stringify({ ok: true, fp, proof: '0'.repeat(64) }));
    if (rpin !== 'root') return res.end(JSON.stringify({ ok: false, why: 'no pin link is open for this Hive' }));
    if (q.hive !== PIN_HIVE || q.mac !== mac('hive-pin-v1', q.hive, q.key)) return res.end(JSON.stringify({ ok: false, why: "that pin link doesn't match this key" }));
    if (!devKeys[fp]) devKeys[fp] = { key: q.key, device: 'app', name: typeof q.name === 'string' ? q.name.slice(0, 40) : '', revoked: false, at: new Date().toISOString().slice(0, 19) + 'Z', by: 'pin-link' };
    res.end(JSON.stringify({ ok: true, fp, proof: mac('hive-pin-v1-ok', q.hive, fp) }));
  });
}
// Step 4's ops (approve a device), checked as core dist/hive_pin.py's device() checks them, with Node's own crypto rather than
// the app's lib: the asks and the pinned keys are kept here, and an approval or a removal counts only when it is signed by a
// key pinned already, over the very lines the pinner signs. 'id' (the dash's own answer) only once pinId is set.
let pinId = false; const devKeys = {}, devAsks = {}, devSeen = new Set(), devDone = [];
const sha = s => require('crypto').createHash('sha256').update(s).digest('hex');
const fpOf = k => require('crypto').createHash('sha256').update(Buffer.from(k, 'base64url')).digest('hex').slice(0, 20);
function p256(k) {
  const b = typeof k === 'string' && /^[A-Za-z0-9_-]{87}$/.test(k) ? Buffer.from(k, 'base64url') : null;
  if (!b || b.length !== 65 || b[0] !== 4) return null;
  try { return require('crypto').createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b.subarray(1, 33).toString('base64url'), y: b.subarray(33).toString('base64url') }, format: 'jwk' }); } catch { return null; }
}
const commitOf = (key, n) => sha(['hive-approve-commit-v1', key, n].join('\n'));
const codeOf = (hive, key, c, r, n) => String(BigInt('0x' + sha(['hive-approve-v1', hive, key, c, r, n].join('\n'))) % 1000000n).padStart(6, '0');
function pinDevice(q) {
  const no = why => ({ ok: false, why }), live = fp => !!devKeys[fp] && !devKeys[fp].revoked, hex = (v, n) => typeof v === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(v);
  if (q.hive !== PIN_HIVE) return no('no Hive here has that id');
  const signedBy = parts => {
    const k = p256(q.by);
    if (!k || !live(fpOf(q.by)) || devKeys[fpOf(q.by)].key !== q.by) return "the signer isn't a pinned device of this Hive";
    if (typeof q.at !== 'string' || !(Math.abs(Date.now() - Date.parse(q.at)) <= 300000)) return 'the signed time is more than 5 min off';
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(q.nonce || '')) return 'no nonce';
    if (!/^[A-Za-z0-9_-]{86}$/.test(q.s || '') || !require('crypto').verify('sha256', Buffer.from([...parts, q.at, q.nonce].join('\n')), { key: k, dsaEncoding: 'ieee-p1363' }, Buffer.from(q.s, 'base64url'))) return "the signature doesn't verify";
    if (devSeen.has(q.nonce)) return 'that nonce was used already';
    devSeen.add(q.nonce); return null;
  };
  if (q.op === 'list') return { ok: true, asks: Object.entries(devAsks).map(([fp, a]) => ({ fp, key: a.key, c: a.c, name: a.name, ...(a.r ? { r: a.r } : {}), ...(a.n ? { n: a.n } : {}) })),
    keys: Object.entries(devKeys).map(([fp, v]) => ({ fp, device: v.device, name: v.name ?? null, revoked: v.revoked, at: v.at, by: v.by })) };
  if (q.op === 'ask') {
    if (!p256(q.key)) return no("that isn't a P-256 public key");
    if (!hex(q.c, 64)) return no('an ask needs its commitment c');
    const fp = fpOf(q.key);
    if (live(fp)) return { ok: true, fp, pinned: true };
    if (devKeys[fp]) return no("this device's key was withdrawn, so it stays withdrawn");
    devAsks[fp] = { key: q.key, c: q.c, name: String(typeof q.name === 'string' ? q.name : '').slice(0, 40) };   // asking again starts over
    return { ok: true, fp };
  }
  if (q.op === 'revoke') {
    if (!hex(q.fp, 20) || !live(q.fp)) return no('no pinned device has that fingerprint');
    const err = signedBy(['hive-revoke-v1', q.hive, q.fp]); if (err) return no(err);
    if (Object.keys(devKeys).filter(live).length <= 1) return no("that is the Hive's last pinned device; pin another first");
    devKeys[q.fp].revoked = true; devDone.push({ op: 'revoke', fp: q.fp, by: fpOf(q.by) });
    return { ok: true, fp: q.fp };
  }
  const fp = q.op === 'approve' ? (p256(q.key) ? fpOf(q.key) : null) : (hex(q.fp, 20) ? q.fp : null), a = fp && devAsks[fp];
  if (!['challenge', 'reveal', 'approve'].includes(q.op)) return no('not a pin request');
  if (!a) return no('no device is asking with that key (asks last 10 min)');
  if (q.op === 'challenge') {
    if (!hex(q.r, 32)) return no('a challenge needs r, 32 hex');
    if (a.r) return a.r === q.r ? { ok: true } : no('this ask already has its r; the asking device must ask again');
    a.r = q.r; return { ok: true };
  }
  if (q.op === 'reveal') {
    if (!a.r) return no('reveal only after a pinned device has opened the card');
    if (!hex(q.n, 32) || commitOf(a.key, q.n) !== a.c) return no("that n doesn't open the commitment");
    a.n = q.n; return { ok: true };
  }
  if (!a.n || q.c !== a.c || q.r !== a.r || q.n !== a.n || commitOf(q.key, q.n) !== q.c) return no("the approval doesn't name this ask's commitment, challenge and reveal");
  const err = signedBy(['hive-approve-v1', q.hive, q.key, q.c, q.r, q.n]); if (err) return no(err);
  delete devAsks[fp];
  devKeys[fp] = { key: q.key, device: 'app', name: a.name, revoked: false, at: new Date().toISOString().slice(0, 19) + 'Z', by: 'approved:' + fpOf(q.by) };
  devDone.push({ op: 'approve', fp, by: fpOf(q.by), q });
  return { ok: true, fp };
}
// A device the test plays itself (step 4): a P-256 key as the app keeps one, {key: raw base64url, pkcs8: base64}.
function simDevice() {
  const { publicKey, privateKey } = require('crypto').generateKeyPairSync('ec', { namedCurve: 'P-256' }), j = publicKey.export({ format: 'jwk' });
  return { key: Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]).toString('base64url'), pkcs8: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64') };
}
// A one-page PDF with nothing on it, for the PDF viewer.
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
const LOGO = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const uploads = [];   // the files the other Hive was sent
let rstate = '';   // the other Hive: '' fine, 'down' (answers nothing), 'signin' (turns the session away), 'refuse' (takes no post)
const remote = http.createServer((req, res) => {
  if (rstate === 'down') return req.socket.destroy();
  if (rstate === 'signin' && req.url.startsWith('/api/')) { res.statusCode = 401; return res.end('{"error":"sign in"}'); }
  if (rstate === 'refuse' && req.method === 'POST') { res.statusCode = 403; return res.end('{"error":"not that one"}'); }
  if (req.method === 'POST' && req.url === '/api/post') return remotePosts(req, res);
  if (req.method === 'POST' && req.url === '/api/pin') return remotePin(req, res);
  if (req.method === 'POST' && req.url.startsWith('/api/upload?name=')) {   // the dash's upload: its header and the session, then {ref}
    const parts = []; req.on('data', d => parts.push(d));
    return req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.headers['x-hive-dash'] !== '1') { res.statusCode = 403; return res.end('{}'); }
      if (!/(^|;\s*)hive=remote/.test(req.headers.cookie || '')) { res.statusCode = 401; return res.end('{"error":"sign in"}'); }
      const name = new URL(req.url, 'http://x').searchParams.get('name'), ref = String(uploads.length + 1).padStart(16, '0') + '/' + name.replace(/[^A-Za-z0-9_.-]+/g, '_');
      uploads.push({ name, ref, bytes: Buffer.concat(parts) });
      res.end(JSON.stringify({ ref, name }));
    });
  }
  if (req.url.startsWith('/api/proof?n=')) return res.end(require('crypto').createHmac('sha256', 'OTHERKEY').update(`proof:${rport}:${req.url.split('n=')[1]}`).digest('hex'));
  // Its logo (step 8b) is a picture only its signed-in pages can fetch, as a Hive's /api/brand/logo is.
  if (req.url === '/logo.png' && /(^|;\s*)hive=remote/.test(req.headers.cookie || '')) { res.setHeader('content-type', 'image/png'); return res.end(Buffer.from(LOGO, 'base64')); }
  // Its inbox for the person, as the dash's /api/inbox?limit=5&brief=1 gives it, to its signed-in session only.
  if (req.url === '/api/inbox?limit=5&brief=1') {
    if (!/(^|;\s*)hive=remote/.test(req.headers.cookie || '')) { res.statusCode = 401; return res.end('{"error":"sign in"}'); }
    res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(rinbox));
  }
  const page = `<title>Other Hive</title><link rel="icon" href="/logo.png"><h1 id="app">The other Hive</h1><p id="remote">remote</p><button id="pop" onclick="window.open('/', 'signin', 'popup,width=500,height=600')">pop</button>`
    + `<a id="same" href="/" target="_blank">same</a><a id="other" href="http://127.0.0.1:${port}/thread">other</a><a id="far" href="https://example.com/">far</a>`
    // The dash's own link shapes (k3280): a thread link is a #thread/ hash; a post's links and a file's "Open in new tab" are
    // target=_blank rel="noopener noreferrer"; the feedback form opens a blank tab and then points it at GitHub.
    + `<a id="hash" href="#thread/abc">thread</a><a id="fartab" href="https://example.org/" target="_blank" rel="noopener noreferrer">post link</a>`
    + `<a id="mail" href="mailto:someone@example.com" target="_blank" rel="noopener noreferrer">mail</a>`
    + `<button id="blank" onclick="const t = window.open('about:blank', '_blank'); if (t) { t.opener = null; t.location = 'https://example.net/'; } else location.assign('https://example.net/')">issue</button>`
    + `<a id="pdf" href="/doc.pdf?view=1" target="_blank" rel="noopener noreferrer">pdf</a><a id="zip" href="/files/abc/a.zip" target="_blank" rel="noopener">zip</a>`;
  const signedIn = /(^|;\s*)hive=remote/.test(req.headers.cookie || '');
  if (signedIn && req.url === '/doc.pdf?view=1') { res.setHeader('content-type', 'application/pdf'); res.setHeader('content-disposition', 'inline; filename="doc.pdf"'); return res.end(PDF); }
  if (signedIn && req.url === '/files/abc/a.zip') { res.setHeader('content-type', 'application/zip'); res.setHeader('content-disposition', 'attachment; filename="a.zip"'); return res.end('PK zip'); }
  res.setHeader('content-type', 'text/html');
  if (req.url.startsWith('/login')) { rseen.push(req.url); res.setHeader('set-cookie', 'hive=remote; Path=/; HttpOnly; Max-Age=86400'); return res.end(page); }
  if (/(^|;\s*)hive=remote/.test(req.headers.cookie || '')) return res.end(page);
  res.statusCode = 401; res.end('<h1 id="nope">Sign in first</h1>');
});
// A wait for the installer to run: a cold runner under emulation (HIVE_TEST_SLOW=1, Windows on ARM) starts PowerShell slowly, each time.
const WAIT = process.env.HIVE_TEST_SLOW === '1' ? 90000 : 20000;
let appVersion = '', port, impostor = '', needRestart = false, needVirt = '', failInstall = false, failRemove = false, slowInstall = false, siteOverride = '';
let setupAnswer = null;   // this computer's Hive's /api/app answer (the setup reminder, SETUP-REMIND.md); null answers 404 as before
let holdLogin = 0;   // that many sign-in page loads the stand-in Hive takes and never answers (a first load that hangs, k3461)
const asked = [], seen = [], siteAsked = [], firstAsked = [], installAsked = [], openAsked = [];   // the proof questions, and the page loads, the stand-in server got

let cur = null, appLogAt = '', ps1Asked = 0;   // the window now open, and how often the stand-in site served install.ps1 (said on a failure, with the end of the app's log)
async function start(extra = {}) {
  const env = { ...process.env, HOME: home, HIVE_APP_TEST: '1', HIVE_APP_DOWNLOADS: path.join(home, 'Downloads'), HIVE_APP_WATCH_MS: '700', HIVE_APP_DEV_MS: '1500', HIVE_APP_INBOX_MS: '1500', HIVE_APP_REMIND_MS: '3000', HIVE_APP_REMIND_EVERY_MS: '1000', HIVE_APP_TRAY: '0', ...(needRestart ? { HIVE_STUB_RESTART: '1' } : {}), ...(needVirt ? { HIVE_STUB_VIRT: needVirt } : {}), HIVE_SITE: siteOverride || `http://127.0.0.1:${port}`, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local/share'), HIVE_APP_PORTS: path.join(home, 'ports'), HIVE_APP_PASSWD: path.join(home, 'passwd'), HIVE_STUB_ADMIN: path.join(home, 'admin.json'), HIVE_APP_CGROUP: path.join(home, 'cgroup'), ...extra };
  delete env.HIVE_DIR;
  if (win) {   // the stand-in wsl.exe first on PATH (Windows keeps the name's case: Path)
    const k = Object.keys(env).find(x => x.toLowerCase() === 'path') || 'Path';
    env[k] = wslDir + ';' + (env[k] || '');
  } else if (!mac) env.PATH = pkDir + ':' + (env.PATH || '');
  const app = await _electron.launch(process.env.HIVE_APP_BIN ? { executablePath: process.env.HIVE_APP_BIN, args: ['--no-sandbox'], env } : { executablePath: require('electron'), args: [root, '--no-sandbox'], env });
  // The window's own page is the app's page (setup, Hives, Connect); a Hive shows in a view of its own over it, which can start first.
  let page = await app.firstWindow();
  for (let i = 0; i < 300 && !/setup\.html/.test(page.url()); i++) { await new Promise(r => setTimeout(r, 50)); page = app.windows().find(p => /setup\.html/.test(p.url())) || page; }
  if (process.env.HIVE_TEST_SLOW === '1') page.setDefaultTimeout(WAIT);   // the waits with no timeout of their own too
  cur = page;
  return { app, page };
}
// Windows: a stand-in wsl.exe (the real one needs a distro): `bash -lc 'hive open --print'` runs the stand-in Hive's hive.cmd; keeping WSL up just sleeps.
const wslDir = path.join(home, 'wslbin');
function buildWsl() {
  if (!win) return;
  fs.mkdirSync(wslDir, { recursive: true });
  fs.writeFileSync(path.join(wslDir, 'wsl.cs'), `using System; using System.Diagnostics; using System.IO;
class P { static int Main(string[] a) {
  if (string.Join(" ", a).Contains("sleep")) { System.Threading.Thread.Sleep(60000); return 0; }
  if (a.Length > 1 && a[0] == "-d" && a[1].StartsWith("Ubuntu")) {   // a Linux system of the person's own: the Hive in it is ~/ubuntu, its address in ~/ubuntu/url
    string own = Path.Combine(Environment.GetEnvironmentVariable("HOME"), "ubuntu"), said = string.Join(" ", a);
    File.AppendAllText(Path.Combine(Environment.GetEnvironmentVariable("HOME"), "wsl.log"), said + "\\n");
    if (a[1] == "Ubuntu" && said.Contains("hive-own") && File.Exists(Path.Combine(own, ".local", "bin", "hive"))) Console.WriteLine("hive-old");
    if (a[1] != "Ubuntu" || !File.Exists(Path.Combine(own, "url"))) return 0;
    if (said.Contains("hive-own")) Console.WriteLine("hive-own"); else if (said.Contains("open --print")) Console.Write(File.ReadAllText(Path.Combine(own, "url")));
    return 0; }
  int u8 = Array.IndexOf(a, "-u");
  if (string.Join(" ", a).Contains("find projects") && u8 >= 0) {   // step 8.5: the copy of a Hive's projects, as tar on stdout, from its stand-in home
    var t = new ProcessStartInfo(Path.Combine(Environment.GetEnvironmentVariable("SystemRoot"), "System32", "tar.exe"), "-cf - projects") { UseShellExecute = false, WorkingDirectory = Path.Combine(Path.GetDirectoryName(Environment.GetEnvironmentVariable("HIVE_STUB_ADMIN")), "homes", a[u8 + 1]) };
    File.AppendAllText(Path.Combine(Path.GetDirectoryName(Environment.GetEnvironmentVariable("HIVE_STUB_ADMIN")), "folder"), string.Join(" ", a).Substring(0, 40) + "\\n");
    var tp = Process.Start(t); tp.WaitForExit(); return tp.ExitCode; }
  if (string.Join(" ", a).Contains("/usr/local/sbin/hive-admin list --json")) { Console.Write(File.ReadAllText(Environment.GetEnvironmentVariable("HIVE_STUB_ADMIN"))); return 0; }
  if (string.Join(" ", a).EndsWith("/usr/local/sbin/hive-admin open hive-work")) { Console.Write(File.ReadAllText(Path.Combine(Path.GetDirectoryName(Environment.GetEnvironmentVariable("HIVE_STUB_ADMIN")), "other-url"))); return 0; }
  string j = string.Join(" ", a); var pm = System.Text.RegularExpressions.Regex.Match(j, "/usr/local/sbin/hive-admin (stop|start) ([a-z][a-z0-9-]*)$");
  if (pm.Success) { string f = Environment.GetEnvironmentVariable("HIVE_STUB_ADMIN"), u = pm.Groups[2].Value;
    File.AppendAllText(Path.Combine(Path.GetDirectoryName(f), "power"), pm.Groups[1].Value + " " + u + "\\n");
    File.WriteAllText(f, System.Text.RegularExpressions.Regex.Replace(File.ReadAllText(f), "(\\"user\\":\\"" + u + "\\"[^}]*\\"state\\":\\")[a-z]+", "\${1}" + (pm.Groups[1].Value == "stop" ? "stopped" : "running")));
    Console.WriteLine((pm.Groups[1].Value == "stop" ? "stopped " : "started ") + u); return 0; }
  string c = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"), "Hive", "bin", "hive.cmd");
  var i = new ProcessStartInfo("cmd.exe", "/c \\"\\"" + c + "\\"\\"") { UseShellExecute = false };
  var p = Process.Start(i); p.WaitForExit(); return p.ExitCode; } }
`);
  const csc = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const r = require('child_process').spawnSync(csc, ['/nologo', `/out:${path.join(wslDir, 'wsl.exe')}`, path.join(wslDir, 'wsl.cs')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, 'compiling the stand-in wsl.exe: ' + r.stdout + r.stderr);
}
// Step 8.1: what the manager reads about the Hives on this computer. Windows and the Mac: root's hive-admin in the Hive system
// (the stand-in wsl.exe, and a stand-in limactl where the Mac installer puts the real one) prints admin.json. Linux: the
// port list and passwd file stand-ins; the Hive in this account is the stand-in installer's ~/hive. hive-work answers on
// the remote stand-in's port once it listens; hive-old's port is one nothing listens on.
let deadPort = 0;
// Step 8.6: hive-work's own web app, at the address root's `hive-admin open hive-work` gives (each platform's stand-in prints
// other-url). Its key is WORKKEY; it answers the proof question for its own port.
let wport = 0; const wseen = [];
const workSrv = http.createServer((req, res) => {
  wseen.push(req.url.split('?')[0]);
  if (req.url.startsWith('/api/proof?n=')) return res.end(require('crypto').createHmac('sha256', 'WORKKEY').update(`proof:${wport}:${req.url.split('n=')[1]}`).digest('hex'));
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end('<title>hive-work</title><h1 id="work">hive-work</h1>');
});
const pkDir = path.join(home, 'pkbin');
async function standInAdmin() {
  const s = require('net').createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); deadPort = s.address().port; await new Promise(r => s.close(r));
  if (!wport) { await new Promise(r => workSrv.listen(0, '127.0.0.1', r)); wport = workSrv.address().port; }
  fs.writeFileSync(path.join(home, 'other-url'), `Starting hive-work\nhttp://localhost:${wport}/login#WORKKEY\n`);
  fs.writeFileSync(path.join(home, 'admin.json'), JSON.stringify({ v: 1, system: { total: 2062999552, available: 1233559552 }, hives: [
    { user: 'hive', home: '/home/hive', port, version: 'v2.5.1', state: 'running', mem: 512000000, update: { tag: 'v2.5.1' } },
    { user: 'hive-work', home: '/home/hive-work', port: deadPort, version: 'v2.5.0', state: 'stopped', mem: 327155712, update: { tag: 'v2.5.0' } },
    { user: 'hive_x', home: '/home/hive_x', port: 8151, version: 'v2.5.0', state: 'stopped', update: { tag: 'v2.5.0' } }] }) + '\n');
  // Step 8.5, Linux: hive-work's user slice in a stand-in cgroup tree (uid 1002, as the passwd stand-in says).
  fs.mkdirSync(path.join(home, 'cgroup', 'user.slice', 'user-1002.slice'), { recursive: true });
  fs.writeFileSync(path.join(home, 'cgroup', 'user.slice', 'user-1002.slice', 'memory.current'), '327155712\n');
  fs.writeFileSync(path.join(home, 'passwd'), 'root:x:0:0:root:/root:/bin/bash\nhive-work:x:1002:1002::/home/hive-work:/bin/bash\nhive_x:x:1003:1003::/home/hive_x:/bin/bash\n');
  fs.writeFileSync(path.join(home, 'ports'), `hive-work ${deadPort}\nghost 8150\nhive_x 8151\n`);
  fs.writeFileSync(path.join(home, 'rmstub.js'), `const fs = require('fs'), path = require('path'), [home, u, fail] = process.argv.slice(2), e = process.env;
if (e.HIVE_USER !== u || e.HIVE_CONFIRM !== u || e.HIVE_KEEP !== 'projects,notes,board') { console.log('hive: not confirmed for ' + u); process.exit(2); }
console.log('Keeping the projects, notes and board of ' + u);
if (fail === '1') { console.log("hive: couldn't copy " + u + "'s projects (stand-in failure), so nothing was removed"); process.exit(1); }
const k = path.join(home, 'hive-kept-20261130'); console.log('Kept in ' + path.join(home, 'homes') + ': projects.');   // review row 49: a line the Hive's own files printed comes first; the uninstaller's own is last
 fs.cpSync(path.join(home, 'homes', u), k, { recursive: true }); fs.rmSync(path.join(home, 'homes', u), { recursive: true });
const a = path.join(home, 'admin.json'), j = JSON.parse(fs.readFileSync(a, 'utf8')); j.hives = j.hives.filter(h => h.user !== u); fs.writeFileSync(a, JSON.stringify(j) + '\\n');
for (const f of ['ports', 'passwd']) { const p = path.join(home, f); fs.writeFileSync(p, fs.readFileSync(p, 'utf8').split('\\n').filter(l => !l.startsWith(u + ' ') && !l.startsWith(u + ':')).join('\\n')); }
fs.appendFileSync(path.join(home, 'removed'), u + '\\n');
console.log('Removed ' + u + '.'); console.log('Kept in ' + k + ': projects, notes and board.');
`);
  fs.mkdirSync(path.join(home, 'homes', 'hive-work', 'projects', 'garden'), { recursive: true });
  fs.writeFileSync(path.join(home, 'homes', 'hive-work', 'projects', 'garden', 'goals.md'), '# Garden\n');
  if (!win && !mac) {   // Linux: a stand-in pkexec first on PATH, which notes what it was asked and runs it as the test's user
    fs.mkdirSync(pkDir, { recursive: true });
    // Step 8.3: root's hive-admin stop|start USER: start has something answer on that Hive's port (as its web app would), stop ends it.
    fs.writeFileSync(path.join(pkDir, 'pkexec'), `#!/bin/sh
echo "pkexec $*" >> "$HOME/pkexec.log"
if [ "$1 $2" = "/usr/local/sbin/hive-admin open" ]; then cat "$HOME/other-url"; exit 0; fi
if [ "$1" = /usr/local/sbin/hive-admin ]; then
  echo "$2 $3" >> "$HOME/power"; p=$(awk -v u="$3" '$1 == u { print $2 }' "$HOME/ports")
  case "$2" in
    start) nohup '${process.execPath}' -e "require('net').createServer(s => s.end()).listen($p, '127.0.0.1'); setTimeout(() => process.exit(), 300000)" > /dev/null 2>&1 &
           echo $! > "$HOME/power-$3.pid"; echo "started $3"; exit 0;;
    stop) kill "$(cat "$HOME/power-$3.pid")"; echo "stopped $3"; exit 0;;
  esac
  exit 2
fi
export PKEXEC_UID=stand-in
exec "$@"
`, { mode: 0o755 });
    // A stand-in wsl.exe for a Linux system of the person's own: Ubuntu's account is ~/ubuntu, and what is asked runs there for real.
    fs.writeFileSync(path.join(pkDir, 'wsl.exe'), `#!/bin/sh
echo "$*" >> "$HOME/wsl.log"
HOME="$HOME/$(echo "$2" | tr A-Z a-z)"; export HOME
while [ $# -gt 0 ] && [ "$1" != --exec ]; do shift; done; shift
exec "$@"
`, { mode: 0o755 });
  }
  if (mac) {
    const b = path.join(home, '.hive', 'lima-dist', 'bin'); fs.mkdirSync(b, { recursive: true });
    fs.writeFileSync(path.join(b, 'limactl'), `#!/bin/sh
[ "$LIMA_HOME" = "$HOME/.hive/lima" ] || exit 9
case "$*" in
  *"/usr/local/sbin/hive-admin list --json") exec cat "$HIVE_STUB_ADMIN";;
  *"/usr/local/sbin/hive-admin open hive-work") exec cat "$HOME/other-url";;
  *"/usr/local/sbin/hive-admin stop "*|*"/usr/local/sbin/hive-admin start "*)
    for w in "$@"; do v=$u; u=$w; done; st=running; [ "$v" = stop ] && st=stopped
    echo "$v $u" >> "$HOME/power"
    sed -E "s/(\\"user\\":\\"$u\\"[^}]*\\"state\\":\\")[a-z]+/\\1$st/" "$HIVE_STUB_ADMIN" > "$HIVE_STUB_ADMIN.new" && mv "$HIVE_STUB_ADMIN.new" "$HIVE_STUB_ADMIN"; echo "$v $u"; exit 0;;
esac
exit 9
`, { mode: 0o755 });
  }
}
// Windows and the Mac: the app keeps its Hives and windows in the real %APPDATA%\\Hive or ~/Library/Application Support/Hive
// (Electron takes neither from the test's HOME). The test's go at its start, its end and on a failure, so the next run (the
// packaged app's second pass, macdl.js, real.js) doesn't open a Hive of the test's: since step 5 the test leaves a remote-only
// Hive at 127.0.0.1, which the next app opened as "Can't reach 127.0.0.1".
function forgetHives() {
  if (!win && !mac) return;
  const d = win ? path.join(process.env.APPDATA, 'Hive') : path.join(os.userInfo().homedir, 'Library', 'Application Support', 'Hive');
  for (const f of ['hives.json', 'window-state.json']) fs.rmSync(path.join(d, f), { force: true });
  try { for (const p of fs.readdirSync(path.join(d, 'Partitions'))) if (p.startsWith('hive-')) fs.rmSync(path.join(d, 'Partitions', p), { recursive: true, force: true }); } catch { }
}
// A machine with no Hive on it.
// What the stand-in installer was handed for the setup check-in box (SETUP-STARTED.md), one line per run since mark: 1, 0 or - (nothing).
const checkinsFile = path.join(home, 'checkins');
const checkins = () => fs.existsSync(checkinsFile) ? fs.readFileSync(checkinsFile, 'utf8').split(/\r?\n/).filter(Boolean) : [];
function wipe() { for (const d of ['hive', '.hive']) fs.rmSync(path.join(home, d), { recursive: true, force: true });
  if (win) fs.rmSync(path.join(localApp, 'Hive'), { recursive: true, force: true }); }
const title = page => page.locator('#title').textContent();
// A Hive's page (DESIGN-many-hives.md, step 3): a view of its own over the window's page, so a page of its own to the driver.
// Waits for one at that origin showing the web app (#app), and returns it.
async function hive(app, origin = `http://127.0.0.1:${port}`, timeout = WAIT) {
  const end = Date.now() + timeout;
  for (;;) {
    for (const p of app.windows()) { try { if (p.url().startsWith(origin + '/') && await p.$('#app')) return p; } catch { } }
    if (Date.now() > end) throw new Error(`no Hive page at ${origin} in ${timeout} ms: ` + app.windows().map(p => p.url().replace(/#.*/, '#…')).join(' '));
    await new Promise(r => setTimeout(r, 200));
  }
}
// What each window shows: its top view's address (a Hive), else its own page's (the app's page).
const showing = app => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed()).map(w => { const wc = w.contentView.children.at(-1)?.webContents ?? w.webContents; return wc.isDestroyed() ? '' : wc.getURL(); }));   // a window closing meanwhile is skipped
const menuClick = (app, id) => app.evaluate(({ Menu }, id) => { const m = Menu.getApplicationMenu().getMenuItemById(id); if (!m) throw new Error('no menu item ' + id); m.click(); }, id);

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); port = server.address().port; buildWsl(); forgetHives();
  await standInAdmin();
  // Electron fetches its own binary the first time its path is asked for (no install script since 45): ask before the clock starts.
  if (!process.env.HIVE_APP_BIN) require('electron');
  const t0 = Date.now();
  let { app, page } = await start();

  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
  const startupMs = Date.now() - t0;   // launch to the setup screen showing (cold, packaged or not)
  // The Windows on ARM runner (HIVE_TEST_SLOW=1) starts a just-unpacked Electron cold under its virus scan: about 10 s there
  // against 0.5 to 5 s elsewhere, so it gets twice the budget; the number is in the log either way.
  const budget = process.env.HIVE_TEST_SLOW === '1' ? 20000 : 10000;
  assert.ok(startupMs < budget, `the window shows its first screen within ${budget / 1000} s (took ${startupMs} ms)`);
  console.log(`ok startup time (${startupMs} ms)`);
  await page.screenshot({ path: path.join(shots, '1-welcome.png') });
  await page.evaluate(() => {   // every step name the Installing screen shows, in order
    window.steps = [];
    new MutationObserver(() => { const t = document.querySelector('#step')?.textContent; if (t && t !== window.steps.at(-1)) window.steps.push(t); }).observe(document.querySelector('#text'), { childList: true, subtree: true, characterData: true });
  });
  await page.getByRole('button', { name: 'Install' }).click();

  if (!mac) {   // the first PowerShell start on a cold runner can be slow: up to 90 s there
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs', null, { timeout: process.env.HIVE_TEST_SLOW === '1' ? 90000 : 30000 });
    const warn = await page.locator('#log').textContent();
    assert.ok(warn.includes('The Hive will run in your own account'), 'the installer\'s own warning is on the screen');
    assert.ok(!warn.includes('BUG'), warn);
    assert.ok(!warn.includes('HIVE_ACCEPT'), 'no word on a terminal setting, the button does it: ' + warn.slice(-200));
    const box = await page.evaluate(() => { const l = document.querySelector('#log'); return { top: l.scrollTop, tall: l.scrollHeight > l.clientHeight }; });
    assert.deepStrictEqual(box, { top: 0, tall: true }, 'a warning longer than its box is shown from its first line');
    assert.ok(!fs.existsSync(path.join(home, 'hive')), 'nothing installed before the yes');
    await page.screenshot({ path: path.join(shots, '2-accept.png') });
    await page.getByRole('button', { name: 'Accept and install' }).click();
  }

  // From here `page` is the Hive's own page (its view); `setup` the app's page under it.
  const setup = page; page = await hive(app, undefined, WAIT);
  { const c = checkins(); assert.ok(c.length && c.every(v => v === '1'), 'the ticked box (the default) reaches every installer run as 1: ' + c); }
  console.log('ok setup check-in on install');
  assert.deepStrictEqual(await setup.evaluate(() => window.steps), mac ? ['Now: Getting Lima, which runs the Linux VM', 'Now: Making the Linux VM', 'Now: Installing the Hive in the VM']
    : win ? ['Step 1 of 3: Getting Ubuntu (about 350 MB)', 'Step 2 of 3: Preparing the Hive system', 'Step 3 of 3: Setting up the Hive, Claude Code and Codex']
      : ['Step 1 of 3: Getting the Hive', 'Step 2 of 3: Installing Claude Code', 'Step 3 of 3: Setting up the Hive and Codex'], 'the Installing screen names each step, in order');
  console.log('ok install steps named');
  assert.strictEqual(new URL(page.url()).port, String(port));
  assert.strictEqual(new URL(page.url()).hostname, '127.0.0.1', 'the window uses the one address the Hive listens on, not "localhost" (which is also ::1)');
  assert.ok(asked.length && asked.every(u => !u.includes('SECRETKEY')));
  assert.strictEqual(await page.evaluate(() => typeof window.hive), 'undefined', 'the web app gets no bridge to the shell... ');
  await page.screenshot({ path: path.join(shots, '3-app.png') });

  // Signed from the start: the app's own bar sits under the Hive's page, and the first thing typed there reaches the Hive
  // signed with the key the installer pinned, into the thread the page has open. Nothing to click but Send.
  let bar = null;
  for (let end = Date.now() + WAIT; !bar; await new Promise(r => setTimeout(r, 100))) {
    bar = app.windows().find(p => /composer\.html$/.test(p.url().split(/[?#]/)[0]));
    if (!bar && Date.now() > end) throw new Error('no composer bar: ' + app.windows().map(p => p.url().replace(/#.*/, '#…')).join(' '));
  }
  assert.ok(fs.existsSync(pinsFile), 'the installer was handed the app\'s key');
  const pin = fs.readFileSync(pinsFile, 'utf8').trim();
  assert.match(pin, /^[A-Za-z0-9_-]{87}$/, 'a public key, not the private one');
  const keyAt = path.join(await app.evaluate(({ app }) => app.getPath('userData')), 'device-key.json');
  const kf = fs.readFileSync(keyAt, 'utf8');
  if (!win) assert.strictEqual(fs.statSync(keyAt).mode & 0o077, 0, 'the key file is the owner\'s only');
  const kj = JSON.parse(kf);
  assert.ok(typeof kj.store === 'string', 'the key file says what locked it');
  if (win) assert.strictEqual(kj.enc, true, 'Windows locks the key with the OS keychain');
  if (mac) assert.ok(kj.enc === false && kj.store === 'file', 'the Mac keeps the key in its 0600 file, not the keychain, while the app is ad-hoc signed');
  assert.ok(!kf.includes(pin), 'the key file holds the private key only');
  assert.strictEqual(await page.evaluate(() => typeof window.bar), 'undefined', 'the Hive\'s page has no way to the bar');
  assert.match(await page.evaluate(() => navigator.userAgent), /\bHiveBar\/1$/, 'the page is told the bar is under it, so the dash hides its own composer');
  await bar.waitForFunction(() => document.querySelector('#to').textContent === 'To a new thread');
  await page.evaluate(() => { location.hash = '#comms/abc'; });
  await bar.waitForFunction(() => document.querySelector('#to').textContent === 'To thread: abc');
  await bar.locator('#t').fill('Ship the first build.');
  await bar.locator('#go').click();
  await bar.waitForFunction(() => /Sent|refused|Couldn|changed|said/.test(document.querySelector('#note').textContent));
  assert.strictEqual(await bar.locator('#note').textContent(), 'Sent, signed', 'the bar says it went');
  const first = posts.at(-1);
  assert.ok(first && first.at === 'local' && first.r.ok, 'the Hive took it: ' + JSON.stringify(first && first.r));
  assert.strictEqual(first.body.text, 'Ship the first build.'); assert.strictEqual(first.body.thread, 'abc');
  assert.strictEqual(first.body.sig.key, pin, 'signed with the pinned key'); assert.strictEqual(first.dash, 'x-hive-dash', 'a released Hive gets its own header and tag');
  assert.strictEqual(await bar.locator('#t').inputValue(), '', 'the box is cleared');
  await bar.screenshot({ path: path.join(shots, '3b-bar.png') });
  console.log('ok signed from start');
  // The same post sent again, or to another Hive (even one that pins the same key), is refused; so is a send for a thread
  // that is no longer the open one.
  if (!rport) { await new Promise(r => remote.listen(0, '127.0.0.1', r)); rport = remote.address().port; }
  const again = await rePost(port, first.raw);
  assert.strictEqual(again.code, 403); assert.strictEqual(again.j.error, 'a copy: this signature was used before');
  const there = await rePost(rport, first.raw);
  assert.strictEqual(there.code, 403); assert.strictEqual(there.j.error, 'signed for another Hive');
  const stale = await bar.evaluate(() => window.bar.send('Delete it all.', 'zzz'));
  assert.ok(!stale.ok && /thread changed/.test(stale.why), 'a stale thread is refused: ' + JSON.stringify(stale));
  assert.ok(!posts.some(p => p.body && p.body.text === 'Delete it all.'), 'and never reaches the Hive');
  // The page changes its thread while the owner types: the next Send only says so, and nothing goes until a second one.
  await page.evaluate(() => { location.hash = '#comms/abc'; });
  await bar.waitForFunction(() => document.querySelector('#to').textContent === 'To thread: abc');
  await bar.locator('#t').fill('Second one.');
  await page.evaluate(() => { location.hash = '#comms/def'; });
  await bar.waitForFunction(() => document.querySelector('#note').textContent === 'The thread changed while you typed.');
  await bar.locator('#go').click();
  await bar.waitForFunction(() => /Send again/.test(document.querySelector('#note').textContent));
  assert.ok(!posts.some(p => p.body && p.body.text === 'Second one.'), 'a thread switch under the owner sends nothing');
  await bar.locator('#go').click();
  await bar.waitForFunction(() => /Sent|refused|Couldn|said/.test(document.querySelector('#note').textContent));
  assert.strictEqual(await bar.locator('#note').textContent(), 'Sent, signed');
  assert.strictEqual(posts.at(-1).body.text, 'Second one.'); assert.strictEqual(posts.at(-1).body.thread, 'def', 'to the thread it showed at the second Send');
  // Text with hidden characters, or a lone surrogate, is never signed.
  for (const t of ['Ship it.\u202E.ti pihs', 'a\u200Bb']) {
    const r = await bar.evaluate(t => window.bar.send(t, 'def'), t);
    assert.ok(!r.ok && /hidden/.test(r.why), 'hidden characters refused: ' + JSON.stringify(r));
  }
  assert.ok(!(await bar.evaluate(() => window.bar.send('a\uD800b', 'def'))).ok, 'ill-formed text refused');
  await page.evaluate(() => { location.hash = ''; });
  console.log('ok no replay');
  h2Dash = true;
  await bar.waitForFunction(() => document.querySelector('#to').textContent === 'To a new thread').catch(() => { });
  const h2sent = await bar.evaluate(() => window.bar.send('For H2.', ''));
  assert.ok(h2sent.ok && posts.at(-1).dash === 'x-h2-dash' && posts.at(-1).r.ok, 'H2\'s dashboard gets its header and tag: ' + JSON.stringify(h2sent));
  h2Dash = false;
  console.log('ok both dashboards');

  // An inside link loads in the window; an outside one must not (asked of the shell itself: the driver loses track after a blocked link).
  await page.locator('#in').click(); await page.waitForSelector('#thread');
  await page.goBack(); await page.waitForSelector('#out');
  await page.evaluate(() => { document.querySelector('#out').click(); });
  await new Promise(r => setTimeout(r, 1500));
  const at = await showing(app);
  assert.strictEqual(at.length, 1); assert.ok(at[0].startsWith(`http://127.0.0.1:${port}/`), 'outside link stayed out of the window: ' + at);
  // Nor may the Hive's own address send the window elsewhere.
  await page.evaluate(() => { document.querySelector('#away').click(); });
  await new Promise(r => setTimeout(r, 1500));
  const at2 = await showing(app);
  assert.ok(at2.length === 1 && at2[0].startsWith(`http://127.0.0.1:${port}/`), 'a redirect stayed out of the window: ' + at2);
  // The Hive's own page may use notifications; anything else it asks for (location, say) is refused.
  const notif = await page.evaluate(() => Notification.requestPermission());
  assert.strictEqual(notif, 'granted', 'the Hive page may show notifications');
  const geo = await page.evaluate(() => new Promise(r => navigator.geolocation.getCurrentPosition(() => r('allowed'), e => r(e.code === 1 ? 'denied' : 'error ' + e.code), { timeout: 5000 })));
  assert.strictEqual(geo, 'denied', 'location is refused');
  console.log('ok permissions');
  // Right-click on a link: the app shows its own menu (Electron has none), and "Copy link" puts the address on the clipboard.
  // Menu.popup is wrapped to see what it pops; only Linux also draws it (a Mac or Windows menu holds the app until someone closes it).
  await app.evaluate(({ Menu, clipboard }) => {
    clipboard.writeText('');
    const real = Menu.prototype.popup;
    Menu.prototype.popup = function (o) {
      global.popped = this;
      if (process.platform !== 'linux') return;
      real.call(this, o); setTimeout(() => this.closePopup(), 500);
    };
  });
  await page.locator('#out').click({ button: 'right' });
  let menu = null;
  for (let i = 0; i < 50 && !menu; i++) { await new Promise(r => setTimeout(r, 200)); menu = await app.evaluate(() => global.popped ? global.popped.items.map(m => m.label) : null); }
  // A Mac selects the word under a right-click, as Safari does, so Copy (the link's text) is offered there too.
  assert.deepStrictEqual(menu, process.platform === 'darwin' ? ['Copy link', 'Copy'] : ['Copy link'], 'right-click on a link pops the menu');
  const link = await app.evaluate(({ clipboard }) => { global.popped.items[0].click(); return clipboard.readText(); });
  assert.strictEqual(link, 'https://example.com/', '"Copy link" copies the link');
  assert.strictEqual(new URL(page.url()).port, String(port), 'the right-click did not follow the link');
  console.log('ok context menu');
  // A file link on the Hive page saves into the Downloads folder (twice: the second gets a new name), and the window stays on the page.
  await page.evaluate(() => { document.querySelector('#dl').click(); });
  const dl = path.join(home, 'Downloads');
  for (let i = 0; i < 50 && !fs.existsSync(path.join(dl, 'notes.txt')); i++) await new Promise(r => setTimeout(r, 200));
  assert.strictEqual(fs.readFileSync(path.join(dl, 'notes.txt'), 'utf8'), 'hello from the hive');
  await page.evaluate(() => { document.querySelector('#dl').click(); });
  for (let i = 0; i < 50 && !fs.existsSync(path.join(dl, 'notes (1).txt')); i++) await new Promise(r => setTimeout(r, 200));
  assert.ok(fs.existsSync(path.join(dl, 'notes (1).txt')), 'a second download keeps the first');
  assert.ok(page.url().startsWith(`http://127.0.0.1:${port}/`), 'the window stayed on the Hive page');
  console.log('ok download');
  // Sessions (DESIGN-many-hives.md R1, R11): the local Hive keeps the default session, so a sign-in made before the update stays.
  const parts = await app.evaluate(({ webContents, session }, port) => webContents.getAllWebContents()
    .filter(w => w.getURL().startsWith(`http://127.0.0.1:${port}/`)).map(w => w.session === session.defaultSession), port);
  assert.ok(parts.length && parts.every(Boolean), 'the local Hive is in the default session: ' + parts);
  console.log('ok local keeps default session');
  // A session the app didn't set up refuses everything, even for the Hive's own address: a notification and a download.
  const fresh = await app.evaluate(async ({ BrowserWindow }, port) => {
    const w = new BrowserWindow({ show: false, webPreferences: { partition: 'persist:e2e-fresh', sandbox: true, contextIsolation: true } });
    try {
      await w.loadURL(`http://127.0.0.1:${port}/thread`);
      const perm = await w.webContents.executeJavaScript('Notification.requestPermission()');
      const got = await new Promise(res => {
        w.webContents.session.once('will-download', (_e, item) => setTimeout(() => res(item.getState()), 500));   // the app's own handler ran first
        w.webContents.downloadURL(`http://127.0.0.1:${port}/file.txt`);
        setTimeout(() => res('no answer'), 5000);
      });
      return { perm, got };
    } finally { w.destroy(); }
  }, port);
  assert.deepStrictEqual(fresh, { perm: 'denied', got: 'cancelled' }, 'a fresh partition denies');
  console.log('ok fresh partition denies');
  // A certificate nothing trusts is refused, with no way past it, and the refusal is in the log.
  const tls = require('https').createServer({ key: fs.readFileSync(path.join(__dirname, 'selfsigned.pem')), cert: fs.readFileSync(path.join(__dirname, 'selfsigned.pem')) },
    (_q, r) => r.end('<h1 id="bad">should not load</h1>'));
  await new Promise(r => tls.listen(0, '127.0.0.1', r));
  const certAt = `https://127.0.0.1:${tls.address().port}/`;
  const certGot = await app.evaluate(async ({ BrowserWindow }, u) => {
    const w = new BrowserWindow({ show: false });
    try { await w.loadURL(u); return 'loaded ' + await w.webContents.executeJavaScript('document.body.innerText'); }
    catch (e) { return String(e.code || e.message); } finally { w.destroy(); }
  }, certAt);
  tls.close();
  assert.ok(/CERT/.test(certGot), 'a self-signed https page is refused: ' + certGot);
  const userData = await app.evaluate(({ app }) => app.getPath('userData')); appLogAt = path.join(userData, 'app.log');
  const certLog = fs.readFileSync(path.join(userData, 'app.log'), 'utf8');
  assert.ok(certLog.includes('certificate refused ' + certAt), 'the refusal is in the log');
  console.log('ok cert refused');

  // More than one Hive (DESIGN-many-hives.md, step 3): Hives > Connect, by the address as typed; each Hive in its own session.
  if (!rport) { await new Promise(r => remote.listen(0, '127.0.0.1', r)); rport = remote.address().port; }
  const rorigin = `http://127.0.0.1:${rport}`;
  await menuClick(app, 'hives-connect');
  await setup.waitForSelector('#address');
  assert.ok((await showing(app)).every(u => u.startsWith('file:')), 'the Connect screen shows over the Hive');
  const connectTo = async a => {   // what the screen says back (empty once it connected)
    await setup.fill('#address', a); await setup.click('#go');
    await setup.waitForFunction(() => !document.querySelector('#go') || (!document.querySelector('#go').disabled && document.querySelector('#err').textContent), null, { timeout: WAIT });
    return (await setup.locator('#err').count()) ? setup.locator('#err').textContent() : '';
  };
  assert.ok((await connectTo('http://192.168.1.5/')).includes('only for this computer'), 'plain http to another computer is refused');
  assert.ok((await connectTo(`127.0.0.1:${rport}/login#WRONGKEY`)).includes("didn't show it is the Hive"), 'a wrong key is refused');
  assert.strictEqual(rseen.length, 0, 'with the wrong key nothing was loaded from it');
  await setup.screenshot({ path: path.join(shots, '8-connect.png') });
  await setup.fill('#address', `127.0.0.1:${rport}/login#OTHERKEY`); await setup.click('#go');
  const rp = await hive(app, rorigin);
  assert.ok((await showing(app))[0].startsWith(rorigin + '/'), 'the window shows the other Hive');
  assert.strictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), 'Other Hive');
  const hivesJson = () => fs.readFileSync(path.join(userData, 'hives.json'), 'utf8');
  const kept = JSON.parse(hivesJson()), rid = kept.hives.find(h => h.kind === 'remote')?.id;
  assert.ok(rid && kept.hives.find(h => h.id === rid).url === rorigin + '/', 'the Hive is kept by its address: ' + hivesJson());
  assert.ok(!/OTHERKEY|login/.test(hivesJson()), 'and not its key');
  await rp.screenshot({ path: path.join(shots, '9-other-hive.png') });
  console.log('ok add hive');
  // Hives > This computer and back: each Hive's page stays as it was (no reload), the menu says which shows.
  await rp.evaluate(() => { window.__kept = 1; });
  await menuClick(app, 'hive-local');
  assert.ok((await showing(app))[0].startsWith(`http://127.0.0.1:${port}/`), 'Hives > This computer shows the local Hive');
  assert.strictEqual(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('hive-local').checked), true);
  await menuClick(app, 'hive-' + rid);
  assert.ok((await showing(app))[0].startsWith(rorigin + '/'), 'and back');
  assert.strictEqual(await rp.evaluate(() => window.__kept), 1, 'the other Hive was kept open, not loaded again');
  console.log('ok switch hive');
  // Its sign-in is in its own session: the local Hive's (the default session) has no sight of it.
  const jars = await app.evaluate(async ({ session }, rid) => ({ def: (await session.defaultSession.cookies.get({})).map(c => c.name),
    own: (await session.fromPartition('persist:hive-' + rid).cookies.get({})).map(c => c.name) }), rid);
  assert.ok(jars.own.includes('hive') && !jars.def.includes('hive'), 'cookies apart: ' + JSON.stringify(jars));
  console.log('ok cookies apart');
  // The installer's one-time pin link (step 3), typed on Connect as it would come from a hive:// click: the app sends its key
  // with a MAC (never the token), counts the pin only with root's proof, and keeps the Hive's id with it.
  {
    const link = (hive = PIN_HIVE) => `hive://localhost:${rport}/#s=OTHERKEY&pin=${PIN}&hive=${hive}`;
    await menuClick(app, 'hives-connect'); await setup.waitForSelector('#address');
    assert.ok((await connectTo(link('nothex'))).includes("isn't whole"), 'a broken link is refused');
    assert.ok((await connectTo(link())).includes('refused the link: no pin link is open'), 'the pinner\'s refusal is said');
    rpin = 'fake';
    assert.ok((await connectTo(link())).includes("didn't come from the server's root pinner"), 'an ok with no proof is not a pin');
    assert.ok(!JSON.parse(hivesJson()).hives.find(h => h.id === rid).hive, 'and no Hive id is kept for it');
    rpin = 'root';
    const asked = pinAsked.length, t0 = Date.now(), pinned = () => JSON.parse(hivesJson()).hives.find(h => h.id === rid).hive;
    await setup.fill('#address', link()); await setup.click('#go');
    // The app itself gives up after 8 s for the key and 10 s for the pinner, and says so; a wait shorter than that hides its words.
    while (!pinned() && Date.now() - t0 < WAIT) {
      await new Promise(r => setTimeout(r, 100));
      const said = Date.now() - t0 > 3000 && await setup.evaluate(() => (document.querySelector('#err') || {}).textContent || '');
      if (said) throw new Error(`the one-time link: "${said}" after ${Date.now() - t0} ms; the pinner was asked ${pinAsked.length - asked} times`);
    }
    if (Date.now() - t0 > 3000) console.log(`slow link: ${Date.now() - t0} ms, the pinner was asked ${pinAsked.length - asked} times`);
    assert.strictEqual(JSON.parse(hivesJson()).hives.find(h => h.id === rid).hive, PIN_HIVE, 'root\'s pin keeps the Hive id: ' + hivesJson());
    assert.ok((await showing(app))[0].startsWith(rorigin + '/'), 'and the window shows that Hive');
    const links = pinAsked.filter(a => !JSON.parse(a.body).op), last = JSON.parse(links.at(-1).body), keyFile = path.join(userData, 'device-key.json');
    assert.ok(links.length === 3 && pinAsked.every(a => a.dash === '1' && !a.body.includes(PIN)), 'three asks, each with the dash header and none with the token (and the device polls after)');
    assert.ok(/^[A-Za-z0-9_-]{87}$/.test(last.key) && fs.existsSync(keyFile), 'it sent its device key');
    const logged = fs.readFileSync(path.join(userData, 'app.log'), 'utf8');
    assert.ok(!logged.includes(PIN) && !hivesJson().includes(PIN) && logged.includes('pinned this device'), 'the token is in no log or file');
    console.log('ok link pins once (app)');
    // HIVE_PIN_LOOPS=20: stop after this step, done that many times, for a machine where it once took over 10 s (run 52539702842, windows-11-arm).
    if (process.env.HIVE_PIN_LOOPS) {
      const appLog = () => fs.readFileSync(path.join(userData, 'app.log'), 'utf8'), pins = () => appLog().split('pinned this device').length, took = [];
      for (let n = 1; n <= +process.env.HIVE_PIN_LOOPS; n++) {
        await menuClick(app, 'hives-connect'); await setup.waitForSelector('#address');
        rpin = 'off'; await connectTo(link()); rpin = 'fake'; await connectTo(link()); rpin = 'root';
        const was = pins(), asked = pinAsked.length, t = Date.now();
        await setup.fill('#address', link()); await setup.click('#go');
        while (pins() === was && Date.now() - t < 30000) await new Promise(r => setTimeout(r, 20));
        const ms = Date.now() - t; took.push(ms);
        if (ms > 3000) console.log(`SLOW link ${n}: ${ms} ms, the pinner was asked ${pinAsked.length - asked} times; app.log ends:\n` + appLog().split('\n').slice(-12).join('\n'));
      }
      took.sort((a, b) => a - b);
      console.log(`links ${took.length}: middle ${took[took.length >> 1]} ms, longest ${took.at(-1)} ms, over 3 s: ${took.filter(x => x > 3000).length}`);
      try { if (win) wipe(); } catch { } try { forgetHives(); } catch { }   // else the next start finds this one's Hive and opens it
      process.exit(took.at(-1) > 3000 ? 1 : 0);
    }
  }
  // Approve a device (SIGNED-FROM-START.md, step 4). A new device B asks with a commitment to n; this app, pinned by root's link,
  // opens the ask with r; B reveals n; both screens show the same six digits, and Approve here sends a signature the pinner checks.
  {
    const until = async (fn, what, ms = WAIT) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(what); await new Promise(r => setTimeout(r, 150)); } };
    const fpA = Object.keys(devKeys).find(f => devKeys[f].by === 'pin-link');
    assert.ok(fpA && Object.keys(devKeys).length === 1, 'root\'s link pinned this app\'s key, and only it: ' + JSON.stringify(devKeys));
    await bar.waitForFunction(() => document.querySelector('#signed').textContent === 'Signed by this app' && !document.querySelector('#card').className);
    const B = simDevice(), fpB = fpOf(B.key);
    const ask = (n, name = 'Test laptop') => { const c = commitOf(B.key, n); assert.ok(pinDevice({ op: 'ask', hive: PIN_HIVE, key: B.key, c, name }).ok, 'B asks'); return c; };
    const opened = async (c, why) => { const r = await until(() => devAsks[fpB] && devAsks[fpB].c === c && devAsks[fpB].r, why); return r; };
    const cardCode = () => bar.evaluate(() => document.querySelector('#card').className === 'on' && document.querySelector('#yes').textContent === 'Approve' ? document.querySelector('#code').textContent.trim() : '');
    // First ask: the card shows B's name as its own word and B's code; Not mine sends nothing, and the same ask isn't opened again.
    const n1 = lib.hex32(), c1 = ask(n1), r1 = await opened(c1, 'this app opens the ask (its challenge)');
    assert.ok(pinDevice({ op: 'reveal', hive: PIN_HIVE, fp: fpB, n: lib.hex32() }).ok === false, 'a reveal that does not open the commitment is refused');
    assert.ok(pinDevice({ op: 'reveal', hive: PIN_HIVE, fp: fpB, n: n1 }).ok, 'B reveals n');
    const code1 = codeOf(PIN_HIVE, B.key, c1, r1, n1);
    assert.strictEqual(await until(cardCode, 'the Approve card'), code1.slice(0, 3) + ' ' + code1.slice(3), 'the card shows the code B shows');
    assert.match(await bar.locator('#cardText').textContent(), /“Test laptop” \(name as given, not checked\)/);
    await bar.screenshot({ path: path.join(shots, '3c-approve-card.png') });
    await bar.click('#no');
    await bar.waitForFunction(() => !document.querySelector('#card').className && /Not approved/.test(document.querySelector('#note').textContent));
    await new Promise(r => setTimeout(r, 2500));
    assert.ok(!devDone.length && !(await cardCode()), 'Not mine approves nothing, and the card stays away');
    // B asks again (a new n, so a new c): opened afresh. A stale code is refused by the app itself; Approve with the shown one pins B.
    const n2 = lib.hex32(), c2 = ask(n2), r2 = await opened(c2, 'the new ask is opened');
    assert.ok(pinDevice({ op: 'reveal', hive: PIN_HIVE, fp: fpB, n: n2 }).ok);
    const code2 = codeOf(PIN_HIVE, B.key, c2, r2, n2);
    assert.strictEqual(await until(cardCode, 'the card again'), code2.slice(0, 3) + ' ' + code2.slice(3));
    const wrong = await bar.evaluate(([fp, c]) => window.bar.approve(fp, c), [fpB, code1 === '000000' ? '000001' : code1]);
    assert.ok(wrong.ok === false && !devDone.length, 'an approval for a code not on the card is refused: ' + JSON.stringify(wrong));
    await bar.click('#yes');
    await bar.waitForFunction(() => /Approved: “Test laptop” can post signed now/.test(document.querySelector('#note').textContent));
    const done = devDone.at(-1);
    assert.ok(done && done.op === 'approve' && done.fp === fpB && done.by === fpA && devKeys[fpB].by === 'approved:' + fpA, 'the pinner took the approval, signed by this app\'s key: ' + JSON.stringify(devDone.map(d => [d.op, d.fp, d.by])));
    assert.strictEqual(done.q.key, B.key, 'naming B\'s key');
    assert.strictEqual(pinDevice(done.q).ok, false, 'and the same approval sent again does nothing');
    assert.match(pinDevice({ ...done.q, s: lib.approveRequest(B, { hive: PIN_HIVE, key: simDevice().key, c: c2, r: r2, n: n2 }).s }).why, /doesn't name|isn't|verify|asking/, 'nor one with another signature');
    assert.ok(!(await cardCode()), 'the card is gone');
    console.log('ok device approved');
    // The other way round, with two copies of the app at once (Linux: each its own HOME, so its own data and single-instance lock):
    // a second app on this Hive, with no key pinned and no id kept, learns the id from the Hive, asks, and shows its code; this app
    // shows the same code on its card, and once approved here the second app's bar says its messages are signed.
    let fp2 = '';
    if (process.platform === 'linux') {
      const home2 = path.join(home, 'second'), data2 = path.join(home2, '.config', path.basename(userData));
      fs.cpSync(userData, data2, { recursive: true, filter: f => !/(^|[\\/])(Singleton\w*|device-key\.json|app\.log)$/.test(f) });
      const h2 = JSON.parse(fs.readFileSync(path.join(data2, 'hives.json'), 'utf8')); delete h2.hives.find(h => h.id === rid).hive;
      fs.writeFileSync(path.join(data2, 'hives.json'), JSON.stringify(h2));
      pinId = true;
      const app2 = (await start({ HOME: home2, XDG_CONFIG_HOME: path.join(home2, '.config'), XDG_DATA_HOME: path.join(home2, '.local/share') })).app;
      cur = setup;
      try {
        const bar2 = await until(() => app2.windows().find(p => /composer\.html$/.test(p.url().split(/[?#]/)[0])), 'the second app\'s bar, once the Hive told it its id');
        await bar2.waitForFunction(() => document.querySelector('#signed').textContent === 'Not approved yet' && document.querySelector('#code'), null, { timeout: WAIT });
        const theirs = (await bar2.locator('#code').textContent()).trim();
        assert.strictEqual(await until(cardCode, 'this app\'s card for the second app'), theirs, 'both screens show the same code');
        assert.ok(JSON.parse(fs.readFileSync(path.join(data2, 'hives.json'), 'utf8')).hives.find(h => h.id === rid).hive === PIN_HIVE, 'the second app kept the id the Hive gave');
        await bar2.screenshot({ path: path.join(shots, '3d-asking.png') });
        await bar.click('#yes');
        await bar2.waitForFunction(() => document.querySelector('#signed').textContent === 'Signed by this app' && !document.querySelector('#card').className, null, { timeout: WAIT });
        fp2 = devDone.at(-1).fp;
        assert.ok(devDone.at(-1).op === 'approve' && devDone.at(-1).by === fpA && fp2 !== fpB && !devKeys[fp2].revoked, 'the second app is pinned, approved from this one');
        console.log('ok device approved (two apps)');
      } finally { await app2.close(); }
    }
    pinId = false;
    // Hives > Manage > Devices: the keys pinned for the Hive, and Remove (asked twice) withdraws one with a signature from this app.
    await menuClick(app, 'hives-manager');
    await setup.click('#devices-' + rid);
    const rows = () => setup.$$eval('#devs-' + rid + ' .dev span', xs => xs.map(x => x.textContent));
    const listed = await until(async () => { const r = await rows(); return r.length === (fp2 ? 3 : 2) && r; }, 'the devices list');
    assert.ok(listed.some(t => t === require('os').hostname().slice(0, 40) + ' (this one), since ' + new Date().toISOString().slice(0, 10) + ', by its pin link') && listed.some(t => /^Test laptop, since \d{4}-\d\d-\d\d, approved from this device$/.test(t)), 'each with how it was pinned: ' + listed);
    await setup.screenshot({ path: path.join(shots, '10b-devices.png') });
    assert.strictEqual(await setup.locator('#remove-dev-' + fpA).count(), 1, 'this device can be removed too, while it isn\'t the last');
    await setup.click('#remove-dev-' + fpB);
    assert.ok(!devKeys[fpB].revoked, 'one click does not remove it');
    await setup.click('#remove-dev-' + fpB);
    await until(() => devKeys[fpB].revoked, 'the removal reached the pinner');
    assert.ok(devDone.at(-1).op === 'revoke' && devDone.at(-1).by === fpA, 'signed by this app');
    await until(async () => { const r = await rows(); return r.length === (fp2 ? 2 : 1) && !r.some(t => /Test laptop/.test(t)); }, 'and it left the list');
    assert.strictEqual(pinDevice({ op: 'ask', hive: PIN_HIVE, key: B.key, c: commitOf(B.key, lib.hex32()) }).ok, false, 'a removed key can\'t ask again');
    console.log('ok devices list');
    await menuClick(app, 'hive-' + rid);
    await until(async () => (await showing(app))[0].startsWith(rorigin + '/'), 'back on the other Hive');
  }
  // A window its page opens stays in its session, so it is signed in to that Hive (the cookie-only page shows).
  const [pop] = await Promise.all([app.waitForEvent('window'), rp.click('#pop')]);
  await pop.waitForSelector('#remote', { timeout: WAIT });
  const sess = await app.evaluate(({ webContents, session }, [o, rid]) => webContents.getAllWebContents().filter(w => w.getURL().startsWith(o + '/'))
    .map(w => w.session === session.fromPartition('persist:hive-' + rid)), [rorigin, rid]);
  assert.ok(sess.length === 2 && sess.every(Boolean), 'the popup is in the Hive\'s session: ' + sess);
  await pop.close();
  console.log('ok popup same session');
  // Many windows (step 4). With two Hives the rail shows down the left of the window, the Hive's view beside it.
  await setup.waitForSelector('#rail:not([hidden]) #tile-' + rid + '.on');
  assert.strictEqual(await setup.locator('#rail .tile').count(), 2, 'a tile for each Hive');
  assert.strictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).getBounds().x), 72, 'the view sits beside the rail');
  await setup.screenshot({ path: path.join(shots, '11-rail.png') });   // the rail (the page under the view) and the view beside it, as two pictures
  fs.writeFileSync(path.join(shots, '11-rail-view.png'), Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  await setup.click('#tile-local');
  await setup.waitForSelector('#tile-local.on');
  assert.ok((await showing(app))[0].startsWith(`http://127.0.0.1:${port}/`), 'its tile shows the local Hive');
  await setup.click('#tile-' + rid);
  await setup.waitForSelector('#tile-' + rid + '.on');
  assert.ok((await showing(app))[0].startsWith(rorigin + '/'), 'and back');
  console.log('ok rail');
  // Step 8b: a Hive's own logo is on its tile, fetched in its own session (the logo needs its sign-in); with none, the letter.
  await setup.waitForSelector(`#tile-${rid} .hex img`, { timeout: WAIT });
  assert.strictEqual(await setup.getAttribute(`#tile-${rid} .hex img`, 'src'), 'data:image/png;base64,' + LOGO, 'the tile shows the Hive\'s logo');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(userData, 'icons.json'), 'utf8'))[rid], 'data:image/png;base64,' + LOGO, 'and keeps it');
  assert.strictEqual(await setup.locator('#tile-local .hex img').count(), 0, 'a Hive with no logo has none');
  assert.strictEqual(await setup.locator('#tile-local .hex').textContent(), 'T', 'but its letter');
  await setup.screenshot({ path: path.join(shots, '11b-rail-icon.png') });
  console.log('ok rail icon');
  // Its logo taken away in its Settings: the page draws the built-in mark, and the tile has its letter again.
  await rp.evaluate(() => { document.querySelector('link[rel=icon]').href = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><path d="M781 389.2l106.6 61.4"/></svg>'); });
  await setup.waitForFunction(id => !document.querySelector(`#tile-${id} .hex img`), rid, { timeout: WAIT });
  assert.strictEqual(await setup.locator(`#tile-${rid} .hex`).textContent(), '1', 'its letter: ' + await setup.locator(`#tile-${rid} .hex`).textContent());
  assert.ok(!(rid in JSON.parse(fs.readFileSync(path.join(userData, 'icons.json'), 'utf8'))), 'and the kept logo went');
  console.log('ok rail letter');
  const ids0 = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.id));
  const until = async (fn, what) => { const end = Date.now() + WAIT; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(what + ': ' + JSON.stringify(await showing(app))); await new Promise(r => setTimeout(r, 200)); } };
  // App layer, step 1: notices and counts from every Hive on the rail. The window shows this computer's Hive; a post for the person
  // lands on the other one: one system notice, whose click shows that thread in that Hive; its tile and the app's badge count it.
  const inboxLog = () => fs.readFileSync(path.join(userData, 'app.log'), 'utf8');
  await until(() => inboxLog().includes(`inbox 127.0.0.1:${rport} answers`), 'the other Hive\'s inbox answers');
  assert.ok(/HiveApp\/1/.test(await rp.evaluate(() => navigator.userAgent)), 'the Hive view says HiveApp/1');
  await setup.click('#tile-local');
  await setup.waitForSelector('#tile-local.on');
  await new Promise(r => setTimeout(r, 2000));   // a poll with nothing new: no notice
  const notices = () => app.evaluate(() => (globalThis.notices || []).map(n => ({ hive: n.hive, id: n.id, title: n.title, body: n.body })));
  assert.deepStrictEqual(await notices(), [], 'what was there before gives no notice');
  rinbox.items.unshift({ id: 'nt1', thread: 'th_9', name: 'Ship it', at: '2026-12-01T09:00:00Z', read: false, text: 'The build is green.' }); rinbox.unread = 1;
  const got = await until(async () => { const n = await notices(); return n.length ? n : null; }, 'a notice for the post on the other Hive');
  assert.deepStrictEqual(got, [{ hive: rid, id: 'nt1', title: JSON.parse(hivesJson()).hives.find(h => h.id === rid).name + ': Ship it', body: 'The build is green.' }], 'one notice, named by Hive and thread: ' + JSON.stringify(got));
  await setup.waitForSelector(`#tile-${rid} .count`, { timeout: WAIT });
  assert.strictEqual(await setup.locator(`#tile-${rid} .count`).textContent(), '1', 'the tile counts it');
  assert.ok((await setup.getAttribute(`#tile-${rid}`, 'aria-label')).includes('1 unread'), 'and says so to a screen reader');
  assert.strictEqual(await setup.locator('#tile-local .count').count(), 0, 'a Hive with nothing unread has no count');
  assert.strictEqual(await app.evaluate(() => globalThis.badge), 1, 'the app\'s badge counts it');
  await setup.screenshot({ path: path.join(shots, '11c-rail-count.png') });
  await app.evaluate(() => globalThis.notices[0].click());
  await setup.waitForSelector(`#tile-${rid}.on`);
  await until(async () => (await showing(app))[0] === rorigin + '/#comms/th_9', 'the notice\'s click shows that thread');
  console.log('ok notice other hive');
  rinbox.items[0].read = true; rinbox.unread = 0;   // read there
  await setup.waitForFunction(id => !document.querySelector(`#tile-${id} .count`), rid, { timeout: WAIT });
  await until(() => app.evaluate(() => globalThis.badge === 0), 'the badge empties once it is read');
  console.log('ok rail counts');
  // No double notices: the page is told it is in the app (HiveApp/1, so the dash drops its own and its Web Push), and an older
  // page that would still ask may not show notices of its own; a post is said once, however often the app asks.
  assert.strictEqual(await rp.evaluate(() => Notification.requestPermission()), 'denied', 'the other Hive\'s page shows no notices of its own');
  await new Promise(r => setTimeout(r, 3500));
  assert.strictEqual((await notices()).length, 1, 'the post was said once');
  console.log('ok no double push');
  // A post that says the Hive's Claude sign-in was rejected: its notice's click opens that Hive's Accounts with the sign-in
  // started (lib.noticeUrl), not the thread, since signing in again is the one thing the person can do about it.
  // No notice while a focused window shows that Hive (main.js `looking`), and the click above left it showing: show this computer's first.
  await setup.click('#tile-local');
  await setup.waitForSelector('#tile-local.on');
  rinbox.items.unshift({ id: 'nt3', thread: 'th_7', name: 'Agents', at: '2026-12-01T09:30:00Z', read: false, text: 'Sign in again to Claude: 2 agents are waiting. Settings > Accounts.' }); rinbox.unread = 1;
  await until(() => app.evaluate(() => (globalThis.notices || []).some(n => n.id === 'nt3')), 'a notice for the sign-in post');
  await app.evaluate(() => globalThis.notices.find(n => n.id === 'nt3').click());
  await setup.waitForSelector(`#tile-${rid}.on`);
  await until(async () => (await showing(app))[0] === rorigin + '/#settings/accounts/signin', 'the sign-in notice\'s click opens Accounts with the sign-in');
  rinbox.items[0].read = true; rinbox.unread = 0;
  await until(() => app.evaluate(() => globalThis.badge === 0), 'the badge empties once it is read');
  console.log('ok signin notice');
  // The setup reminder (SETUP-REMIND.md): this computer's Hive says its setup was left before Finish while the window shows the
  // other Hive. The app keeps when it first saw that, says it once a (shortened) day later, and its click shows that Hive.
  const reminders = () => app.evaluate(() => (globalThis.said || []).filter(n => n.title === 'Your Hive is waiting for you').map(n => n.body));
  assert.ok(await setup.locator(`#tile-${rid}.on`).count(), 'the window shows the other Hive');
  const remindAt = inboxLog().length;   // app.log outlives a pass on Windows and the Mac (forgetHives keeps it): only this step's lines
  setupAnswer = { settings: { setup_done: false } };
  await until(() => inboxLog().slice(remindAt).includes('setup left before Finish'), 'the app sees setup was left');
  assert.ok(JSON.parse(hivesJson()).setupFalseSince > 0, 'and keeps when, in hives.json');
  await until(async () => (await reminders()).length, 'the reminder once the day is up');
  assert.deepStrictEqual(await reminders(), ["Your Hive's setup isn't finished yet. Click to pick up where you left off. This note won't come again."]);
  assert.ok(JSON.parse(hivesJson()).remindedSetup > 0, 'marked as said, in hives.json');
  await app.evaluate(() => globalThis.said.find(n => n.title === 'Your Hive is waiting for you').click());
  await setup.waitForSelector('#tile-local.on', { timeout: WAIT });
  await new Promise(r => setTimeout(r, 3500));
  assert.strictEqual((await reminders()).length, 1, 'said once, never again');
  setupAnswer = null;
  await setup.click(`#tile-${rid}`); await setup.waitForSelector(`#tile-${rid}.on`);   // back as the next steps want it
  console.log('ok setup reminder');
  // Step 8c: a labelled Menu button on the rail opens the Hives menu (each Hive, Connect, Manage, the sidebar's fold).
  const viewX = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).getBounds().x);
  assert.strictEqual((await setup.locator('#rail-menu').textContent()).trim(), 'Menu', 'the button says Menu');
  await app.evaluate(() => { globalThis.lastMainMenu = null; });
  await setup.click('#rail-menu');
  const mm = await until(() => app.evaluate(() => { const r = globalThis.lastMainMenu; if (!r) return null; r.menu.closePopup(); return r.ids; }), 'the Hives menu');
  for (const id of ['hive-local', 'hive-' + rid, 'hives-new-window', 'hives-connect', 'hives-manager', 'hives-sidebar']) assert.ok(mm.includes(id), id + ' in the menu: ' + mm);
  console.log('ok menu button');
  // Its Hide folds the rail to a strip in every window and the Hive's page gets the width; a click on the strip opens it again.
  await setup.click('#rail-fold');
  await setup.waitForSelector('#rail.folded #rail-open');
  assert.strictEqual(await setup.locator('#rail .tile').count(), 0, 'folded, no tiles');
  await until(async () => await viewX() === 16, 'the view beside the strip');
  assert.strictEqual(JSON.parse(hivesJson()).railFolded, true, 'kept: ' + hivesJson());
  await setup.screenshot({ path: path.join(shots, '11c-rail-folded.png') });
  await setup.click('#rail-open');
  await setup.waitForSelector('#rail:not(.folded) #tile-' + rid);
  await until(async () => await viewX() === 72, 'the view beside the open rail');
  assert.ok(!('railFolded' in JSON.parse(hivesJson())), 'open is kept too');
  await setup.screenshot({ path: path.join(shots, '11c-rail-menu.png') });
  // A link to the Hive's own page with target=_blank opens a window of the app on that Hive, signed in (its session).
  await rp.click('#same');
  await until(async () => { const s = await showing(app); return s.length === 2 && s.every(u => u.startsWith(rorigin + '/')); }, 'a second window on the other Hive');
  console.log('ok link same hive window');
  // A link to another Hive in the list opens there (in its own session), not in this Hive's view, and not in the browser.
  await rp.evaluate(() => document.getElementById('other').click());   // (the app stops the navigation; page.click would wait for it)
  await until(async () => (await showing(app)).includes(`http://127.0.0.1:${port}/thread`), 'the local Hive in a window of its own');
  assert.ok(rp.url().startsWith(rorigin + '/'), 'the other Hive\'s page stayed where it was');
  console.log('ok link other hive');
  const logText = () => fs.readFileSync(path.join(userData, 'app.log'), 'utf8');
  const before = (logText().match(/external example\.com/g) || []).length;
  await rp.evaluate(() => document.getElementById('far').click());
  await until(async () => (logText().match(/external example\.com/g) || []).length > before, 'the link outside went to the browser');
  assert.ok(rp.url().startsWith(rorigin + '/'), 'and the page stayed');
  console.log('ok link outside browser');
  // Help: the repo and its Discussions, opened in the person's browser.
  const ghBefore = (logText().match(/external github\.com/g) || []).length;
  await menuClick(app, 'help-github'); await menuClick(app, 'help-ask');
  await until(async () => (logText().match(/external github\.com/g) || []).length === ghBefore + 2, 'both Help links went to the browser');
  console.log('ok help menu');
  // The links the dash itself draws (k3280), each where it should go.
  const wins0 = (await showing(app)).length, dlDir = path.join(home, 'Downloads');
  const externals = host => (logText().match(new RegExp('external ' + host.replace('.', '\\.'), 'g')) || []).length;
  // A thread link moves the page in place: no new window, nothing sent to the browser.
  await rp.evaluate(() => document.getElementById('hash').click());
  await until(async () => rp.url().endsWith('#thread/abc'), 'the thread link moved the page');
  assert.strictEqual((await showing(app)).length, wins0, 'no window for a thread link');
  // A post's outside link (a new tab, no opener, no referrer) and an email address go out: the browser, the mail app.
  for (const [id, host] of [['fartab', 'example.org'], ['mail', 'mailto']]) {
    const n = externals(host);
    await rp.evaluate(id => document.getElementById(id).click(), id);
    await until(async () => externals(host) > n, id + ' went out');
  }
  // The feedback form's GitHub link: no blank window; the page goes there itself, which the app sends to the browser.
  const nNet = externals('example.net');
  await rp.evaluate(() => document.getElementById('blank').click());
  await until(async () => externals('example.net') > nNet, 'the blank tab\'s link went to the browser');
  assert.ok(rp.url().startsWith(rorigin + '/'), 'the page stayed');
  assert.strictEqual((await showing(app)).length, wins0, 'and no blank window');
  // Ctrl+click (Cmd on a Mac) on a thread link: a new window of the app at that thread.
  // (a real click, sent to the view: page.click would wait on the navigation the app stopped above)
  const hashAt = await rp.evaluate(() => { const r = document.getElementById('hash').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; });
  await app.evaluate(({ webContents }, { url, at, mod }) => {
    const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: at.x, y: at.y, button: 'left', clickCount: 1, modifiers: [mod] });
  }, { url: rorigin + '/#thread/abc', at: hashAt, mod: mac ? 'meta' : 'control' });
  await until(async () => (await showing(app)).filter(u => u === rorigin + '/#thread/abc').length === 2, 'the thread in a new window');
  // A PDF's "Open in new tab": a window of the app shows it, not a download.
  await rp.evaluate(() => document.getElementById('pdf').click());
  await until(async () => (await showing(app)).includes(rorigin + '/doc.pdf?view=1'), 'the PDF in a window');
  await new Promise(r => setTimeout(r, 1500));
  assert.ok(!fs.existsSync(path.join(dlDir, 'doc.pdf')) && !/download doc\.pdf/.test(logText()), 'the PDF was shown, not saved');
  const pdfShot = await app.evaluate(async ({ webContents }, url) => {   // a picture of it, to see the viewer drew the page
    const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
    return (await wc.capturePage()).toPNG().toString('base64');
  }, rorigin + '/doc.pdf?view=1');
  fs.writeFileSync(path.join(shots, '11d-pdf-new-tab.png'), Buffer.from(pdfShot, 'base64'));
  // A file that downloads, opened in a new tab: saved to Downloads, and no empty window is left for it.
  const nWins = (await showing(app)).length;
  await rp.evaluate(() => document.getElementById('zip').click());
  await until(async () => fs.existsSync(path.join(dlDir, 'a.zip')), 'the file saved');
  await until(async () => (await showing(app)).length === nWins, 'no empty window left for the download');
  assert.ok(rp.url().startsWith(rorigin + '/'), 'the page stayed');
  console.log('ok dash link shapes');
  await app.evaluate(({ BrowserWindow }, ids0) => BrowserWindow.getAllWindows().filter(w => !ids0.includes(w.id)).forEach(w => w.close()), ids0);
  await until(async () => (await showing(app)).length === 1, 'back to one window');
  // Hives > New Window (Ctrl+Shift+N; the Mac's menu): a second window on the same Hive, a little down from the first.
  if (process.platform === 'darwin') await menuClick(app, 'hives-new-window');
  else await app.evaluate(({ BrowserWindow }) => { const wc = BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents; for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'N', modifiers: ['control', 'shift'] }); });
  await until(async () => { const s = await showing(app); return s.length === 2 && s.every(u => u.startsWith(rorigin + '/')); }, 'a new window');
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.getBounds()));
  assert.ok(bounds[0].x !== bounds[1].x || bounds[0].y !== bounds[1].y, 'not right on top of the first: ' + JSON.stringify(bounds));
  console.log('ok new window');
  // The new window moves to the local Hive by its own rail; the first stays on the other Hive.
  const setup2 = await until(async () => app.windows().find(p => p !== setup && /setup\.html/.test(p.url())), 'the new window\'s page');
  await setup2.waitForSelector('#tile-local');
  await setup2.click('#tile-local');
  await until(async () => { const s = await showing(app); return s.some(u => u.startsWith(rorigin + '/')) && s.some(u => u.startsWith(`http://127.0.0.1:${port}/`)); }, 'one window on each Hive');
  await menuClick(app, 'hives-sidebar');   // the menu's own item folds it too; folded, it stays so after a restart
  await setup.waitForSelector('#rail.folded #rail-open');
  await new Promise(r => setTimeout(r, 700));   // the windows' places are saved a moment after a move
  await app.close();

  // App layer, step 2: the tray lists each Hive with its count; closing the last window leaves the app there, still telling
  // of new posts; it brings a window back and has Quit. (HIVE_APP_TRAY 1: this machine shows tray icons; the rest of this
  // test runs as one that doesn't, where closing the last window quits.)
  {
    // This block leaves the list and the windows as the test after it expects them.
    const keep = ['hives.json', 'window-state.json'].map(f => path.join(userData, f)).map(f => [f, fs.readFileSync(f)]);
    rinbox.items = []; rinbox.unread = 2;
    // The pinning tests left the other Hive with the pinner's stand-in id; its dashboard checks posts against OTHERHIVE.
    { const j = JSON.parse(hivesJson()); j.hives.find(h => h.id === rid).hive = OTHERHIVE; fs.writeFileSync(keep[0][0], JSON.stringify(j)); }
    ({ app, page } = await start({ HIVE_APP_TRAY: '1' }));
    const until = async (fn, what) => { const end = Date.now() + WAIT; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(what + ': ' + JSON.stringify(await app.evaluate(() => globalThis.tray && globalThis.tray.items))); await new Promise(r => setTimeout(r, 200)); } };
    const label = id => app.evaluate((_e, id) => (globalThis.tray?.items.find(i => i[0] === id) || [])[1], id);
    const trayClick = id => app.evaluate((_e, id) => globalThis.tray.menu.getMenuItemById(id).click(), id);
    const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    const closeAll = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.close()));
    const rname = JSON.parse(hivesJson()).hives.find(h => h.id === rid).name;
    await until(async () => (await label('tray-' + rid)) === `${rname} (2 unread)`, 'the tray counts the other Hive');
    assert.strictEqual(await label('tray-local'), 'This computer', 'no count on a Hive with nothing unread');
    assert.strictEqual(await app.evaluate(() => globalThis.tray.tip), 'Hive: 2 unread');
    console.log('ok tray counts');

    // Step 3: the system-wide shortcut's composer. A test can't press a system-wide key everywhere, so it checks the system
    // holds it and calls what it calls. Wayland and some runners may refuse it; then the tray's New Post is the way in.
    const held = await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered(globalThis.quickPost.key));
    if (process.platform === 'linux') assert.ok(held, 'the shortcut is registered');
    else if (!held) console.log('note: the system refused the shortcut here');
    if (held) {   // the Hives menu's switch lets the key go back to other apps, and takes it again
      const isOn = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered(globalThis.quickPost.key));
      await app.evaluate(() => globalThis.quickPost.set(false));
      assert.ok(!(await isOn()), 'the shortcut is let go when turned off');
      await app.evaluate(() => globalThis.quickPost.set(true));
      assert.ok(await isOn(), 'the shortcut is held again when turned on');
      console.log('ok shortcut switch');
    }
    const composer = async open => {
      await open();
      const q = await until(async () => app.windows().find(p => /composer\.html\?quick/.test(p.url()) && !p.isClosed()), 'the composer opens');
      await q.waitForFunction(() => document.querySelector('#pick').options.length > 0);
      return q;
    };
    let q = await composer(() => app.evaluate(() => globalThis.quickPost.open()));
    await q.selectOption('#pick', rid);
    await q.fill('#t', 'From anywhere.');
    await q.screenshot({ path: path.join(shots, '11c-quick-post.png') });
    const before = posts.length;
    await q.press('#t', 'Enter');
    await until(async () => posts.length > before, 'the post arrives');
    const sent = posts.at(-1);
    assert.strictEqual(sent.at, 'remote', 'only to the Hive picked');
    assert.ok(sent.r.ok, 'signed: ' + JSON.stringify(sent.r));
    assert.ok(sent.raw.includes('From anywhere.'), sent.raw);
    await until(async () => q.isClosed(), 'the composer closes after sending');
    assert.strictEqual(posts.length, before + 1, 'sent once');
    q = await composer(() => trayClick('tray-post'));
    assert.strictEqual(await q.inputValue('#pick'), rid, 'the Hive used last is picked');
    await q.fill('#t', 'half typed');
    await q.press('#t', 'Escape');
    await q.waitForFunction(() => /Esc again/.test(document.querySelector('#note').textContent));
    await q.press('#t', 'Escape').catch(() => { });
    await until(async () => q.isClosed(), 'Esc twice closes it');
    console.log('ok quick post signed');

    // Step 6 (ask k3783): the same shortcut pressed as the system presses it, with nothing in the app called for it.
    // Windows and Mac build machines must pass; Linux does where xdotool is installed.
    const keys = {
      win32: ['powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ErrorActionPreference = 'Stop'
Add-Type -Name K -Namespace H -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);'
foreach ($k in 0x11, 0x10, 0x20) { [H.K]::keybd_event($k, 0, 0, [UIntPtr]::Zero) }
Start-Sleep -Milliseconds 100
foreach ($k in 0x20, 0x10, 0x11) { [H.K]::keybd_event($k, 0, 2, [UIntPtr]::Zero) }`, 'utf16le').toString('base64')]],
      darwin: ['osascript', ['-e', 'tell application "System Events" to key code 49 using {command down, shift down}']],
      linux: ['xdotool', ['key', 'ctrl+shift+space']],
    }[process.platform];
    if (process.platform !== 'linux' || require('child_process').spawnSync('xdotool', ['version']).status === 0) {
      assert.ok(!app.windows().some(p => /composer\.html\?quick/.test(p.url()) && !p.isClosed()), 'no composer before the key press');
      // Not execFileSync: the stand-in Hives answer from this process, and the app leaves one that stops answering.
      q = await composer(() => require('util').promisify(require('child_process').execFile)(keys[0], keys[1], { timeout: 60000 }));
      await q.selectOption('#pick', rid);
      await q.fill('#t', 'From the keyboard.');
      const had = posts.length;
      await q.press('#t', 'Enter');
      await until(async () => posts.length > had, 'the post from the shortcut arrives');
      assert.ok(posts.at(-1).r.ok, 'signed: ' + JSON.stringify(posts.at(-1).r));
      assert.ok(posts.at(-1).raw.includes('From the keyboard.'), posts.at(-1).raw);
      await until(async () => q.isClosed(), 'the composer closes after sending');
      console.log('ok shortcut pressed');
    } else console.log('note: no xdotool here, so the shortcut is not pressed');

    // Step 4: each rail icon says whether its Hive can be reached, and a post to one that can't is kept and sent later.
    const rail = async (id, state) => { await until(async () => { const p = app.windows().find(p => /setup\.html/.test(p.url()) && !p.isClosed()); return p && (await p.locator(`#tile-${id} .health.${state}`).count()) === 1; }, `the icon of ${id} shows ${state}`); };
    await menuClick(app, 'hives-manager');   // a window with the app's page and rail
    await menuClick(app, 'hives-sidebar');   // unfolded (a test before folded it; the strip shows no marks)
    await rail(rid, 'ok'); await rail('local', 'ok');
    rstate = 'down'; await rail(rid, 'down'); await rail('local', 'ok');
    await app.windows().find(p => /setup\.html/.test(p.url()) && !p.isClosed()).screenshot({ path: path.join(shots, '11e-rail-health.png') });
    rstate = 'signin'; await rail(rid, 'signin');
    rstate = ''; await rail(rid, 'ok');
    console.log('ok rail health');
    // Step 5: files dropped on a Hive's rail icon are uploaded to that Hive and go out with the signed post. The drop is a real
    // one (the browser's own drag input), so the app reads the paths as it does for a person's.
    {
      const nav = app.windows().find(p => /setup\.html/.test(p.url()) && !p.isClosed());
      const dir = fs.mkdtempSync(path.join(home, 'drop-')), one = path.join(dir, 'note one.txt'), two = path.join(dir, 'two.bin');
      fs.writeFileSync(one, 'first file'); fs.writeFileSync(two, Buffer.from([0, 1, 2, 255]));
      const cdp = await nav.context().newCDPSession(nav);
      const drop = async (id, files) => {
        // The rail is redrawn as Hives answer, and a box asked for in that instant is null (an Intel Mac, run 46714121681).
        const b = await until(() => nav.locator('#tile-' + id).boundingBox(), 'the icon is there to drop on'), at = { x: b.x + b.width / 2, y: b.y + b.height / 2, data: { items: [], files, dragOperationsMask: 1 } };
        for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at });
      };
      const had = posts.length;
      const q = await composer(() => drop(rid, [one, two]));
      await q.waitForFunction(() => document.querySelector('#files').textContent === 'Attached: note one.txt, two.bin');
      assert.deepStrictEqual(uploads.map(u => [u.name, [...u.bytes]]), [['note one.txt', [...Buffer.from('first file')]], ['two.bin', [0, 1, 2, 255]]], 'uploaded whole');
      assert.strictEqual(await q.inputValue('#pick'), rid, 'to the Hive dropped on');
      assert.ok(await q.locator('#pick').isDisabled(), 'and no other');
      assert.strictEqual(posts.length, had, 'nothing posted by the drop itself');
      await q.fill('#t', 'Read these.');
      await q.screenshot({ path: path.join(shots, '11g-drop-on-rail.png') });
      await q.press('#t', 'Enter');
      await until(async () => posts.length > had, 'the post arrives');
      const p = posts.at(-1);
      assert.ok(p.at === 'remote' && p.r.ok, 'signed: ' + JSON.stringify(p.r));
      assert.deepStrictEqual(JSON.parse(p.raw).files, uploads.map(u => u.ref), 'with the files');
      await until(async () => q.isClosed(), 'the composer closes');
      const again = await composer(() => app.evaluate(() => globalThis.quickPost.open()));
      assert.strictEqual(await again.locator('#files').textContent(), '', 'the next post has no files');
      assert.ok(await again.locator('#pick').isEnabled());
      await again.press('#t', 'Escape').catch(() => { });
      await until(async () => again.isClosed(), 'closed');
      const bad = await composer(() => drop(rid, [dir]));
      await bad.waitForFunction(() => /not folders/.test(document.querySelector('#note').textContent));
      assert.strictEqual(uploads.length, 2, 'a folder is not sent');
      await bad.press('#t', 'Escape').catch(() => { });
      await until(async () => bad.isClosed(), 'closed');
      await cdp.detach();
      console.log('ok drop on rail');
    }
    const keptFile = path.join(userData, 'kept-posts.json'), keptNow = () => { try { return JSON.parse(fs.readFileSync(keptFile, 'utf8')); } catch { return null; } };
    const typeAway = async text => {
      const q = await composer(() => app.evaluate(() => globalThis.quickPost.open()));
      await q.selectOption('#pick', rid);
      await q.fill('#t', text);
      await q.press('#t', 'Enter');
      await q.waitForFunction(() => /Kept on this computer/.test(document.querySelector('#note').textContent));
      assert.strictEqual(await q.inputValue('#t'), '', 'the box is cleared');
      await q.screenshot({ path: path.join(shots, '11f-kept-post.png') });
      await until(async () => q.isClosed(), 'the composer closes');
    };
    const held0 = posts.length;
    rstate = 'down'; await rail(rid, 'down');
    await typeAway('Typed while away.');
    assert.strictEqual(posts.length, held0, 'nothing sent while away');
    assert.strictEqual(keptNow().v, 1, 'kept in a file');
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(keptFile).mode & 0o777, 0o600, "the owner's only");
    await app.close();
    ({ app, page } = await start({ HIVE_APP_TRAY: '1' }));   // it survives a restart
    await new Promise(r => setTimeout(r, 3500));
    assert.strictEqual(posts.length, held0, 'still not sent');
    rstate = '';
    await until(async () => posts.length > held0, 'sent when it is back');
    const late = posts.at(-1);
    assert.ok(late.at === 'remote' && late.r.ok && late.raw.includes('Typed while away.'), 'signed then: ' + JSON.stringify(late.r));
    await until(() => app.evaluate(() => (globalThis.said || []).some(n => /^Sent to /.test(n.title))), 'it says so');
    await new Promise(r => setTimeout(r, 3500));
    assert.strictEqual(posts.length, held0 + 1, 'sent once');
    // One the Hive turns down comes back in the composer, and Esc twice drops it.
    rstate = 'down'; await menuClick(app, 'hives-manager'); await rail(rid, 'down');
    await typeAway('Turned down later.');
    rstate = 'refuse';
    await until(() => app.evaluate(() => (globalThis.said || []).some(n => /wasn't sent/.test(n.title))), "it says it wasn't sent");
    q = await composer(() => app.evaluate(() => globalThis.quickPost.open()));
    await q.waitForFunction(() => document.querySelector('#t').value === 'Turned down later.' && /Not sent/.test(document.querySelector('#note').textContent));
    await q.press('#t', 'Escape');
    await q.waitForFunction(() => /Esc again/.test(document.querySelector('#note').textContent));
    await q.press('#t', 'Escape').catch(() => { });
    await until(async () => q.isClosed(), 'dropped');
    // Where the keychain locks the device key (Windows) the list is locked too: the app unlocks it for the test.
    const keptList = async () => { const j = keptNow(); return j && (j.enc ? JSON.parse(await app.evaluate(({ safeStorage }, d) => safeStorage.decryptString(Buffer.from(d, 'base64')), j.data)) : j.data); };
    await until(async () => JSON.stringify(await keptList()) === '[]', 'nothing left');
    rstate = '';
    console.log('ok draft kept offline');
    await until(windows, 'a window');
    await closeAll();
    await until(async () => (await windows()) === 0, 'every window closes');
    await new Promise(r => setTimeout(r, 1500));
    assert.strictEqual(app.process().exitCode, null, 'the app is still running');
    rinbox.items.unshift({ id: 'nt2', thread: 'th_8', name: 'While closed', at: '2026-12-01T10:00:00Z', read: false, text: 'Still here.' }); rinbox.unread = 3;
    await until(() => app.evaluate(() => (globalThis.notices || []).some(n => n.id === 'nt2')), 'a notice with no window open');
    await until(async () => (await label('tray-' + rid)) === `${rname} (3 unread)`, 'the tray count follows');
    await trayClick('tray-open');
    await until(async () => (await windows()) === 1, 'Open Hive brings a window back');
    await closeAll();
    await until(async () => (await windows()) === 0, 'closed again');
    await trayClick('tray-' + rid);
    await until(async () => { const s = await showing(app); return s.length === 1 && s[0].startsWith(rorigin + '/'); }, 'a Hive picked in the tray opens');
    await closeAll();
    await until(async () => (await windows()) === 0, 'and closed');
    const gone = new Promise(r => app.process().once('exit', r));
    await trayClick('tray-quit').catch(() => { });   // the app can be gone before the answer is
    await Promise.race([gone, new Promise((_, rej) => setTimeout(() => rej(new Error('Quit in the tray menu did not quit')), 15000))]);
    console.log('ok close keeps tray');

    // Start at login: on from the first start, off from the Hives screen and still off after a restart, on again. Linux: the
    // autostart file in this throwaway home. Mac and Windows: what the app would tell the system (a test registers nothing).
    const state = JSON.parse(hivesJson()); delete state.autostartSet; fs.writeFileSync(path.join(userData, 'hives.json'), JSON.stringify(state));   // as at a first start
    const file = path.join(home, '.config', 'autostart', 'hive-app.desktop'); fs.rmSync(file, { force: true });
    const registered = () => process.platform === 'linux' ? Promise.resolve(fs.existsSync(file)) : app.evaluate(() => !!globalThis.loginItem);
    const hivesScreen = async () => { await menuClick(app, 'hives-manager'); const p = await until(async () => app.windows().find(p => /setup\.html/.test(p.url()) && !p.isClosed()), 'the app\'s page'); await p.waitForSelector('#login'); return p; };
    ({ app, page } = await start());
    await until(registered, 'on at the first start');
    if (process.platform === 'linux') assert.ok(/^Exec="[^\n]+"$/m.test(fs.readFileSync(file, 'utf8')), 'it starts this app');
    let p = await hivesScreen();
    assert.ok(await p.isChecked('#login'), 'the switch shows on');
    await p.screenshot({ path: path.join(shots, '11d-login-switch.png') });
    await p.click('#login');
    await until(async () => !(await registered()), 'off');
    await app.close();
    ({ app, page } = await start());
    p = await hivesScreen();
    assert.ok(!(await p.isChecked('#login')) && !(await registered()), 'still off after a restart');
    await p.click('#login');
    await until(registered, 'on again');
    console.log('ok login item');
    await app.close();
    rinbox.items = []; rinbox.unread = 0;
    for (const [f, was] of keep) fs.writeFileSync(f, was);
  }

  // Next start: back on the Hive it showed last. Then remove it (Hives > Manage, Remove twice): it and its sign-in go.
  ({ app, page } = await start());
  const rp2 = await hive(app, rorigin);
  assert.strictEqual(await rp2.locator('#remote').count(), 1, 'still signed in to it');
  assert.strictEqual(rseen.length, 1, 'with no second sign-in');
  console.log('ok remote remembered');
  const pg = app.windows().find(p => /setup\.html/.test(p.url()) && !p.isClosed());
  await pg.waitForSelector('#rail.folded #rail-open');
  await hive(app);
  const xs = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.contentView.children.at(-1)?.getBounds().x));
  assert.ok(xs.length === 2 && xs.every(x => x === 16), 'each window has the width back: ' + xs);
  await pg.click('#rail-open');
  await pg.waitForSelector('#rail:not(.folded) #rail-menu');
  console.log('ok rail folds');
  // Both windows come back, each on its Hive. Then the local one closes: the app goes on in the other.
  await hive(app);
  assert.strictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 2, 'both windows came back');
  const back = await showing(app);
  assert.ok(back.some(u => u.startsWith(rorigin + '/')) && back.some(u => u.startsWith(`http://127.0.0.1:${port}/`)), 'each on its Hive: ' + back.map(u => u.replace(/#.*/, '#…')));
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows().find(w => (w.contentView.children.at(-1)?.webContents.getURL() || '').startsWith(`http://127.0.0.1:${p}/`)).close(), port);
  for (let i = 0; i < 100 && (await showing(app)).length > 1; i++) await new Promise(r => setTimeout(r, 100));
  assert.strictEqual((await showing(app)).length, 1, 'one window left');
  page = app.windows().find(p => /setup\.html/.test(p.url()) && !p.isClosed());
  console.log('ok windows remembered');
  const partDir = path.join(userData, 'Partitions', 'hive-' + rid);
  assert.ok(fs.existsSync(partDir), 'its session is on disk: ' + partDir);
  await menuClick(app, 'hive-local');
  await hive(app);
  await menuClick(app, 'hives-manager');
  await page.waitForSelector('#remove-' + rid);
  {
    // Step 8.1: "On this computer" lists each local Hive with its state, and where its files are, with Copy.
    const me = win || mac ? 'hive' : os.userInfo().username, rowText = async u => (await page.waitForSelector('#local-' + u, { timeout: WAIT })).textContent();
    const mine = await rowText(me), work = await rowText('hive-work');
    assert.ok(mine.includes('(this one)') && mine.includes('Running'), 'the Hive this app opens, running: ' + mine);
    assert.ok(work.includes('Stopped') && work.includes('port ' + deadPort), 'a second Hive, stopped, with its port: ' + work);
    if (win || mac) assert.ok(mine.includes('v2.5.1') && work.includes('v2.5.0'), 'each with its version');
    assert.strictEqual(await page.locator('#local-ghost').count(), 0, 'a listed user with no account is left out');
    // Review row 52: a Hive made outside the app, with a user name its installers don't take, is listed but not repaired or removed here.
    await page.waitForSelector('#unmanaged-hive_x', { timeout: WAIT });
    assert.strictEqual(await page.locator('#repair-hive_x, #remove-local-hive_x').count(), 0, 'no Repair or Remove for hive_x');
    assert.ok(await page.locator('#repair-hive-work').count() === 1, 'hive-work keeps its Repair');
    await page.screenshot({ path: path.join(shots, '12-local-hives.png') });
    console.log('ok manager lists');
    const want = win ? '\\\\wsl.localhost\\Hive\\home\\hive-work' : mac ? null : '/home/hive-work';
    const shown = await page.locator('#files-hive-work').textContent();
    if (want) {
      assert.strictEqual(shown, want, 'its files path');
      await page.click('#copy-files-hive-work');
      assert.strictEqual(await app.evaluate(({ clipboard }) => clipboard.readText()), want, 'Copy puts the path on the clipboard');
      if (!win) assert.strictEqual(await page.locator('#files-' + me).textContent(), path.join(home, 'hive'), "this account's Hive is its ~/hive");
    } else {
      assert.ok(/Files page/.test(shown) && !(await page.locator('#copy-files-hive-work').count()), 'the Mac has no path: the Files page: ' + shown);
    }
    console.log('ok files path');
    // Step 8.5: each Hive's memory use on its row, and on the Mac and Windows the Hive system's own against its total.
    assert.ok(work.includes('327 MB memory'), "hive-work's memory use: " + work);
    const sysMem = await page.locator('#local-memory').textContent();
    if (win || mac) {
      assert.ok(mine.includes('512 MB memory'), 'this Hive too: ' + mine);
      assert.strictEqual(sysMem, (mac ? "The Hive VM's memory: 829 MB of 2.1 GB in use, shared by its Hives." : "The Hive system's memory: 829 MB of 2.1 GB in use."), 'the system');
    } else assert.ok(!mine.includes('memory') && sysMem === '', "Linux: this account's Hive shares the person's own slice, and the computer is the person's: no figures: " + mine + sysMem);
    console.log('ok memory use');
    // Open folder: Linux opens a home this account can read and says why not otherwise; Windows opens a read-only copy of the
    // Hive's projects, made as that Hive's user (Explorer would act as root in the Hive system); the Mac has its Files page.
    const logged = re => fs.existsSync(path.join(userData, 'app.log')) && re.test(fs.readFileSync(path.join(userData, 'app.log'), 'utf8'));
    if (mac) assert.strictEqual(await page.locator('[id^=open-folder-]').count(), 0, 'the Mac has no folder to open');
    else if (win) {
      const copy = path.join(process.env.LOCALAPPDATA, 'Hive', 'folders', 'hive-work');
      await page.click('#open-folder-hive-work');
      await page.waitForFunction(() => /read-only copy of hive-work's projects/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
      const g = path.join(copy, 'projects', 'garden', 'goals.md');
      assert.strictEqual(fs.readFileSync(g, 'utf8'), '# Garden\n', 'its projects are copied');
      assert.ok(!(fs.statSync(g).mode & 0o200), 'read-only');
      assert.ok(/-u hive-work --exec sh -c/.test(fs.readFileSync(path.join(home, 'folder'), 'utf8')), "as that Hive's user");
      assert.ok(logged(/open folder hive-work projects/), 'the copy opens');
      await page.click('#open-folder-hive-work');   // again: the old read-only copy gives way to a fresh one
      await page.waitForFunction(() => document.getElementById('job-status').textContent === 'Copying hive-work\'s projects…', null, { timeout: WAIT }).catch(() => { });
      await page.waitForFunction(() => /read-only copy/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
      assert.strictEqual(fs.readFileSync(path.join(home, 'folder'), 'utf8').trim().split('\n').length, 2, 'copied again');
      require('child_process').spawnSync('attrib', ['-R', path.join(copy, '*'), '/S', '/D']); fs.rmSync(path.join(process.env.LOCALAPPDATA, 'Hive', 'folders'), { recursive: true, force: true });
    } else {
      await page.click('#open-folder-' + me);
      for (let i = 0; !logged(new RegExp('open folder ' + me + ' hive')); i++) { assert.ok(i < 50, 'Open folder opens this account\'s ~/hive'); await new Promise(r => setTimeout(r, 100)); }
      await page.click('#open-folder-hive-work');
      await page.waitForFunction(() => /can't open it\. Open hive-work and use its Files page/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
      assert.ok(!logged(/open folder hive-work/), "a home this account can't read isn't opened");
    }
    await page.screenshot({ path: path.join(shots, '12b-open-folder.png') });
    console.log('ok open folder');
    // Step 8.6: Open on another Hive's row shows that Hive in this window: root's tool gives its address (with its key), the app
    // checks the proof and signs in; the list keeps it by its user, never its address. Open again shows the same one, not a second.
    {
      const worigin = `http://127.0.0.1:${wport}/`, kept = () => JSON.parse(hivesJson()).hives.filter(x => x.kind === 'local');
      const onWork = async () => { for (let i = 0; !(await showing(app)).some(u => u.startsWith(worigin)); i++) { assert.ok(i < 150, 'the window shows hive-work: ' + (await showing(app)).map(u => u.replace(/#.*/, '#…'))); await new Promise(r => setTimeout(r, 100)); } };
      await page.click('#open-local-hive-work');
      await onWork();
      assert.ok(wseen.includes('/api/proof') && wseen.includes('/login'), 'it proved itself, then the app signed in: ' + wseen);
      assert.deepStrictEqual(kept().map(x => x.user), ['hive-work'], 'kept by its user');
      assert.ok(!/WORKKEY|login/.test(hivesJson()) && !/WORKKEY/.test(fs.readFileSync(path.join(userData, 'app.log'), 'utf8')), 'its key is in neither the list nor the log');
      if (!win && !mac) assert.ok(fs.readFileSync(path.join(home, 'pkexec.log'), 'utf8').includes('hive-admin open hive-work'), 'through the admin prompt');
      await page.screenshot({ path: path.join(shots, '12c-open-other.png') });
      await menuClick(app, 'hives-manager');
      await page.click('#open-local-hive-work', { timeout: WAIT });
      await onWork();
      assert.strictEqual(kept().length, 1, 'not added twice');
      console.log('ok open local other');
      await menuClick(app, 'hives-manager');
      await page.waitForSelector('#local-hive-work', { timeout: WAIT });
    }
    // Step 8.2: New Hive takes a free name and runs the installer with HIVE_USER (as root through pkexec on Linux); Repair
    // runs it for that Hive's user only. Windows' and Linux's installers show their warning first and want a yes.
    const jobs = () => { try { return fs.readFileSync(path.join(home, 'jobs'), 'utf8').split(/\r?\n/).filter(Boolean); } catch { return []; } };
    const pk = () => { try { return fs.readFileSync(path.join(home, 'pkexec.log'), 'utf8').trim().split('\n'); } catch { return []; } };
    const status = () => page.locator('#job-status').textContent();
    const yes = async () => {
      if (mac) return;
      await page.waitForSelector('#job-accept', { timeout: WAIT });
      assert.ok(/Nothing has been changed/.test(await status()), 'it asks first: ' + await status());
      await page.click('#job-accept');
    };
    await page.fill('#new-hive-name', 'hive-work'); await page.click('#new-hive');
    await page.waitForFunction(() => /already/.test(document.getElementById('new-hive-err').textContent));
    await page.fill('#new-hive-name', 'Bad Name'); await page.click('#new-hive');
    await page.waitForFunction(() => /lower-case/.test(document.getElementById('new-hive-err').textContent));
    assert.deepStrictEqual(jobs(), [], 'a name in use or a bad one runs nothing');
    await page.fill('#new-hive-name', 'hive-new'); await page.click('#new-hive');
    await yes();
    await page.waitForSelector('#local-hive-new', { timeout: WAIT });
    await page.waitForFunction(() => /hive-new is set up/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
    assert.deepStrictEqual(jobs(), ['HIVE_USER=hive-new'], 'the installer got the new user');
    assert.ok(/Setting up the Hive for hive-new/.test(await page.locator('#job-log').textContent()), 'what it said shows');
    if (!win && !mac) {
      const l = pk().at(-1);
      assert.ok(l.startsWith('pkexec /usr/bin/env ') && l.includes('HIVE_USER=hive-new') && l.includes('HIVE_ACCEPT=1') && !l.includes('--this-account'), 'as root through pkexec: ' + l);
    }
    await page.screenshot({ path: path.join(shots, '13-new-hive.png') });
    console.log('ok new local hive');
    await page.click('#repair-hive-work');
    await yes();
    await page.waitForFunction(() => /hive-work is repaired/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
    assert.deepStrictEqual(jobs(), ['HIVE_USER=hive-new', 'HIVE_USER=hive-work'], "only that Hive's user");
    if (!win && !mac) {
      const l = pk().at(-1);
      assert.ok(l.includes('HIVE_USER=hive-work') && !l.includes('hive-new'), 'pkexec for hive-work only: ' + l);
    }
    console.log('ok repair one');
    // Step 8.3: Start a stopped Hive, then Stop it, with root's tool for that Hive only (as root through pkexec on Linux).
    const power = () => { try { return fs.readFileSync(path.join(home, 'power'), 'utf8').split(/\r?\n/).filter(Boolean); } catch { return []; } };
    assert.strictEqual(await page.locator('#stop-hive-work').count(), 0, 'a stopped Hive offers Start, not Stop');
    await page.click('#start-hive-work');
    await page.waitForFunction(() => /hive-work is running/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
    await page.waitForSelector('#stop-hive-work', { timeout: WAIT });
    assert.ok((await rowText('hive-work')).includes('Running'), 'its row says Running: ' + await rowText('hive-work'));
    await page.screenshot({ path: path.join(shots, '14-stop-start.png') });
    await page.click('#stop-hive-work');
    await page.waitForFunction(() => /hive-work is stopped/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
    await page.waitForSelector('#start-hive-work', { timeout: WAIT });
    assert.ok((await rowText('hive-work')).includes('Stopped'), 'its row says Stopped again');
    assert.deepStrictEqual(power(), ['start hive-work', 'stop hive-work'], 'root\'s tool, for hive-work only');
    if (!win && !mac) {
      assert.deepStrictEqual(pk().filter(l => /hive-admin (start|stop) /.test(l)), ['pkexec /usr/local/sbin/hive-admin start hive-work', 'pkexec /usr/local/sbin/hive-admin stop hive-work'], 'through the admin prompt');
      assert.strictEqual(await page.locator('#stop-' + me).count() + await page.locator('#start-' + me).count(), 0, "the Hive in this account isn't root's to stop");
    }
    console.log('ok stop start');
    // Step 8.4: Remove one Hive, keeping its projects: the person types its name; the uninstaller gets HIVE_USER, HIVE_KEEP and
    // HIVE_CONFIRM (as root through pkexec on Linux). When it can't keep them, nothing is removed and the reason shows.
    const KEPT = 'hive-kept-20261130';
    const removed = () => { try { return fs.readFileSync(path.join(home, 'removed'), 'utf8').split(/\r?\n/).filter(Boolean); } catch { return []; } };
    assert.strictEqual(await page.locator('#remove-local-' + me).count(), 0, "the Hive this app opens isn't removed from here");
    failRemove = true;
    await page.click('#remove-local-hive-work');
    await page.fill('#remove-name-hive-work', 'hive-wor'); await page.click('#remove-go-hive-work');
    await page.waitForFunction(() => /Type hive-work exactly/.test(document.getElementById('job-status').textContent));
    await page.fill('#remove-name-hive-work', 'hive-work'); await page.click('#remove-go-hive-work');
    await page.waitForFunction(() => /nothing was removed/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
    assert.ok((await rowText('hive-work')).includes('hive-work'), 'its row stays');
    assert.ok(fs.existsSync(path.join(home, 'homes', 'hive-work', 'projects', 'garden', 'goals.md')) && !fs.existsSync(path.join(home, KEPT)), 'its files stay where they were');
    assert.deepStrictEqual(removed(), [], 'nothing removed');
    console.log('ok remove fails safe');
    failRemove = false;
    await page.click('#remove-go-hive-work');
    await page.waitForFunction(() => /hive-work is removed/.test(document.getElementById('job-status').textContent), null, { timeout: WAIT });
    await page.waitForSelector('#local-hive-work', { state: 'detached', timeout: WAIT });
    assert.strictEqual(fs.readFileSync(path.join(home, KEPT, 'projects', 'garden', 'goals.md'), 'utf8'), '# Garden\n', 'its projects are kept');
    assert.ok((await status()).includes(path.join(home, KEPT)), 'it says where: ' + await status());
    await page.click('#open-kept');
    for (let i = 0; !/open kept hive-kept-20261130/.test(fs.readFileSync(path.join(userData, 'app.log'), 'utf8')); i++) { assert.ok(i < 50, 'Open folder opens it'); await new Promise(r => setTimeout(r, 100)); }
    if (!win && !mac) {
      const l = pk().at(-1);
      assert.ok(l.startsWith('pkexec /usr/bin/env ') && l.includes('HIVE_USER=hive-work') && l.includes('HIVE_CONFIRM=hive-work') && l.includes('HIVE_KEEP=projects,notes,board') && l.includes('uninstall.sh'), 'as root through pkexec: ' + l);
    }
    await page.screenshot({ path: path.join(shots, '15-remove-one.png') });
    console.log('ok remove keeps projects');
    assert.deepStrictEqual(removed(), ['hive-work'], 'only hive-work');
    assert.ok((await rowText(me)).includes('(this one)') && (await rowText('hive-new')).includes('hive-new'), 'the others stay listed');
    console.log('ok remove one leaves other');
  }
  await page.screenshot({ path: path.join(shots, '10-hives.png') });
  await page.click('#remove-' + rid);
  assert.strictEqual(JSON.parse(hivesJson()).hives.length, 1, 'one click does not remove it');
  await page.click('#remove-' + rid);
  await page.waitForFunction(id => !document.getElementById('remove-' + id), rid);
  const after = JSON.parse(hivesJson());
  assert.ok(!after.hives.some(h => h.kind === 'remote') && after.removed.includes(rid), 'removed from the list: ' + hivesJson());
  assert.strictEqual(await app.evaluate(({ Menu }, id) => !!Menu.getApplicationMenu().getMenuItemById(id), 'hive-' + rid), false, 'and from the menu');
  await app.close();

  // Second start: straight in, no setup. The removed Hive's files went before anything opened.
  ({ app, page } = await start());
  await hive(app, undefined, WAIT);
  assert.ok(!fs.existsSync(partDir), 'the removed Hive\'s session is gone from disk');
  assert.deepStrictEqual(JSON.parse(hivesJson()).removed, [], 'and the list forgot it');
  console.log('ok remote removed');
  await app.close();

  // A Hive that won't start: says so, hides nothing, and Try again works once it's back.
  fs.writeFileSync(path.join(home, 'broken'), '');
  ({ app, page } = await start());
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === "The Hive didn't start");
  assert.ok((await page.locator('#log').textContent()).includes("The app didn't start"));
  await page.screenshot({ path: path.join(shots, '4-nostart.png') });
  fs.unlinkSync(path.join(home, 'broken'));
  await page.getByRole('button', { name: 'Try again' }).click();
  await hive(app, undefined, WAIT);
  await app.close();

  // Repair on the "didn't start" screen: runs the installer again (with its accept step), which puts the install right, and the Hive opens.
  fs.writeFileSync(path.join(home, 'broken'), '');
  ({ app, page } = await start());
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === "The Hive didn't start");
  const rc0 = checkins().length;
  await page.getByRole('button', { name: /^Repair/ }).click();
  if (!mac) {
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs', null, { timeout: WAIT });
    assert.ok(fs.existsSync(path.join(home, 'broken')), 'nothing changed before the yes');
    await page.getByRole('button', { name: 'Accept and install' }).click();
  }
  await hive(app, undefined, WAIT);
  assert.ok(!fs.existsSync(path.join(home, 'broken')), 'the installer put it right');
  { const c = checkins().slice(rc0); assert.ok(c.length && c.every(v => v === '-'), 'a Repair after a relaunch never showed the box, so it passes nothing: ' + c); }
  console.log('ok repair');
  await app.close();

  // Another program on the Hive's port (one that answers wrongly, one that has no answer): the window is never sent the address with the key.
  for (const kind of ['wrong', 'old']) {
    impostor = kind; seen.length = 0; asked.length = 0;
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === "The Hive didn't start");
    assert.ok((await page.locator('#log').textContent()).includes("didn't show that it is the Hive"));
    assert.strictEqual(asked.length, 1, 'it was asked once'); assert.ok(!asked[0].includes('SECRETKEY'), 'the question carries no key');
    assert.strictEqual(seen.length, 0, 'the sign-in page (which would read the key) was never loaded from it: ' + seen);
    const urls = await showing(app);
    assert.ok(urls.every(u => u.startsWith('file:')), 'the window stayed on the setup screen: ' + urls);
    if (kind === 'wrong') await page.screenshot({ path: path.join(shots, '5-not-the-hive.png') });
    // ... and once the real Hive answers there, Try again goes in.
    impostor = '';
    await page.getByRole('button', { name: 'Try again' }).click();
    await hive(app, undefined, WAIT);
    await app.close();
  }

  // The Hive restarts under an open window and another program takes its port: the window leaves for the setup screen.
  ({ app, page } = await start());
  await hive(app, undefined, WAIT);
  impostor = 'wrong';
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === "The Hive didn't start", null, { timeout: 15000 });
  assert.ok((await page.locator('#log').textContent()).includes('stopped answering'));
  impostor = '';
  await page.getByRole('button', { name: 'Try again' }).click();
  await hive(app, undefined, WAIT);
  await app.close();

  // The Hive stops altogether under an open window (the server really closes, so the page load itself fails: the did-fail-load path).
  // The watcher is slowed right down so it is the reload that finds out. The screen says so and offers Repair, not a blank page.
  ({ app, page } = await start({ HIVE_APP_WATCH_MS: '600000', HIVE_APP_ANSWER_MS: '3000' }));
  await hive(app, undefined, WAIT);
  await new Promise(r => { server.close(r); server.closeAllConnections(); });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.reload());   // a reload that fails: the did-fail-load path
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === "The Hive didn't start", null, { timeout: WAIT });
  assert.ok(await page.getByRole('button', { name: /^Repair/ }).count(), 'Repair is offered');
  assert.ok((await showing(app)).every(u => u.startsWith('file:')), 'the window is on the setup screen, not a blank page');
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  await page.getByRole('button', { name: 'Try again' }).click();
  await hive(app, undefined, WAIT);
  console.log('ok hive down');
  console.log('ok hive stopped');
  await app.close();

  // A Hive that is slow to listen (20 s): the window says it is starting the whole time, never "didn't start", then shows the Hive.
  await new Promise(r => { server.close(r); server.closeAllConnections(); });
  ({ app, page } = await start());
  const title = () => page.evaluate(() => document.querySelector('#title')?.textContent);
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Opening the Hive', null, { timeout: WAIT });
  for (let i = 0; i < 10; i++) { await new Promise(r => setTimeout(r, 2000)); assert.strictEqual(await title(), 'Opening the Hive', 'still starting, not "didn\'t start"'); }
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  await hive(app, undefined, WAIT);
  console.log('ok slow start');
  await app.close();

  // The first load of the Hive hangs (the Hive answers, but its page never comes): after HIVE_APP_LOAD_MS the app says so in its
  // log and loads it again in a fresh view, so the window shows the Hive instead of a view that never commits (k3461).
  holdLogin = 1;
  const hungAt = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').length;
  ({ app, page } = await start({ HIVE_APP_LOAD_MS: '4000' }));
  await hive(app, undefined, WAIT);
  const hungLog = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').slice(hungAt);
  assert.strictEqual(holdLogin, 0, 'the first sign-in load was held');
  assert.match(hungLog, /the Hive took over 4 s to load \(the view shows \w+; the Hive answers\)/);
  assert.match(hungLog, /loading the Hive \(try 2\)/);
  assert.ok(!/SECRETKEY/.test(hungLog), 'the key stays out of the log');
  console.log('ok load retry');
  await app.close();

  // The installer fails part way (no network, a download that breaks): the screen says it stopped, shows what the installer said,
  // nothing is half-shown as installed, and Try again carries on once the cause is gone.
  wipe(); failInstall = true; const failI0 = installAsked.length;
  ({ app, page } = await start());
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
  await page.getByRole('button', { name: 'Install' }).click();
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'The install stopped', null, { timeout: WAIT }).catch(async e => {
    // Linux asks for the accept first; the stub script ignores that, so accept if it is showing.
    if (await page.getByRole('button', { name: 'Accept and install' }).count()) { await page.getByRole('button', { name: 'Accept and install' }).click(); await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'The install stopped', null, { timeout: WAIT }); } else throw e;
  });
  { const l = await page.locator('#log').textContent(); assert.ok(l.includes('[1/3] Downloading the Hive ..') && l.includes('could not reach github.com (stub failure)'), 'the full output, the step line too: ' + l); }
  assert.strictEqual(await page.locator('#step').count(), 0, 'no step on the stopped screen');
  assert.ok((await page.locator('#log').textContent()).includes('stub failure'), 'what the installer said stays on the screen');
  // The stop is counted: /app-install/failed, once, after a warning where there is one, and never done.
  for (let i = 0; i < 50 && installAsked.at(-1) !== '/app-install/failed'; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepStrictEqual(installAsked.slice(failI0).filter(u => u !== '/app-install/accept'), ['/app-install/failed'], 'a stopped install says failed once');
  console.log('ok install stop counted');
  assert.ok(await page.getByRole('button', { name: 'Try again' }).count() && await page.getByRole('button', { name: 'Close' }).count());
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'title', 'focus moved to the new screen heading');
  await page.getByRole('button', { name: 'Copy what it said' }).click();
  await new Promise(r => setTimeout(r, 300));
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.ok(copied.includes('The install stopped') && copied.includes('stub failure'), 'the report is on the clipboard: ' + copied);
  assert.ok(!/SECRETKEY/.test(copied), 'no key in the report');
  const ver = require('../package.json').version;
  assert.ok((await page.locator('#ver').textContent()).includes(ver), 'the version is on the screen');
  assert.ok(copied.includes('Hive app ' + ver), 'the report carries the version');
  console.log('ok version shown');
  console.log('ok copy report');
  // Keyboard and screen reader: the heading and text are announced when the screen changes, and the log can be reached with Tab (to scroll it).
  const acc = await page.evaluate(() => ({ live: document.querySelector('#say').getAttribute('aria-live'), h1: !!document.querySelector('#say h1'), log: document.querySelector('#log').getAttribute('role'), tab: document.querySelector('#log').tabIndex, name: document.querySelector('#log').getAttribute('aria-label'), logLive: document.querySelector('#log').getAttribute('aria-live') }));
  assert.deepStrictEqual(acc, { live: 'polite', h1: true, log: 'log', tab: 0, name: 'What the installer said', logLive: null });
  let reached = false;
  for (let i = 0; i < 6 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => document.activeElement.id === 'log'); }
  assert.ok(reached, 'Tab reaches the log');
  console.log('ok setup access');
  await page.screenshot({ path: path.join(shots, '7-install-stopped.png') });
  assert.ok(!fs.existsSync(path.join(home, 'hive', '.hive-installed')), 'no Hive left behind');
  failInstall = false; const tc0 = checkins().length;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs', null, { timeout: WAIT }).then(() => page.getByRole('button', { name: 'Accept and install' }).click()).catch(() => {});
  await hive(app, undefined, WAIT);
  { const c = checkins().slice(tc0); assert.ok(c.length && c.every(v => v === '1'), 'Try again keeps the box\'s answer: ' + c); }
  console.log('ok install-failed screen');
  await app.close();

  // No internet: nothing answers at the site's address. The install stops with the installer's own words and leaves no Hive;
  // with the site answering again (the app started again, as after a reconnect), Try again / Install gets in.
  wipe(); siteOverride = 'http://127.0.0.1:9';
  ({ app, page } = await start());
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
  await page.getByRole('button', { name: 'Install' }).click();
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'The install stopped', null, { timeout: WAIT + 10000 });
  const offlineLog = await page.locator('#log').textContent();
  assert.ok(offlineLog.includes("Couldn't reach http://127.0.0.1:9"), 'the offline words are on the screen: ' + offlineLog);
  assert.ok(await page.getByRole('button', { name: 'Try again' }).count(), 'Try again is offered');
  assert.ok(!fs.existsSync(path.join(home, 'hive', '.hive-installed')), 'no Hive left behind');
  await app.close();
  siteOverride = '';
  ({ app, page } = await start());
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
  await page.getByRole('button', { name: 'Install' }).click();
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs', null, { timeout: WAIT }).then(() => page.getByRole('button', { name: 'Accept and install' }).click()).catch(() => {});
  await hive(app, undefined, WAIT);
  console.log('ok offline');
  await app.close();

  // No menu on Windows and Linux: Ctrl+plus/minus/0 zoom the Hive, and Ctrl+R reloads it.
  if (process.platform !== 'darwin') {
    ({ app, page } = await start());
    page = await hive(app, undefined, WAIT);
    // (page.keyboard goes round the Hive view's key handling, so keys are sent to the view itself.)
    const press = (k) => app.evaluate(({ BrowserWindow }, k) => { const wc = BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents; for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: k, modifiers: ['control'] }); }, k);
    const zoom = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.getZoomLevel());
    await press('=');  assert.ok(await zoom() > 0, 'Ctrl+= zooms in');
    await press('-'); await press('-'); assert.ok(await zoom() < 0, 'Ctrl+- zooms out');
    await press('0'); assert.strictEqual(await zoom(), 0, 'Ctrl+0 resets');
    await page.evaluate(() => { window.__mark = 1; });
    await press('r');
    await page.waitForFunction(() => !window.__mark, null, { timeout: 10000 });
    await hive(app, undefined, WAIT);
    console.log('ok shortcuts');
    await app.close();
  }

  // One copy at a time: a second start while one runs leaves at once and the first stays (still one window); closing the window quits (Linux, Windows).
  ({ app, page } = await start());
  await hive(app, undefined, WAIT);
  // The second copy can quit while Playwright is still attaching to it; Playwright then rejects a promise of its own that
  // nobody awaits ("session closed", run 45790781910; "Cannot find context", run 46343821797), which would end this test though the copy did what it should.
  const closed = e => { if (!/session closed|Target page, context or browser has been closed|Cannot find context with specified id/i.test(String(e && e.message))) throw e; };
  process.on('unhandledRejection', closed);
  const second = await start().catch(e => ({ failed: e }));
  await new Promise(r => setTimeout(r, 500)); process.off('unhandledRejection', closed);
  if (second.app) await second.app.close().catch(() => {});
  assert.ok(second.failed, 'a second copy did not stay open');
  const wins = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  assert.strictEqual(wins, 1, 'still one window in the first copy');
  if (process.platform !== 'darwin') {
    const gone = new Promise(r => app.process().once('exit', r));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.close()));
    await Promise.race([gone, new Promise((_, rej) => setTimeout(() => rej(new Error('closing the window did not quit')), 10000))]);
  } else await app.close();
  console.log('ok single instance');

  // The window's size and place are remembered: set them, close, start again.
  ({ app, page } = await start());
  await hive(app, undefined, WAIT);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 60, y: 40, width: 900, height: 640 }));
  await new Promise(r => setTimeout(r, 1000));
  await app.close();
  ({ app, page } = await start());
  await hive(app, undefined, WAIT);
  const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds());
  assert.strictEqual(b.width, 900); assert.strictEqual(b.height, 640);
  console.log('ok window state');
  await app.close();

  // Closing the window during an install stops the installer, and the next launch offers Install again (not on Windows: its installer is PowerShell in WSL).
  if (!win) {
    wipe(); slowInstall = true;
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    await page.getByRole('button', { name: 'Install' }).click();
    if (!mac) {
      await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs');
      await page.getByRole('button', { name: 'Accept and install' }).click();
    }
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Installing the Hive', null, { timeout: WAIT });
    const pidf = path.join(home, 'installer.pid');
    for (let i = 0; i < 100 && !fs.existsSync(pidf); i++) await new Promise(r => setTimeout(r, 100));
    const ipid = Number(fs.readFileSync(pidf, 'utf8'));
    const alive = p => { try { process.kill(p, 0); return true; } catch { return false; } };
    assert.ok(alive(ipid), 'the installer is running');
    if (process.platform !== 'darwin') {
      const gone = new Promise(r => app.process().once('exit', r));
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.close()));
      await gone;
    } else await app.close();
    for (let i = 0; i < 50 && alive(ipid); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(!alive(ipid), 'closing the window stopped the installer');
    assert.ok(!fs.existsSync(path.join(home, 'hive', '.hive-installed')), 'no half-installed Hive left');
    slowInstall = false;
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    assert.ok(await page.getByRole('button', { name: 'Install' }).count(), 'Install is offered again');
    console.log('ok close during install');
    await app.close();
  }

  // A PC without WSL: the Windows installer turns it on and says to restart. The screen must say so, in plain words, and offer only Close.
  // (Stands in for it by the same words from the installer; the real words are in core/dist/get.ps1.)
  wipe(); needRestart = true;
  ({ app, page } = await start({ HIVE_APP_UPTIME: '5000' }));
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
  await page.getByRole('button', { name: 'Install' }).click();
  if (!mac) {
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs');
    await page.getByRole('button', { name: 'Accept and install' }).click();
  }
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Restart Windows', null, { timeout: WAIT });
  const body = await page.locator('body').innerText();
  assert.ok(body.includes('WSL 2') && body.includes('has to restart') && body.includes('carries on by itself'), 'the restart words: ' + body);
  assert.deepStrictEqual(await page.locator('#buttons button').allTextContents(), ['Restart now', 'Later']);
  await page.getByRole('button', { name: 'Restart now' }).click();
  for (let i = 0; i < 50 && !await app.evaluate(() => globalThis.restartAsked); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(await app.evaluate(() => globalThis.restartAsked), 'Restart now asks Windows to restart');
  await page.screenshot({ path: path.join(shots, '6-restart.png') });
  console.log('ok no-wsl screen');
  await app.close();

  // ... opened again with no restart in between (Windows' Shut down can keep its state, and the uptime runs on): it says so.
  needRestart = false;
  ({ app, page } = await start({ HIVE_APP_UPTIME: '5600' }));
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === "Windows hasn't restarted yet", null, { timeout: WAIT });
  assert.deepStrictEqual(await page.locator('#buttons button').allTextContents(), ['Restart now', 'Later', 'Install now anyway']);
  await page.screenshot({ path: path.join(shots, '6-restart-again.png') });
  console.log('ok not restarted yet');
  await app.close();

  // ... and after the restart: the app starts at login (WSL is there now), and the install carries on to the Hive with nothing pressed.
  const ran = fs.readFileSync(path.join(home, 'checkins'), 'utf8').trim().split(/\r?\n/);
  ({ app, page } = await start({ HIVE_APP_UPTIME: '20' }));
  await hive(app, undefined, WAIT + 10000);
  const since = fs.readFileSync(path.join(home, 'checkins'), 'utf8').trim().split(/\r?\n/).slice(ran.length);
  assert.deepStrictEqual(since, [ran.at(-1)], 'one install more, with the setup check-in as it was chosen: ' + since);
  assert.ok(!JSON.parse(hivesJson()).restart, 'nothing left to carry on');
  console.log('ok after restart');
  await app.close();

  {
  // Virtualization off in the firmware: a screen with the steps in place of a page of log, and the install carries on after the restart.
  const title = t => page.waitForFunction(t => document.querySelector('#title')?.textContent === t, t, { timeout: WAIT });
  const installAt = async () => { await title('Set up the Hive'); await page.getByRole('button', { name: 'Install' }).click(); };
  const accept = async () => { if (!mac) { await title('Before it installs'); await page.getByRole('button', { name: 'Accept and install' }).click(); } };
  const kept = () => JSON.parse(hivesJson()).restart;
  wipe(); needVirt = 'off';
  ({ app, page } = await start({ HIVE_APP_UPTIME: '5000' }));
  await installAt(); await accept(); await title('Turn on virtualization');
  const vt = await page.locator('main').innerText();
  for (const w of ['UEFI Firmware Settings', 'SVM Mode', 'VT-x', 'take a photo', 'carries on by itself', 'Nothing was downloaded']) assert.ok(vt.includes(w), w + ' is on the screen: ' + vt);
  assert.strictEqual(await page.locator('#log').textContent(), '', 'no page of log');
  assert.deepStrictEqual(await page.locator('#buttons button').allTextContents(), ['Open Recovery settings', 'Try again', 'Later']);
  await page.getByRole('button', { name: 'Open Recovery settings' }).click();
  for (let i = 0; i < 50 && !await app.evaluate(() => globalThis.recoveryAsked); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(await app.evaluate(() => globalThis.recoveryAsked), 'the button asks for the Recovery page');
  await page.screenshot({ path: path.join(shots, '6-virtualization.png') });
  await app.close();
  // Opened again with no restart: the same steps. Restarted with it still off: the install runs, stops there again and says so.
  const vr0 = checkins().length;
  ({ app, page } = await start({ HIVE_APP_UPTIME: '5600' }));
  await title('Turn on virtualization'); assert.strictEqual(checkins().length, vr0, 'no install without a restart');
  await app.close();
  ({ app, page } = await start({ HIVE_APP_UPTIME: '20' }));
  await title('Turn on virtualization'); assert.strictEqual(checkins().length, vr0 + 1); assert.strictEqual(kept().n, 1);
  await app.close();
  needVirt = '';
  ({ app, page } = await start({ HIVE_APP_UPTIME: '10' }));
  await hive(app, undefined, WAIT + 10000);
  assert.ok(!kept(), 'nothing left to carry on');
  await app.close();
  // On already, and the PC says it's off: the link installs without the check.
  wipe(); needVirt = 'off';
  ({ app, page } = await start());
  await installAt(); await accept(); await title('Turn on virtualization');
  await page.locator('#virt-on').click(); await accept();
  await hive(app, undefined, WAIT + 10000);
  await app.close();
  // WSL itself couldn't start a virtual machine: the Windows feature is named too.
  wipe(); needVirt = 'start';
  ({ app, page } = await start());
  await installAt(); await accept(); await title('Turn on virtualization');
  assert.ok((await page.locator('main').innerText()).includes('Virtual Machine Platform'));
  await page.screenshot({ path: path.join(shots, '6-virtualization-feature.png') });
  // Try again, with it on now: the install goes through, and nothing is left to carry on at the next start.
  needVirt = ''; await app.evaluate(() => { delete process.env.HIVE_STUB_VIRT; });
  await page.getByRole('button', { name: 'Try again' }).click(); await accept();
  await hive(app, undefined, WAIT + 10000);
  assert.ok(!kept(), 'nothing left to carry on after Try again');
  await app.close();
  console.log('ok virtualization off');
  }

  // A newer app on the site: the setup screen says so (once), with a link to the download page; nothing is fetched but the version file.
  // No file, an older version or nonsense: nothing is said.
  const appLog = () => { try { return fs.readFileSync(path.join(userData, 'app.log'), 'utf8'); } catch { return ''; } };
  for (const [file, want] of [['', null], ['{"version":"0.0.1"}', null], ['not json', null], ['MOVED', null], ['{"version":"99.0.0"}', '99.0.0']]) {
    wipe(); appVersion = file; const asked0 = siteAsked.length;
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    // The version question runs beside the first screen: wait until the site was asked, then for the notice (or a settle without one).
    // Up to 35 s: the app's first ask may wait 10 s and then ask once more (a fresh Windows profile's first fetch, run 46270513677).
    for (let i = 0; i < 350 && !siteAsked.slice(asked0).some(a => a.includes('app-version.json')); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(siteAsked.slice(asked0).some(a => a.includes('app-version.json')), `the site was asked for the version (${JSON.stringify(file)}); app log: ${appLog().slice(-1500)}`);
    if (want) await page.waitForFunction(() => document.querySelector('#newer'), null, { timeout: 10000 });
    else await new Promise(r => setTimeout(r, 1500));
    const line = await page.locator('#ver').textContent();
    if (want) {
      assert.ok(line.includes(`A newer Hive app (${want}) is available`), 'the notice: ' + line);
      assert.strictEqual(await page.locator('#newer').count(), 1, 'said once');
      assert.ok(siteAsked.length > 0 && (process.platform !== 'linux' || appLog().includes('update notice ' + want)), 'asked the site, and logged');
      await page.locator('#newer').click();   // opens the download page in the browser (not in tests); the window stays on setup
      await new Promise(r => setTimeout(r, 300));
      assert.strictEqual(await title(page), 'Set up the Hive');
      if (process.platform === 'linux') assert.strictEqual(fs.readFileSync(path.join(home, '.config', 'Hive', 'newer-seen.txt'), 'utf8'), want, 'marked seen');
    } else assert.ok(!line.includes('newer') && !(await page.locator('#newer').count()), `no notice for ${JSON.stringify(file)}: ` + line);
    await app.close();
  }
  console.log('ok no update notice');
  console.log('ok update notice');

  // The app kept running asks again each day (HIVE_APP_NEWER_EVERY_MS here), marked ?running=1 and in its user agent (the site's
  // counts see only the agent) so the launch count leaves it out; a version already said is not said again.
  wipe(); appVersion = '{"version":"99.0.0"}'; { const asked0 = siteAsked.length;
    ({ app, page } = await start({ HIVE_APP_NEWER_EVERY_MS: '1500' }));
    await page.waitForFunction(() => document.querySelector('#newer'), null, { timeout: 40000 });
    for (let i = 0; i < 100 && siteAsked.slice(asked0).filter(a => a === '/app-version.json?running=1 ua').length < 2; i++) await new Promise(r => setTimeout(r, 100));
    const got = siteAsked.slice(asked0);
    assert.strictEqual(got.filter(a => a === '/app-version.json').length, 1, 'one launch ask: ' + JSON.stringify(got));
    assert.ok(got.filter(a => a === '/app-version.json?running=1 ua').length >= 2, 'asked again while running, marked in its agent: ' + JSON.stringify(got));
    assert.strictEqual(await page.locator('#newer').count(), 1, 'said once while running');
    await app.close(); }
  console.log('ok update check while running');
  appVersion = '';

  // How the first screen ended is counted (2026-11-28: a Windows opener left it, and nobody could tell how): Install, Connect,
  // Not now and a closed window each ask the site once, /app-first/<how>, and nothing else; a launch that opens a Hive asks nothing.
  const firstWait = async f0 => { for (let i = 0; i < 50 && firstAsked.length === f0; i++) await new Promise(r => setTimeout(r, 100)); };
  for (const run of ['connect', 'notnow', 'closed', 'install-unticked', 'install']) {
    const how = run.replace(/-.*/, '');
    wipe(); const f0 = firstAsked.length, i0 = installAsked.length, o0 = openAsked.length, c0 = checkins().length;
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    const gone = new Promise(r => app.process().once('exit', r));
    if (how === 'install') {
      if (run === 'install-unticked') { await page.locator('#checkin').uncheck(); await page.getByRole('button', { name: 'Install' }).waitFor(); }
      await page.getByRole('button', { name: 'Install' }).click();
      await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Before it installs', null, { timeout: WAIT }).then(() => page.getByRole('button', { name: 'Accept and install' }).click()).catch(() => {});
      await hive(app, undefined, WAIT);
    } else if (how === 'connect') {
      await page.getByRole('button', { name: 'Connect to a Hive…' }).click();
      await page.waitForSelector('#address');
    } else if (how === 'notnow') await page.getByRole('button', { name: 'Not now' }).click();
    else await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.close(); });
    await firstWait(f0);
    if (how === 'notnow' || how === 'closed') await gone; else await app.close();
    assert.deepStrictEqual(firstAsked.slice(f0), ['/app-first/' + how], `the first screen's end said once: ${how}`);
    assert.deepStrictEqual(installAsked.slice(i0), how !== 'install' ? [] : process.platform === 'darwin' ? ['/app-install/done'] : ['/app-install/accept', '/app-install/done'],
      `each installer run's end said once (the warning where there is one, then the install), and only for an install: ${how}`);
    // After an install the app says once whether the Hive opened (/app-open/shown), and nothing otherwise; the box's answer reaches each run.
    for (let i = 0; i < 30 && how === 'install' && openAsked.length === o0; i++) await new Promise(r => setTimeout(r, 100));
    assert.deepStrictEqual(openAsked.slice(o0), how === 'install' ? ['/app-open/shown'] : [], `the Hive opening said once, only after an install: ${run}`);
    const c = checkins().slice(c0);
    assert.ok(how === 'install' ? c.length && c.every(v => v === (run === 'install-unticked' ? '0' : '1')) : !c.length, `the box's answer reached the installer: ${run}: ${c}`);
  }
  {
    const f0 = firstAsked.length;   // the Hive the install case left: this launch opens it, with no first screen
    ({ app, page } = await start());
    await hive(app, undefined, WAIT);
    await app.close();
    assert.deepStrictEqual(firstAsked.slice(f0), [], 'a launch that opens a Hive says nothing');
  }
  {
    // Killed with the first screen up, as a shutdown does: nothing is said then; the next launch says left, once, and its own end after.
    wipe(); const f0 = firstAsked.length;
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    const gone = new Promise(r => app.process().once('exit', r));
    process.kill(await app.evaluate(() => process.pid), 'SIGKILL'); await gone;   // the app's own pid: on Windows app.process() is the shell Playwright starts it through
    assert.deepStrictEqual(firstAsked.slice(f0), [], 'a killed app says nothing itself');
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    await firstWait(f0);
    assert.deepStrictEqual(firstAsked.slice(f0), ['/app-first/left'], 'the next launch says the last first screen was left open');
    const quit = new Promise(r => app.process().once('exit', r));
    await page.getByRole('button', { name: 'Not now' }).click(); await quit;
    assert.deepStrictEqual(firstAsked.slice(f0), ['/app-first/left', '/app-first/notnow'], 'then its own end');
    ({ app, page } = await start());
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    await new Promise(r => setTimeout(r, 1500));
    assert.deepStrictEqual(firstAsked.slice(f0), ['/app-first/left', '/app-first/notnow'], 'an end already said is not said again');
    await app.close();
    console.log('ok first screen left open at shutdown');
  }
  console.log('ok first screen counted');

  if (!mac) {
    // Windows: the person has a Hive already, in a Linux system of their own (lookInWsl). The first screen offers it; nothing of it
    // is opened before they press Open, later starts go straight to it, and there is a way back that leaves it alone.
    wipe();
    const lxss = path.join(home, 'lxss.txt'), wslLog = path.join(home, 'wsl.log'), own = path.join(home, 'ubuntu');
    const asked = () => fs.existsSync(wslLog) ? fs.readFileSync(wslLog, 'utf8') : '';
    const welcome = () => page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
    const logged = async (from, text) => { for (let i = 0; i < 200 && !fs.readFileSync(path.join(userData, 'app.log'), 'utf8').slice(from).includes(text); i++) await new Promise(r => setTimeout(r, 100));
      assert.ok(fs.readFileSync(path.join(userData, 'app.log'), 'utf8').slice(from).includes(text), 'the log says: ' + text); };
    fs.writeFileSync(lxss, '\r\nHKEY_CURRENT_USER\\Software\\x\r\n    DistributionName    REG_SZ    Ubuntu-22.04\r\n    DistributionName    REG_SZ    Hive\r\n    DistributionName    REG_SZ    Ubuntu\r\n');
    fs.mkdirSync(path.join(home, 'ubuntu-22.04'), { recursive: true }); fs.mkdirSync(own, { recursive: true });
    const f0 = firstAsked.length, i0 = installAsked.length; let l0 = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').length;
    ({ app, page } = await start({ HIVE_APP_LXSS: lxss }));
    await welcome(); await logged(l0, 'no Hive in the 2 Linux systems here');
    assert.strictEqual(await page.locator('#already').count(), 0, 'none found: the screen stays as it was');
    assert.ok((await page.locator('section.opt.def h2').textContent()).startsWith('Set up a Hive on this computer'));
    await app.close();   // the first screen went by being closed
    await firstWait(f0);
    // Ubuntu has an old one (v0.x): the first card gives the line that moves it, and Install says it starts an empty one.
    fs.mkdirSync(path.join(own, '.local', 'bin'), { recursive: true }); fs.writeFileSync(path.join(own, '.local', 'bin', 'hive'), 'ELF hive-standalone-build');
    l0 = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').length;
    ({ app, page } = await start({ HIVE_APP_LXSS: lxss }));
    await welcome(); await page.locator('#old-wsl').waitFor();
    assert.strictEqual(await page.locator('section.opt.def h2').textContent(), 'Move your old Hive (v0.x) from Ubuntu');
    assert.ok((await page.locator('#beside').textContent()).includes('nothing is copied from it'));
    await page.screenshot({ path: path.join(shots, '1e-old-wsl.png') });
    await page.getByRole('button', { name: 'Copy the line' }).click();
    for (let i = 0; i < 50 && !(await app.evaluate(({ clipboard }) => clipboard.readText())).startsWith('curl'); i++) await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(await app.evaluate(({ clipboard }) => clipboard.readText()), 'curl -fsSL https://hivelab.ca/install.sh | sh');
    // The line has run there, and the person comes back to the window: it finds the new one, with no restart of the app.
    fs.rmSync(path.join(own, '.local'), { recursive: true });
    fs.mkdirSync(path.join(own, 'hive', '.local', 'bin'), { recursive: true }); fs.writeFileSync(path.join(own, 'hive', '.hive-installed'), '');
    fs.writeFileSync(path.join(own, 'hive', '.local', 'bin', 'hive'), '#!/bin/sh\n', { mode: 0o755 }); fs.writeFileSync(path.join(own, 'url'), '');
    assert.strictEqual(await page.locator('#already').count(), 0);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].emit('focus'));
    await page.locator('#already').waitFor();
    assert.strictEqual(await page.locator('#old-wsl').count(), 0, 'its card takes the place of the old one');
    assert.strictEqual(await page.locator('section.opt.def').count(), 1);
    await page.screenshot({ path: path.join(shots, '1f-old-wsl-moved.png') });
    { const f = firstAsked.length; await app.close(); await firstWait(f); }
    fs.rmSync(path.join(own, 'hive'), { recursive: true }); fs.rmSync(path.join(own, 'url'));
    console.log('ok an old Hive in the own WSL');
    // Now Ubuntu has one.
    fs.mkdirSync(path.join(own, 'hive', '.local', 'bin'), { recursive: true }); fs.writeFileSync(path.join(own, 'hive', '.hive-installed'), '');
    fs.writeFileSync(path.join(own, 'url'), `http://localhost:${port}/login#SECRETKEY\n`);
    fs.writeFileSync(path.join(own, 'hive', '.local', 'bin', 'hive'), '#!/bin/sh\n[ "$*" = "open --print" ] && cat "$HOME/../url"\n', { mode: 0o755 });
    fs.rmSync(wslLog, { force: true });
    const f1 = firstAsked.length;
    ({ app, page } = await start({ HIVE_APP_LXSS: lxss }));
    await welcome(); await page.locator('#already').waitFor();
    assert.ok((await page.locator('#found').textContent()).includes("It's in Ubuntu, on this computer"), 'names the Linux system');
    assert.strictEqual(await page.locator('section.opt.def h2').textContent(), 'You already have a Hive here', 'and it is the first choice');
    assert.strictEqual(await page.locator('#checkin').isChecked(), true, 'the box is still there');
    assert.ok(!/open --print|sleep/.test(asked()), 'nothing opened before the press: ' + asked());
    assert.ok(!/-d Hive /.test(asked()), "the app's own Hive system isn't asked");
    await page.screenshot({ path: path.join(shots, '1b-found.png') });
    await page.getByRole('button', { name: 'Open it' }).click();
    await hive(app, undefined, WAIT);
    await firstWait(f1);
    assert.deepStrictEqual(firstAsked.slice(f1), ['/app-first/found'], 'said once');
    assert.deepStrictEqual(installAsked.slice(i0), [], 'and nothing was installed');
    await app.close();
    // Without the registry's answer too: the choice is kept.
    ({ app, page } = await start({ HIVE_APP_LXSS: lxss }));
    await hive(app, undefined, WAIT);
    await menuClick(app, 'hives-manager');
    assert.ok((await page.locator('#in-wsl').textContent()).includes('Your Hive is in Ubuntu'), 'the Hives screen says where it is');
    await page.screenshot({ path: path.join(shots, '1c-found-hives.png') });
    await page.getByRole('button', { name: 'Stop opening this one' }).click();
    await welcome(); await page.locator('#already').waitFor();
    assert.ok(fs.existsSync(path.join(own, 'hive', '.hive-installed')), 'that Hive is untouched');
    assert.strictEqual('wslHive' in JSON.parse(hivesJson()), false, 'the choice is dropped: ' + hivesJson());
    // It stops answering: no Repair, which would install a second Hive, but a way back.
    fs.writeFileSync(path.join(own, 'url'), 'not running\n');
    await page.getByRole('button', { name: 'Open it' }).click();
    await page.waitForFunction(() => document.querySelector('#title')?.textContent === "The Hive didn't start");
    assert.strictEqual(await page.getByRole('button', { name: /Repair/ }).count(), 0, 'no Repair on it');
    await page.getByRole('button', { name: 'Back to the first screen' }).click();
    await welcome();
    await app.close();
    assert.deepStrictEqual(installAsked.slice(i0), [], 'still nothing installed');
    fs.rmSync(own, { recursive: true, force: true });
    console.log('ok a Hive in the own WSL');

    // An old Hive (v0.x) on the PC, by the installer's own test (get.ps1): the Install card names it and says what Install does to it.
    const old = path.join(home, 'old'), exe = path.join(old, 'Local', 'Programs', 'hive', 'hive.exe'), work = path.join(old, 'Home', 'hive');
    const oldLine = async (says, shot) => {
      wipe(); const from = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').length;
      ({ app, page } = await start({ HIVE_APP_OLD: old }));
      await welcome(); await logged(from, says ? 'an old Hive (v0.x) is here' : 'no old Hive (v0.x) here');
      if (says) await page.locator('#old').waitFor();
      const t = says ? await page.locator('section.opt #old').textContent() : '';
      if (!says) assert.strictEqual(await page.locator('#old').count(), 0, 'no line without one');
      if (shot) await page.screenshot({ path: path.join(shots, shot) });
      await app.close();
      return t;
    };
    fs.mkdirSync(path.dirname(exe), { recursive: true }); fs.mkdirSync(path.join(work, '.hive'), { recursive: true });
    fs.writeFileSync(exe, 'MZ some other program called hive');
    await oldLine(false);
    fs.writeFileSync(exe, Buffer.concat([Buffer.alloc((1 << 20) - 9), Buffer.from('hive-standalone-build'), Buffer.alloc(99)]));   // the mark lies across two reads
    fs.writeFileSync(path.join(work, '.hive', 'config.json'), '{}');
    const said = await oldLine(true, '1d-old.png');
    assert.ok(said.startsWith('An old Hive (v0.x) is on this computer. Install asks you first, then removes the old program and copies') && said.includes(work), said);
    fs.writeFileSync(path.join(work, '.hive', 'v2-import'), 'pending');
    assert.ok((await oldLine(true)).startsWith('Your old Hive (v0.x) is half moved.'));
    fs.writeFileSync(path.join(work, '.hive', 'v2-import'), 'done'); fs.rmSync(exe);
    await oldLine(false);
    fs.rmSync(old, { recursive: true, force: true });
    assert.deepStrictEqual(installAsked.slice(i0), [], 'looking installs nothing');
    console.log('ok an old Hive named');
  }

  // Only a Hive somewhere else (step 5): on the first screen, Connect instead of Install. Nothing is installed, no rail shows
  // (there is one Hive), the next start opens that Hive, and the Hives screen still offers a Hive on this computer.
  wipe();
  const ps0 = ps1Asked, logAt = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').length;
  ({ app, page } = await start());
  await page.waitForFunction(() => document.querySelector('#title')?.textContent === 'Set up the Hive');
  await page.getByRole('button', { name: 'Connect to a Hive…' }).click();
  await page.waitForSelector('#address');
  await page.fill('#address', `127.0.0.1:${rport}/login#OTHERKEY`); await page.click('#go');
  await hive(app, rorigin);
  assert.ok((await showing(app))[0].startsWith(rorigin + '/'), 'the window shows the other Hive');
  assert.strictEqual(await page.evaluate(() => document.getElementById('rail').hidden), true, 'no rail with one Hive');
  assert.strictEqual(JSON.parse(hivesJson()).noLocal, true, 'kept as a Hive somewhere else only: ' + hivesJson());
  await app.close();
  ({ app, page } = await start());
  await hive(app, rorigin);
  assert.strictEqual(await page.evaluate(() => document.getElementById('rail').hidden), true, 'still no rail');
  await menuClick(app, 'hives-manager');
  await page.getByRole('button', { name: 'Set up a Hive on this computer' }).waitFor();
  assert.strictEqual(await page.locator('#open-local').count(), 0, 'no Hive on this computer in the list');
  await app.close();
  const said = fs.readFileSync(path.join(userData, 'app.log'), 'utf8').slice(logAt);
  assert.ok(ps1Asked === ps0 && !said.includes('installer exit') && !fs.existsSync(path.join(home, 'hive')) && !fs.existsSync(path.join(home, '.hive')), 'nothing was installed: ' + said.slice(-800));
  assert.ok(said.includes('no Hive on this computer'), 'and the log says so');
  console.log('ok remote only');

  // A Hive behind a sign-in gate (step 6), against a stand-in Cloudflare Access (test/gatefake.js) on 127.0.0.1. The window
  // asks for a sign-in in the browser (the test plays the browser: it opens the address the app wrote down), the token
  // comes back sealed, and the Hive opens. The sign-in is kept over a restart, asked for again when the gate turns it
  // away, and again when it runs out. The token is never in hives.json or the app's log.
  const gf = await require('./gatefake').make().listen();
  const browserFile = path.join(home, 'gate-browser.txt');
  const gateEnv = { HIVE_GATE_TEAM: gf.team, HIVE_GATE_STORE: gf.origin + '/', HIVE_GATE_BROWSER: browserFile };
  const signInBrowser = async () => {   // waits for the app to open the sign-in, then signs in there
    for (let i = 0; i < 100 && !fs.existsSync(browserFile); i++) await new Promise(r => setTimeout(r, 100));
    const u = fs.readFileSync(browserFile, 'utf8'); fs.rmSync(browserFile);
    assert.ok(u.startsWith(gf.origin + '/cdn-cgi/access/cli?'), 'the sign-in page: ' + u.slice(0, 60));
    await fetch(u);
  };
  const screen = t => page.waitForFunction(t => document.querySelector('#title')?.textContent === t, t, { timeout: WAIT });
  ({ app, page } = await start(gateEnv));
  await hive(app, rorigin);
  await menuClick(app, 'hives-manager');
  await page.getByRole('button', { name: 'Connect to a Hive…' }).click();
  await page.waitForSelector('#address');
  await page.fill('#address', `127.0.0.1:${gf.port}`); await page.click('#go');
  await screen('Sign in to 127.0.0.1');
  await page.getByRole('button', { name: 'Open the sign-in page again' }).waitFor();
  await page.screenshot({ path: path.join(shots, '12-signin.png') });
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#rail .hex')].every(x => x.style.background)), 'every tile has its colour, with no Hive on this computer too');
  await signInBrowser();
  await hive(app, gf.origin);
  const saved = JSON.parse(hivesJson()).hives.find(x => x.url.startsWith(gf.origin));
  assert.deepStrictEqual(saved.gate, { team: gf.team, aud: gf.aud }, 'the gate is kept: ' + hivesJson());
  await app.close();
  ({ app, page } = await start(gateEnv));
  await hive(app, gf.origin);   // the sign-in is still there after a restart, so it opens with no question
  assert.strictEqual(gf.tokens.length, 1, 'one sign-in so far');
  console.log('ok gate signin');

  // The gate turns the sign-in away (here: it is gone from the session): the window asks again. This sign-in is short.
  gf.ttl = 14;
  await app.evaluate(({ session }, [id, o]) => session.fromPartition('persist:hive-' + id).cookies.remove(o + '/', 'CF_Authorization'), [saved.id, gf.origin]);
  (await hive(app, gf.origin)).reload().catch(() => { });
  await screen('Sign in to 127.0.0.1');
  await page.getByRole('button', { name: 'Sign in again in your browser' }).click();
  await signInBrowser();
  await hive(app, gf.origin);
  const ranAt = Date.now();
  // ... and when it runs out, the window asks again, then opens once signed in.
  await page.getByRole('button', { name: 'Sign in again in your browser' }).waitFor({ timeout: 30000 });
  assert.ok(Date.now() - ranAt > 5000, 'asked again only once it ran out');
  gf.ttl = 3600;
  // A slow runner may not paint the page while it waits (the button is there but never "stable"): the click is sent to it.
  await page.getByRole('button', { name: 'Sign in again in your browser' }).dispatchEvent('click');
  await signInBrowser();
  await hive(app, gf.origin);
  // A gated address that, once signed in, sends the app on to another one (as h2.ihsan.cc does to dash.ihsan.cc): the
  // window says where it went, and doesn't ask for a sign-in, which would only lead back here.
  gf.forward = `http://localhost:${rport}/`;
  (await hive(app, gf.origin)).reload().catch(() => { });
  await screen("Can't reach 127.0.0.1");
  const fwd = await page.locator('#text').textContent();
  assert.ok(fwd.includes(`sends the app on to localhost:${rport}`) && !fwd.includes('Sign in again'), 'says where it was sent: ' + fwd.slice(0, 400));
  assert.strictEqual(gf.tokens.length, 3, 'no new sign-in was asked for');
  gf.forward = '';
  await app.close();
  const told = fs.readFileSync(path.join(userData, 'app.log'), 'utf8') + hivesJson();
  assert.strictEqual(gf.tokens.length, 3);
  for (const t of gf.tokens) for (const bit of t.split('.')) assert.ok(!told.includes(bit), 'no token in the log or hives.json');
  assert.ok(told.includes('ran out'), 'the log says it ran out');
  console.log('ok gate expiry');
  console.log('ok gate forward');
  gf.close(); remote.close();

  // Linux: the install line ran first and gave the Hive a user of its own; then the app goes in. Its launcher's address has no key
  // and the Hive turns the app away, so the app says how to sign in: with the system's password box (root's tool gives the
  // address), or with the one line and the address it prints. Once in, the next start asks nothing.
  if (!win && !mac) {
    let p2 = 0;
    const s2 = http.createServer((req, res) => {
      const inside = /hivekey=LINEKEY/.test(req.headers.cookie || ''), at = req.url.split('?')[0];
      if (at === '/api/proof') return res.end(require('crypto').createHmac('sha256', 'LINEKEY').update(`proof:${p2}:${req.url.split('n=')[1]}`).digest('hex'));
      if (at === '/in') { res.setHeader('set-cookie', 'hivekey=LINEKEY; Path=/; Max-Age=86400'); res.writeHead(302, { location: '/' }); return res.end(); }
      if (at.startsWith('/api/')) { res.statusCode = inside ? 404 : 401; return res.end(); }
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(at === '/login' ? '<script>if (location.hash === "#LINEKEY") location.href = "/in";</script>' : inside ? '<title>line</title><h1 id="line">in</h1>' : '<title>Sign in</title><h1 id="secret">This Hive needs its secret</h1>');
    });
    await new Promise(r => s2.listen(0, '127.0.0.1', r)); p2 = s2.address().port;
    const h2 = path.join(home, 'lineuser'), data = path.join(h2, '.local/share'), apps = path.join(data, 'applications');
    fs.mkdirSync(apps, { recursive: true });
    fs.writeFileSync(path.join(apps, 'hive.desktop'), `[Desktop Entry]\nType=Application\nName=Hive\nExec=${path.join(data, 'hive-launch.sh')}\n`);
    fs.writeFileSync(path.join(data, 'hive-launch.sh'), `#!/bin/sh\nexec xdg-open http://localhost:${p2}/\n`);
    fs.writeFileSync(path.join(h2, 'ports'), `hive-first ${p2}\n`);
    fs.writeFileSync(path.join(h2, 'passwd'), `hive-first:x:1003:1003::/home/hive-first:/bin/bash\n`);
    fs.writeFileSync(path.join(h2, 'other-url'), `http://127.0.0.1:${p2}/login#LINEKEY\n`);
    const env2 = { HOME: h2, XDG_DATA_HOME: data, XDG_CONFIG_HOME: path.join(h2, '.config'), HIVE_APP_PORTS: path.join(h2, 'ports'), HIVE_APP_PASSWD: path.join(h2, 'passwd') };
    const inHive = async () => { const o = `http://127.0.0.1:${p2}/`; for (let i = 0; ; i++) { if ((await showing(app)).some(u => u === o) && await app.evaluate(({ webContents }, u) => Promise.all(webContents.getAllWebContents().filter(c => c.getURL() === u).map(c => c.executeJavaScript('!!document.getElementById("line")'))).then(x => x.some(Boolean)), o)) return; assert.ok(i < 150, 'the Hive shows, signed in'); await new Promise(r => setTimeout(r, 100)); } };
    const signIn = () => page.getByRole('button', { name: 'Sign in', exact: true }), why = t => page.waitForFunction(x => (document.getElementById('why') || {}).textContent.includes(x), t, { timeout: WAIT });
    const sc = t => page.waitForFunction(x => document.getElementById('title').textContent === x, t, { timeout: WAIT });
    const pk = fs.readFileSync(path.join(pkDir, 'pkexec'), 'utf8');
    fs.writeFileSync(path.join(pkDir, 'pkexec'), '#!/bin/sh\nexit 126\n');
    ({ app, page } = await start(env2));
    await sc("Sign in to this computer's Hive");
    assert.strictEqual(await page.locator('#page p.line').textContent(), 'sudo -iu hive-first hive web', 'the exact line, for that user');
    await page.screenshot({ path: path.join(shots, '15-line-first.png') });
    await signIn().click(); await why('password box was closed');
    await page.fill('#key-address', `http://127.0.0.1:${p2}/`); await page.click('#key-go'); await why("isn't the address the line prints");
    await page.fill('#key-address', `http://127.0.0.1:${p2 === 65535 ? 1 : p2 + 1}/login#LINEKEY`); await page.click('#key-go'); await why("isn't the address the line prints");
    await page.fill('#key-address', `http://localhost:${p2}/login#LINEKEY`); await page.click('#key-go');
    await inHive(); await app.close();
    ({ app, page } = await start(env2)); await inHive(); await app.close();   // signed in already: nothing asked
    const log2 = path.join(h2, '.config');
    const files = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(x => x.isDirectory() ? files(path.join(d, x.name)) : [path.join(d, x.name)]);
    assert.ok(files(log2).filter(x => /app\.log|hives\.json/.test(x)).every(x => !fs.readFileSync(x, 'utf8').includes('LINEKEY')), 'its key is in neither the list nor the log');
    fs.rmSync(path.join(h2, '.config'), { recursive: true, force: true });
    fs.writeFileSync(path.join(pkDir, 'pkexec'), pk);
    ({ app, page } = await start(env2));
    await sc("Sign in to this computer's Hive"); await signIn().click(); await inHive();
    assert.ok(fs.readFileSync(path.join(h2, 'pkexec.log'), 'utf8').includes('/usr/local/sbin/hive-admin open hive-first'), "through the system's password box");
    await app.close(); s2.closeAllConnections(); s2.close();
    console.log('ok the install line first');
  }

  if (win) wipe();
  forgetHives();
  workSrv.closeAllConnections(); workSrv.close();   // hive-work's stand-in too: left open, node never exits after ok e2e
  server.close(); fs.rmSync(home, { recursive: true, force: true });
  console.log('ok e2e');
})().catch(async e => { console.error('FAILED', e);
  try { console.error('app.log ends:\n' + fs.readFileSync(appLogAt, 'utf8').split('\n').slice(-25).join('\n')); } catch { }
  // What the window showed when it stopped, so a runner's failure can be read from its log and artifacts.
  try { console.error('screen:', await cur.locator('#title').textContent({ timeout: 2000 }), '| log:', await cur.locator('#log').textContent({ timeout: 2000 }), '| install.ps1 served:', ps1Asked);
    await cur.screenshot({ path: path.join(shots, 'e2e-failed.png') }); } catch { } try { if (win) wipe(); } catch { } try { forgetHives(); } catch { } process.exit(1); });
