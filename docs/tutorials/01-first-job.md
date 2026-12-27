# 1. Install and run your first job
<!-- description: Install the Hive on Linux, Windows or a Mac, sign in to Claude, and have a Claude Code agent do a first small job for you. It takes about 10 minutes. -->

About 10 minutes. You'll need a Claude subscription and a Linux machine with systemd, Windows 10 or 11, or a Mac (a test build).

## Install

**With the app:** [download it](https://hivelab.ca/download/) for Windows, a Mac or Linux, double-click it and press **Install on this computer**. The Hive opens in the app when it's done, and you can go straight to [signing in](#sign-in-to-claude).

Or paste the command for your system.

**Linux:** open a terminal and paste this. Give your password when asked.
```sh
curl -fsSL https://hivelab.ca/install.sh | sh
```

**Windows:** open PowerShell and paste this. If it asks you to approve WSL and restart, do that and run the line again.
```powershell
irm https://hivelab.ca/install.ps1 | iex
```

When the command finishes, it prints an address starting `http://localhost`. Windows opens it for you. After that, click the Hive icon on your Desktop, in the Start menu, in your Applications folder or in your app menu to open it again. On Linux, open it in a browser on the same machine. On a server, see [Install](../guide.md#install) in the guide.

**That address has your key in it, so don't share it.** You can get it again at any time with `sudo -iu hive hive web` on Linux (`hive web` if you installed it in your own account), or `hive web` in a new PowerShell window on Windows.

## Sign in to Claude

![The first page, with a button to sign in to Claude Code](https://hivelab.ca/img/guide/start-1.png)

1. Click **Sign in to Claude Code**.
2. Click **Open the sign-in page** and sign in as usual.
3. If it shows you a code, copy it, paste it into the box on the Hive's page, and click **Send**.

The page then says **Signed in to Claude** and asks what you want done.

If you pay through the API, choose **Use API billing instead**, sign in to your Anthropic Console account, and set a spending limit in the Anthropic Console, because the Hive can't see what you've spent.

## Take the tour, if you like

The app offers a short tour once you're in. It shows you what to click, one thing at a time. **Show me around** starts it, **Not now** closes it, and **Take the tour** under **More** brings it back. Its one real step is your first job, so you can use the job below for that.

## Give it something small

Start with something quick so you can see how it works. Type this and press Enter:

> Make a one-page web page about the moon with a table of its phases, and attach it here when you're done.

## Watch what happens

1. The app opens a new conversation. A note under your message shows that an agent has started on it.
2. The line above the message box says what the agent is doing. Click the top bar's **Agents** to see it there too.
3. In a minute or two the agent answers with the file attached. Click it to download it.

You can close the page at any time. The agent keeps working, and you'll find its answer in the conversation. The Chat home page lists the conversation on its focus's card.

## Ask for a change

Type in the same conversation:

> Make it dark, and add the date of the next full moon.

The same agent carries on, and it still knows what it did. **Keep each job in its own conversation,** and keep asking for changes there until it's right.

Next: [Talk with an agent](02-conversations.md), or see [what to ask it](10-what-to-ask-it.md).
