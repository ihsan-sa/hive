# Install
<!-- description: Install the Hive on Linux, Windows or a Mac, with the app or one command. What each install does to your machine, and how to run it without sudo. -->

You need a Claude account. Read [Before you install](guide.md#before-you-install) in the guide first. Then use the app or one of the commands below.

**With the app, on Windows, a Mac or Linux:** [download it](https://hivelab.ca/download/), double-click it and press **Install on this computer**. It runs the same installer as the commands, then opens the Hive in its own window. The Mac version is a test build. On Linux the app installs into your own account, not a separate user. The app isn't signed yet, so Windows or your Mac may block it the first time. The download page shows what to press.

**Linux with systemd:**
```sh
curl -fsSL https://hivelab.ca/install.sh | sh
```
It asks for your password once. It makes a Linux user called `hive`, installs git, Python, ffmpeg, Claude Code and Codex if they're missing, and prints an address. Open that in a browser on the same machine, sign in to Claude, and say what you want. The last message also has links to the code, issues and updates.
- If the machine has room for voice calls, they're set up in the background, on a Mac or Windows VM too. That takes a few more minutes, and the install doesn't wait for it. Settings › Devices and sign-in shows how it's going, or why it was skipped. If the machine restarts before that is done, it starts again by itself, once. `hive module remove phone voice` takes them out.
- It also turns on the Hive's own timers. [What runs by itself](tutorials/09-how-it-works.md#what-runs-by-itself) lists them, how often each runs and which ones use your limits.
- If there's already an account called `hive` with `~/.ssh` or files that aren't a Hive's, the Hive can't go in it, because the agents would have full rights to them. The install offers to make an account called `myhive` instead: type `yes`. To pick the name yourself, or where there's no terminal to ask on, give it a name no account has yet: `curl -fsSL https://hivelab.ca/install.sh | HIVE_USER=myhive sh` (if you run the script yourself, `sudo ./install.sh myhive`).
- To stay in a terminal instead of the browser, run `hive setup`: it asks the same three steps, then `hive`.
- To open it again, click the Hive icon in your app menu (it opens the address your browser already knows). To see the address: `sudo -iu hive hive web`.
- On a server, forward the port: `ssh -L PORT:127.0.0.1:PORT server`, then open the address on your own machine. The install adds the [server module](guide.md#the-server-module), which checks the setup and gives you backups and memory limits.
- The sandbox around agents needs bubblewrap. The install adds it when it can use sudo. If you install without sudo, install it yourself first (`sudo apt install bubblewrap` on Ubuntu or Debian); until then no agent starts and the first ask says so.
- On Ubuntu 24.04 it adds an AppArmor profile so that bubblewrap can make the sandbox. It applies to every user of the machine and widens the kernel's attack surface for them. Uninstalling doesn't remove it, but prints the command that does.
- Checked on Ubuntu 24.04, Debian 12 and Fedora: a fresh install with a real systemd user session (in containers, using the own-account install below) left no failed units, and every scheduled job ran clean when started by hand. The same test passed on Ubuntu 22.04 and 26.04, Debian 13, Arch, openSUSE Tumbleweed and Rocky Linux 9; we don't repeat it there for every release.
- NixOS needs [four packages first](#nixos).

**Signing the desktop app's messages.** On a main install (not `--this-account`), root keeps a Hive id and the app keys it has pinned in `/var/lib/hive-word/<user>/pins.json`, which the Hive's user can read but not change. When the Hive app runs the install line, it passes its public key, root pins it, and the installer says the Hive id. Running the line again pins a new app key too; a key root withdrew stays withdrawn for as long as that folder is there. Uninstalling deletes the folder, unless you keep the Hive's board: its posts need it to show as proved in a new Hive of the same name. What all Hives on the machine share (`hive-pin` and its socket on 127.0.0.1:857, `hive-admin`, `/var/lib/hive`) goes with the last one.
- With systemd, running `sudo ./install.sh` also sets up a small root service on `127.0.0.1:857` (`hive-pin.socket`) that takes the app's pin requests, relayed by the Hive's web app. Where the system's service folder is read-only (as on [NixOS](#nixos)), the install skips this and says so, and the app's messages show as unproved until a key is pinned.
- On a server where no app handed over a key, a first install with `sudo ./install.sh` prints a `hive://` link at the end. In the Hive app, choose Add a Hive and paste it. It works once, within 24 hours, so keep it to yourself.
- For a new link, run `sudo hive-admin pin-link USER`; it replaces any older one. The one-line installer doesn't print the link, so use this command there. If it says the machine has no pinner, run `sudo ./install.sh` again.
- With `--this-account` the Hive runs as you, so its messages can't be proved there.

**Windows 10 or 11**, in PowerShell:
```powershell
irm https://hivelab.ca/install.ps1 | iex
```
It sets up WSL 2 if needed (restart, then run the line again) and makes a separate Linux system called `Hive`, with your Windows drives and programs switched off for its users. It needs 5 GB of free disk and virtualization turned on. It checks both first, and if virtualization is off it says how to turn it on. Agents aren't root there, but a flaw that gave one root could turn them back on. `hive web` shows the address.

**In your own account, without sudo:**
```sh
curl -fsSL https://hivelab.ca/install.sh | sh -s -- --this-account
```
The plain Linux line offers this too when there's no `sudo` or it says no. It runs as you from `~/hive` and needs git and Python already there. Agents run in a sandbox inside your account. **If you choose to run without it, or this machine can't run it, they have full rights to your account: all your files, `~/.ssh` and your logins.** No agent starts until the sandbox works or you choose. You type `yes` to this first; `HIVE_ACCEPT=1` accepts it where there's no terminal. Voice calls aren't set up here; add them with `hive module add phone && hive phone setup` (and `hive module add voice && hive voice setup` for memos), which needs ffmpeg and `python3-venv` or uv. For another folder than `~/hive`, put `HIVE_DIR=/path` just before `sh`, here and when you uninstall: `curl -fsSL https://hivelab.ca/install.sh | HIVE_DIR=/path sh -s -- --this-account`. In front of `curl` it does nothing.

**If you have a v0.x Hive,** the install finds it and asks, then removes the old program and brings your projects, notes and chats across. Logins and keys stay behind, so you sign in again. The old folder stays whole as your backup. If a run fails halfway, run the line again. `HIVE_ACCEPT=1` just before `sh` skips the question.

**A second Hive on the same machine.** Put `HIVE_USER=name` just before `sh` (in front of `curl` it does nothing) to add another Hive beside the first, with its own Linux user, home, port and sign-in. The first one is left as it was.
- Linux: `curl -fsSL https://hivelab.ca/install.sh | HIVE_USER=work sh`, then `sudo -iu work hive web` shows its address.
- Windows: `$env:HIVE_USER = 'work'; irm https://hivelab.ca/install.ps1 | iex`. Its command is `hive-work` (a name that already starts with `hive-` is used as it is). The desktop icon stays with the first Hive. On a Mac, `HIVE_USER=work` goes in front of `sh`, the command is named the same way, and `Hive.app` stays with the first Hive.
- If that command name already opens another Hive, the install stops and leaves it alone.
- The main install gives each Hive the first free port from 8077 to 8176 that no other Hive has. It picks under a lock and keeps the list in `/var/lib/hive/ports`, which only root can write, so two installs at once get two ports and running the install again keeps the same one. Removing a Hive gives its port back.
- The main install also writes `/usr/local/sbin/hive-admin`. As root, `hive-admin list` (add `--json` for programs) shows each Hive in that Linux system: its user, port, whether it is running, version and home folder. The JSON also has its update state, the memory each Hive's user holds now, and the system's total and available memory (on a Mac or Windows, the VM's). `sudo hive-admin stop USER` stops all of that Hive's services and keeps it stopped after a reboot, and `sudo hive-admin start USER` brings it back. `sudo hive-admin open USER` prints only that Hive's local sign-in address, starting the Hive if it was stopped. The address holds the key to that Hive, so keep it to yourself. None of the three works on a Hive that is still installing.

**macOS** has a test build. People have run it on their own Macs, but we haven't tested it on one ourselves. The install line says so and asks for a yes before it installs. See the guide's [list of what isn't tested](guide.md#not-tested-yet).

**To read the script first,** download it, read it, then run it:
```sh
curl -fsSL https://hivelab.ca/install.sh -o install.sh
less install.sh
sh install.sh
```
The `install.sh` address on the site sends you to the file `get.sh` in `https://github.com/ihsan-sa/hive` (branch `v2`); on Windows `install.ps1` is `get.ps1` (the same way). It clones that branch over HTTPS, then runs the repo's own `install.sh`, as root for the main install. It also runs Anthropic's own installer if Claude Code is missing. This first download isn't checked against a signature. Only updates are. Or clone to `~/core` in a spare account, install Claude Code, and run `~/core/install.sh`.

If the install stops partway, it says which step and why, and where the log is. Fix what it names and run the same line again. It carries on from where it stopped.

**"Failed to connect to bus" from `systemctl --user`.** The shell has no systemd user session (the full message ends "$DBUS_SESSION_BUS_ADDRESS and $XDG_RUNTIME_DIR not defined"). `sudo` without `-i`, or a plain `su`, doesn't set it up. The install adds a line setting `XDG_RUNTIME_DIR` to the login profile of the account the Hive runs as (`hive`, or your own account if you installed with `--this-account`). Open a fresh login shell for it (`sudo -iu hive`, or log in again), check that `echo $XDG_RUNTIME_DIR` prints `/run/user/` and a number, then run the command there. In a shell you can't restart, `export XDG_RUNTIME_DIR=/run/user/$(id -u)` does the same for that shell. On a server, run `sudo loginctl enable-linger hive` once so its services keep running after you log out. If it still fails, open an issue with your Linux version and the last line the installer printed.

## NixOS

It works on NixOS 26.05 and 26.11, once these are in your `configuration.nix`:
```nix
nixpkgs.config.allowUnfree = true;  # Claude Code isn't free software
environment.systemPackages = with pkgs; [ git python3 bubblewrap claude-code ];
```
Run `sudo nixos-rebuild switch`, then the install line from the top of this page. The installer can't add packages on NixOS, and the Claude Code it would download itself doesn't start on a plain NixOS, so all four have to be there first. For voice, add `ffmpeg` too.

- NixOS keeps the system's service folder read-only, so the install can't set up the pin service, and the desktop app's messages show as unproved.
- Claude Code gets newer when you update NixOS. It doesn't update itself there.
- Tested on 2026-12-24 with Hive 2.3.307, in a virtual machine of each version with no internet and a stand-in for Claude Code: once with the install line, run by a user with sudo, once with `install.sh` as root, and once with `install.sh` in an ordinary account. The app, the timers and the sandbox worked, an agent ran, and the Hive in an ordinary account came back after a restart.
- The real Claude Code from nixpkgs (2.1.223 on 26.05, 2.1.331 on 26.11) was tested the same day, after the install line: it starts as the Hive's user and inside the sandbox, the app shows it as not signed in, and pressing Sign in brings up Claude's link. Nobody signed in, so no agent has run on it. Both tests passed again with Hive 2.3.308.
- Use Hive 2.3.308 or newer. Older ones don't recognise that Claude Code when they stop an agent, and stopping one could sign you out.
- Not tested on NixOS: signing in to Claude and an agent running on the real Claude Code, Codex, voice, updating the Hive, removing it, the `--this-account` line, the desktop app, and ARM machines.

## How we check installs
After every release we install it on a fresh machine and look for failures:

1. A container (rootless podman) with a real systemd as its first process, on Ubuntu 24.04, Debian 12 and Fedora (latest).
2. A new user with lingering turned on, so it gets a real `systemd --user` session, as it would on a server.
3. The public installer in your own account (`get.sh --this-account`), downloaded from the site like any user would.
4. Every scheduled job started by hand (update, asks, outcomes, progress, report), then `systemctl --user --failed`. The check passes only if nothing failed after the install and nothing failed after those jobs ran.
5. A second run installs the release before and lets the Hive's own updater move it to the new one.

Every part of this uses the public installer and public releases, so you can repeat it on your own machine with any rootless container tool.

This check doesn't cover:
- **The Claude sign-in.** The check uses a stand-in for the `claude` program, so nothing is signed in and no agent runs.
- **macOS and Windows.** The Mac build and WSL have their own tests; they are not part of this check.
- **Other Linux versions and non-systemd systems.** Only the three above are tried.
- **A machine with years of other software on it.** The containers are clean, so a clash with something you already run would not show up here.

<!-- Checked against install.sh 2026-12-23: it now also links `kb` into ~/.local/bin beside `hive`, for agents to use; nothing above changes. Again 2026-12-23: services now run the python3 on PATH when there is none at /usr/bin/python3 (for NixOS); nothing above changes. Again 2026-12-24: a read-only service folder now skips the pin link with a note (added above); making /usr/local/sbin and finding bash by path change nothing above. -->

<!-- Checked against install.sh 2026-12-24 (15:09): it now also fetches the second program Codex needs to run commands, on a new install or the next update; it is part of installing Codex, so nothing above changes. -->

<!-- Checked against install.sh 2026-12-25: it now records the release a first install is, limits how long a download may stall, and refuses an account that holds something other than a Hive; the two places to put HIVE_USER and HIVE_DIR were put right above. -->
