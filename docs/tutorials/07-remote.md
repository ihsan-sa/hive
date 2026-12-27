# 7. Reach your Hive from elsewhere
<!-- description: Four ways to reach the Claude Code agents on your machine from another computer or your phone: an SSH tunnel, Slack, Tailscale or Cloudflare. -->

The app only opens on the machine it runs on. There are four ways to reach it from somewhere else. **Use the first one that does what you need.**

Anyone who gets in with full access controls your Hive, including its Claude sign-in, so be careful who can use these.

## Option A: an SSH tunnel

Good for a server, or a second computer of your own. It opens nothing new if you already use SSH. From your own computer:
```sh
ssh -L PORT:127.0.0.1:PORT you@server
```
Use the port from your Hive's address, and open that address in your browser. You still need the secret in it.

## Option B: Slack

Good for sending jobs and getting answers from your phone. Slack sees what you send and what comes back. There's one bot, and each channel is one conversation.

This is new. We've mostly tested it with a stand-in for Slack, so tell us if it goes wrong.

In a terminal as the Hive's account (see [tutorial 8](08-terminal.md)):

1. Install [uv](https://docs.astral.sh/uv/), which runs the Slack module. Then `hive module add slack-door`, then `hive slack-door install`.
2. At [api.slack.com/apps](https://api.slack.com/apps), create an app from a manifest, and paste `~/modules/slack-door/slack-app.json`. Install it to your workspace.
3. Save the two tokens, each as a file with mode 600: the Bot token (`xoxb-`) as `~/.config/hive/slack-door-bot-token`, and an App token with `connections:write` (`xapp-`) as `~/.config/hive/slack-door-app-token`.
4. Add your Slack member ID under `owners` in `~/.config/hive/slack-door.json`. **Everyone you list can direct your agents.**
5. `systemctl --user daemon-reload && systemctl --user enable --now slack-door.path`.
6. Invite the bot to a channel, then run `hive slack-door channels` to see which ones it isn't in yet. Or send it a direct message. It puts 👀 on your message within seconds, and the answer follows.

You can also send it `status` or `stop`. The module's README has the details.

## Option C: the full app on your phone, through Tailscale

Good for the whole app on your own phone or laptop. [Tailscale](https://tailscale.com/download) links your devices to each other, and your Hive gets an address only they can reach. It's free for personal use, and you don't need a domain. On Windows and a Mac, read [where Tailscale goes](#tailscale-on-windows-and-a-mac) first.

On the machine itself, open **Settings**, then **Devices and sign-in**, and press **Set up with Tailscale** under **Open on your phone**. The page shows three steps:

1. Install Tailscale on the machine and on your phone, and sign in to both with the same account.
2. Run the command the page shows, in a terminal on the machine. It looks like `sudo tailscale serve --bg --https=8446 http://127.0.0.1:PORT`, with your Hive's own port in it. Use an account that can use `sudo`. The first time, Tailscale may show a link to turn on HTTPS for your account. Open it and agree. If the page still shows this step afterwards, run the command once more. Turning on HTTPS puts the machine's Tailscale name in a public list of certificates, so don't use a name you'd mind strangers seeing.
3. Press **Check again**, tick your phone, and save. A QR code appears. Scan it with your phone's camera.

**A device you tick can do everything in the app with no other sign-in**, so tick only your own and keep them locked. Every other device is refused, even your own. You can only change the list on the machine itself.

To stop it, press **Turn off** on the same page. To close the address too, run `sudo tailscale serve --https=8446 off`.

### Tailscale on Windows and a Mac

On Windows and a Mac your Hive runs in its own Linux system. Tailscale has to be installed in there, because the normal Windows or Mac app can't do it. We haven't tried this on a real Windows PC or Mac yet.

**Windows.** Run these two commands in PowerShell, one after the other. The second shows a link: open it and sign in.

```powershell
wsl -d Hive -u root -- sh -c "curl -fsSL https://tailscale.com/install.sh | sh"
wsl -d Hive -u root -- tailscale up
```

If the Tailscale app for Windows is running, quit it. Tailscale's [own advice](https://tailscale.com/kb/1295/install-windows-wsl2) is to use only the Windows app, because running both at once can cause connection problems. Your Hive needs the one inside, so use only that one.

**Mac.** Run these two in the Terminal app:

```sh
LIMA_HOME=~/.hive/lima ~/.hive/lima-dist/bin/limactl shell --workdir / hive sudo sh -c 'curl -fsSL https://tailscale.com/install.sh | sh'
LIMA_HOME=~/.hive/lima ~/.hive/lima-dist/bin/limactl shell --workdir / hive sudo tailscale up
```

Settings shows these commands with a Copy button, and every later command in the same form. Run them in PowerShell or the Mac's Terminal app, not in your Hive's own terminal: `sudo` doesn't work there. Where this guide says `sudo tailscale`, type `wsl -d Hive -u root -- tailscale` on Windows, and on a Mac the second command above with its last words changed.

## Option D: the full app, through Cloudflare

Good for the whole app from anywhere, on any device, and for letting other people in. It's the most work, and it puts your Hive on a public name, protected by your sign-in. You'll need a domain on Cloudflare.

1. Set up a Cloudflare Tunnel from the machine to `http://127.0.0.1:PORT`, on a hostname such as `hive.example.com`. An agent can help you with this, but do the sign-ins yourself.
2. Create a Cloudflare Access application on that hostname, and allow only your own email. Prefer a Google or similar sign-in with 2-step verification over emailed codes, because anyone who gets into your mailbox can read the codes.
3. On the machine itself, open **Settings**, **Devices and sign-in**, then **Access from outside**. Enter the hostname, the Access team domain, the application's audience tag and your email. Type these yourself: an agent's tools can refuse your account's address.
4. Tick only what you need. It's read-only until you tick more. **Post as you** lets you give agents orders from outside, and so can anyone else with that sign-in.

To let other people in, name them under **People with full access** or **People with limited access**. With limited access they can read, chat and stop agents. With full access they can do everything, and it changes to limited after 30 minutes with no clicks or typing (the badge at the top turns orange and says Limited). Once you've named anyone, the ticks don't apply, and everyone else is refused.

From outside, every request needs a token signed by Cloudflare Access. The secret in your address only works on the machine itself, and you can only change these settings there.

### Links you can send to other people

**Share this result** can make a link to one page. Without a public address that link opens only on your own computer. Once Option D works, you can give links an address that anyone you send them to can open. They see that page, and the rest of your Hive stays behind your own sign-in.

If you have no domain, use Tailscale as described [below](#links-with-no-domain). Links for anyone can open that way. Links for people you name need your own domain.

Make two new applications in Cloudflare. Don't change the one you already have, or its policies. Do it yourself, because an agent can't do this part.

1. In Cloudflare, open **Zero Trust**, **Access controls**, **Applications**. Choose **Create new application**, **Self-hosted and private**, **Add public hostname**.
2. For links anyone can open, make a new application for your hostname with the path `s/*`. Don't leave the path empty: an empty path covers your whole Hive. Add a policy with the action **Bypass** that includes **Everyone**. Use Bypass on this path only: Cloudflare asks nobody to sign in there, and it doesn't log the visits.
3. For links to people you name, make another new application for your hostname with the path `si/*`. Don't leave this path empty either. Add a policy with the action **Allow** that includes **Everyone**, and choose **One-time PIN** as the way to sign in. Cloudflare emails each person a code, and your Hive checks that the link is for them. If One-time PIN isn't offered, add it first under **Integrations**, **Identity providers**.
4. Open each application again and copy its **Application Audience (AUD) Tag**, under **Additional settings**.
5. On the machine itself, open **Settings**, **Devices and sign-in**, **Access from outside**, **Address for share links**. Paste both tags with a space between them, and choose **Save share address**.
6. Open your plain address in a private window. It must still ask you to sign in as it did before, and a code sent to an email that isn't on your list must not get in. If it does, delete both new applications and check the policies of the first one.
7. Make a link with **Share this result** and open it in a private window to check.

Everyone who signs in with a code takes one of the seats in your Cloudflare plan. The free plan has 50.

To stop, delete the tags in Settings and save, then delete the two applications in Cloudflare. To end one link, use **Turn off** beside it in **Settings**, **Share links**.

### Links with no domain

Tailscale can give your links for anyone a free public address. It calls this [Funnel](https://tailscale.com/kb/1223/funnel). The people you send a link to don't need Tailscale. We've tested this with a stand-in for Tailscale, but not yet with a real public address.

1. Install [Tailscale](https://tailscale.com/download) on the machine your Hive runs on, and sign in. On Windows and a Mac it [goes inside your Hive's own Linux system](#tailscale-on-windows-and-a-mac).
2. On the machine itself, open **Settings**, **Devices and sign-in**, **Access from outside**, **Address for share links**. Look at the list of links for anyone. They will all open from the internet, so turn off any you don't want open. Then choose **Turn on**.
3. Run the command it shows in a terminal on that machine. The first time, Tailscale may show a link to allow Funnel. Open it and agree.
4. Choose **Check again**. New links for anyone now use the public address. A new address [can take up to 10 minutes](https://tailscale.com/kb/1223/funnel) to open for other people.

The address has your computer's Tailscale name in it, and strangers can see it in a public list. Only shared pages open there. Everything else gets the same "not found" answer. Your Hive uses port 8443 or 10000 for this and a small server of its own, so the app itself isn't on that address.

To stop, choose **Turn off**. The links stop opening at once. Then run the command it shows, which closes the address. Until you do, your Hive keeps the address and shows nothing there.

The module's documentation is in `~/modules/dash/README.md`.

To run your Hive on a server, see [Put a Hive on a small server in 10 minutes](11-small-server.md).

Next: [Use it from a terminal](08-terminal.md).
