# Hive, the desktop app

A download you double-click, for Windows, macOS and Linux. It is a thin shell around the Hive's web app:

1. It looks for a Hive on the computer. If there's none, it runs the same installer as the one-line install
   (`install.ps1`, `install-mac.sh`, `install.sh --this-account` from the site), in its own window, with the
   installer's own warning shown before anything changes.
2. It asks the Hive for its address (`hive open --print`) and shows the web app in a window.

There is one version of the product: the web app. The shell holds no Hive logic, so a Hive update never needs a new
download, and the terminal install and the browser keep working beside it.

| System | Download | Under it |
|---|---|---|
| Windows 10/11 | `Hive-Setup.exe` | WSL 2 system called Hive (may need one restart) |
| macOS 13+ | `Hive-mac-arm64` / `Hive-mac-x64` (.dmg from the workflow, .zip from here) | a Linux VM (test build) |
| Linux | `Hive-linux-amd64.deb` (Ubuntu, Debian, Mint), `Hive-linux-x86_64.rpm` (Fedora), or the `.AppImage` | `~/hive`, in your own account, sandboxed |

## Opening the Mac download the first time (wording for the download page)
Seen on macOS 15.8 on Apple silicon, runner run 44390913418 (`test/downloaded.sh`; screenshots in `shots/mac-download-*.png`).
Until the app is signed with a paid Apple certificate, the Mac refuses the first double-click. The page should say:

1. Double-click Hive. The Mac says **"Hive" Not Opened**: "Apple could not verify "Hive" is free of malware…". Press **Done** (not Move to Trash).
2. Open **System Settings**, **Privacy & Security**, and scroll down to **Security**. It says *"Hive" was blocked to protect your Mac.* Press **Open Anyway**, then confirm with your password or Touch ID.
3. Hive opens. The Mac asks this once only.

The older shortcut (right-click, Open) no longer works on macOS 15. For someone at ease in Terminal,
`xattr -dr com.apple.quarantine /Applications/Hive.app` does the same as steps 1 and 2 (checked in the same run: the app then opens straight to "Set up the Hive").

## When Windows has to restart
A PC without WSL 2 has to restart in the middle of the install. The app keeps what the person chose (`restart` in `hives.json`) and starts at login, so after the restart the install carries on with nothing to press, twice at most.
Opened again before a restart, it says Windows hasn't restarted yet: the computer's uptime has run on, as it can after Shut down. `lib.js` `afterRestart` decides; the record is dropped after 14 days.
A PC with virtualization turned off gets a screen with the steps to turn it on and a button that opens Windows' Recovery settings. The install carries on after that restart the same way. If Task Manager says it is on already, a link installs without the check (`HIVE_SKIP_VIRT_CHECK=1`).

