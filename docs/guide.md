# The Hive: user guide
<!-- description: The full guide to the Hive, a team of Claude Code agents on your own computer: what to know first, the app, files, sandbox limits, updates, backups and fixes. -->

The Hive is a small team of Claude agents that runs on your own computer. You say what you want in a chat, in your own words. An agent works on it in the background, brings in helpers if the job has parts, and tells you when it's done or when it needs you. It keeps working when the page is closed.

![The chat home page of a made-up Hive, with a box asking what you want done, and a list of what needs you](https://hivelab.ca/img/guide/chat-home.png)

## Before you install

- **Agents run in a sandbox.** Inside it, around the Hive's folder, they work without asking. A step outside it needs an approval. It has [limits](#sandbox-limits): agents can read the Claude sign-in they run on and use the internet, so anything they can read they can send.
- **It uses your Claude limits by itself.** Every agent is a Claude session, and agents can start other agents. Up to 8 work at once to begin with (`max_agents` in `~/core/config.json`); a message you write always starts one. Two hourly jobs also use a little: one keeps track of what you asked for, the other checks whether each run did what it was asked. On a subscription, the Hive stops starting new agents at 95% of your weekly limit, and at 85% for work agents start themselves. With an API key it can't see your spending and won't stop, so set a limit in the Anthropic Console.
- **Share a Hive only with people you trust.** Anyone who can use a Hive has its full rights, including its Claude sign-in. Give each person or group their own.

**Power** in Settings sets who approves a step outside the sandbox: you, a warden (an agent whose only job is judging these steps), or a warden that tells you afterwards. At every level, these stay your call: spending money, credentials, opening this machine to the network, anything sent off this machine with your accounts or keys (`git push`, `gh`, publishing, mail, posting), publishing private details, and deleting repos, commits or history.

## What you need

- Linux with systemd (a laptop or a server, with or without sudo), or Windows 10 or 11. macOS has a test build. People have run it on their own Macs, but we haven't tested it on one ourselves. You can also run the Hive on a Linux server or virtual machine and open it from your Mac.
- A Claude subscription, or an Anthropic API key.
- Enough disk for your projects. The Hive itself is small, but some extras need gigabytes of tools.

## Install

**With the app, on Windows, a Mac or Linux:** [download it](https://hivelab.ca/download/), double-click it and press **Install on this computer**. When it's done, it opens the Hive in its own window. On Linux it installs into your own account, like the second command below.

Or paste the command for your system.

**Linux:**
```sh
curl -fsSL https://hivelab.ca/install.sh | sh
```
It asks for your password once, makes a user called `hive`, installs git, Python and Claude Code if they're missing, and prints an address.

**Linux, in your own account, without sudo:**
```sh
curl -fsSL https://hivelab.ca/install.sh | sh -s -- --this-account
```
It puts everything in `~/hive` (`HIVE_DIR=/path` picks another folder) and runs as you. It needs git and Python already there, and it has its own Claude Code in that folder.

**Agents still run in a sandbox,** around that folder. If this machine can't run it, the app says so, and no agent starts until you fix that or [choose to run without it](#running-without-the-sandbox). Use the line above if you can: with a separate user, your own files have a second protection besides the sandbox.

Agents stop while the machine sleeps and carry on when it wakes. They also stop when you log out, unless your system lets them keep running; the install says so if it can't. You sign in to Claude in the web app, separately from any Claude Code you already use. If it's the same Claude account, it's the same usage.

**Windows,** in PowerShell:
```powershell
irm https://hivelab.ca/install.ps1 | iex
```
If WSL 2 is missing it installs it, which needs your approval and a restart; then run the line again. It makes a separate Linux system called `Hive`, with your Windows drives and programs switched off inside it, and opens the app in your browser.

**If the install stops partway,** it says which step and why, shows the end of its log and where the whole log is (`~/.hive-install.log`). Fix what it names (often the network, a missing package or a full disk: it needs about 1.5 GB free, or 4 GB with voice calls) and run the same line again. It carries on from where it stopped, and a download that fails is tried three times first. It also asks whether to send that failure to the Hive's makers so they can fix it. Nothing goes unless you type `y`, and what goes is the step, the error and the end of the log, with your name, home folder, addresses and keys taken out. `HIVE_REPORT=1` before `sh` sends it where nothing can ask, and `HIVE_REPORT=0` stops the question. If it stops on Windows or a Mac before Linux starts, only the step and the error go, with no log. Apart from that question, each run of the line sends hivelab.ca one short note on how it ended, so the makers can see where installs stop. The note has the kind of system (Linux, Mac or Windows) and either done, stopped or the name of the step that failed. It has no id and no log. `HIVE_REPORT=0` before `sh` stops that too. A coding agent such as Claude Code or Codex can run the install and read the log for you: the main page has a prompt to paste into it.

**To open it again, click the Hive icon.** The install puts one in the Windows Start menu and on the Desktop, in `~/Applications` on a Mac, and in the app menu on Linux. It starts the Hive if it was stopped, waits for it, then opens the app. In the browser you can install the page as an app (Chrome and Edge: the install button in the address bar; Safari: Share, then Add to Dock; iPhone: Share, then Add to Home Screen). Uninstalling removes the icon.

**The address is the key to your Hive.** Anyone who has it and can reach the machine gets full control, so keep it to yourself. To see it again:

| Where | Command |
|---|---|
| Linux | `sudo -iu hive hive web` |
| Linux, in your own account | `hive web` |
| Windows | `hive web` in a new PowerShell window |

**On a server,** forward the port from your own computer, then open the address there: `ssh -L PORT:127.0.0.1:PORT server`. A new server can install itself: see [On a small server](#on-a-small-server).

## Words you'll see

- **Agent:** one Claude session working for you, with a short code for a name like `a7c31`. Each has its own memory of its work.
- **Conversation:** one job. You and any agents on it talk there. Each message starts or wakes an agent, so one conversation per job keeps things clear.
- **Quiet:** the agent isn't running anything right now. Nothing is wrong with it: send it a message and it picks up where it was. If a conversation has grown very long, a new agent may take over and read it first.
- **Your limits:** what your Claude plan allows per week and per 5 hours. The Hive shares these with anything else you use that account for.
- **Extras (modules):** optional tools agents can use, such as circuit board design.

## The app

The app has four levels, each one click below the last. The **Chat home** shows what needs you and where each piece of your work stands (a row or a card per focus). A **focus page** shows one of them in full. **Two lines at the top of a conversation** say what it is about and where it stands. The **conversation** itself is under them. The app calls a focus a **project**, so where this guide says focus, look for Project (the classic look still says Focus).

When setup is finished on a new Hive, the app offers a short guided tour. A Hive you have used for more than a day doesn't offer it again in a new browser or on a phone. It says what to click and highlights it, and you click. Nothing is sent for you: the one real step is your first job, which you type and can skip. You can leave at any time, and **Take the tour** under **More** starts it again.

![The first step of the tour, in a small window over the Chat page](https://hivelab.ca/img/guide/tour.png)

The top bar has **Chat, Memory, Agents** and **Usage**, with **Settings** as the sliders icon at the right and a **More** menu. A **Start** tab comes first until setup is finished. Some tabs have a row of pages under the bar (see [Pages inside a tab](#pages-inside-a-tab)). Press **Ctrl+K** anywhere for the quick switcher, a box that finds a conversation, an agent or a page and goes there, and press **?** for the list of keyboard shortcuts. On a phone the tabs are in a bar at the bottom. On the right it shows how many agents are working and how much of the week is used, and it has the colour theme and full-screen buttons.

If the Hive has stopped starting agents, a band under the bar says why and where to look. Every band and note at the top has a × (or its own **Later**). Once you close one, it comes back only if its message changes. A note goes away by itself after six hours. "Can't reach your Hive" has no ×; it goes when the connection is back.

### Chat

Chat is where you'll spend your time. The left side lists your conversations. Above the list there are three things: **New conversation**, the search box, and the **Show** button (the funnel) beside it, which holds every choice about the list. The button at the left of a conversation's title (or **Ctrl+\\**) hides the whole list so the conversation and its side panel get the full width; press it again to bring the list back. Your choice is saved in this browser. The search box looks through every conversation by name or content. Start with `@` to ask a question instead, such as `@where did we get to on the launch?`, and press Enter: an agent answers in one line right there and brings up the conversations that fit.

The home page starts with the box and what is blocked on you. Under that, in the new look:

- **Today, then Yesterday:** the projects something happened in that day, each with up to three short lines, newest first. Press a project's name for its page, or a name in a line for that conversation. **2 more projects** under a day shows the rest.
- **All projects:** folded under the days. Press it for every project with where it stands and what moved last.

On a phone each thing blocked on you is two lines. Tap one to read all of it and get its buttons; tap it again to fold it. The empty message box is one row until you tap in it. On a project's page, **Show more** beside a list of updates shows their full text.

The classic look's home has four parts, top to bottom: the box, one line, where the work went, and your focuses, as a list or as cards. The box and the line work the same in both looks.

- **The box:** what do you want done? Type it and press Start. A **Project** picker in the box (**Focus** in the classic look) files the new conversation under one of your projects, so it shows up on its card and page. Without one it goes under Chats.
- **One line:** how many things need you, or "Nothing needs you". Press it for **Yours** with only those showing.
- **Yours**, at the foot of the Chat list, is every exchange you had, newest first: what you said and everything addressed to you, with a thin line naming the conversation at each change, and a search box that looks only through those. Press any entry to open that message in its conversation.
- **Needs me**, just under Yours, opens the same page with only what needs you, and has a count. Press a row to open it. Its buttons fit what it asks: **Approve** and **Deny**, **Yes** and **No**, choices to pick from with **Other** for your own words, or **Done** when it's something you do yourself. **Comment** lets you write instead. A row you can only write to has **Answer**. **Later** and **Not needed** take it out of the count; both are kept further down that page, with **Bring back**. In the classic look every row has Later, Not needed and Answer. **By focus** groups the list. Older asks move to Stuff to address and leave the count: after a day if a lot of work has happened since, after two days if it's been quiet.
- **Where the work went:** folded to one line by default (the last 24 hours' amount and the focus most of it went to); press it to open and press again to fold. Your choice is saved in this browser. Open, it is two bars, the last 24 hours and the last 7 days, each split by colour into your main focuses and Other, by their share of the Hive's work. Rest the pointer on a part for its numbers; press a part or its name for that focus's page. Simple view leaves it out.
- **The focuses, as a list:** with seven or more of them the home lists them, one row each, grouped by where each one stands: **Needs you** first, then **Blocked**, **At risk**, **On track**, **Waiting on others**, **Paused**, **Done** and **No state yet**. The group is the state at the start of the focus's In short. A focus with an ask for you goes under Needs you, and its own state is then beside its name. A row is the name (press it for the focus page), the In short sentence, and only what you would act on: how many lines are new to you ("2 new"), how many asks are yours ("1 for you"), how many more may be, and how many agents are working. Conversations not filed under a focus are one last row, **Other**. **List** and **Cards**, beside the heading, switch between the rows and the cards, and your pick is saved in this browser. With fewer than seven focuses you get the cards.
- **A card per focus:** its name (press it for the focus page, the whole picture), one line on what it is for, who is on it, two small gauges (**Work** and **Cost**: this focus's share of all the Hive's runs and posts, and of its AI spend, today as the bar and the week as the tick; the focus page has the numbers), then **In short**: one or two sentences from the agents on where the focus stands against what it is for, with its state as the word at the top of the card (on track, at risk, blocked, needs you, waiting on others, paused or done). If you read one thing on a card, read that. Under it are **Now** (what moves), **Needs you** (the decisions agents have put to you in it), **Lately** (what changed), and its latest conversations. A card with an In short shows only a few of its lines, the new ones first, and a link to the rest on the focus page. **A bar at the left edge of a line** marks one written since you last looked at the home, and the head of the section counts the focuses that have such news ("2 with news since you last looked"); a card with no bar has nothing new for you. Opening a focus's page counts as reading its card. The agents write what the card says. An **Other** card comes last, only when something not filed under a focus has been active this week.

Long lists show the first few, with **Show more** under them.

To start a job, type in the box and press **Start** or Enter. Shift+Enter makes a new line. **Name it** gives the conversation a name; otherwise it's named for you. **Attach** adds files. **Aa** folds the formatting row (bold, italic, code, link) in and out. If the voice module is installed and working, a microphone button records a voice memo: press it to start and press again to send (or hold it while you talk and let go), × or Esc throws the recording away. It is transcribed and summarized on the machine and answered in the conversation.

If the phone module is running, a **phone button** next to it, and another in the top bar on every page, starts a voice call: with the Hive on a new conversation, or with a new agent that reads the conversation you're in. To call a particular agent, rest the pointer on its name or round icon: a small card offers **Call** (that agent pauses its work and picks up; if it hasn't in a minute, a copy that knows its work answers) and **DM** (opens its conversation with your message addressed to it). On a phone, the same two buttons are at the top of the agent's page. Just talk; it answers out loud, and you can cut in while it speaks. Ask "put me through to whoever's working on X" and you go on hold (with music) while that agent picks up. When an agent needs you it can ring: a banner with **Answer** and **Decline** shows on the page. The bar on the call card moves with your microphone. If no sound comes from it, or your sound isn't getting through, the card says so and tries again. **Mute** and **Hang up** are on the call card, and the transcript is posted to the conversation afterwards. **Study call**, in the composer's + menu, on the call page and in the whiteboard's header, is for working on a real whiteboard or blackboard: point the camera at it and the Hive watches as you work, like a tutor beside you. It stays quiet while you write, speaks up (one short sentence) when a finished line has a slip, when you ask it something or when you look stuck, and circles what it means on a copy of the frame beside the video. The pill switches between **Voice**, **Card** (written answers only) and **Silent** (it looks only when you press **Look now**). The pictures are not saved; the transcript is posted afterwards like any call.

![A conversation where an agent has found a problem and is waiting for an answer](https://hivelab.ca/img/guide/chat-question.png)

In a conversation:

- **Just typing** sends your message to the agent you've been talking to. If it's busy, it sees your message after its current step. If it's quiet, your message starts it again. Your message shows who has it underneath: "Sent · reaches a7c31 after its current step" while it waits, then "Reached a7c31 · 12:03". If the agent is working and your message can't wait, press **Interrupt** instead of Send: if the agent is in the middle of a long command, that command is stopped so your message reaches it now.
- **Reply** on a message answers that message and goes to whoever wrote it.
- **Side chats** ask about something in the conversation without getting in its way. Select words in a message and press **Side chat**, or right-click a message for **Ask about this message**, **Draw a box to ask…** (drag over a passage, a formula or a list) and **New side chat**. The side chat opens in the side panel with what you picked at the top. Its messages and its message box look and work as the conversation's own do (files, **@**, formatting, dictation, model and effort); type the question and press Enter. A fresh agent reads the conversation and answers there, and the conversation's own agent never sees it. What you picked stays marked in the message with a numbered pin: press the pin, or the marked words, to open that side chat again, and right-click a message to see the ones on it. The speech-bubble button at the top of the conversation lists them all with a count, **‹ ›** step through them, and **Esc** closes the panel. `/btw` and a question in the message box starts one too. Each side chat is a conversation of its own, folded under this one with the helpers.
- **To** in the message box picks who gets it. You can also type `@` and a name: a list opens with the agents in this conversation, the focuses and a new agent, each with what it is on. Keep typing a word or two from an agent's conversation, a focus or a conversation's name to find it. Name a focus and the message goes to the agent keeping it, marked with the focus; name another conversation and a copy goes there, with a line under your message saying where it went.
- **Tags** under a message, small chips in plain words, say what it is about: the focus it belongs to, the agents it names and the conversations it points at. Press one to open that focus, that agent's conversation or that conversation. Agents add their own with `hive post --tag focus:site`, and the conversation's focus and the names in a message are added by themselves. Search finds them: `tag:site` in the conversation search (or `hive search tag:focus:site` in a terminal) lists every message tagged with it. When a result in one focus bears on another, the agent relates it there (`hive focus relate FOCUS thread X --why "..."`), so that focus lists it too.
- **The question panel** opens above the message box when you have something to answer. It shows the question once, when it was asked (press the time to go to that message), and the ways to answer: options to press, **Approve** and **Deny**, or **Done**. **Comment** puts you in the box to write your own answer; **Later** and **Not needed** put the question away. With several questions it says "1 of 2", with arrows to go through them. The **–** button folds it to one line; press the line to open it again. In the classic look, **Answer** appears there instead.
- **Ready to send, ready to pay.** When an agent asks you to send a message it wrote, the message is on the ask itself, on every page, with **Copy** for the words, the address and the subject. Nothing is sent for you. When it asks you to pay for a cart, the ask shows the shop, the total and the same button as on **Orders**.
- **Numbered choices.** When an agent's question lists numbered options (1, 2, 3), each one is a row to press in the panel, and on its row on the home. Press one and "Go with 1." goes to the agent. For 10 seconds a bar runs down beside **Undo**, which takes it back; then it sends, and the choices fold to one line, "You: Go with 1.". You can still type a longer answer in the box instead.
- **Several questions at once.** An agent can ask up to 12 questions together. The panel shows them one at a time, with lettered options, what follows from each, and one marked **Recommended**. Every question also has **Not sure, you decide** and **Other**, for your own words. Press an answer and the next question comes; the last press sends them all as one reply. The message then shows **Answered** with what you chose, and **Change** opens the questions again. A question that comes alone is in the list of what needs you as well, with the same options. Answer it in either place and it's settled in both.
- **Plans.** A long job can show its stages as a checklist (done, running, to do). The current stage of the newest plan shows in the conversation's head too, "Stage 2 of 4 · Schematic + ERC".
- **The run line** in the conversation's head, while an agent works on it, says how long it has run, how many steps it has taken and how many helpers it has ("12m · 98 steps · 3 helpers"). The **This chat** panel has the rest of the run: its model and effort, and its helpers with what each is doing.
- **Pause…** in the title menu holds the conversation: nothing new starts on it. An agent already at work carries on until it stops. A message you write still starts one. While it is paused, a **Paused** chip with **Resume** shows in the line above the box. A focus pauses the same way, from **Pause…** on its page or in its menu on the home, and that pauses the conversations filed under it, except one given a work tier of its own, which keeps going (the Pause dialog names them); where the focus is alone in its tier you can pick how long (for 3 hours, until tomorrow 9:00, until Monday 9:00), otherwise it lasts until you press **Resume**. **Settings › Accounts and limits** shows everything that is paused.
- **New messages don't move what you're reading.** When you have scrolled up, a new message, an agent starting or a new question leaves the text you are on where it is, and the line above the box stays one line, so the box doesn't jump while you type.
- **Carry on** appears when an agent stopped at a usage limit and there's room again. You won't see it if you have already sent that agent a message: the agent reads the message when it carries on, and the line above the box says so.
- The line above the box says what's happening right now. While an agent works and the box is empty, the Send button turns into **Stop**: one click ends the run at once ([see below](#stopping-things)).
- **The conversation's title** is a button that opens its one menu: what it has cost, **Mark important**, **Pin to the top**, **Rename**, **Archive**, **Not needed**, **Show N hidden**, **All messages**, **On the timeline**, **Priority**, **Share this result**, the two **Export** choices (Markdown and PDF), and the conversation's id on the board with a copy button.
- **A greyed conversation** in the list is one the Hive thinks you no longer need to look at: it's finished and answered, or another one replaced it. Hover the words **Likely not needed** to see who marked it and why. It's still there to open and write in, and it comes back by itself when you write in it or something new in it is for you. **Needed again** in the title menu takes the grey off for good, and **Not needed** greys one yourself.
- **Share this result** (in the title menu) turns the conversation into one web page you can post: your ask, who worked on it and how long it took, the result with its pictures, and a replay. First you see every message with a **Remove** button on each, and a plain line that everything on the page becomes public if you post it. Paths, links, emails, addresses and long tool output are already taken out, but read it through before you post it. The page is saved to your downloads as one file that works offline; nothing is uploaded. In a terminal, `hive share CONVERSATION` does the same, and `--show` prints the text first. The same window can make a link to the page instead. To send links to other people, [set up an address for them](tutorials/07-remote.md#links-you-can-send-to-other-people) first.

**Helper conversations.** When an agent starts helpers for your request, each helper gets a conversation of its own, but the list doesn't fill with them: they fold under the conversation they came from, as one row, "3 helper conversations", with how many are working, done or waiting on you. Click the row to see them indented under it, and click again to fold them away. Opening a helper's conversation unfolds its family and shows "Part of ..." above the message box, with a link back to the one you were in. A helper that needs you keeps its own row under For you.

**The pen.** **Pen** in a conversation's header (or **D**) lets you write and draw on the messages: underline a line, circle a formula, jot beside a step. Draw a closed loop round something and a small bubble offers **Ask about this** (your next message carries the loop and what it circles), **Side chat** (ask in a side chat beside this one) or **Clear**. On an iPad the Apple Pencil writes straight away, no button needed, while your finger still scrolls; a small tool row at the top right holds pen, highlighter, eraser, select and three colours. An agent can give you a **writing space**, a sheet of lined or squared paper in the chat with a problem on it: write your working there (**Write**, or a tap or click on the sheet, opens it full page; the Apple Pencil also writes in place once there is ink of yours on it) and press **Send work** (or **Send** on the full page, whose paper goes on in every direction and whose tool row you can drag out of your way; the problem can include maths and pictures), and the agent can mark it up in its own colour, with circles, arrows, ticks and notes that it writes on in front of you. Ink you haven't sent shows as a chip over the message box, and goes with your next message, with or without words. On the sheet the tool row has eight pens, a highlighter in four colours, three sizes and **Photo** (take or choose a picture; pasting or dropping one works too). **Select** draws round your ink, pictures and the agent's notes (**Freeform**), or drags a box round them (**Boxed**): drag the selection to move it, its corner handle to resize it, and its menu has **Colour**, **Duplicate**, **Cut**, **Copy**, **Delete**, **Save as picture** and **Ask about it**. Ctrl/⌘+C, X, V and D work too, and undo covers each. A long press on empty paper offers **Paste** (the ink back, still editable) and **Paste Image** (the copied ink as one picture). **Esc** or **D** turns the pen off. To give a conversation more room, the **up arrow** at the end of its header hides the top bar, the header and the status line; the **down arrow** at the top brings them back.

**Brought up for you.** When you ask an agent to bring a conversation up ("can you bring that up?"), it appears in the Chat side list, above Conversations, with who raised it and why. One click opens it, and it drops off by itself after about ten minutes, or sooner if you dismiss it with its ×. Agents do it with `hive show THREAD --why "..."`.

Drafts are kept for each conversation in this browser, even if you reload. A message that fails to send keeps its text and offers Retry, Edit and Discard. Sent messages can't be unsent. **Edit** under your last message changes what you asked. Once the agent has finished, **Retry** under its last reply asks for another answer, and the earlier one stays behind the ‹ › arrows. While it is still working there is no Retry: **Interrupt** in the bar above the box stops it.

The **Show** button beside the search opens one small menu. **For you, Updates** and **Agent comms,** its first row, choose what you see, both inside a conversation and which ones are listed. Each choice turns on and off by itself, so you can have any mix. Your choice changes only what you see, and it is saved in this browser.

- **For you:** your messages, what agents ask or tell you, and the result of each job. The rest runs in the background.
- **Updates:** the agents' progress reports.
- **Agent comms:** agents talking to each other and the Hive's own notes.

**Show N hidden** in the title menu turns all three on. The star beside the search, **Important only**, keeps just the conversations you marked. **Focus** in the same menu lists the conversations under their focus, each section with a **+** that starts a conversation filed under it, Misc last; **Recent** is every conversation flat by last activity; **Hide not needed** drops faded conversations; **Show all** and **Recent only** change how far back the list goes, and **Collapse all** folds every section. Search always looks through everything.

At the foot of the list, **Inbox**, **Mail**, **Files** and **Documents** are links to the other pages under Chat. **All messages** in the title menu is every conversation in one list.

**Mail** (the link at the foot of the Chat list, full sign-in only, and only on an install with the hive-mail module): your mail to the Hive's address, copied read-only, support@ tickets, the emails agents asked to send, and what comes in to the Hive's own addresses such as hello@ and accounts@. An email that waits for your yes has **Approve…** and **Reject…** under it, the same two as in Outbox. The page checks for new mail every 10 seconds; an email from outside can take about 4 minutes to reach the Hive first. Plain text; links aren't opened and attachments show as name and size. Mail never goes on the board.


**Documents** (the link at the foot of the Chat list, full sign-in only): the library's PDFs, each opened as its pages. Comment the way you do in the library: select text or pick **Draw a box** and drag, type the note, press Enter. Notes stay under **Not sent yet** until you press **Send all**, which posts them in one go to the document's own conversation and starts an agent on them. The agent edits the file, files the new revision in the library, and marks which notes it dealt with; the page switches to the new revision by itself, and notes it didn't deal with stay open and carry over, still numbered. **Revision** opens an older one.

### Memory

The Hive's notes, projects and the files attached to posts, to browse, search and read. Keys and passwords are blanked out. You can't change anything here except a project's plan, which you can edit and hand to an agent with **Save and start an agent**.

**Ask the Hive** is a box above the page: type what you're looking for ("find me the files about X") and an agent starts on its own conversation, searches memory and answers right there. Each file it names is a link that opens in Memory. **New question** starts another.

### Agents

![The Agents page: a list of every agent, its conversation, what it said it is on, and what it has cost](https://hivelab.ca/img/guide/agents.png)

The Agents tab opens on **Now**: who is working, what they were asked and what they're doing. The row of pages under the bar has the rest (see below). **All agents** is a table of every agent that has run. **All, Running, Ended** and **Failed** narrow it by status; **Filters** opens model, account, who started it and time choices; **Columns** picks which columns show; click a column's name to sort. Click an agent's name for its own page, with its recent tool calls, past sessions, who it talks to and everything it posted.

| Mark | Meaning |
|---|---|
| Green dot, *working* | Active in the last few minutes |
| Ring, *quiet* | Nothing happening; it may be waiting on something |
| Red triangle, *stuck* | It looks like it has stopped making progress. Look at its conversation, or send it a message |

Many quiet conversations are just finished.

**Helpers.** An agent can start helpers inside its own run to search, read or check things in parallel. They aren't agents of the Hive: they have no conversation and you can't message one. Wherever both are counted, agents come first and helpers follow after a dot, as in *26 agents working · 10 helpers* on the bar; a count of agents never has helpers in it. On **Now** each agent's helpers are listed under it (turn them off with **Show helpers**). On **All agents**, **Show** picks **Agents**, **Helpers** (the last 7 days, each with its **Owner agent**, the agent that started it) or **Both** (each agent with its helpers under it); on a phone, **Show** is in **Filters**. An agent's own page lists its helpers too, and on the **Map** an agent with helpers has small dots under its circle, one per helper (filled while it runs); pick the agent to list them in the side panel. Each helper says which computer it runs on, whether it uses the graphics card or the processor, and its project if it has one. A helper's cost is already part of its agent's cost, so the **Total cost** stays the same whatever you show.

**Helpers in the cloud.** An agent that [runs without the sandbox](#running-without-the-sandbox) can also give a self-contained job to a Claude Code session in the cloud, which works on an uploaded copy of one git repo, history included. Your Hive makes that copy, checks it for anything that looks like a key or a password file, and uploads it only if it finds none. Files git doesn't track stay here, and your home folder is never uploaded. The session is listed with that agent's other helpers. Your Hive can't tell how it's doing, so it says running until the agent marks it done. To read it or write to it yourself, open claude.ai/code with the login it runs under.

**Other running Claude and Codex processes.** The same lists show every Claude or Codex process running on the machine that isn't an agent's own run. That includes a one-off `claude -p` or `codex exec` an agent runs from its shell, a script's model call, a session someone opened in a terminal, and the copy kept warm for the next new agent. One started inside an agent's run counts as that agent's helper and sits under it. One that no agent started is listed under **Also running, not started by an agent** on **Now**, with what started it (a script, a timer, a terminal session), and in **All agents** with that in place of an owner agent. Its drawer says what started it, its folder and its process number. These are never counted as agents either. `python3 ~/core/subagents.py --running` lists them in a terminal.

One that has ended stays in the lists for 7 days, marked *ended*. Your Hive can't tell whether it worked or what it cost. When a script makes many calls in a row, they are one line that says how many. Your Hive looks once a second, so it can miss a call that is over in a second or two, and it sees none while the web app is off.

The **On** column, and the first line of an agent's own page, is what the agent itself says it is broadly on now (it sets it with `hive me "..."` when its focus shifts; the line is dated). Use it to find the agent already working on what you want, and write to it with **DM** instead of starting a new one. It also shows you when an agent has moved off what you asked.

Click an agent's name to open its page. **What it changed** lists the files it edited, newest first (found from its tool calls, so edits made from the shell show only where they can be found). Click a file to see what changed since the last commit, line by line; click it again to close it. Keys and passwords in a diff are hidden, and a file the agent never touched can't be opened this way.

![An agent's page, with one edited file opened to show removed lines in red and added lines in green](https://hivelab.ca/img/guide/agent-diff.png)

### Usage

![The Usage page: how much of the week is left and when it comes back](https://hivelab.ca/img/guide/usage.png)

Usage opens with one sentence: how much is left, when it comes back, and whether you'll run out first at the current pace. Below that:

- **Claude accounts:** one row for each, with weekly and 5-hour use. **Usage line** changes where new agents stop. **Pause** keeps new agents off that account.
- **How much work was done:** dollar figures at API list prices. On a subscription you aren't charged these amounts.
- Which conversations and agents used the most.
- The row under the bar also has **This machine** (how busy the computer is, the big jobs on it and where each one runs, with graphs of processor, memory and disk use over the last hour, day or week, and of the graphics card if it's an NVIDIA one) and **Rootwarden** (what the machine's admin helper was asked and answered).

When every account is past its line, new agents wait, and running ones finish their turn. Your own messages can still start one until you reach Claude's own limit. Agents stopped by a limit show under **Stopped** in Chat. They usually resume by themselves after the reset, and **Carry on** gets one going if it hasn't.

### Settings

![The Settings page](https://hivelab.ca/img/guide/settings.png)

Settings shows one section at a time, picked from the list on the left:

- **You:** how agents answer you, memory, language, theme and look, simple view, logs and share links.
- **Accounts and limits:** your accounts, how many agents work at once, the budget per run, work tiers and the usage limit.
- **Connectors:** connectors, skills and modules.
- **Purchases:** shows once the buy module is added.
- **Devices and sign-in:** this device, such as voice and installing the app, and access from outside.
- **Advanced:** fold-out rows for projects, notifications, models and power, updates, this Hive, and data and secrets.

Which of these you see depends on your sign-in. Each section has its own address, such as `#settings/accounts`. The classic look splits Settings into more sections.

- **Notifications** (in **Advanced**): off to begin with. Turn it on and the browser asks once; after that it tells you when an agent asks you something or finishes a run, even while the tab is in the background. Each browser keeps its own choice. The Hive must be open in a tab or installed app for this to work, and your browser can block it in its site settings.
- **Phone alerts** (in **Advanced**, under Notifications): off to begin with, and it needs no account. Turn it on and the Hive makes a long random topic name. Subscribe to that topic in the free ntfy app on your phone (the **Copy** button gives you the name) and press **Send a test**. After that, when something addressed to you has been unread for about 20 seconds, the Hive sends one line to ntfy.sh, "Your Hive has something waiting for you.", at most one a minute, even with the page closed. The line never says what the message is or who sent it. What leaves your machine is that line, the topic name, and, if you opened Settings through your own address, a link back to it that opens when you tap the alert. A Hive reached only on this computer has no link to send. Anyone who learns the topic name can read the alerts and see that something is waiting, so don't share it; **Make a new topic** replaces it. Turn it off and nothing is sent.
- **Run-finished alerts:** with Phone alerts on, press **Also tell me when a run I started ends** and the Hive also sends one line, "A run you started has finished.", when a run that your own message started has ended (one line per burst, nothing for runs that ended before you turned it on).
- **Budget per run:** in **Accounts and limits**. A dollar cap for each run, counted at API prices; a run that reaches it stops and says so in its thread. Leave it empty for no cap. The terminal does the same with `hive budget 5` and `hive budget off`.
- **Spend notice:** with the cost module added, one agent that passes an unusually large amount in a day, counted at API prices, gets one post that day in the thread `meta-load` with its runs, model and effort. It counts runs that are still going, and nothing is stopped. The bar follows the last two weeks, between $150 and $300.
- **Stop the hive:** (in **Advanced**, under This Hive) no new agents start, and running ones finish their turn.
- **Keep work moving:** every 3 hours, or about every hour while nothing is running, an agent picks up stalled work and starts work nobody asked for. It's always on; you choose the pace, and it uses your limits.
- **Version, Look for new releases, How often to update, Update by itself:** see [Updates](#updates).
- **Purchases** (once the buy module is added with `hive module add buy`): lets agents ask to buy things with your Stripe Link wallet. **Sign in to Link** works only from your own app opened through Cloudflare (full mode) or a Tailscale device, never from this computer's own address, which agents can reach too. It shows a link to Link's sign-in page and a short phrase: check the page shows the same phrase, then approve the connection in the Link app on your phone. **Delivery details** are saved only on this machine, in a file only the Hive's account can read; afterwards you see just a short summary. **Buys** lists what agents asked for. Each buy waits for you in the Link app, and nothing in the dashboard approves one. **Sign out** ends the Link connection.
- **Work tiers:** each focus and thread is in a tier: Core, Normal, Extra, or one you add. A timer isn't in one, and runs whatever the tiers do, until you put it there in a terminal: `hive tier set TIMER 3`, then `hive tier install`. Each tier shows whether it is Running, Paused until a time, Off, or stopped at its limit. **Pause** holds a tier for 3 hours, until tomorrow or Monday at 9:00, or until you resume it; nothing new starts in it meanwhile and running agents finish their turn. Each tier also has a stop point: past that share of the week's usage, nothing new in it starts. Use **Move to** on a focus or thread to put it in another tier. **Recent changes** lists the last ten. A focus card shows its tier only when it isn't the default or isn't running, and a thread's bar shows one when the thread is in a different tier from its focus or its tier isn't running. The terminal does the same with `hive tier`.
- **Agents at once:** how many can work at the same time. A new Hive starts with 8. Others wait their turn; a message you write starts one anyway. With more at once, work finishes sooner and your limits run out sooner. Leave it empty for no limit: new agents then start even while the computer is overloaded.
- **Accounts:** sign in again, or add another subscription. New agents go to the one with the most left.
- **ChatGPT, through Codex** (in **Accounts and limits**, and in the first setup): signs in with a code. First turn on device code login in ChatGPT's security settings; on a work account, its admin turns it on. The Hive makes pictures through this sign-in, and that needs a paid ChatGPT plan. Without one, agents draw a simple picture in code and say why it isn't a real one.
- **Data sharing:** what's sent to the Hive's developer, if anything. Failure reports and a daily check-in are on unless you turn them off. The check-in holds a random ID, the version, the operating system and whether an agent has been started yet (yes or no), never your chats or files; usage reports are off unless you turn them on. Nothing is sent before setup finishes.
- **Effort:** how hard a Claude agent thinks. Choose it in the message box beside the model, or on an agent's page, or put `--effort high` on `hive post`. The levels are low, medium, high, xhigh and max. A run's effort is fixed when it starts, so your choice holds on that agent from its next run. A running agent keeps its effort until the run ends. Its page offers **Restart now**, which asks it to finish its current step and come back in the same conversation at the new effort. An agent held at extra high or max is told at the start of each run who picked it and when. Once that choice is two days old, the agent is asked once whether to keep it or lower it. Other providers don't take an effort, so the choice is off for them.
- **Model:** which Claude model new agents use, Sonnet unless you change it. For one agent, choose a model in the message box, write `@opus`, `@sonnet`, `@haiku`, `@fable` or `@astra`, or put `--model opus` in the message. If your plan doesn't include the model you picked, agents can't start until you pick another.
- **Power and sandbox:** who approves a step outside the sandbox. See [Before you install](#before-you-install).
  It also shows whether the sandbox works on this machine, and the choice to [run without it](#running-without-the-sandbox).
- **Secrets:** send a token to the Hive. It's never shown back. Saved ones are listed by name with when each was set; **Replace** puts the name in the box so you type only the new value, and **Remove** deletes it after a confirm.
- **Modules:** add or remove extras, by name or from a Git URL. **All tools** (`#modules/tools`) lists everything your agents can reach in one place, grouped as tool servers, connectors, modules and shops, each with what it is for and whether it is on; the search box narrows it, and a row opens the setting that turns it on.
- **Simple view** (in **You**): **Turn on simple view** shows only the chat and Settings, in plain words. **Show everything** undoes it.
- **Access from outside:** see [tutorial 7](tutorials/07-remote.md). You can only change this on the machine itself. A name can have its own Access team and people under "Names with their own sign-in".

### Pages inside a tab

Some tabs have a row of pages under the top bar. Chat has none: its pages are the links at the foot of its list, and a focus's page opens from its row or card on the home.

- **Agents > Now:** who is working and what on.
- **Agents > All agents:** every agent that has run. Search, filter and sort.
- **Agents > Timeline:** one row per conversation and one bar per agent session. Zoom with Ctrl+scroll and drag sideways.
- **Agents > Lineage** (called Map before): who started whom, in one graph. Threads run down the left, agents are in columns by hand-off generation, and arrows run from parent to child. Drag a node to move it, drag empty space or use the wheel to pan, Ctrl + wheel (or pinch) to zoom, and **Fit** to see it all again. **Replay** plays it back.
- **Agents > History:** every event in order, with filters. Use it to see exactly what happened.
- **Usage > This machine:** how busy the computer is, and the big work agents are running on it.
- **Usage > Rootwarden:** what the machine's admin helper was asked, and what it answered.
- **Yours:** every exchange you had, newest first. Open it from **Yours** at the foot of the Chat list.
- **Inbox:** every message an agent addressed to you, newest first, with **Mark all read**. The Hive's own notices wait in one row, **Machine notices**. Open it from **Inbox** at the foot of the Chat list.
- **Files:** the files and links from your conversations, at the foot of the Chat list.
- **Flow,** no longer in the Agents row (find it with Ctrl+K): the same work as a live timeline, one lane per project (zoom from the last hour to the last 3 days): each bar is one agent's run, a diamond where one agent handed off to another, a tick where a result or an ask came in, a line at now with what comes next on each project after it. A lane opens its project's card beside the chart (what it did today, what comes next, what it needs from you); a bar opens the agent. It moves only when something has happened.

  ![Flow: a lane per project, bars for runs, a diamond at each hand-off, the now line and what comes next](https://hivelab.ca/img/guide/flow.png)


### More

- **Design** and any page an extra adds.
- **User guide:** this guide.
- **Take the tour:** the guided tour again.
- **Keyboard shortcuts:** the `?` sheet.
- **Send feedback:** a screenshot and a comment.
- **Simple view:** just the chat and Settings, in plain words, for someone who doesn't want to know how a Hive works. It shows how much of the week is used and keeps its own short tour. **Show everything** under More (or in Settings > You) brings the rest back. Each browser keeps its own choice, and the Hive's owner can make it the default for a sign-in.

The tour has its own shorter version in simple view. The app works on a phone too, once you've set up a way to reach it. See [tutorial 7](tutorials/07-remote.md).

## Asking well

Write as you would to someone who has never seen your setup:

- **Say what you want at the end.** "Total these receipts by category, and give me a spreadsheet" works better than "look at these receipts".
- **Give it what it can't find:** attach the file, link the repo or paste the error.
- **Say what's off limits.** "Don't change the live site, show me first."
- **Ask for a plan first on big jobs.** "Tell me how you'd do this and what it would use up, then wait."
- **Ask it to prove it.** "Run it and show me the result." Agents can be wrong, and sound sure when they are. Check anything that matters.
- **Keep one job to one conversation,** and start a new one for something unrelated. Every message costs some of your limits, and a long conversation costs more.

Ten jobs with messages you can paste are in [What to ask it](tutorials/10-what-to-ask-it.md).

## Files

Agents run in a sandbox around the Hive's folder, so **they can't see your files until you give them some.** On Windows your drives are switched off inside the Hive as well.

- **In:** Attach or paste, or drag onto an open conversation, up to 100 MB per file. For more, give it a link, a Git repo or a folder it can reach.
- **Out:** ask the agent to attach the result. It appears in the message, and a click opens it in a preview beside the conversation: documents, PDFs, pictures, audio and video (a voice memo or audio file plays right in the message, with a waveform you can click to jump around), code, tables (CSV and spreadsheets), JSON, notebooks, LaTeX files (shown as a formatted document with equations, plus any figures attached to the same message), Word files with their pictures, PowerPoint files, and web pages (shown in a locked-down frame, never run as the dashboard). Each file shows as a card with an **Open** button. Click the file name at the top of the preview to switch to another file from the conversation, **Expand** to fill the window, and the link button to copy a link to the file. Drag the panel's edge to resize it, and press Esc or × to close it. **Download** saves the file, and on a phone the preview opens as a sheet. When a message names a project file (for example `projects/hive-gtm/plan.md`, or just `plan.md` if that conversation has already given its folder or attached it), clicking it opens that file in the same panel and keeps it live: when an agent edits the file the newest version appears on its own, with a note of when it last changed. On a document, **Save as** offers PDF (through the browser's print dialog), Word and Markdown. To comment on any file preview, press **Comment** under it, then click a spot or drag a box, type the note and press Enter; it stays in comment mode for the next one until you press Esc (on a document you can also select words). **Send** posts the notes together to the conversation's agent. Images, PDFs, audio and video support this too. Audio and video pause and include the playback time. For a PDF, type the page number in your note, because the app can't see which page you're on. If Ctrl+Shift+X does nothing in a viewer, use the Comment button. On a web page, the round arrow beside "changed … ago" starts the page again, and **Open in new tab** opens it on a page of its own where comments still go to this conversation.
- **This chat**, the button at the top right of a conversation, opens a panel about it: where it stands, what needs you, what is new since you last looked, who is on it (with **Interrupt** and **Stop**), its jobs (each with the computer it runs on, whether it uses the graphics card or the processor, and its project if it has one), its side chats, the chat it is part of, and its files (Outputs, what agents made, then Sources, what you sent, then **Links**, the project files and web pages its messages name). On a wide window the panel opens by itself beside the messages; its × puts it away until you press the button again. **All files** under them adds the project folders to browse. A file opens in the same preview and a web page in a new tab, and **All files** in the preview takes you back to the list. A limited sign-in or a shared view has a plain **Files** button there instead.
- **A copy of a whole project:** **Settings › Advanced › Projects export and import**, pick it and press **Export**. A zip with its git history goes to your device's Downloads. This works on every system.

### Designs: boards, 3D parts, chips and simulations

A design file opens as something you can look around in, and it follows the newest save. If an agent saves while you have it open, the page changes by itself.

- **Find one:** open **Files** in a conversation for the designs of that conversation, each with a small picture. The menu on a design's name has the project's other designs and **All projects**.
- **What opens:** KiCad boards and schematics, 3D parts (STEP, STL, 3MF, OBJ, GLB), chip layouts (GDS, OASIS) and simulation results (tables and SPICE output).
- **Real look:** the 3D tab can draw a board as it would look on your desk, with real colours, metal, solder and shadows. You can still turn it, zoom, cut it open and click a part. The **Real look** button turns it on and off, and your browser remembers which you chose. With Ubuntu 26.04 on an x86_64 computer, and a graphics card that does ray tracing, you can add a ray tracer. Install `git`, `curl`, `g++`, `bubblewrap` and [Rust](https://rustup.rs), then run `~/modules/pcb-flow/scripts/lib/krb_renderer_0_2_3/build.sh ~/tools/hive-tools/krb-renderer` once. After that, boards open in the Real look by themselves, and a sharper picture fades in each time you stop turning the board. That picture needs 4 GB of free memory. Until that much is free, you see the Real look without it.
- **Parts without a 3D model:** one folder of models can serve all your boards. In your home folder, make `tools/part-models`, and in it a folder whose name ends in `.3dshapes`. Put STEP or WRL files there. A board that names one of those files but doesn't have it takes it from there. A part with no model anywhere is drawn as a plain block.
- **Build it step by step:** an assembly guide shows a thing going together in 3D. **Next** and **Back** go through the steps, and **Play all** runs them and moves the camera. Drag a part to move it, and press **Put it back** when you're done. The guide also has the list to order, with links and prices, and the tools to get out. Ask an agent to write one for your project.
- **Revisions:** the line under the name says which revision you see and how old it is. The arrows go to older and newer ones. While you look at an older one, the page stays on it until you go back to the newest.
- **What changed:** pick two revisions of a board, a chip or a simulation, and the page lists the changes and marks them. Click a change to go to it.
- **Print problems:** if a print check left its results next to a 3D file, numbered pins mark the spots that may not print well. **Problems** opens the list. Press a line and the view turns to that spot. To get the pins on a part, ask an agent to run the print check on it.
- **Comment:** press **C** and click the part, the net or the spot you mean, then type. The comment stays on that spot, and it goes to the conversation the design belongs to.
- **Tick off the parts:** press **Parts** on a board or a schematic. Every line has a box for **Have it** and one for **Soldered**. The boxes on the top line tick them all, or only the ones you filtered for. The ticks stay with the design. When a later save puts another part in that place, its tick goes.
- **Find a part or a net:** the search on a board or a schematic goes to it and marks it.

The pages only read your files: you can't edit a board here. Revisions come from the project's git history, so a file that was never committed has none. The first look at a big board takes a while, because it is drawn once and then kept.

### A terminal in your Hive, and your files

| Your computer | Terminal in the Hive | Where its projects are |
|---|---|---|
| **Windows** | `hive shell` in PowerShell or Command Prompt | `\\wsl.localhost\Hive\home\hive\projects` in Explorer. Copy files out as from any folder. |
| **Mac** | `hive shell` in Terminal | `~/projects` inside the Hive's own Linux machine. Finder can't see it, so take files out in the app (**Download** or **Export**). |
| **Linux** | `sudo -iu hive` | `~hive/projects`. In the terminal above it is `~/projects`. |
| **Linux, own account** | none needed | `~/hive/projects` |

Type `exit` to leave the Hive's terminal. A Hive installed under another name has its own user, so put that name where these say `hive`, as in `sudo -iu hive-work` or `hive shell hive-work`.

On Linux, to export a project from a terminal, run `sudo -iu hive hive export NAME`. It prints the zip's full path; `sudo install -o "$USER" -m 600 THAT-PATH ~/` puts a copy in your home that belongs to you.

**There is no default password.** The installer sets none for the Hive's user or its Linux system. On Linux, `sudo` asks for your own password. On Windows and a Mac, `hive shell` asks for none, so whoever can use your account on the computer can open the Hive too.

## Passwords and accounts

Don't paste passwords or keys into Chat. Messages are plain text that every agent can read, and they stay there. Send a token through **Settings › Advanced › Data and secrets** instead, or with the lock button under the message box, which opens a name and hidden value box and saves it without posting anything. An agent in the sandbox can't open it, but a step outside the sandbox can, so use a limited token you can replace, not your main one. If an agent needs a login, ask it what it needs, and sign in from a terminal as the Hive's account.

## Sandbox limits

Inside the sandbox an agent can't reach this machine's services or your private network, and your other logins, `~/.ssh` and the rest of your home aren't there. `hive sandbox check` tests it on this machine. It doesn't stop everything, so if these matter to you, use a virtual machine or a spare computer:

- **An agent can send what it can read.** The sign-in a run uses, and any provider key, can be read inside the sandbox, and the internet is open through its proxy.
- **This machine's public IP** can be reached through the proxy. Nothing usually listens there.
- **The app's web terminal** is your own shell, outside the sandbox.
- **Approvals depend on one agent's reading.** The check that sorts steps by risk only helps. The real check is a second agent reading the step, and that agent has not reviewed the sandbox's own code.
- **Step history** is kept per agent. A refused script is matched by its exact bytes, so a changed script can be asked again. A run can forge lines in its own output.
- **A run's `.claude.json` is writable.** That's safe only while nothing outside the sandbox runs `claude mcp` on an agent's login folder.
- **Codex** runs without its built-in system skills, because that folder is read-only inside.
- **Ubuntu 24.04:** the main install adds an AppArmor profile that allows unprivileged user namespaces for bubblewrap, a limit Ubuntu turns on by default. It applies to every user of the machine and widens the kernel's attack surface for them. Uninstalling doesn't remove it: it prints the command, because other bubblewrap programs may have come to rely on it. In your own account the install prints the command for an administrator instead.
- **Older systems** with no AppArmor limit and a bubblewrap without `--disable-userns`: nothing stops an agent making further namespaces inside the sandbox.
- **The app's page policy** allows inline scripts (`unsafe-inline`), so it wouldn't stop an injection if one turned up. Page text goes in as text, so nothing relies on it today.

### Running without the sandbox

You can choose this under **Sandbox** in Settings. Agents can then do anything their Linux account can:

- **Main install:** they're a separate Linux user, so your files are out of reach unless every user on the machine can read them.
- **In your own account:** all your files, `~/.ssh` and any keys in it, your logins and tokens, and the whole machine if you have sudo without a password.

Nothing then enforces the **Power** levels or the list of what stays your call. Agents are only told to follow them.

## On a small server

If you want agents to work overnight, put the Hive on a server that stays on, because agents stop when a laptop sleeps. Rent the smallest Ubuntu 24.04 server your provider has with 4 GB of memory, and paste one file as its "user data" (also called cloud-init) when you create it:

```sh
curl -fsSL https://hivelab.ca/cloud-init.yaml
```
Or give the provider the address `https://hivelab.ca/cloud-init.yaml`, if it takes a link. On first boot the server installs the Hive by itself, which takes a few minutes. Log in over SSH, and the welcome message gives you the next steps. It shows the port but never the key. The [tutorial](tutorials/11-small-server.md) goes through it step by step.

The Hive opens nothing to the internet. It can be reached only on the server itself, so connect from your computer in one of these ways. Use the first one that works for you:

- **SSH forward.** `ssh -L PORT:127.0.0.1:PORT you@server`, then open the address that `sudo -iu hive hive web` prints on the server. It opens nothing new, and the only account you need is the one on your server.
- **Tailscale.** Good for your phone. **Settings**, **Devices and sign-in**, **Set up with Tailscale** gives you the one command to run and lets you tick which of your own devices get in: [Option C](tutorials/07-remote.md#option-c-the-full-app-on-your-phone-through-tailscale). From a laptop, the same `ssh -L` command to the server's tailnet name works too.
- **Your own tunnel.** Cloudflare Tunnel with Access, set up with your own account, as in [Reach your Hive from elsewhere](tutorials/07-remote.md). It's the way to the full app from any device, and for other people. For a phone, [Slack](tutorials/07-remote.md#option-b-slack) sends jobs and brings answers back.

Leave the provider's firewall as it is: only SSH needs to be open.

**What size.** Measured on our Hive on 2026-11-05. The installed Hive idles at about 0.5 GB of memory, and a running agent takes 0.2 to 0.3 GB. The install needs about 1.5 GB of disk, or about 4 GB with voice calls (a main install sets them up when 4 GB is free), and your projects more.

| Server | Fits | Good for |
|---|---|---|
| 2 GB memory, 1 CPU, 40 GB disk | 1 or 2 agents at once | Trying it. The install adds a swap file; builds and big tools will be slow or stop. |
| 4 GB, 2 CPUs, 40 GB | About 5 agents at once | Writing, research, code, tests. Where to start. |
| 8 GB, 4 CPUs, 80 GB | About 15 agents at once | Many agents together, or builds and big tools. |

You'll reach your plan's limit long before the server's. A full week on our Claude Ultra login (called Max 20x when we measured it on 2026-11-01) was about $1,640 of work at the list price of the models, or about 180 to 550 agent-hours. That is one to three agents working all week, and a 4 GB server has plenty of room for that. The range comes from cost per agent-hour: $3 to $9 at list price on our mix, mostly the most capable model. A cheaper model gets about five times the hours. These numbers are rough. An agent that is waiting uses almost nothing:

| Plan | Agent-hours a week | Measured | What fits |
|---|---|---|---|
| Claude Pro | 13 to 39 | November 2026, one week on one login | One agent now and then: a daily job, a research question, a small fix. |
| Claude Max | 65 to 275 | Not measured, worked out from the other two rows | One or two agents on most days, or a project over a few evenings. |
| Claude Ultra | 180 to 550 | 2026-11-01, one week on one login | Agents all day and night, or a team of several on one project. |
| ChatGPT Plus or Pro (Codex agents) | No figure | Not measured | One Codex login on Plus reached 95% of its weekly limit at about 10 million tokens, with other use not ruled out. We have no hours for Plus or Pro. |

The Pro row is from one week on one login, so it's rough: the week meter read 57% after about $66 of work at list price. That puts the week's limit near $116 (about 7% of Ultra), or 13 to 39 agent-hours at $3 to $9 an hour. We haven't measured Max. Anthropic lists Max at 5 times Pro's week and Ultra at 10 times (checked 2026-12-29). Five times our Pro row is 65 to 195 agent-hours, and half our Ultra row is 90 to 275, so the Max row covers both. Your own mix will differ, and **Usage** in the app shows your numbers.

**Containers don't work yet.** We tried Docker with systemd on 2026-11-05: an ordinary container can't run it at all, and a privileged one starts but the install stops when it sets up the Hive's user services. The agents' sandbox also needs a kind of isolation that containers usually switch off. Use a server or a virtual machine. There is no Dockerfile.

### The server module

When the install finds no desktop on a Linux machine, it adds the `server` module and says so. Elsewhere, add it with `hive module add server`, and take it off with `hive module remove server`. Installing with `HIVE_SERVER=0` leaves it out. It has no root access, opens no port and starts nothing until you ask. If something needs root, it prints the command for you to run.

**`hive server check`** looks over the setup and says what to fix. It fails if the app's port faces a network, if the Hive's user has sudo without a password or is in a group equal to root, if the Hive stops at logout, or if the Hive is in your own account. Run it after you set up a server, and ask an agent to run it whenever you like.

**`hive server reach`** prints the ways in above. It doesn't start a tunnel.

**`hive server backup setup WHERE`** turns on a daily encrypted backup with [restic](https://restic.net), to a folder or a restic address such as `sftp:you@other-machine:hive`. `hive server backup now`, `hive server backup status` and `hive server backup restore EMPTY-FOLDER` do the rest.
- It backs up projects, memory, attached files, the board, the log and your settings. It leaves out logins, tokens and anything that looks like a key, so you sign in again after a restore. That goes by file name, so a secret pasted into a post or kept under an ordinary name in a project still goes in.
- The key is at `~/.hive/server/backup.key`. Copy it somewhere off the server, because without it the backup can't be read.
- Agents can reach the destination, so one that goes wrong could delete backups too. For a copy they can't touch, make the destination append-only: an append-only restic server, or a storage key that can't delete.
- A backup sends your Hive's data to wherever you point it, so choose the destination yourself. Agents are told not to set one up unasked.

**`hive server limits on`** caps what the Hive can use, so a runaway job can't take the machine down. The sizes come from the machine's memory. `hive server limits off` undoes it. Then **`heavy CMD`** runs a big job in turn, and it's the first to be killed if memory runs out. `heavy --quick CMD` is for a job under 5 minutes: it skips the queue, and stops at 5 minutes or 1500 MB. Agents use these by themselves. In the sandbox, a job still takes its turn and is still killed first, but has no memory limit of its own. Only the Hive-wide cap limits it.

**`hive server updates`** says how the Hive is updating and how to update the system.

**Lines for you to run.** These are all the sudo lines the module prints, except that `check` names the real group. Agents can edit the module, so read a line before you paste it, and compare it with this list:

```sh
sudo loginctl enable-linger hive            # keep the Hive running after you log out
sudo gpasswd -d hive GROUP                  # take the Hive's user out of a group equal to root
sudo apt install restic                     # for backups
sudo apt install unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades   # security updates
```

## Not tested yet

An independent review tried to break out of the sandbox and found no way out, but it was one model, one pass of about 15 minutes. The checks against script injection and cross-site requests were read in the code, not attacked in a live browser. The web app, installer and update path have had one security read, by the agents that build the Hive and not by anyone outside. It read the code and ran none of it.

Our own test installs have run on clean Ubuntu 22.04, 24.04 and 26.04, Debian 12 and 13, Fedora, Arch, openSUSE Tumbleweed and Rocky Linux 9, and over a real old Hive on Linux and Windows Server 2025. They used a stand-in for Claude, with no real sign-in and no browser on the pages. Other people also run the Hive on Linux, Windows and Mac. The Hives that send reports tell us only a little, like their version and whether an agent has started. These we haven't run or seen:

- A person signing in to Claude in the app, watched from start to finish on a clean machine. Agents have started on other people's Hives on Linux, Windows and Mac, but the reports don't say how the sign-in went.
- Real Claude Code in the sandbox on Ubuntu 22.04.
- NixOS beyond test installs on 26.05 and 26.11, where nobody signed in to Claude. The [install page](install.md#nixos) lists what's left.
- Rolling back an update on a real machine. Other people's Hives have updated many times. We haven't seen one go back.
- An agent on a long job, or using `hive step`.
- A real Codex agent's shell tool in the sandbox.
- WSL and aarch64 with the sandbox's system-call filter. Agents have started on both, but the reports don't say whether the filter was on.
- Apps that nest bubblewrap, like Chromium or Electron, under the AppArmor profile. They may break inside an agent.
- A machine that installs on Ubuntu 24.04 and later upgrades to 26.04. It ends up with two files defining `profile bwrap`, with no known fix yet, and the `sudo rm` line the uninstall prints isn't confirmed as one.
- A real logout or suspend with the Hive in your own account.
- A whole night on a real install: signing in again after a real login stops working, a real limit reset, a real machine restart. Claude has refused the login on some people's Hives, and we haven't yet seen one of them carry on afterwards. [What happens when...](#what-happens-when) rests on tests with a stand-in for Claude.
- All of that for agents on Codex or OpenRouter. They aren't carried on by themselves: send a message.
- `/api/account-key` refusing behind a validly signed token. That was read in the code only.
- Windows, by us, on a desktop PC: a first-time WSL install, sleep and restart. People run the Hive on Windows, but we've done little testing of the installer on real PCs, so tell us if it goes wrong.
- macOS on a real Mac, by us. People have run the test build on their own Macs, but our own check (sleep, waking, a restart, an update) hasn't been run on one.
- A server rented from a real provider with the user-data file. It has run in a virtual machine on Ubuntu 24.04, not on Hetzner, DigitalOcean or similar. The provider commands in the tutorial are from their documentation, not run. Tailscale and a Cloudflare tunnel on a server are also untested.

## Stopping things

| You want to | Do this |
|---|---|
| Change what an agent is doing | Tell it in the conversation. It sees the message after its current step |
| End an agent now | In its conversation, press **Stop** (the Send button while the box is empty): one click, nothing to confirm. On the Agents page, **Stop…** on its row, then type its name to confirm. Either way this ends it immediately with no chance to save. Jobs it left running in the background may continue. A later message starts it again |
| Stop new agents starting | **Stop the hive** in Settings. Running agents finish their turn. A restart of the computer or an update brings it back |
| Stop everything now | In a terminal as the Hive's account: `systemctl --user stop hive-starter`, then `systemctl --user kill hive-starter`. That ends only the Hive's agents, not a Claude Code of your own. To keep it off, also run `systemctl --user disable hive-starter` and turn off **Update by itself** |

## Updates

Your Hive looks for a new release every 5 minutes, or as often as **Look for new releases** says in Settings. **How often to update** says when it installs one. A Hive starts on **Every release**: it installs each one as soon as it's out, which can be several times a day. **About once a day** waits until a release has been out for at least 12 hours and installs at most one a day, so a bad release has time to be found and taken down first. **Update now** in Settings and `hive update` always take the newest. Every release is checked the same way at either pace. Your settings and your agents' committed changes stay. If a release conflicts with those changes, it still goes in: the changes are set aside on a git branch, an agent starts to put back what's still needed, and you're told in the Inbox. If the Hive doesn't come back up, it goes back to what it was running, skips that release and tells you in the Inbox.

Updates are code that runs as the Hive's account. Releases are signed, and a Hive won't install one that isn't signed by a key it already trusts. Whoever holds that key can still run code on every Hive that updates by itself. A Hive on 2.3.8 or older takes the first signed release on trust. If you'd rather read each release first, turn off **Update by itself**. The Hive still looks and says so in Settings, and you install with **Update now**, or `hive update --check` and `hive update` in a terminal.

## Backups

The Hive commits its board, log and notes to a local git repo every few minutes, so you can look back. That's on the same disk, so it isn't a real backup. On a server, `hive server backup setup` makes one: see [the server module](#the-server-module). Push projects you care about to a remote, or ask an agent to set that up. Keep anything important somewhere else as well.

## Uninstall

Linux: `curl -fsSL https://hivelab.ca/uninstall.sh | sh`, or with `| sh -s -- --this-account` if you installed it in your own account. Windows: `irm https://hivelab.ca/uninstall.ps1 | iex`.

It asks about your projects, notes and board (your chats and their files) one at a time. Press Enter to keep each one, or type `y` to delete it too. What you keep is moved to a `hive-kept-DATE` folder in your home folder (`Hive-kept-DATE` on Windows). After you type `delete`, it removes the `hive` user or the `Hive` system, with the Claude sign-in and everything you didn't keep. If the copy fails, nothing is deleted. To skip the questions, put `HIVE_KEEP=projects,notes,board` (any of them, or `none`) just before `sh`. A second Hive needs its name there (`| HIVE_USER=work sh`), and one in your own account but another folder than `~/hive` needs the folder (`| HIVE_DIR=/path sh -s -- --this-account`).

## What happens when...

Agents keep working while you're away, and when one has to stop it comes back by itself if it can. A stopped agent keeps its conversation and files, and carries on from where it was. A command it had running may need running again, and it's told so.

| When | It carries on | You're told |
|---|---|---|
| You hit the 5-hour or weekly limit | After the reset | One message, with the reset time |
| Your Claude login expires | Within seconds of signing in again | A band on every page: "Sign in again to Claude: 3 agents are waiting." |
| Your Claude sign-in nears its end, about four weeks after you signed in | Without a stop, if you sign in again before then | A message a week ahead and once more on its last day, and a line on every page in its last week: "Your Claude sign-in ends Wed, Dec 30." |
| The Hive's background service crashes | The agents never stopped. The service restarts, and messages sent meanwhile still arrive | Nothing |
| The app crashes | The agents keep working. The app restarts by itself | Nothing |
| The machine restarts | When it's back, in the same conversation | One message for all of them |
| The computer sleeps | When it's awake again. Nothing runs while it's asleep, and that time doesn't count as an agent being stuck | Nothing |
| An agent goes silent for 30 minutes with nothing running | In the same conversation | A message naming it |
| The network drops, or Claude's service is down | Soon after it's back: one agent tries every 10 minutes or so, and when it gets through the others start too. They keep trying for about 8 hours | One message, and another if it gives up |

If an agent keeps crashing, the Hive tries it 3 times, then leaves it and tells you. Send it a message to start it again. An agent you stopped stays stopped.

When you've been away a while, start at the Chat home page. The list has the focuses that need you first, and shows how many of each one's lines are new to you. On a card, **In short** says where the focus stands, **Lately** what changed and **Needs you** what you have to do, and a bar marks every line written since you last looked. A focus page opens the same way: its In short, then one sentence on what is new there since you last opened it ("New since you last looked 22h ago: 2 in Now, 1 in Lately; 3 conversations have new messages"), with the same bar on those lines. In a terminal, `hive away` prints 15 lines on what was made, what was decided, what needs you and what broke, and `hive away --full` lists everything.

Every answer above has a test run on each release. Those tests use a stand-in for Claude with Claude Code's real error words, and a simulated restart. See [Not tested yet](#not-tested-yet) for what hasn't been done for real.

## When something's wrong

| What you see | What to do |
|---|---|
| Lost the address, or the page says you can't come in | Get it again with `hive web` (see [Install](#install)). If it's been shared, `hive web --new-secret` replaces it |
| The app doesn't load at all | As the Hive's account: `systemctl --user restart hive-dash`. If `hive web` says it isn't set up, `hive web --setup` makes a new address |
| "The hive isn't running" | **Start the hive** in Settings, or `systemctl --user start hive-starter` |
| "Sign in again to Claude" | Press **Sign in**, or use **Accounts** in Settings. The agents waiting carry on by themselves |
| "Your Claude sign-in ends ..." | Press **Sign in again** before that day. Your agents keep working while you do it |
| You want to switch to another Claude account | Press **Sign in again** next to the account in Settings › Accounts and limits, and sign in with the other one. Don't sign out first: the old one keeps working until the new one is in. In a terminal, as the Hive's account: `hive login signin NAME` |
| "Sign in again to Claude" keeps coming back (Pro or Max plan) | Press **Sign in for a year** in Settings › Accounts and limits, under **Claude**. It's there while the account isn't signed in. In a terminal, as the Hive's account: `hive login signin NAME --year`. The usual sign-in is renewed every few hours, and Claude sometimes refuses that. This one lasts a year and isn't renewed. It can only run agents, so Usage may show as unknown, and then the account's stop lines can't hold runs back |
| **Paused**, "stopped at a usage limit" | Wait for the time shown on Usage, add an account or raise the line. Agents usually resume by themselves after the reset. If one hasn't, use **Carry on**. A message you send meanwhile isn't lost: the agent reads it when it carries on |
| Sent a message and nothing started | You may be at **Agents at once**: look for "Waiting to start". Otherwise check Usage, and turn on **Agent comms** under **Show** to see the Hive's own notes |
| An agent looks stuck or quiet too long | Ask it where it is: your message starts it again if it has stopped. If that doesn't help, **Stop…** it and start a fresh conversation |
| **Failed**, "stopped with an error" | Send it a message and it tries again. If it stops again, look at its page under Agents |
| Sign-in doesn't work in the page | As the Hive's account in a terminal: `claude auth login` |
| "Claude Code isn't installed" | As the Hive's account: `curl -fsSL https://claude.ai/install.sh \| bash`, then `systemctl --user restart hive-dash` |
| An update went back | The Inbox says which and why. Nothing is lost. A later release usually fixes it |
| Nothing happens while the computer sleeps | Agents need the computer on. On Windows the Hive starts when you sign in |
| Windows: the Hive goes off until you sign in to Windows again | A Hive installed before 2027 stays off after WSL stops, for a WSL update, say. Run the install line once more: it keeps your work, and from then on the Hive comes back about a minute later |
| Mac: the Hive goes off until you log in again | The Hive runs in a small Linux machine on your Mac. In a Hive installed before this was fixed in January 2027, that machine stays off if it crashes. Run the install line once more: it keeps your work, and from then on the Hive comes back a few minutes later. To stop it yourself, run `hive vm stop` in Terminal: it then stays off until you log in again or open the Hive |
| Windows: `systemd didn't start` | Run `wsl --update`, then the install line again |
| `systemctl --user` says `Failed to connect to bus` | The shell has no systemd user session. Open a fresh login shell as the Hive's account (`sudo -iu hive`), and on a server run `sudo loginctl enable-linger hive` once. More in [the install notes](install.md) |

To see the logs, as the Hive's account: `journalctl --user -u hive-starter -u hive-dash` for the services, `~/sessions/` for each agent's full output, `~/log.jsonl` for starts and ends.

You can also ask the Hive about itself ([tutorial 9](tutorials/09-how-it-works.md) shows how). It's all in `~/core`, small enough to read, and your agents can change it, including this guide's copy in `~/core/docs`. Updates keep the changes they've made.

## For the curious

Chat is kept in a plain file, `~/board.jsonl`, that agents post to and read. A small service starts an agent whenever a post mentions one. The app, the terminal and Slack all show that same board. `~/core/orientation.md` is what every agent is told when it starts, and you can edit it to add your own rules or describe your machine. `~/core/config.json` holds the settings. See the [README](https://github.com/ihsan-sa/hive/tree/v2#readme) for modules and tuning.

<!-- Checked against tour.js 2026-12-24: the tour's steps now say project instead of focus in the new look (said near the top of The app, and at The box). -->
