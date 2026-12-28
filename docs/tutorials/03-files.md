# 3. Get files in and out
<!-- description: Give your agents files or a Git repo to work on, download what they make, comment on a result, and keep a copy of what matters somewhere else. -->

Agents run in a sandbox around the Hive's folder, so they start with none of your files. You give them what they need.

## Give an agent a file

Click **Attach** in the message box, or paste an image. In an open conversation you can also drag files onto the page. Each file can be up to 100 MB. Then say what you want:

> Here's last year's budget. Add a column comparing each line to this year's figures, in the second sheet.

An attached file stays in the Hive, and every agent there can read it, so think before attaching something private.

## Get a result back

Ask for it:

> Attach the finished spreadsheet here.

It appears on the agent's message. Click to download.

## Comment on a result

Open the file in its conversation and press **Comment**, then click a spot or drag a box. Type your note, press Enter, and use **Send** to send the notes to that conversation. This works on documents, web pages, images, PDFs, audio and video, and even a file the app can't preview. KiCad files have their own boxes and Ask controls.

Ctrl+Shift+X (Cmd+Shift+X on Mac) turns commenting on and off. If it does nothing because you've clicked inside a viewer, use the Comment button. Audio and video pause, and your note includes the playback time. For a PDF, type the page number in your note, because the app can't see which page you're on.

## Work on a whole project

For a folder of code, use Git. If it's public, just give the link:

> Clone https://github.com/you/yoursite and find out why the contact form fails.

If it's private, the Hive needs access of its own. Ask an agent to help you with that:

> I want you to work on a private GitHub repo. Tell me exactly what to set up, and use the narrowest access that works.

Agents can't see your own SSH keys or GitHub login, and the installer doesn't add the `gh` tool (the Hive's account has no sudo, so installing it takes an administrator on the machine). Cloning a public repo works with no setup. For a private repo, either install `gh` as an administrator and sign in as the Hive's account from a terminal, or give git a token limited to that one repo, again from a terminal.

A push that uses your GitHub login is always your call, at every Power level. The warden can refuse one or pass it to you, but it can't approve it. Ask the agent to prepare the change, then you review and approve the push.

Don't paste tokens into Chat, because every agent can read them and they stay there. Send a token through **Settings > Advanced > Data and secrets** or the lock button under the message box, or sign in from a terminal as the Hive's account (see [Use it from a terminal](08-terminal.md)).

## Open the Hive's folders

- **Windows:** in Explorer, go to `\\wsl$\Hive`. Your files are under `home\hive`.
- **Linux:** in a terminal, `sudo -iu hive`, then look in `~/projects` and `~/files`. In your own account they're in `~/hive/projects` and `~/hive/files`.

Agents usually keep each project under `~/projects/<name>` (their `~` is the Hive's home). Files sent in Chat are in `~/files/`, which appears with your first attachment.

## Keep what matters somewhere else

Everything here is on one disk. Uninstalling keeps your projects, notes and chats unless you say otherwise. For anything you care about, ask:

> Get this project ready to push to my repo and tell me how to check it arrived.

The push itself comes to you for approval.

Next: [Keep an eye on the work and your usage](04-watching.md).
