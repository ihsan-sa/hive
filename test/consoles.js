// The console windows on a Windows screen now, for test/wslfound.js and test/wslkeep.js: "HANDLE CLASS PROCESS TITLE" each.
// It asks for every visible window, because Get-Process names no window for a console program (run 52536372704 saw not even its own).
// control() opens one on purpose and throws if the list misses it: a check that can't see says nothing.
const { spawn, spawnSync } = require('child_process');
const PS = `
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static List<string> All() { var r = new List<string>();
    EnumWindows((h, l) => { if (IsWindowVisible(h)) { var c = new StringBuilder(200); var t = new StringBuilder(200); uint p; GetClassNameW(h, c, 200); GetWindowTextW(h, t, 200); GetWindowThreadProcessId(h, out p);
      string n = "?"; try { n = System.Diagnostics.Process.GetProcessById((int)p).ProcessName; } catch { } r.Add(h + " " + c + " " + n + " " + t); } return true; }, IntPtr.Zero); return r; }
}
'@
[W]::All()`;
const all = () => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status !== 0) throw new Error('window list: ' + r.stdout + r.stderr);
  return r.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
};
const consoles = () => all().filter(l => /^\d+ (ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS) /.test(l));
const since = before => consoles().filter(c => !before.some(b => b.split(' ')[0] === c.split(' ')[0]));
async function control() {
  const before = consoles();
  // ping keeps its window for 20 s; a shell would end at once on the empty input it gets here.
  spawn('cmd.exe', ['/c', 'start', 'ping.exe', '-n', '20', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
  await new Promise(r => setTimeout(r, 4000));
  const seen = since(before);
  if (!seen.length) throw new Error('the window list is blind: it missed a console opened on purpose. It saw: ' + (all().join(' | ') || 'no window'));
  console.log('window list control:', seen.join(', '));
  await new Promise(r => setTimeout(r, 20000));
}
module.exports = { consoles, since, control };