## What the app asks hivelab.ca
The app asks the site four things, each a fixed address with no id, no name and no log in it:
- `/app-version.json` at each start, and once a day while the app runs, to tell you when a newer app is out. The daily ask's user agent ends in `HiveAppRunning/1`, so the site's counts don't take it for a start.
- `/app-first/<how>` once, when its first screen ends: `install`, `connect`, `notnow`, `closed`, or `found` (Windows: the Hive already in the person's own Linux system was opened). If the computer shut down with that screen open, the next launch asks it instead, with `left`.
- `/app-install/<how>` once per install it runs, when the installer ends: `done`, `failed` (a stop for virtualization too), `accept` (the warning before an install) or `restart` (Windows must restart first).
- `/app-open/<how>` once after an install it ran, when it opens the Hive: `shown` (the Hive's page loaded) or `nostart` (the "didn't start" screen).
On Windows, while the first screen is up with no Hive installed, the app looks for one in your own Linux systems (WSL). It starts each for a moment and checks whether the Hive's files are there; nothing about them is sent.
The site counts these per day and per system (from the app's User-Agent), so its makers can see where installs stop.
The installers it runs are given `HIVE_REPORT=0`, so they send no stop report of their own.
The first screen's box "Tell Hive's makers how far setup gets" (ticked unless you untick it) is handed to the installer as `HIVE_SETUP_CHECKIN=1` or `0`. With it on, the Hive tells hivelab.ca only which setup step it reached, its version, the system and a random id (no account, names or files); step 1 of the Hive's setup has a switch to turn it off.

## Remove it
Run the site's remover first, then delete the app (the usual way for the system). Each remover asks before deleting, and keeps your projects, notes and board (copied to a folder of their own) unless you say to delete them.
- **Linux** (the app installs the Hive inside your own account): the folder `~/hive`, its background services and the `hive` command. Run `curl -fsSL https://hivelab.ca/uninstall.sh | sh -s -- --this-account`; it never deletes your account. Then `sudo apt remove hive-app` for the .deb, `sudo dnf remove hive-app` for the .rpm (or delete the AppImage). The app's own settings are in `~/.config/Hive` (window size, and the sign-in cookie the Hive's page keeps, as good as the key: delete the folder to sign out fully; on Windows it is `%APPDATA%\Hive`, on a Mac `~/Library/Application Support/Hive`).
- **Windows**: the Hive is a WSL system called `Hive` (WSL itself and your other Linux systems stay), a `Hive` entry in the Start menu, on the Desktop and in Startup (it keeps WSL awake), and `%LOCALAPPDATA%\Hive`. Run `irm https://hivelab.ca/uninstall.ps1 | iex` in PowerShell, then uninstall "Hive" in Settings, Apps (the app and the Hive share the name Hive.lnk, so removing either may take the other's icon). Your kept files go to `Hive-kept-DATE` in your home folder.
- **Mac**: the Hive's own small Linux machine (a Lima VM named `hive.vm`) and `~/.hive`, plus `~/Applications/Hive.app` (the launcher icon). A Lima of your own in `~/.lima` is not touched. Run `curl -fsSL https://hivelab.ca/uninstall-mac.sh | sh`, (it also takes out the background launch agent `~/Library/LaunchAgents/hive.vm.plist`), then drag `/Applications/Hive.app` to the Bin. Your kept files go to `~/hive-kept-DATE`.

Before removing the app, switch off `Start Hive when you log in` on its Hives screen. If it is already gone: delete `~/.config/autostart/hive-app.desktop` (Linux; left there it does nothing), remove Hive under Startup apps (Windows) or Login Items (Mac). The Windows uninstaller takes its own entry out.

## Files
- `lib.js`: everything that differs by system, with no Electron in it. `node test/logic.test.js`.
- `main.js`: the window. Only the setup screen and the local Hive ever load in it; other links go to the browser.
- `setup.html`, `preload.js`: the setup screen and its three buttons' bridge (the web app gets no bridge).
- `composer.html`, `composer-preload.js`: the bar under the local Hive's page, where what you type is signed with the app's own key (kept in the app's settings folder as `device-key.json`, locked by the system keychain where there is one) and posted to the Hive. It shows only once the Hive's installer gave it an id; the design is `projects/word-shell/SIGNED-FROM-START.md` in H2.
- `hive://` links: the one-time pin link the installer prints for a Hive on a server (`hive://localhost:PORT/#s=…&pin=…&hive=…`). Opening it (or pasting it on Connect) connects to that Hive and sends the app's public key to the server's root pinner with a MAC made from the link's token, never the token itself. The key counts as pinned only when the answer carries root's MAC under the same token; the Hive's id is then kept with it. The link goes into no log.
- Tray (the Mac's menu bar): an icon whose menu lists each Hive with its unread count, `New Post…`, `Open Hive` and `Quit Hive`. While the icon can be seen, closing the last window leaves the app running there, so notices keep coming. It quits as before where nothing shows tray icons (stock GNOME on Linux, asked over D-Bus), on the first setup screen, and during an install (which stops it).
- Post from anywhere: Ctrl+Shift+Space (Cmd+Shift+Space on a Mac), or `New Post…` in the tray or Hives menu, opens a small window: pick a Hive, type, send. It starts a new thread, signed by this device as it is sent, and closes. Where the system refuses the shortcut (another app holds it, or a Wayland desktop) the menus still open it.
- Away from a Hive: each rail icon has a mark: a green dot (reachable), `!` (sign-in needed) or `×` (can't reach). A post typed while a Hive can't be reached, or needs a sign-in, is kept on this computer (`kept-posts.json`, the owner's only, locked by the keychain where the device key is) and signed and sent when the Hive answers again, also after a restart. Only a post that surely didn't arrive is sent by itself; after any other failure a notice says so and the quick composer shows the text again to send or drop.
- Drop files on a Hive: drag files onto its rail icon. They're uploaded to that Hive through its dashboard's own upload and the quick composer opens with them attached; your words post them, signed, as a new thread there. Up to 10 files of 32 MB each (add a larger one from the Hive's page), no folders. A post with files isn't kept for later, and the Hive deletes an upload nobody posts after a day. The signature covers the words, not the files, as in the dashboard.
- Start at login: on from the first start of an installed app, with a switch on the Hives screen. Mac and Windows login items; on Linux `~/.config/autostart/hive-app.desktop`. Turned off in the system's own settings, it stays off.
- Notices and counts: every 60 s the app asks each Hive on the rail for `/api/inbox?limit=5&brief=1` in that Hive's own session (no bridge; the page never calls the app). A new post shows a system notice (click opens that thread in that Hive; for a post that opens with "Sign in again to Claude" or "Still signed out of Claude", it opens that Hive's Settings, Accounts with the sign-in started, `#settings/accounts/signin`), and each rail icon and the taskbar/dock badge carry the count. The first answer is only a baseline, and no notice shows for the Hive in a focused window. Every Hive view's user agent ends in `HiveApp/1`, so the dash hides its own Web Push offer.
- Setup reminder: once an hour the app asks this computer's Hive for its `/api/app`. If that says the setup was left before Finish, the app keeps the time it first saw that (`setupFalseSince` in hives.json). A day later it shows one notice, "Your Hive is waiting for you", unless a focused window already shows that Hive. A click opens the Hive. It is marked shown (`remindedSetup`) and never comes again. Nothing goes to hivelab.ca for it (SETUP-REMIND.md).
- `test/e2e.js`: the real app in a hidden window against a stand-in site and Hive (`xvfb-run -a node test/e2e.js`).
- `test/first.js`: the first screen in Chrome, at four window sizes: Install in view, the picture beside it, the reviewed consent words (`node test/first.js [picture folder]`).
- `test/compat.js`: old and new together (Linux): a packaged app against a Hive release's own web app, run from a throwaway home (`HIVE_APP_BIN=APP HIVE_REL=RELEASE-DIR xvfb-run -a node test/compat.js`).
- `test/wslfound.js`: on a throwaway Windows machine, a Hive already in a Linux system of the person's own is found, offered and opened by the packaged app, with the real wsl.exe. The Hive must still answer after the app quits, with one process keeping it up and no black console window on the screen.
- `test/loginstart.js`: on a throwaway Windows machine, the command Windows keeps for the login starts the packaged app, and an install that waited for a restart carries on to the Hive. Pushing `[login only]` in the commit message runs only this.
- `test/consoles.js`: lists the visible windows on Windows. A test using it first opens a window on purpose and must see it.
- `test/wslkeep.js`: checks on Windows that the process the app starts keeps Linux up for 28 s, next to a try with nothing started, and lists any console window it leaves. Pushing `[wsl only]` in the commit message runs only the Windows Linux checks.
- `test/smoke.js`: a packaged app starts and shows the setup screen; the workflow runs it on all three systems.
- `e2e-gate.sh`: the release (`app-release.sh`) refuses a run unless every Mac and Windows build job, and the Linux one, logged `ok e2e` twice, and windows-latest logged `ok wsl found win32` (`sh e2e-gate.test.sh`).
- `.github/workflows/build.yml`: builds on real Windows, Mac and Linux machines. `build-all.sh`: all of them from here.

## Not done
See `goals.md`. In short: run on GitHub's Windows and Mac machines, never on a person's own; not signed, so both warn on first open.
