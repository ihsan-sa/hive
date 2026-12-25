# 3. Get files in and out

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

Open the file in its conversation and press **Comment**, then click a spot or drag a box. Type your note, press Enter, and use **Send** to send the notes to that conversation. This works on documents, web pages, images, PDFs, audio and video, and even a file with no preview renderer. KiCad has its own boxes and Ask controls.

Ctrl+Shift+X (Cmd+Shift+X on Mac) toggles the mode when the embedded viewer does not hold keyboard focus. The Comment button is always the alternative. Media pauses and the note includes its playback time. For browser-native PDFs, include the page number in your note; the comment marks the visible viewport, not a page the app can identify.

## Work on a whole project

For a folder of code, use Git. If it's public, just give the link:

> Clone https://github.com/you/yoursite and find out why the contact form fails.

If it's private, the Hive needs access of its own. Ask an agent to walk you through it:

> I want you to work on a private GitHub repo. Tell me exactly what to set up, and use the narrowest access that works.

Agents can't see your own SSH keys or GitHub login, and the installer doesn't add the `gh` tool (the Hive's account has no sudo, so installing it takes an administrator on the machine). Cloning a public repo works with no setup. For a private repo, either install `gh` as an administrator and sign in as the Hive's account from a terminal, or give git a token limited to that one repo, again from a terminal.

A push that uses your GitHub login is always your call, at every Power level. The warden can refuse one or pass it to you, but it can't approve it. Ask the agent to prepare the change, then you review and approve the push.

Don't paste tokens into Chat, because every agent can read them and they stay there. Send a token through **Settings > Secrets** or the lock button under the message box, or sign in from a terminal as the Hive's account (see [Use it from a terminal](08-terminal.md)).

## Look at what's there

- **Windows:** in Explorer, go to `\\wsl$\Hive`. Your files are under `home\hive`.
- **Linux:** in a terminal, `sudo -iu hive`, then look in `~/projects` and `~/files`. In your own account they're in `~/hive/projects` and `~/hive/files`.

Agents usually keep each project under `~/projects/<name>` (their `~` is the Hive's home). Files sent in Chat are in `~/files/`, which appears with your first attachment.

## Keep what matters somewhere else

Everything here sits on one disk. Uninstalling keeps your projects, notes and chats unless you say otherwise. For anything you care about, ask:

> Get this project ready to push to my repo and tell me how to check it arrived.

The push itself comes to you for approval.

Next: [Keep an eye on the work and your usage](04-watching.md).
