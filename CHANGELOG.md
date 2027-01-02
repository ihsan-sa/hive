# Changelog

Release notes are on the [releases page](https://github.com/ihsan-sa/hive/releases). Each one says what's new and what to do if you run an older Hive, and links to the guide for limits and tests.

A release can ship several times a day. A Hive installs each one as soon as it's out; **How often to update** in Settings can slow that to about once a day. The latest is at [releases/latest](https://github.com/ihsan-sa/hive/releases/latest).

## Smaller fixes, 2027-01-02

- When your project gets its merged work from a GitHub remote other than origin, the app now opens the merged board. Before, it could show an older one for hours.
- On a phone, more tables fit the screen. A table or a line of code that still runs past the edge now fades there, so you can see there is more to swipe to.
- Answers in Arabic, Hebrew, Chinese and Japanese now read properly with English mixed in. Arabic and Hebrew sentences that start with an English word run from right to left, table columns line up, bold shows, and a link ends before the Chinese full stop.
- When an agent reads a web page, an empty table cell now shows as a dash, so a value no longer lands under the wrong heading. Code keeps its indentation, a crossed-out price is marked, and 10 to the power of minus 3 is no longer read as 10-3.
- When an agent looks up who works somewhere, it no longer gives a person the job title from the next line of the staff table.
- A flowchart in the chat is now big enough to read on a phone. One that runs sideways and would shrink too far is drawn from top to bottom. A very wide one slides sideways.
- An agent that sets itself an alarm, to check something once an hour for example, is no longer stopped after 15 quiet minutes. Before, it never came back to the job.
- On a project page and on Agents and usage, two orders made in the same second now each have their own line. Before, only one of them showed.
- On Overview, a project's line says first how it stands. In the colour on the right you now only see what holds up work: orders and questions that can wait are grey. A Claude account you switched off no longer asks you to sign in.
- When you press a file and the chat slides to it, the chat no longer jumps back to where you were if something in it changes size on the way.
- After you sign a Claude account in again, the app stops asking you to. The message that says you're signed in names the account.

## Smaller fixes, 2027-01-01

- Something on a project page that goes stale within a day or so can now come first on its to-do list. You see it even when the list is folded.
- On Windows, running the install line again over an older Hive now puts the new repairs to work at once. Before, they only began after you next signed in to Windows.
- A to-do on a project page can now carry a web link you click, and a web address written in a to-do is a link too. Before, you had to copy the address by hand.
- When one agent asks another to check its work, it now waits the few minutes the answer takes and finishes the job in one go. Before, it often stopped there and had to be woken again.
- When you ask which model to buy, such as which jacket or phone, the first answer now lists the whole range in one table before it picks one. The check that sends the answer holds it back until each model has a row.
- Study call: when you wipe a letter and write it again, and it is still the wrong one, the tutor marks it red more often. It looks at what tells two letters apart, such as which side of the stem the round part sits on.
- Study call: when the camera tips a little after the tutor asked about a letter, the tutor no longer marks that letter red though nobody wrote. It compares the two pictures with the tip taken out.
- In a study call, when the tutor can't read a letter and you go over it once more, it now notices. If it still can't read it, it says so once and asks you to wipe it and write it again, or to say it. Before, it mostly said nothing. It can still miss a wrong letter, such as a small p with a closed head.
- When a part page at Jameco, element14, Farnell, Newark or Arrow will not open, an agent now reads the same part at Digi-Key and says whose page it is. This needs the shop and pcb-flow modules and your own free Digi-Key key.
- In a study call, when the tutor can't read a number and asks you what it says, it now goes by what you answer. Before, it could tell you the line shows another number and call it right, though what you wrote was wrong. Numbers that sound alike, such as sixteen and sixty, it asks for once more.
- In a study call, when the tutor asks which digit you wrote and you write it again almost the same way right over the old one, it now notices. Before, it missed about one in seven of those in our test and said nothing, or marked a right digit wrong.
- On the new page, the start page now says in a sentence or two how the last few days went. One press shows what got done and what went slowly or wrong, and each line opens the message it comes from. It's written once a day.
- When you cancel a Claude sign-in, the page says so at once, and Sign in works again right away. Before, the old link could stay for over a second, and a Sign in pressed in that time could do nothing.
- In a study call, the tutor now asks first when your 1 looks like a 7. Before, it could mark a right answer wrong at once. When you write a digit again after it asked and it says the line is right, it also says the number it read, so you can correct it. If you really wrote a 7 where a 1 belongs, it mostly asks once before it marks it.
- The start page shows the lists from your last visit, with their age, while it reads what's new. The new lists also come in faster.
- On the whiteboard, Send always ticks your work, also right after you used Next. Before, it sometimes gave you a new problem instead.
- A search result opens on the right line, also in a long text file. Before, the coloured bar could stand up to 21 lines too high. A new search no longer shows the old results under the new words.
- Search for a page by what it's called, such as "ibis board page", and the chat message with its web address comes first. Before, it could stand far down the list.
- When a side panel opens beside a chat you scrolled up in, the chat keeps its place. Words you just selected stay selected while an answer comes in.
- On a phone, formulas on the screen are drawn first when you stop after a fast scroll. Before, a long chat with hundreds of them could show raw text for up to 3 seconds.
- Settings no longer shows "Sign in to a site" for a moment on a Hive that doesn't have it.
- A page with a list you tick every day (pills, water, chores) now keeps yesterday's list until 4 AM and names its day. Before, a tick made after midnight landed on a new, empty day.
- On the new front page, a project says when each running piece of work is expected, by the time its agent gave, such as "Expected 6 am". It says so when the time has passed. If no agent gave a time, it shows none. The boards plugged into your computer are listed under Agents and usage.
- On the new front page, a day next to a time is now your day. An agent's "00:05 UTC on 2 January" shows in Vancouver as January 1. Before, the hour was right and the day could be one too late, or one too early east of London.
- On the new front page, more questions come with an explanation of what they are about and what each answer does. Before, one wrong detail, such as a year nobody wrote, threw the whole explanation away.
- On the new front page, a question no longer names people or companies in its title that the agent's own message doesn't name.
- On the new front page, a question stays under "Work waits for these" when an agent only adds newer facts and keeps waiting for you. Before, it moved down the list.
- On the new front page, a long job that was given more time shows its new end. Before, "has until" kept the first limit, which could already have passed.
- In a study call, when the tutor asks which digit you wrote and you write it again just as unclearly, it now mostly waits for your next line. Before, it marked most of those digits as wrong, also when they were right. If the unclear digit is in your last line, it asks you to read that line aloud. It can still mark a right one as wrong, mostly a 7 or a 6 drawn in one stroke that looks like a 1.
- When an agent finishes a long answer, its name and time no longer cover the line you're reading. They now stay at the top of the chat from the first word.
- In a study call, when the tutor marks a letter red and you change it, by wiping it or by writing over it, it now notices without you saying so. If you wiped it and the new letter is right, it usually says so. If you wrote over it, it asks which letter it is. Before, it mostly said nothing. An l can still be missed.
- In a study call, when you draw a ring round a letter the tutor asked about, it now reads the letter in the ring. If it is right, it says which letter it read and that it is right. If it can't tell, or reads another letter, it asks you again. Before, it always asked again or said nothing. A very tall 0 written over a letter can still be taken for a ring. Its answer to a ring or a rewritten letter is also no longer dropped because it sounds like its question.
- With the research module, an agent that is refused a page at a shop it can't search, such as Best Buy, is told so at once, with what does work there. Before, it could ask for page after page.
- With the research module, an agent can now read some pages it used to give up on after 50 seconds. Those pages keep waiting for an answer that never comes, and the browser then printed nothing.
- Agents run out of Digi-Key's 1,000 free searches a day less often. Building a board's parts list again no longer looks up every part when nothing changed in the last 6 hours. When the searches are used up, the agent is told when they come back.
- With the research module, an agent can now read LCSC part pages and most of their datasheets. LCSC turns programs away, so the agent opens JLCPCB's page for the same part number and says so. Price and stock there are JLCPCB's. A datasheet that is only a scan still can't be read.
- A picture you send stays on screen the whole time. Before, it turned into an empty grey box for a moment, up to about a second, while the app loaded the saved copy.
- In a study call, when the tutor asks which letter you wrote and you write over it without wiping, it now finds the new letter more often. If you only go over the same strokes and they are still unclear, it keeps waiting. Before, it could mark the letter as wrong. It still often misses a 1 written over an l.
- On a page an agent made for you, such as a plant list, a Download or Export button now saves the file when you open the page in the chat. Before, nothing happened. Copy buttons on these pages now work in Chrome too.
- In a study call, when the tutor asks which letter you wrote and you write it again on the same spot while the camera gets bumped, it now finds the new letter. Before, it could look at the wrong part of the word. An l without a loop is still often read as a 1.
- In a study call, when the tutor asks which letter you wrote and you write it again while the camera gets bumped, it now looks at the new letter. Before, it often took it for the bump alone and kept waiting. It still misses some: about one in four in our last test.
- On the new front page, a project's line starts with its day when the news is from before today. "Monday: boards and case pass checks". Before, the day stood at the end and was often cut off.
- On the new front page, the panel on the right is shorter. The dates you owe an answer by are in the tab Dates, and what is stuck is one line you press to open.
- On the new front page, the list stays where it is when you open a window beside it.
- On the new front page, Working now shows all of what each agent says it is doing, with its model, its time, Details and Stop on the line under it.
- In a study call, the tutor no longer marks a letter you didn't touch. When it had asked which letter you wrote and then the camera or the light moved, it could mark that letter as wrong. Now it waits until you answer or write.
- A page an agent made for you, like a plant list or a budget, now moves to the new day by itself if you leave it open overnight. Your entries stay. It waits until you haven't touched it for an hour, and it waits for anything you typed and didn't save. Pages with sound don't do this, so an alarm you set still rings.
- When an agent asks for your Approve a second time because its first message had no button, Blocked on you shows it once, with Approve on it. Before, it could stand there twice with only Done.
- On a phone, the menu stays open if you open it right after you send a new chat. Before, it closed by itself a moment later.
- An agent's page that moves to the new day now goes by the clock of your phone or computer. Before, it went by the time zone in Settings, and with two different zones it could show the wrong day all morning.
- On Linux, a board's 3D drawing that you wait for can now run apart from your agents' jobs, so a busy computer holds it up less. Until you see the first picture, the agents' jobs step aside. The app also loads the drawing program's files again while it reads the board. To turn it on, make the file `~/.config/systemd/user/hive-draw.slice` with two lines, `[Slice]` and `MemoryMax=6G`. Without that file nothing changes.
- Ctrl+K finds a chat or project from a few words in any order, and lists files and chats that mention them.

## Smaller fixes, 2026-12-31

- An agent that sets itself a short repeat, like a count every 5 minutes, now carries on if it is stopped between two counts. Before, the repeat ended without a word.
- On the new front page, the list on the left folds away and slides back out when your pointer reaches the edge. The panel on the right folds too. Find, your usage and the computer are in the list, so the top of the page is quiet.
- On the new front page, a file opens in a window that floats over the page. The page under it stays where it is. Drag it by the top, pull a corner to resize it, or press a button to stand it at the side. The next file opens in the same place.
- On the new front page, a chat shows who wrote each message, and when, above it. Agents without a name are called Agent A, Agent B and so on.
- In a chat, the word Stop stands level with the line that says what the agent is doing. Before, it sat lower.
- On the new front page, a long message that is folded shows its sources as small numbers you can press. Before, it showed marks like `[^1]` until you opened all of it.
- On a phone, a file or a chat in a list on the new front page says which project it belongs to, on a second line. Before, two files with the same name looked the same.
- On the new front page, two pictures side by side in a chat are shown whole. Before, their edges were cut off.
- On the new front page, a question in a list says what it wants from you: Yes or no, Choose, or To do. Before, every one said Look.
- Ask which phone or camera to buy, and the first answer now compares the whole line-up in one table, with one pick and what would change it. Before, an agent could look at only a few models and change its pick each time you asked about another.
- Ask whether a phone deal with a plan is worth it, and the Hive can now work out the whole cost with tax, and the highest plan price worth paying. Before, an agent added it up by hand and could leave out the tax.
- A shop search for a phone now leaves out cases, chargers and screen protectors made for that phone. Before, they could come first in the list because they are cheaper.
- Rings the tutor draws on empty paper stay where they were drawn.
- Orders that wait for you come first.
- Search on a phone starts right under the search box.
- Tapping "New ink" twice quickly no longer makes the page stall for a moment.
- A comma after a long link no longer lands alone on the next line.
- Text size now makes every word on the front page bigger.
- An agent that opens a Phoenix Contact product page now gets the part's specs. Their site turns programs away, so `research fetch` looks the order number up at Digi-Key and says so. The datasheet link leads to Digi-Key's copy, drawings included, where there is one. It needs the shop and pcb-flow modules and a saved Digi-Key key.
- After you approve an email, Outbox and Mail say "Approved" and stop offering Approve while root checks and sends it.
- On a phone, the zoom buttons in the 3D view move up when you pick a part. They no longer cover Comment and Put back on the part's card.
- "Projected run out" on the Usage page leaves out the hours when no agent worked. Before, a long stop could make it say "Not this week" when the week was about to run out.
- A chat you pause no longer says its agent stopped with an error, and an agent stopped at your usage limit says it carries on by itself.
- The 3D view of a large board that was just saved shows its parts sooner while the app is busy with other boards. A separate small program now reads the board first, and again for the flat drawing. When the app is very busy, it can still take 5 to 10 seconds.
- Right after the app starts, the first circuit board you open in 3D comes up sooner. The app now reads the list of project folders by itself as it starts.
- A board with a lot of copper shows its parts about half a second sooner in 3D.
- The 3D view of a circuit board no longer waits while the app looks through every project folder for copies of the design. That could take over 5 seconds when the computer was busy.
- A 3D view you open while the page is still loading its older messages no longer waits for them. It used to wait up to about 2 seconds.
- A 3D view opens faster when the board's project has a big hidden folder in it. The app no longer looks for part models in there, so it finds more of the real ones.
- The app checks the signatures on signed posts again after every restart. A separate small program now does that, so pages no longer wait behind it.
- Loading a page no longer fills the app's memory. Two helper programs that read the to-do lists and the focuses start then, and they now have memory of their own. The first opening of a big board in 3D right after can still take 5 seconds or more.
- On the new front page, a file that a question names by its place on the disk now opens from the question. Before, it said the file wasn't there. A file that really is gone no longer offers a Download button.
- An agent can now read a Digi-Key product page: the part's specs, datasheet link, stock and price. Digi-Key turns robots away from its pages, so `research fetch` asks its product search instead. That needs the shop and pcb-flow modules and your own free Digi-Key key.
- When an agent writes maths on the whiteboard, it now draws matrices, piecewise functions and lined-up equations by hand. An integral sign no longer sits on top of what comes after it.
- Fit centres the Lineage graph again after you move through it with the Tab key.
- Long chats cost a little less, because agents no longer get old how-to texts sent again each time a chat is shortened.
- On a phone, the window where you sign in to a shop such as JLCPCB no longer closes after 90 seconds when you switch to another app, such as your mail for a code. It waits up to 5 minutes after your last tap or key. At the end it says "Closing…".
- A schematic now opens with its whole page in view when zooming in would hardly make it bigger. Before, the right end of the page could be cut off until you pressed Fit.
- Two agents that work in the same chat no longer share a name. Before, a sentence could name "Agent A" twice for two different agents.
- The window where you sign in to a shop such as JLCPCB shows the time it really has left. It said 15 minutes, but it closes after 5 if you don't touch it. It now also says that a click keeps it open.
- The window where you sign in to JLCPCB tells you which button on their page makes a new account. It no longer says "captcha", and the same goes for the window for other sites. Both are in all ten languages.
- On the Orders page, a circuit board that's ready to order now stands above the cards for its other parts, such as its case. It used to land under them when those cards had changed last.
- Once your cart at the board factory is full, the order card shows one price for everything. The agent's older estimate for the board alone used to stand right under it, also called "everything".
- When the Hive moves your work to a more careful AI because the last tries fell short, the chat now says that, in every language. In simple view it said "A harder part comes next".
- In a study call, if you leave a part out of a drawing and start the next problem, the tutor now asks about it once. Before, it often noticed and said nothing.
- In a study call, the tutor does the same when you leave a calculation one step short, like a second root or a unit the question asks for. If work is already under two problems when the call starts, it waits until it can see which one you are on. Before, it could ask too early.
- In a study call, the tutor no longer takes the long first stroke of a handwritten 1 for a minus. Before, it could put a red circle on right work.
- In a study call, a question you ask out loud now always gets a spoken answer. Before, the tutor sometimes answered only on the screen. When that takes the tutor a second try, it now knows if you spoke, typed or tapped Look now. It also knows if its first line had maths in it, was too long to read aloud, or both.
- In a study call, tapping Look now always gets an answer. The tutor says if your work is right and done, right so far, or not started yet. Before, it often said and showed nothing on right work.
- In a study call, if two lines of a page each have a mistake of their own, the tutor marks both and names both places. Before, it sometimes marked one and waited until you had fixed it to show you the other.
- In a study call, if you say "just tell me the answer", the tutor now gives you a hint, and a bigger one if you ask again. Before, it sometimes gave the answer or wrote out the last step for you.
- In a study call, the tutor now says something when it puts a red mark on your work. Before, it now and then marked a slip and stayed silent.
- In a study call, the tutor now leaves old lines alone when you start the call on a board you only half wiped. Before, it could circle a line left over from the last problem.
- In a study call, if you ask the tutor for the answer, it goes straight to a hint. Before, it often started with words like "I won't hand it over, but".
- In a study call, if you write one letter for another that looks like it in code, like p for q or i for j, the tutor marks a clear one right away and says what it read. If the letter is hard to read, it asks you which one it is. Before, it sometimes only asked, even about a clear one.
- A project's page now opens after its folder gets a new repo, or after git clears out an old commit. Before, it could fail with "bad object".
- Project pages now open quickly right after an app update. Before, the biggest ones could take 20 seconds or fail. For up to a minute after an update, a page can show the designs from just before it.
- A big circuit board opens faster in 3D the first time. The slowest one we know took about 12 seconds, and now takes 6 to 7. Just after an app update it can take longer.
- A big circuit board now shows its parts first in 3D, with "Adding the copper…" beside its name until the copper is in. If the copper can't be drawn, the board stays and the page says so.
- You can always end a run from the app. Before, a program with an odd name on the same computer could stop that from working.
- When a project's folder gets a new repo, its designs leave the old project's page within about a minute. Before, they could stay there for up to a day.
- An order that waits for you says "your turn" on its card, in every language. It said "blocked on you".
- When something on the computer stops an agent, the chat says so in one plain line, in every language. The side panel says "Needs you" where it said "Needs the person", and it marks a closing "Next" or "Waiting" line with "A newer message came after this" once the agent has written again. With everything shown, the note about a change of AI opens with a plain sentence.
- The chat no longer moves while you write or rub out on a message. If a new message comes in, the chat goes down to it two seconds after your last line.
- When a long message is folded, a link in it now stays whole and works. Before, a very long link could be cut in half.
- The small quote above a reply now shows times on your clock, like the message itself. So do the one-line results from helpers.
- In a page an agent made, such as a plant list, a button that did nothing because a box was called "name" now works. A timer page can now keep the screen on while it runs.
- **research**: `research fetch` now keeps a list on your own computer of the pages your agents asked for and whether each one opened. It is in `~/.cache/research/reads.jsonl`.
- On the whiteboard, the "New ink" button now stays until you have seen the answer. Before, it left after 30 seconds, and an answer lower down could be missed. It also stands clear of your writing when there is room.
- With the pen on and a file open beside the chat, your browser's Back button now closes only the open menu. Before, it also turned the pen off.
- If you close the whiteboard before you have seen an answer, its "New ink" button is there again when you open the board. Before, it was gone.
- On the whiteboard, the tutor's card in the corner no longer opens when the answer's words only say that the agent is done.
- On a sheet with a printed picture or graph, when the tutor puts two or more ticks in the wrong place, they now go beside the lines they are about.
- On the whiteboard, the tutor now starts with the part you have on screen, so you see its first mark there.
- On the new page, pressing Enter in Find before the results were in could open a result of the search before it. Enter now waits for the words you typed. After Back, those words are in the box again.
- A question about a circuit board now shows that board. It could show the project's last picture, and name another board of the same chat.
- An approval that an agent asks for a second time in the same chat stands once in Questions.
- The research tool now works in the sandbox. Before, `research search` and `research fetch` failed there on every address. A page that needs a browser still comes from an archive copy or not at all.
- Agents now read more web pages by themselves. When a site turns the built-in reader away, the page helper tries a second way. A page helper of your own stays as it is, and `"helper_pages": false` in `config.json` turns ours off.
- When `research fetch` is refused on a Home Depot Canada or Sephora Canada product page, it names the `shop item` command, which can read the price there.

## Smaller fixes, 2026-12-30
- The page of a project with many working copies now opens in under 5 seconds. Before, one with 138 copies took 18. The first open after an update to the designs list can still be slow.
- When a script runs several long jobs one after another, the agent that started it is now woken once, after the last one. Before, each job that ended woke it. A job that fails still wakes it at once.
- A project's designs now stay on its page when the computer is too busy to look through its folder. Before, a project without a git repo could drop off the list for an hour.
- A board with nothing on it yet now says it is empty. Before, it showed an error from KiCad.
- When you read a long answer while it is still being written, it now stays open and on your line when it finishes. Before, on a phone, it folded and the lines you were reading disappeared. **Show less** at its foot folds it.
- When you read in the middle of a long answer, the text now stays still when other news arrives, such as another agent finishing. Before, it could jump back towards the start.
- While an agent writes a list, there is one blinking mark, after the newest words. Before, each line of a spaced list had one.
- On the Orders page, what to order at a second shop, such as a printed case, is now a numbered list, one sentence a step. Before, it was one paragraph. The agent is now told to cut those steps from the card's own note when both hold them, so you read them once. The agent's words stay as written in every language.
- When something outside the Hive ends an agent, the note now says "another program on this computer ended it: an agent, a test or the system". A note about a message that waits now says "every Claude account here is paused or at its stop line (the usage limit set for it)". Before, the notes spoke of a signal, the starter and logins.
- For a product that plugs into the wall or charges a battery, the agent now names the safety mark on the bought adapter or charger before it says the design is ready, and the order card says which mark to look for when it arrives. Before, you only got this if you asked.
- In the Inbox, only a question that is still open has the amber mark. Before, every unread message had it.
- On a phone, a note now opens as text you can read. The page view is one tap away, and you can drag it sideways. Before, a note opened as a tiny white sheet.
- The Machine page now says how many jobs wait and for what. Before, it could say "The computer has room" while jobs waited for the graphics card.
- In Settings, an account that is signed out now says "not signed in". Before, it only gave the time its limit resets, as if it would come back by itself.
- In Settings, a connector that runs now says what it does. Before, it said it still had to be set up.
- A notice about a signed-out account now counts only the agents that wait for it, and leaves out an account you switched off.
- On a phone, the sentence beside a section's title now shows whole. Before, it was cut and the rest could not be read.
- A board that a script draws in a project nobody has opened for days now shows up on the project's page within minutes. Before, it could take a day.
- The microphone in the dashboard no longer gives up when you let go of the button before it has opened. It keeps going, and a second press sends the recording.
- Pages your agents make that you will use more than once (a log, a chart, a schedule) now come with one or two things you would reach for next, such as Print, another day, or words said aloud for a child who can't read yet.
- When part of some leftover work needs a real phone or someone's own sign-in, your agents now do the rest and leave only that part waiting.
- Sharing a page in Safari: if it turns the first tap down, a "Share the page" button appears, and the next tap shares the page. Before, the file was downloaded instead.
- File panel: when a later revision of the open file arrives under a new name (board-rev1.pdf open, board-rev2-a3.pdf sent), the panel says there is a newer version and offers it. The order card says the board colour.

- In the list beside an open chip or board, two designs with the same name now show which folder each is in. Before, a long name pushed that off the edge.
- When a web page won't open, the agent is now told to try the research tools' reader (`research fetch`). It opens more pages and looks for an archived copy.
- **research**: `research fetch` no longer says it read a page when the site sent its own "Page not found" page. It looks for an archived copy instead.
- A link to a message in an older chat now opens the chat at that message. Since yesterday it opened at the newest message instead.
- **slack-door**: Slack messages no longer go missing when the connection is slow. Before, a message that arrived in pieces could be lost, along with the one after it.
- When you give the agents their own Claude sign-in and paste only part of the code, the app now asks for it again. Before, it stayed on "checking". If Claude turns the code down, the app now says so.
- Before an agent shows you a parts list, it now checks how many of each part JLC can really sell, and whether each part fits its pads. For a part JLC is out of, it first offers to leave it off for you to solder by hand.
- Before an agent shows you a schematic, it now checks each protection part on a terminal against the supply voltage. It flags one that would conduct if you wired the supply to that terminal by mistake.
- Before you say yes to a schematic or a board, the agent now lists the checks that are switched off and the parts with no name printed on the board.
- A new request on a project no longer shows "Approved · Sent" from the answer you gave to the request before it.
- On the History page, "Waiting for you" now shows the same number as the home page. Each ask opens its conversation, and "Show all" lists the rest. Before, it counted asks that were settled long ago, and on a computer you could see only six.
- On the Agents page, the list of where the money went now adds up to the total at the top. An "Everything else" line holds what the five biggest conversations leave over.
- On a circuit board with inner layers, the part names are easier to read. The inner copper is drawn fainter, so it no longer covers the board in bright green.
- An older copy of a design no longer has the green dot of the newest one. Its dot is hollow, and pointing at it says a newer copy exists.
- In a study call, ask "Is it right now?" when your line is right but not worked out yet, like x = 3 + 7, and the tutor now says "That's right so far" before it asks for the next step. Before, it mostly asked for the next step and never said the line was right.
- In a study call, the tutor now sees it when you change a single symbol on the board, like a minus you turn into a plus. Before, it kept the old picture until you wrote another line, tapped Look now or 90 seconds passed. It also sees a decimal point you add or rub out. If the page was already open, reload it.
- In a study call, the tutor no longer ticks an answer when it cannot see the decimal point the number needs. It asks what is between the two digits first. Before, it could tick 35 where you meant 3.5.
- In a study call, the tutor is less likely to give the answer away when it is the same number as a line, step or row. If the answer is 2, it can no longer ask "Which row has it, row two?" It can still ask "Is your line two right?"
- On the Orders page, a card that is not ordered yet has a "Take this order off" button. Press it and confirm, and the card moves to Finished, marked cancelled, and its cart button goes away. It cancels nothing at the shop.
- On a phone, a question that waits on you on the home page now shows up to four lines, and the project's name above it keeps to one line. Before, it was cut after two lines, sometimes right where it said what happens.
- Short previews of a message no longer show formulas, code or pictures as they were typed. A formula reads "E = 1/2CV²", a picture shows its words, and a question shows its options. This covers the side panel, the home page, project pages and search.
- A question with options now shows its options in an opened file, on a page you shared with a guest and in the Write page's corner card. Before, you saw only the question.
- On a computer, pressing a footnote's number in an opened document takes you to the note. Before, nothing happened.
- The Usage page could say "Not this week" at the top and "Runs out Sun" further down. When another account comes back before that, the top now names it and says when.
- On a phone, the buttons in a study call now fit their words in all ten languages. Where one row is too narrow, the bar makes two. Before, long words such as the German "Stummschalten" ran over the edge of the button.
- One odd message can no longer freeze the page for seconds. Some long runs of spaces, signs or brackets in a message took up to 7 seconds to read.
- An email ready to send now shows its whole subject when it isn't in English letters. Before, the card could show only the end of it.
- With the pen on, Escape closes the open file, menu or search and leaves the pen on. Press it again to put the pen away. Before, one press often did both. It also works with the cursor in the message box.
- In a study call, the line about Look now also asks you to ask again when other people have talked on for over 12 seconds without a break. Before, it still said that a tap sends your question, and the tutor no longer heard it.
- On a Hive with a long history, the page reads about a quarter less when it opens. The full text of messages older than three weeks loads when you open their chat, and search still finds every word in them.
- On the Now page, each agent's row says what it is working on. Before, you had to point at the row to find out.
- On the Usage page, the first figure is now when it runs out, and each account's row says "used". The button that changes an account's stop line is called "Change stop line".
- On a phone, the map no longer cuts agents' names off before the letter that tells them apart. A failed agent has a cross and a stuck one a triangle. Before, both were the same triangle.
- On the History page, the list of how each run ended has space between its rows and no stray marks such as ** in it.
- On a computer, every page's scrollbar is at the edge of the window. Before, it stood a little way in.
- In an opened table, long columns get more room, and the right edge fades when there are more columns to the side. On a phone, the table fills more of the screen.
- On a phone, the tools over a circuit board have words: Region, Measure and Layers. Before, they were bare icons.
- The buttons over tables, boards, chips and 3D models now look alike and come in the same order. 3D models have the same minus, Fit and plus corner as boards. In dark mode, you can see which tool is switched on.
- When a design switches to a newer copy by itself, the notice says so, and "Back to the old copy" takes you back. On a phone, the line over an old copy says which design it is a copy of and when that design was last saved.
- When the agent writes on your whiteboard, the board stays with your own work. A "New ink" button takes you to marks further away. Before, one tick far to the side could slide the board over and push your work and the note beside it off the screen.
- When the agent rings the spot where two lines of your drawing meet, the ring stays there. Before, the page could move it to the end of a line nearby.
- On the whiteboard, the tutor's ticks and notes keep off the lines of your drawing. Before, a tick could run across a wire or across the tutor's own note, and a note could be glued to a label.
- When an answer lands while you move the whiteboard with your finger, the board stays under your hand, and the "New ink" button shows once you lift it. Before, you got no button, so you could miss a mark off the screen. A line you draw with the mouse or a finger no longer slides away under you either.
- When the tutor gives a short answer to your second or a later send, its ticks now stand beside the lines they are about, on a sheet, on the whiteboard and on a file's page. The tutor's marks on a file's page now show as soon as the answer lands.
- Drawing: when an answer lands while you rub something out, carry it or resize it, the page no longer undoes that under your hand. Rubbed ink stays gone, and what you hold stays where you hold it. On the board, in files and on messages.
- In "Blocked on you", an ask that is due today now stands above one that is due tomorrow. The date beside it is the soonest one in the ask.
- In the Inbox, the Hive's own notices now wait in one row, "Machine notices". Before, they were half the list.
- In the Outbox, the buttons for automatic emails now say "Turn on…" and "Turn off…". Before, "Auto on…" could be read as already on.
- On a phone, Memory over time now shows a list you can tap. Before, it showed a drawing with names too small to read.
- Notes no longer stand in groups such as "A notes" and "The notes". Memory and its Notes folder now give the same number of notes.
- On the Agents page, names have more room, so you can tell agents apart. The Hive tabs also stay in place when you switch between them.
- In Settings › Accounts, signing in and adding an account now come before Work tiers. Before, they were at the end of a very long page. In the order your accounts are used, each one that is paused, signed out or used up now says so.
- In Settings, "Weekly line" is now called "Where new agents stop".
- In Settings, "About you" shows the five newest facts. "Show all" opens the rest.
- In Settings › Connectors, each connector now says what it is for. "How to set it up" opens the steps.
- On Design, a design's title is now the first sentence of its brief, when there is one on record. Older ones without a brief keep the title they had. The newest six are shown, and "Show all" opens the rest.

## Smaller fixes, 2026-12-29

- When you call the Hive, it says hello as soon as the call opens. It used to wait for the agent to start, which took a second and sometimes five.
- On a call, an answer that opens with a long sentence starts sooner. The voice begins after the first few words instead of waiting for the whole sentence.
- The agent on a call now opens with a few short words, and spends less time thinking before it talks.
- On a Mac, the install line now says the Mac version is a test build and asks if you want to go on. Type yes and it installs. It used to stop there and give you a second line to run.
- If you run the Linux install line on a Mac, it now gets the Mac install and asks if you want to go on. It used to stop there too.
- A voice call no longer drops after two seconds when one of your Claude accounts is signed out or paused. The call uses an account that works, and moves to another one if an account refuses.
- With an Apple Pencil and the pen on, a chat shows one row of pens. It used to show two, one over the other, and in a narrow window one of them ran off the edge.
- When an agent asks you to send emails it has drafted in files, the card now links to those drafts, up to four files. A press opens one beside the chat.
- In a chat, a note under a message now quotes the message it belongs to when another message has come in between. Press the quote to go to that message.
- In a document, a line with only `\vspace{2cm}` on it is now that much empty space, while you write and after Done. Put the cursor on the line to change it.
- When you freeze a page to draw on it, its scrollbars stay and the picture no longer shifts sideways.
- Installing on Linux without `sudo`, or with an account that isn't allowed to use it, no longer ends with another line to type. The install says what changes when the Hive runs in your own account and asks: type `yes` and it carries on there.
- Installing on Linux when the computer already has an account called `hive` with somebody's files in it no longer ends there. The install offers to put the Hive in a new account called `myhive`: type `yes` and it carries on. The other account stays as it is. If your Hive is in `myhive`, the same line updates it.
- In a study call, when people are talking and the tutor can't pick out your voice, a line now says "Asked something? Tap Look now to send it." It comes once in a call. If the tutor is speaking at that moment, or takes someone else's voice for yours, it may not come.
- In a study call, the line about Look now also tells you when your question is too old to send. About 10 seconds after you stop talking it says "Asked something? Ask again, then tap Look now." Ask again and tap, and the question goes. Before, a late tap sent only the picture and the line didn't say so.
- If you scroll a chat and tap Pen at the same moment, the chat stays where you scrolled to. It used to jump back.
- On a phone, the row of pens over a chat is one row. It was four. The colours and sizes are behind the colour button, and a second tap on Select swaps between drawing round something and dragging a box.
- Searching inside your files is faster, because the app no longer opens pictures, PDFs and zips to look for lines of text. On a Hive with many of them it often gave up before it was done. Search also finds a file by its name again when your Hive holds more than 40,000 project files.
- In the list of what waits on you, a closed row starts with what happens. The date is at the right of the row, and the whole sentence is there when you open it.
- When you hide the drawings in a chat and show them again, a note under a message now stays inside its bubble.
- On an iPad, the whiteboard no longer moves a pixel sideways when you close it and open it again.
- The whiteboard stays where it was when you turn your iPad or change the size of the window. Near the end of the paper it could jump.
- When your product needs a second order, such as a printed case, the agent now attaches each file by itself and lists the choices in the order the shop's page asks for them. When it tells you to open Orders, the word is a link.
- The order card for a case now has a Save button for each file the shop asks for, so you don't have to look for them in the chat.
- A board order with a program file no longer fills a cart when your Hive's JLCPCB module is too old to send the program. The card offers the update first.
- The Orders page only mentions Link if you have paid for something through it.
- In the simple view, the panel beside a chat now uses plain names, such as "Circuit board" and "Where it ships". In every view, files a compiler left behind are no longer listed as 3D models.
- When an agent changes something it told you about your product, it now says what changed and why. It turns US prices into your money before it adds them up, and tells you with the price what the checkout adds and at what amount to stop. The order card shows that amount too, and the chat writes dollars the way the card does.
- The meals tool now knows the Latin names of common fish and shellfish, so a label that lists one of them is flagged for a fish or shellfish allergy.
- When you pick a shop for a purchase, a reply like "-1" no longer counts as option 1. You get asked again.
- With one Claude account, Usage now says so when agents wait for its 5-hour limit. It used to blame the week's limit.
- On Usage and under the chat list, the time your plans run out now changes only when there's a new reading. It used to move a little later every minute.
- A chart with four lines now shows them all in one panel, and lines with the same unit share one scale. Small amounts read $0.30 instead of $300m.
- An agent now hears it when a chart or diagram in its reply won't draw, so it can fix it before you see it.
- Some pages made in a chat couldn't be read in dark mode. They can now.
- A shared page that saves what you type no longer stops working when someone opens the link.
- Every file in a chat, its side panel and Outputs now says what it is in plain words, such as "Circuit board", "Parts list" or "Factory files". Each kind has its own small drawing, and boards, schematics and 3D parts show a picture of themselves.
- Files, Knowledge, Documents, project pages, mail and the message box now say what each file is too, with the same words and drawings. Files has a new column for it, called Kind.
- The menu under a file's name no longer closes by itself when the file finishes loading.
- On a message taller than the screen, Reply, Copy and the three dots now stay where you can see them, and so does the menu they open.
- You can fold a long message again after you open it. The app no longer hides a few lines in the middle of a message behind a button.
- Notices about background jobs no longer show up as messages in a chat.
- Kelvin, the optional program that draws your boards faster, now also starts on Rocky Linux 9. Your Hive still doesn't install it for you: ask an agent to fetch it.
- The "while you were away" note counts each job once, by how its last run ended. A run that was cut off and goes on later, or that you stopped, no longer counts as finished.
- When a chat's side panel can't read what its agents were told, it keeps the last numbers and says when it read them. It tries again by itself.
- A simulation that redraws while you have it open keeps the numbers beside your cursors.
- On the new page, a comment on a design goes to the agent who last changed that design.
- When you tap Pen in a chat on an iPad held upright, the row of pens and buttons no longer covers the first message or the top of the chat.
- In a narrow window, the pen's colours no longer stick out over the top of the chat.
- A board that was saved but never committed to git now has its own row on its project's page. It says "not committed" when you open it.
- After you click Done on the whiteboard with a mouse, the chat list no longer slides out over the page.
- The progress report now counts the times you had to ask how something was going. A model reads your messages for this, where it used to look for a few words.
- When a board was saved after the last merge but its schematic wasn't, the project page opened the older, merged board. It now opens the board you saved last.
- The improvement list now shows which reviews must wait for automatic checks and how many need a manual decision.
- If your computer restarts while voice calls are still being set up, your Hive starts that setup again by itself when it's back on. Before, you had to press **Try again** in Settings. It does this once. If the setup is cut off again, the button is there.

## Studying: one exam sheet, 2026-12-28

- The study tool can now make one exam sheet for the whole course, sized to the paper you may bring, with the page for each formula. When it is too long to fit, it tells you which lines to cut.

## Studying: short questions, 2026-12-28

- The study tool can now answer a short question about one idea or symbol from your course notes, with the page for each sentence. When your notes don't cover it, it says so.

## Studying: homework named by number, 2026-12-28

- The study tool now also refuses homework named by number, like "help me with question 2 of homework 5". Asking for practice like it still works, and a plain question like "is anything due tonight?" is no longer refused.

## Checking the TPS54424 regulator, 2026-12-28

- The circuit simulator no longer clears the TPS54424 on a phase margin estimate alone. It can still flag a low margin. Measure the loop on your board before relying on it.

## Smaller fixes, 2026-12-28

- Charts in chat draw in more cases: a line chart over months, a title on its own first line, rows split by spaces, and formulas that use e. Maths right before a word or a bracket is drawn too.
- The order list in a build guide now shows what you pay at each shop, with its shipping, and says so when no page gave the shipping price. Tick "It has arrived" on a parcel and the list names the first step that still has to wait, and what it waits for.
- The totals on **Agents** and **Hive** now fill in as soon as the usage figures arrive. Before, a slow connection could leave them far too low until something new happened.
- When an agent saves a web search to a `.json` file or pipes it into a JSON reader, it now gets JSON even if it forgot to ask for it. Before, those searches were lost. This works on Linux, also when the reader is started as `python3 -Ic`.
- A search run from a script with a time limit now gives the results it has before the time runs out.
- Design comments: when two people edit the same comment, the later Save no longer wipes out the other text without a word. You see their text and choose. That also holds for a half-written edit you come back to.
- A limited sign-in can read design comments but no longer write them, and a view-only sign-in sees a plain sentence there instead of an error.
- When a simulation breaks a limit, its result now names the limit and the value, and the line wraps on a phone. Before, it only said "violations".
- Checking a list of people with a time limit now keeps the rows it checked before the time ran out, and marks the rest as unchecked. Before, all of it was lost.
- When an agent writes a document's name without its folder, such as `report.pdf`, you can now open it from the message, as long as the agent's recent commands point to exactly one such file. This covers Markdown, PDF, CSV, text and HTML files.
- A web search now leaves out Bing's pages when none of them has a word of what was searched, and says how many it left out. Before, a search for a chip could come back with Gmail help pages.
- When a check of a person says they left the job, it now quotes the right words from the page. Before, accents and blank lines higher up the page could shift the quote to something unrelated. Lead hunts had the same slip when they read a person's college from a news page.
- When a check of a person says they left the job, it no longer takes that from the next person in a list. Before, "Bob Roe, retired" on the line below could mark Jane Doe as gone. "Ex-Officio" no longer counts as having left either.
- The same check no longer mixes up people on one line. Before, "Ann Poe (retired)" at the end of a list could mark Jane Doe as gone, and "in late 2021" could read as a death. Page headings such as "Recent Posts" are no longer taken for names.
- In a call from the page, someone talking right beside you seldom costs you a whole sentence now. Some of their words can still get in.
- If a Hive learned your voice before calls could leave other people out, that now works from the start of the next call. The call service makes the 3 seconds of your voice it needs when it starts. Before, it first had to find them during a call.
- When you run `phone enroll` again to teach your Hive your voice, it no longer picks up a TV or somebody else from your saved calls. To replace a voice it learned wrong, name the recordings to learn from.
- In a study call, a picture that was cut off by a lost connection is sent again. Before, the tutor could answer without having seen it.
- In a study call, your first question no longer waits half a minute when other people were talking as your last call ended.
- In a study call, a question you ask while the connection is down is kept and sent when it is back. If that takes more than a minute, the page says the question didn't get through. Before, the question was lost.
- A study call you start right after ending another one keeps its screen. Before, the screen could close about a second later while the call was still on.
- During a call, the call card no longer covers the message box on a phone or a laptop. You can type and send while you talk.
- A chart with sliders now draws when the agent leaves out a colon. Before, you saw its source text.
- A row on **Blocked on you** now shows the question itself when an agent sent you a question card.
- A step in a build guide that has you turn screws again now has a button for each group of them. Press it and the picture shows the hex key or spanner on every one.
- On a phone, a build guide's step picker shows more of the step's name. **Play all** is a small button beside it.
- A board's 3D view you open again shows its finished picture right away, and no longer flashes light grey.
- A schematic sheet now opens with all its writing in view. Before, words past the edge of the sheet's frame were cut off.
- A project's page now lists its reports, reviews and papers too, newest first. Datasheets have a group of their own.
- On a phone, a mail with long attachment names no longer runs off the side of the screen.
- When you search Memory for a mockup, the message that gives its address comes first.
- Flow shows what the work cost even when the usage figures come in late.
- On a computer, **Blocked on you** is one short list: a line for each ask, with its date. Click a line to open it and answer there.
- A chat you open says it's loading until its messages arrive. Before, it could say "No messages yet." for a few seconds.
- The tutor's small red "something is missing here" mark now ends clear of the next line you wrote. Before, on closely written lines, it nearly touched that line and looked as if it belonged to it.
- When the tutor's first answer on a sheet has two to five marks and they missed your lines, they now move beside them, also while the tutor is still writing. Before, a tick could stand on empty paper. A single misplaced tick still stays where it is.
- Pressing Ctrl-C while the installer sets up the new account now stops all of it. Before, part of it ran on unseen, and running the line again could collide with it. Run the same line again and it carries on.
- The installer now fetches `ssh-keygen` on a computer that has none, such as a fresh openSUSE. Without it, updates and modules couldn't be checked, so neither could be added.
- The card of a filled cart now says that a separate case's price has its shipping and tax in it, that it isn't known yet when the factory charges for baking parts, and when to press **Fill it again**.
- When your Claude account is used up, the banner now names the account, says when agents start again and what happens to a message you send meanwhile, and has a button to add another account.
- The card of a board order now keeps the terms written for the factory in a closed list. The card also says how the factory bills loading the program and drying the parts, and the case's card only says that its price is in the board's total when it is.

## Knowledge is called Memory now, 2026-12-27

- The **Knowledge** tab is now **Memory**. It's the same page, with the same notes, projects and files. Nothing moved on your disk, and old links still open it.
- In **Settings**, the part that was called Memory is now **About you**. It holds what you've told your chats about yourself. The switch in it is now **Tell new chats about you**, and it stays the way you set it.
- **Wipe the knowledge base** is now **Wipe memory**. It does the same as before. It has never touched what chats know about you, and the window says so now.
- When something is passed on to you from another conversation, the line above it says "From another chat" and links there.
- The nine other languages have the new words too.

## Smaller fixes, 2026-12-27

- A file of up to 1 GB can now go with a message from the box that signs as you. The limit was 50 MB, and a bigger file was dropped while the page said "Sent". If the Hive can't post a message, it now turns red and says why.
- On a full page of work, the tutor's ticks stand beside the lines they belong to. Now and then a whole column of them used to land between the lines or in the empty space below.
- When you press Show me, the tutor draws a pole-zero plot with a round unit circle, a Bode plot on a real log axis, and circuits with joined wires. Every pole, zero and corner has its value beside it, and the words move off the curves.
- On a phone, a drawing with several sheets now moves its row of sheet names along, so you can see which sheet you opened.
- A document in Documents has Download in its "…" menu. It saves the file itself, with the words you just typed.
- Bold words in a mail no longer show as stars when a comma and a number follow them.
- In a build guide on a phone, labels on the 3D picture no longer run off the bottom of the view.
- In a build guide, a part that goes in from behind or from below is now shown from that side. The picture turns there and back by itself, and you can press the part's label to go and look again.
- The order list in a build guide now says how long ago each price was read. When one is more than 14 days old, a button at the top has an agent read the prices again.
- A film with several shots can now be checked for shots that slow down before the cut. That looks like the film stopping between scenes, and until now you had to spot it yourself.
- An order card for a board now adds up everything you'll pay in one currency: the factory's cart, what it leaves out, and a case ordered elsewhere. The case's own card says what to pick at that shop, and the board's card says what the factory's video of the first board has to show.
- The first price for a circuit board now lists each part at the factory's own price, with a link to its page, and says which lines are still estimates. The part prices come from JLCPCB's public list; the total in its cart can still differ.
- The notice about a slow answer no longer says "no reply yet" when the agent has already been answering you, and it no longer names the model.
- When a board and its case come from two shops, your Hive says from the start who puts them together.
- When your board needs its program loaded at the factory, your Hive says so in its first plan: what you do for it, and what it costs.
- An order card that can fill a cart now says what the cart's total leaves out, such as shipping, tax and loading the program, with the agent's estimate in your own money. It also says in plain words what the note to the factory asks for.
- With the cart filled, the order card says for each thing to check what to look for and what to do if it's wrong. It also lists what is left for you after you pay, such as putting the board in its case.
- The order card has a button that copies the question for the agent. It also says why some boards come without parts, which parts are left off on purpose, and what isn't in the price, such as the case.
- An order can't be packed any more while a part in it has no factory part number, unless that part is left off on purpose. The factory used to pick such a part itself, and you were asked to check it before you paid.
- When your board needs a program, the button that fills your cart now gives it to the factory along with the order, with a picture of the board and how to load it. You don't have to write to the factory. The factory charges for loading it later, and the card says so.
- The order card also says when the order could arrive, when to order the case, and why each part left off is left off.
- The progress report now counts everything your agents spend, including shortening long chats, so its spend line is higher than before.
- What it costs to shorten a long chat is now counted after the chat moves to another Claude login, too.
- Waking an agent on another login no longer searches every project folder first, so a busy disk holds up the Hive less.
- A web page your agents save with the research tool is now saved whole. Before, it stopped at 20,000 characters with only a short note at the end. On screen a long page is still cut, and now says so at the top.
- When a web search finds nothing, the research tool now says so in the saved file and names the search engines that failed. A saved `dig` report now lists every page and search. Before, it stopped at 40 pages without saying so.
- When a time limit stops a long `dig` or `crawl`, the research tool now gives the pages it had read by then and says it was stopped. Before, it gave nothing.
- In a build guide, a step can now have a yellow **If it isn't** box. It says what to do when the step didn't come out right.
- When the tutor rings part of a line you drew, such as an edge of a pulse, the ring now goes round that part. Before, it could shrink onto the tick or number beside it.
- In a call from the page, your Hive now takes a TV and other people out of the sound before it writes down what you said, once it knows your voice (`phone enroll`). It all runs on your own machine. Someone right beside the microphone who talks as loud as you still gets words in.
- `phone enroll` now learns your voice only from your calls and the voice memos you posted. Before, it could take a test sound an agent had attached for your voice.

## The paper checker works in Claude Code without a Hive, 2026-12-27

- In Claude Code, type `/plugin marketplace add https://github.com/ihsan-sa/hive`, then `/plugin install lit@hivelab`. Claude can then find papers, read them by section, and check a draft's quotes and references against the real papers. It needs Python 3.9 or newer and no API key.
- On a Hive, the same tool is the module **lit**: `hive module add lit`.

## The JLCPCB module no longer pays, 2026-12-26

- Version 0.1.8 of the module **jlc-cart** has no checkout. The Hive fills your JLCPCB cart, and you pay on JLCPCB's own page. The two-step payment announced on 25 December is gone with it, and so is the tool that wrote your JLCPCB sign-in to a file.
- It no longer takes cookies pasted from your browser. A sign-in already in the module's own Chrome keeps working. If you pasted cookies before, you can delete the file `jlcpcb-cookies` in your Hive's `secrets` folder.
- Signing in from **Settings › Purchases** comes with the order button that fills a cart. Both are still switched off in this release.
- Not covered: tested on a stand-in shop, not on JLCPCB itself.

## Look now sends your question, 2026-12-26

- In a study call with other people talking, the tutor sometimes doesn't notice a short question of yours. Tap Look now right after it: the tutor gets the question and the picture from the moment of the tap. If it can't find your voice, it just looks, as before. It works in Silent too.

## A Digi-Key link shows the price of the right maker's part, 2026-12-26

- When two makers sell a part under the same number, the shop search could show one maker's price on a link to the other's. It now goes by the page the link opens. If Digi-Key's search doesn't return that page, it says so and gives no price.

## Every question in "Needs you" can be answered where it opens, 2026-12-26

- A question in **Needs you** now has the same buttons and the same time in the chat it opens. Before, some chats showed no Yes or No, and the list could say "2 hours ago" for a question asked two days ago.
- **Yes** on a line of a project's card now sends your answer to the agent that asked. Before, some of those lines had an Approve button that opened the message box and stopped there.
- When no agent has written in a chat yet, Yes is refused and the card says so. Before, the card went and nobody read the answer.
- A request to approve that an agent sends with `hive approve ask` is asked once in its chat, with the buttons it has in the list.

## Smaller fixes, 2026-12-26

- On a phone or tablet, **Save as picture** on the drawing sheet now opens the share sheet, so you can save the picture or send it on. Before, it only tried a download. If drawing the picture takes long, a note says it's ready and you press **Save**.
- The README, the install guide and the first tutorial now offer the desktop app first, for Windows, Mac and Linux.
- The research plugin starts on Python 3.9 to 3.11 again, and its page says how to check the install and explains every hunt setting.
- A command that would shut down the Hive by accident is refused in more cases, also when the process number comes from a variable or a search.
- Your new messages no longer make the Hive re-check every open request at once. It checks each one once an hour, so a request you've already settled may stay on the list up to an hour longer.
- When no Claude account can take work, the notice now names the accounts you switched off that still have room, how much of each one's week is left, and where to switch it back on.
- When an agent edits a file, it's told which other agents are working in that folder right now.
- In **Yours**, a message with a drawing or a small page in it now says "(a page)" or "(a chart)" in the list. Before, the row showed the start of its code.
- A question on a project's page now has the same buttons and the same time as in **Blocked on you**. Before, the page could show Approve and Deny where the list had Yes and No, or give the question another day.
- A question you put off with **Later** is gone from its project's page too. Before, it could come back there as a line with a **Done** button.
- What you tick and type on a page an agent made is there again however you open it: in the message, in the file panel, in a new tab and after a reload.
- A picture in a note shows also when the note gives it no description. Before, you saw its code.
- On a phone, a note opens on its text. Press **Page** to see it laid out as a page.
- The path of a chip layout (`.gds`, `.oas`) in a message is now a link that opens it beside the chat.
- On a phone, the first tap on **Full screen** over a page opens it, and the buttons there no longer lie over each other.
- In Slack, a time an agent wrote in UTC or in Toronto time now shows on your own clock, as in the app. Before, only times in UTC did.
- A question with options to press now has the same options in **Blocked on you** as in its conversation, and one press answers it in both places. Before, the list had a Yes and a No of its own, and the conversation went on asking.
- Two questions in one conversation that use the same words each keep their own row in **Blocked on you**. Before, one of them could be missing from the list, or go when you answered the other.

## Every board opens in the Real look, and a plainer Blocked on you, 2026-12-26

- A board's 3D tab now opens in the **Real look** by itself on every Hive, with the ray tracer or without it. Before, a Hive without the ray tracer showed the plain view until you pressed **Real look**. The button still turns it off and on.
- Open a board or a 3D file and press **Studio** to fill the window, with the parts list and the tools open. **Measure** now takes edges and holes, and **Ask about this** puts what you picked in your message.
- On a board or a 3D file, a notice no longer covers what Measure says and its Ask about this button.
- While the feedback box is open, the board behind it stays still. Before, it could change to the Real look, or go on sharpening, under the box.
- Blocked on you is a plain list now. Press a line to see its buttons, and press the magnifier to search.
- Approve, Deny, Comment, Later and Not needed are in the same order everywhere.
- A message could show twice in a chat when the connection dropped and came back. It shows once now.
- Pressing a suggested first job keeps what you've already typed and puts the job under it. Before, it wiped your words.
- When an agent takes back a setup step it asked you for, its card leaves the chat. The card's words and buttons no longer lie over each other when a file is open beside the chat.
- With the sandbox on, an agent can answer a phone call that rings for it, talk, transfer it and hang up. Before, it had no way to reach the phone. It can only touch its own call.
- On a phone, the name on a part in a build guide is no longer cut off after you open another tab and come back.

## Yes and No buttons that fit the question, and print warnings on a part, 2026-12-25

- Questions, choices and approvals now open in one panel above the message box, and replies and quotes all look the same. One press answers a choice, and the approve steps no longer talk about signing.
- On Blocked on you, a request that asks for a yes after another step now has Yes and No, and one that asks you to choose has a button for each choice.
- Agents that run on ChatGPT or a free model now have a name in a chat, like "Agent B". Before, a chat showed the code the app gives them.
- Open a 3D part after its print check, and a numbered pin marks each spot that may not print well. Press **Problems** for the list.
- Print-check pins behind a part are faint, and a press on a problem turns the view to a side that shows it.
- STEP files from KiCad show their real colours, and the title is the file's name.
- Build guides open looking real, and the picture holds steady when you press Next. **Real look** turns it off.
- An agent can post a calculation as a card: the result, what went in, the formula, and who checked it.
- In a chat with more than 26 agents, the later ones are called by two letters (Agent AB), not by the first words of what they were asked.
- When an agent stops at a usage limit, the chat says so once, over the message box, with the time it carries on. Before, it said it in three places in the chat, and one lay under your message's buttons.

## Assembly guides first on a project's page, 2026-12-25

- A project's designs page now shows its assembly guides first, under their own heading and with their own filter.
- The search there also finds a design by what it is, such as "KiCad" or "assembly".

## Your message stays in view, and a calmer Usage page, 2026-12-25

- When you scroll up in a chat and send a message, the chat now goes to it. Before, the first message you sent in a chat could stay out of view, and the side chat never moved.
- The Usage page now names the account when only one is short on its 5 hours. The sidebar no longer shows 0% in red while other accounts have room.

## A steadier Real look, and moving a part with one key, 2026-12-25

- In the 3D view, the Real look keeps the plain picture until the sharp one is steady, then fades into it. It no longer flickers after each move.
- Hold Alt (Option on a Mac) and drag to move a part, without pressing Move parts first. The card of the part you picked says so.
- The usage line no longer jumps between two answers: it keeps the day it names until a new one has held for half an hour.
- Three small headings on messages about feedback now show in all nine languages.

## Model settings in your language, 2026-12-25

- In Settings, the paragraph under the model choice now shows in all nine languages, and the heading Models and power no longer talks about electricity in them.

## Clearer sandbox words, and plainer notes, 2026-12-25

- Setup and Settings say what the sandbox keeps away, who says yes to a script outside it, and what the levels do with the sandbox off.
- Tips, warnings and small notes use the same white card as the rest of the app. The pink boxes are gone.

## Assembly guides in Knowledge, 2026-12-25

- An assembly guide opened from the Knowledge page opens as the 3D guide, with its text one click away.

## Setup in a terminal, 2026-12-25

- Setup in a terminal now says what the sandbox keeps away, who says yes to a script outside it, and that the levels do nothing with the sandbox off.

## Cards that wait for you, 2026-12-25

- The cards that wait for you look the same everywhere: in a chat, on the home and on Blocked on you.
- Done, Later and Not needed work on the first press. A card no longer comes back a moment later.
- The This chat panel sits higher and is a little wider.
- Notes the app adds to a chat, such as an attached screenshot, are one small line.

## Usage line, 2026-12-25

- The usage line under the chat list says in one sentence how much is left and when it may run out.

## Designs list and guide prices, 2026-12-25

- The Designs list says what each thing is, and an assembly guide has its own row.
- Copies kept for a demo no longer show up in the Designs list.
- An assembly guide shows its prices in the currency they were found in.

## Chat in French, 2026-12-25

- The Chat page opens again when the app is in French. It showed an error as soon as a project had messages to count.

## Assembly guides in 3D, 2026-12-25

- A new assembly guide shows how to build something step by step in 3D, with the list to order and the tools you need.
- A 3D model that has an assembly guide now shows a button that opens it.

## 3D files: a realistic look, and parts you can move, 2026-12-25

- 3D files open with a realistic look. **Real look** turns it off.
- **Move parts** lets you drag the parts of a 3D file with the mouse or a finger.
- Pictures inside a 3D file now show on its parts.

## Voice calls: rebuilt to work like a phone call, 2026-12-25

- Someone usually says hello about two seconds after you press **Call** on a chat or on the Hive itself, and you can talk at once. There is no hold music. A call to one named agent still waits until that agent is free.
- Answers start sooner. In four test calls on a busy shared machine, answers came 1.3 to 2.9 s after the caller stopped talking.
- Your own computer now does all the listening during a call, with a faster speech model (Parakeet). It needs no graphics card. Setup downloads the new model once.
- The agent stops when you talk over it. After a cough, a noise or another person's voice, it picks its sentence back up.
- Words from other people and background noise are filtered by voice. A TV that talks the whole time still gets some words in.
- Study calls, dictation and the phone line work as before.
- Not covered: tested with computer voices and recordings, not with a person on a real call. The phone line was not called.

## Circuit boards: download everything you order a board with, 2026-12-25

- The Gerbers tab has a **Download** button. One zip holds the Gerbers and drill files, the placement file and the parts list, for the newest version and for an older one you have open.
- For each version you can take the files saved with the board, or have KiCad make them from the board. The drawer says what is missing, and what was saved at another time than the Gerbers.
- Before you order, check in the factory's preview how the parts sit. KiCad can count turns another way than the factory.
- On a busy machine, opening a design could fail while the Designs list was still reading that project's history. The two no longer block each other.

## Shopping: can it be bought, and what does it cost abroad, 2026-12-25

- `shop item` now says **CAN BUY**, **CAN'T BUY** or **NOT SURE** for each link, for your postal code, with the reason. It also warns when few are left, when it takes weeks, or when nobody has rated it.
- New: `shop world "WORDS"` looks in other countries. It asks Amazon in nine countries and eBay sellers, opens small shops that a web search finds, and lists the prices in Canadian dollars. Shipping to Canada is counted where the shop shows it. Duty and tax are not.
- Amazon links are read in seconds, without a browser. If Amazon turns the Hive away, every agent leaves that Amazon site alone for half an hour.
- It never puts anything in a cart, so a refusal that only shows at checkout isn't seen.

## Approve a script with a button, 2026-12-25

- When an agent asks to run a script outside its sandbox, the message now has **Approve** and **Deny** under the script. You don't have to copy a line any more, though the line still works.
- On **Blocked on you**, the row for that script now has **Open the script**. Approve there used to send "Approved." and nothing ran.
- If the script is too long for the message, you open the whole script first, and then Approve shows.
- The phone alert now says why the agent asks, if you let alerts show the message.

## Blocked on you: Approve is only for its own request, 2026-12-25

- **Approve** on a row now opens only the approval that row is about. Before, it could open a newer one from the same chat, such as publishing a website from a row about a purchase.
- A row that asks you to do something and then say yes or no now has **Yes** and **No**. Before, it had **Approve** beside the step.

## Designs: a changed board opens faster in 3D, and a newer draft shows beside a chat, 2026-12-25

- A board that changed since you last opened it is drawn in 3D sooner. The drawing step took about 11 s on our largest card. Before, it took about 19 s.
- When a newer draft of a design is saved in another folder, the Designs list beside a chat now says so too. Before, only the project page and the viewer said it.

## Circuit boards: the silkscreen fixer keeps polarity marks, 2026-12-25

- The tool that clears silkscreen warnings could delete part of an LED's polarity mark and report a pass. It now keeps every line that a polarity or pin-1 mark needs.
- Each line it keeps is listed, and its warning stays. To clear the warning, move the part or the one next to it. No tool here can shorten the line yet.

## The question before a script runs is easier to read, 2026-12-25

- When an agent asks to run a script outside its sandbox, the message now opens with the question and what the script is for. Before, it opened with a step number.
- If the script looks like it touches money or credentials, that warning now comes before the agent's own description.
- You still answer with the line in the message.

## Designs: each one says how it stands, 2026-12-25

- In the Designs list beside a chat, and on a project's page, a design now says if it is waiting, done, blocked or being changed. The words are the last line of the summary of the chat that saved it, such as "Waiting: the socket simulation, about 2:20 pm".
- When a design was saved after that line was written, the old line doesn't show.
- A design that no chat has saved shows only when it was last changed.
- A long line under a design now shows up to four lines. Press it to read the rest.

## Voice calls: your words are ready sooner, 2026-12-25

- On a machine without a GPU for speech, a call often turned your last sentence into words twice: once while you were still talking and once more after you stopped. Now it uses the first result when that one already had everything you said.
- In a test on a shared machine, the time from the moment the page sends your question to its words went from 3.2 s to 1.2 s in the middle case, and from 6.4 s to 6.1 s at worst (19 spoken questions).
- When someone else talks nearby after you stop, the call still listens a second time. With another person talking under you, 214 test tries had as many misheard words as before: 620 against 621.
- Not covered: tested with computer voices and recordings, not on a real call, and not with someone nearly as loud as you.

## Usage: a wrong reading no longer moves the run-out time, 2026-12-25

- An account sometimes sends a wrong weekly figure for a few minutes. The **Usage** page now leaves it out. Before, it could move the run-out time and the graph.
- **Left now** counts only the accounts you are signed in to. Before, it also counted one whose sign-in had ended.
- If the only accounts with room left are signed out, the page now says to sign in again.
- A reset or a run-out time now names its day unless it's today. Before, a time tomorrow showed only the hour.

## Pages open at their top, 2026-12-25

- Going from one page to another opened the new page partway down if you had scrolled the page before it. Each page now opens at its top.
- Back and Forward put you where you left each page.
- On a phone, the first tap on **Open** on a page an agent made did nothing. It now opens the page.
- Not checked yet: a real phone.

## Circuit boards are lighter in 3D, 2026-12-25

- A board in the **Real look** is now lighter. It used to come out too dark.
- The sharper picture from the ray tracer is as light as the look under it, so the board doesn't jump when it fades in.

## The chat says when an agent is summing up, 2026-12-25

- When a chat gets very long, its agent stops for a minute or two (nine at most) and writes itself a summary to carry on from. It reads nothing you send until that is done. The chat now says "is writing itself a summary, then carries on", and for how long. Before, it showed the agent's last step.
- The note under a message you send meanwhile says "the agent reads it when its summary is done".
- **Stop and send** and **Interrupt** are hidden while it sums up, because there is no step to cut short. **Stop** stays.
- It is in every language the app has.
- Not checked yet: a real phone.

## Circuit boards open in the Real look, 2026-12-25

- A board's 3D tab now opens in the **Real look** by itself when your Hive has the ray tracer. The plain view shows until the look is ready. The button turns it off and on, and your browser remembers which you chose.
- Without the ray tracer, **Real look** is still a button. Turn it on once and boards open that way until you turn it off.
- The ray tracer starts only when 4 GB of memory is free. Until then you see the normal 3D view.
- Some parts floated above the board or sank into it. They now sit where the board's file puts them.
- One folder of 3D part models can now serve all your boards. In your home folder, make tools/part-models, and in it a folder whose name ends in .3dshapes. Put STEP or WRL files there. A board that names one of those files but doesn't have it takes it from there. A part with no model anywhere is still a plain block.
- Not covered: two big boards opened at the same time, and a machine whose memory is nearly full.

## Questions from agents, on one card, 2026-12-25

- When an agent asks you something, the question now sits on a card above the message box with its answer buttons, once per chat. With several questions, **Next** shows the other ones.
- When an agent asks you to send a message it wrote, the ask now shows that message, with a **Copy** button for the words, the address and the subject.
- When an agent asks you to pay for a cart it filled, the ask now shows the shop and the total, with the same button as on the Orders page.
- When an agent posts the same approval twice, the older message now has a link, "Approve on the newer message", that takes you to the one with the button. It used to show nothing.
- A project's page starts with what is blocked on you, then what happened since you last looked. No update is listed twice.

## Usage gives one answer, 2026-12-25

- The top of the Usage page now says when your plans run out at this pace, and which one comes back first. The percent left stands once, under it.
- Each plan's reset time now comes from the same reading as its percent, so the page and the top bar agree.
- A ChatGPT limit that counts for one model is now named. When it's full, only that model is marked, not all of Codex.
- In Settings › Work tiers, pausing or resuming all work shows as one plain line under Recent changes. It used to show code.

## Smaller fixes, 2026-12-25

- In the panel beside a chat, the part about how the agent worked uses plain words: **How the agent worked**, **Decided without asking**, **Rules and checks**.
- **Share this result** is now right under **Copy link** in the menu by a chat's title. You had to scroll down to find it.
- Two jobs can no longer hold the sign-in to the same shop at once after a power cut leaves a half-written lock. A lock file that was left empty now clears itself after 10 seconds.
- **Today** and **Yesterday** on the front page now show or count every chat of the day. A project showed three and said nothing about the rest. It now has a button, such as "2 more chats". Chats in no project are listed last, under **Chats**.
- More boards open right away. The app keeps more finished drawings when the disk has room: up to a tenth of what is free, 16 GB at most. It used to keep 4 GB.
- In a document, click a cell of a finished table and type: the table stays drawn, and Tab and Enter move on to the next cell.
- In a document, open **Ask the Hive** with the keyboard and the cursor is in its text box, not on Send.
- Press **Done** on a comment and its pin leaves the schematic, the board or the 3D model straight away. The comment stays in the list under Done, and **Reopen** puts the pin back.
- When an agent posts a changed copy of a page or file you have open, a line above it says there is a newer version, with a **Show the latest** button. Your open page stays as it is.
- Press **Export as PDF** in a chat and a line now tells you to save it from the print window. If no window opens, **Download as text** beside it gives you a file. Before, nothing showed.
- An agent's progress line sometimes named a piece of a sum as if it were a file, such as "Running 31,2))". It now says "Running a program".
- In a table in a chat, words and prices stay whole. A price could break over two lines.
- A chat you save or share keeps its numbered steps as a list, and calls the agents The agent, or Agent A and Agent B, in place of their codes.
- Search Knowledge for a "url" or a "link" and the last two weeks' messages that give one come first.
- A changed board shows its 2D view sooner when the machine is busy writing to the disk.
- On a phone, the box to write in stays above the keyboard when the connection drops, and clear of the phone's own bar at the bottom edge.
- On a phone, two fingers now zoom the Lineage picture. They used to make it slide sideways.
- On a phone, an open note in Knowledge has its way back beside the menu button, not under it. Taps near the top of the note reach what you tap. Some went to the **Source** button.
- On a phone, every name in Settings shows in full. "Package logs" was cut to "Package l…".
- On Lineage, the card you see when you point at an agent no longer has the word "null" in it, and a long file name stays inside the panel.
- If you left your Hive's setup before the end and use an older desktop app, it reminds you once, a day later. Click the note to pick up where you left off.
- On a phone, a page's text now fades out as it scrolls up under the menu button. Lines used to run behind the button and stay half readable beside it.
- In a chat with several agents, each one keeps its letter while the page loads. "Agent C" could turn into "Agent A" a few seconds later. The first time you open a long chat on a device, it says "an agent" until the older messages are in.
- In Designs, a board saved in another folder after the design you see gets a line of its own: **Newer draft**. Press it to open that board.
- Close a circuit board and open it again within ten minutes, and it is there almost at once. Its 3D view still takes a few seconds.
- The app reads its log of moved projects once for all projects, not once for each. Other answers wait less.
- Not checked yet: a real phone.

## JLCPCB orders are paid in two steps, 2026-12-25

- This is in the module **jlc-cart**. After you approve an order, the Hive now makes it at JLCPCB first, unpaid, and stops at the payment page. A second run pays it. If that page looks different than expected, your approval still stands and your card has not been typed in.
- The Hive won't make the same order twice on one approval. After a run that got to JLC's **Submit Order**, it refuses to do that run again.
- The steps file of a practice walk can no longer be used to pay. `pay_steps.py` makes the right file from it.
- Not covered: tested on a stand-in shop. No agent has seen JLC's real payment page yet, so the example steps for it are guesses.

## The tutor's red ring says what went wrong, 2026-12-25

- On a whiteboard, the label beside a red ring now names the slip, like "left out the inner derivative" or "wrong sign". It used to ask often, like "what's missing here?".
- Tested on nine problems with a planted slip, twice each: 0 of 18 labels asked, against 10 of 18 before.
- A red ring round a lone minus sign now lies flat. When letters stood close on both sides, it came out tall and looked like a zero.
- Not covered: the wording was written from those same problems. The nightly tutor test checks it from tonight.

## A line at the top in a Claude sign-in's last week, 2026-12-25

- A Claude sign-in made with a code ends about four weeks later. In its last week, a line at the top of every page now says which day it ends. Press **Sign in again** there and the sign-in page opens. Your agents keep working while you do it.
- The notice on your computer about the same thing now opens that page too.
- In **Settings › Accounts**, **Sign in again** now stands beside the end date in that week.
- With the sandbox off, a wrong code could still answer "Signed in" while the old sign-in worked. Now it says the sign-in didn't go through.
- Not covered: tested with stand-in sign-ins, not with a real one at the end of its month.

## Installers retry downloads, fewer checks on your list, 2026-12-25

- The Windows and Mac installers now retry a download the server refuses for a moment, so one busy reply no longer stops the install.
- The Hive checks an ask on your list against what you put away at most once an hour while only agents are posting about it. When you write something, it still checks at once.

## Study call: a right line that takes a detour is left alone, 2026-12-25

- If you write a true line that isn't the answer yet, like "2 · (1 + 2 + ... + 40) = 40 · 41" when the sum is asked for, the tutor now waits for your next line. Before, it often circled the 2 in red.
- A factor that makes the line itself false, like F = 2ma, is still circled at once.
- Not covered: seen and fixed on one test board. Other odd but right lines weren't shown to go wrong before, so we can't say they are safer now. Tested on drawn boards, not on a real call.

## Menus show the saved choice, 2026-12-25

- A drop-down menu now shows your saved choice as soon as the page opens. Before, it could show the first choice on its list until the page refreshed. **Keep work moving** in Settings said "Every hour" on a Hive set to every 3 hours. The setting itself was always saved right.

## Study call: a right answer stays right when the call mishears you, 2026-12-25

- If the call mishears a number in your question and your board has the right one, the tutor now says what your board has and that it's right. Before, it sometimes said "not quite" and sent you to look for a slip that wasn't there.
- Not covered: tested with misheard questions put in as text and pictures of boards, not on a real call.

## Paused Kimi jobs and busy machines, 2026-12-25

- A Kimi job that a pause stops partway now carries on where it left off, instead of starting over.
- On a busy machine, agents and messages wait less while the Hive checks which jobs are still working.

## Best deal: the cheaper ones are named, 2026-12-25

- When you ask for the best deal on something new, the agent's answer is compared with its own search before it is sent. If a cheaper offer from the shop itself, or one many buyers rate well, is left out, the answer is held back until it's named. An offer whose page the shop wouldn't open counts too.
- The search opens eight product pages instead of six, starting with the cheapest from the shops themselves, rated or not.
- Staples' items were often counted as out of stock, because the search read the page before Staples had filled in its stock and sale prices. It now waits for them.
- Shipping counts. A pick at $19.97 plus $7.97 to ship is compared as $27.94, when the answer gives the shipping or the shop's list does.
- The answer has to name the shops the search tried and couldn't read, and can't say a shop refused when it was never tried.
- Not covered: an agent that posts without the check. Other shops are read as before.

## A file the browser can't save, 2026-12-25

- When the browser can't save files you attached but haven't sent, the line under them no longer says there is no room. It says "Your browser couldn't save these files", because a private window can refuse them too.

## Circuit boards in 3D without the yellow specks, 2026-12-24

- In a board's 3D view, copper no longer shines through the green as yellow specks and streaks.

## A moved project's board gets its ray-traced picture again, 2026-12-24

- **Real look** could stop drawing its ray-traced picture for good after you moved or renamed a board's project folder. It happened to boards with parts that have no 3D model. The picture now comes back by itself.

## Names instead of codes on Lineage and Hive, 2026-12-24

- On the **Hive** page, the lists of agents under Usage and History name each agent by the work it's on, such as "Budget's agent". On a computer, hover over the name to see its code.
- On **Lineage**, the panel beside the picture names agents the same way, and shows what they do and write in plain words.
- That panel now stays inside its edges. Before, a long conversation title pushed the Close button out of sight.
- The search box on Lineage finds an agent or a conversation by the name you see. Its code still works too. At computer size the box is wider, so its hint fits in English. In French, Italian, Spanish and Portuguese its last letters can still be cut.
- A dashed line on Lineage runs to every other conversation an agent posted in. The legend under the picture now says so.
- When an agent posts, a dot runs along the line to that conversation. Before, a post outside the agent's main conversation showed nothing.
- In the nine other languages, some lines on Lineage were half English. They are translated in full now.
- Not checked yet: a real phone.

## Every helper says what it is, 2026-12-24

- Each helper in the agent lists now says what it is: a subagent, a claude -p run, a codex run, a workflow or a cloud session. Next to it you see what started it, such as another subagent, a script or a terminal session.
- Agents that run without the sandbox can now give a self-contained job to a Claude Code session in the cloud, which works on an uploaded copy of one git repo. It's listed with the agent's other helpers, and says running until the agent marks it done.

## The app warns you before you lose an attached file, 2026-12-24

- If you close or reload the page while a file you attached is still being saved, or when the browser has no room for it, the browser asks you first. A line under the file tells you to keep the page open, or to send the file first. Apple phones may not ask, so look for the line there.
- If you send a message with a file while you're offline and the browser can't save the file, a line under the message says so. Keep the page open until the message is sent. If you reload before that, the browser asks you first.
- When you have the same conversation open in two tabs, both show the same attached files.
- A conversation with only an unsent file in it still says **Draft** in the list after a reload.

## Boards in 3D, drawn a part at a time, 2026-12-24

- A circuit board's 3D view can be ready sooner the first time you open it. The Hive keeps its drawing of each kind of part, so the next board with that part doesn't wait for it to be drawn again.
- This needs Kelvin, a free program that your Hive doesn't install for you. Without it, KiCad draws your boards as before.
- A board you have already opened in 3D keeps the drawing it has.

## A spoken question gets through when other people are talking, 2026-12-24

- On a call in the browser, your turn ended only when it got quiet. With people talking nearby it never did, so your question wasn't sent. The Hive now listens for your own voice and sends the question once you stop.
- This needs your voice saved with `phone enroll`. Without it, and in a quiet room, nothing changes. A question of a second or so can still be missed when others are talking; say a few more words.

## Turning the sandbox off clears the JLCPCB sign-in first, 2026-12-24

- When you turn the sandbox off, the Hive first deletes the JLCPCB sign-in it keeps and signs out the other browsers and phones. They may have to sign in to the app again. The browser you use stays signed in.
- If something can't be deleted, the sandbox stays on and the app says why.

## "How I want answers" reaches the chats you already have, 2026-12-24

- Change **How I want answers** in Settings and your older chats follow it from their next answer. Before, a chat kept the setting it began with, and nothing said so.
- Clearing the setting works in older chats too.

## Web app: a run you stop isn't a failure, and you can type straight away, 2026-12-24

- An agent you stop yourself no longer shows up as a crash ("exit -15") on the home page.
- On a computer, opening the home page or a chat puts the cursor in the message box, so your first words don't set off one-key shortcuts. This doesn't apply on a phone, or when you sign in through your own address with the signed box.
- Ctrl+K in an empty message box opens the quick switcher.
- **+** offers **Document** only when the library module is installed.
- **Archive** says where the thread goes, and the shortcuts window names the right settings section.
- With a keyboard you can see which theme button you're on, and a screen reader hears what the chat title panel is.

## Reminders come without the background service, 2026-12-24

- A reminder now comes on a Hive installed without its background service, a container for example. Before, the agent promised it and nothing came.
- If nothing on the machine can send reminders, the agent is told when it sets one, and it tells you instead of promising.

## A project's "Messages to you" leaves out closed questions, 2026-12-24

- On a project's page, "Messages to you" leaves out questions that are already closed. A message no longer opens with a note from the Hive itself.

## Boards: enclosures are listed, and notices that go when they are no longer true, 2026-12-24

- An enclosure made beside a board or inside its folder now shows as a design of its own, with its own picture and versions. Before, it was left out of the list.
- The notice "A newer copy of this design exists" goes away when that copy is no longer the newest.
- "Go back" stays up until the new copy is drawn, and then for another 15 seconds.
- "See what changed" isn't offered while those changes are already on the screen.
- "What changed" on a board counts only the real changes. When a script lays the copper areas again, they get new names, and those are folded into one line, "New area names", at the end of the list.
- A comment that an agent already answered says "Answered". Before, it kept saying "Not sent yet" if you had never pressed Send.
- The note under a board's 3D view that says how many parts are drawn as plain blocks now also counts the blocks the board's makers drew themselves (a model file named `BLOCK_...`).
- Not checked yet: a real phone, and two people commenting at the same moment.

## Pages an agent makes: buttons work, and dark mode is readable, 2026-12-24

- A page with a form, like "type a name, press Add", works inside the app. Before, the button did nothing. A form that tries to send what you typed to another site is still blocked.
- A page that follows your computer's dark mode no longer shows white text on white.

## Photo and file uploads don't hang any more, 2026-12-24

- When the connection hangs, an upload stops within about 90 seconds and says the connection dropped. Before, "Uploading…" could stay for many minutes.
- On a slow connection a file goes in smaller pieces, and a piece that got lost is sent again by itself. At 24 KB a second a 1.5 MB photo arrived in 2 minutes.
- Not checked yet: a real phone on a bad connection. It was tested in a desktop browser with the connection slowed down.

## Fixes in the extras, found by agents who tried them from the docs, 2026-12-24

- **reach** (v0.1.6): turning a connector on works on a Hive from the public installer. Before, its README and service only fit our own machine. When the Hive can't take a message, reach keeps it, tries again in order and tells the sender after three tries. A long answer is no longer sent twice when one piece fails.
- **video** (v0.1.6): animations that have ended no longer play again at every cut. `video stutters` now finds long freezes and low frame rates. The starter film comes out at 1920x1080.
- **fw** (v0.1.16): `fw setup` no longer stops at its last step on Python 3.12 and 3.13, and it asks for `uv` before the big download.
- **autoresearch** (v0.1.1): a change no longer counts as a gain because the machine got quieter, or because it moved or gutted a test. A try that looks like a gain is measured again beside the old best, which takes about as long again. In a config, `src/*.py` no longer includes subfolders. Write `src/**/*.py` for those.
- **lab** (v0.1.4): reading a model's activations while you steer it now gives the steered ones. Before, it gave the saved ones from the normal run. A layer number past the end is refused. Saved activations are computed again once.
- **server**, search by meaning (kb-dense) and **slack-door**: on a Hive that lives in a folder of your own account, their services now use the Hive's folder and not your home folder.

## A chat can read your Gmail, Drive and Calendar, 2026-12-24

- The panel beside a chat has a new switch, **Connected apps**. It's off until you turn it on, and only your own full sign-in sees it. Once it's on, an agent in that chat can look things up in the Gmail, Google Drive and Google Calendar connected to your Claude account, when your own message needs it. It only reads.
- You pick which login it reads from. One read uses about 12,000 tokens, plus what it reads. A chat with the switch off uses nothing.
- Turning it on ends the chat's share links. That chat can't be shared again, even after you turn it off.
- Codes, passwords and keys are taken out before an agent sees a mail or a file. The filter misses some. What an agent quotes stays in the chat, in your Slack copy if you use Slack, and in your backups. A mail can also hide orders for an agent.
- Not checked yet: a real Gmail, Drive or Calendar. It was tested on a made-up mailbox.

## Boards: a ruler, one list of versions, and a fuller list of changes, 2026-12-24

- The Board tab has a ruler (M). It snaps to the edges, corners and middles of pads, holes, tracks, poured copper and the board's outline, and shows the length before you put the second point down. Hold Shift to put a point anywhere. The rulers for Gerbers and chip layouts now snap the same way.
- When a board is kept in both its KiCad folder and its latest folder, its history lists the saves of both folders in one row of numbers. An open board goes over to the newer folder by itself and offers "See what changed".
- "See what changed" now also lists cut-outs, mask and paste, pad and via settings, copper areas and keep-outs, the layer stack, texts and drawings. When something can't be compared, it says what.
- A board whose sheets are in a subfolder is no longer always called a draft, and changes to those sheets show up right away.
- A comment stays on the version you typed it on, even if you step to another version before sending it.
- A schematic opens when one of its sheets is missing or can't be read. The other sheets are drawn, and that sheet's page says what is wrong.
- Changed drill holes, slots and thin tracks in Gerbers are found more reliably, and slotted holes are drawn as slots.
- On a phone, the comments list is taller, and the chat picker and Send share one row.
- In the Designs list, the copy of a block that a chip is built with now folds under the block itself instead of showing as a second design.
- Not checked yet: a real phone.

## Sending from a phone on a bad connection, 2026-12-24

- A message is no longer lost if your phone closes the app while it says "Sending…". It goes when you open the app again.
- If the Hive's answer gets lost on the way, your message isn't posted twice and a new conversation isn't started twice.
- When the connection hangs, a message says "Not sent" after 30 seconds and then goes by itself. The app opens with what it saved after 3 seconds.
- A photo you send with no connection goes by itself when you open the app online again.
- The app opens with no connection after your first visit. Before, it needed a second one.
- In Safari, the Enter that picks a Japanese, Chinese or Korean word no longer sends the message.

## Cost chart and project names on the home page, 2026-12-24

- The cost chart on an agent's page shows the time and cost under your pointer or finger, also while the agent runs.
- On a phone, the project names under Today and Yesterday on the home page are easier to tap.

## Work limits with only a ChatGPT sign-in, 2026-12-24

- On a Hive with only a ChatGPT sign-in, the work tiers' stop points now go by ChatGPT's own weekly use. Before, they stopped nothing there.
- If you sign out of Claude and keep ChatGPT, chats no longer say they reached their weekly limit because of the old Claude reading.

## Updates that are stopped partway, 2026-12-24

- An update that is stopped partway, by a restart or a full disk, no longer loses your settings. The next run puts them back and tells you. Until that run, up to 5 minutes later, the release's own settings are in force.

## Uninstalling the last Hive on Linux, 2026-12-24

- Removing the last Hive from a Linux machine now also removes the background service and admin command that all Hives there shared. Before, a small root service kept listening on the machine itself after the uninstall.

## One-year sign-in and install notes, 2026-12-24

- When Claude rejects a one-year sign-in, the Hive now tells you how to make a new one.
- The install notes now say to put HIVE_USER or HIVE_DIR just before sh in the install line, where they work. The install needs about 4 GB of disk with voice calls, 1.5 GB without.

## Parts that were missing from boards in 3D, 2026-12-24

- Boards in 3D no longer leave out a part whose 3D model can't be found. The Hive uses a model of the same name from the same project, or draws a plain block of the part's own size. The view says how many blocks it drew.
- Your board file isn't changed.

## Phone fixes, other languages, and Agents at once, 2026-12-24

- With the app in another language, messages, chat titles, project names and code now stay as they were written. The app translated single words in them.
- Arabic, Hebrew and other right-to-left text now reads from the right in messages, in chat titles and while you type.
- On a phone, Back now closes an open menu or a chat's search. It could leave the chat instead.
- Bar charts keep their labels on a phone. Tap a bar to read its name and value.
- "A newer version is ready" shows again. The app's default look hid it. On a phone it shows on the home page.
- The menu button no longer covers the title of the setup page on a phone.
- A run you stop now shows as stopped. It was shown as failed, with "exit -15".
- **Agents at once** in Settings now shows and saves the limit that really holds. A new Hive starts with 8, but the box looked empty. Leave it empty for no limit, even when the computer is overloaded.

## Extras need a signed release, 2026-12-24

- `hive module add NAME` now refuses an extra that has no signed release. All 13 extras in the public list have one, so nothing changes for them.
- You can still add an extra from a git URL. If it has no signed release, the Hive now says so when it adds it.
- `hive NAME ...` now runs an extra's own command, like `hive phone setup`. On a Hive in your own account, `phone setup` alone wasn't found.
- An extra can no longer put its own version of a few system commands, like `nice` or `pgrep`, in front of the real ones.

## Faster to open again, 2026-12-24

- Opening the dashboard again is faster. Your browser now keeps the older messages and run history, and only fetches what's new. On a Hive with 76,000 messages, a second visit read about 1 MB, down from 31 MB. Signing out deletes what it kept.
- The notes history opens without a wait. It shows what it had at the last visit and reads the newer changes behind it, so open it again to see those.

## The same circuit board routes the same on a slow or busy computer, 2026-12-24

- The board router stopped tidying up after one second at a time. On a slow or busy computer that cut it short, and the same board could come out routed differently. It now gets 30 seconds.
- Two computers, one about half as fast as the other, now make exactly the same file for three large test boards.
- A route that is stopped by its own time limit can still differ.

## The model's version in a chat, 2026-12-24

- The **This chat** panel now names the version of the model that really answered. It could show an older one, such as Sonnet 5.5 for a reply Sonnet 5.6 wrote.

## Files sent while offline, 2026-12-24

- A file you send while offline now shows "Not sent" right away, with Try again beside it. On a busy computer it could sit at "Uploading…" long after the upload had failed.
- If your browser is still saving that file, the message asks you to keep the page open until it's done.

## Tailscale on Windows and a Mac, 2026-12-24

- On Windows and a Mac, Settings now says where Tailscale has to go to open your Hive on your phone, or to give share links an address. It has to be installed in your Hive's own Linux system, and Settings gives you the commands to copy.
- Settings also says that a new address for share links can take up to 10 minutes to open for other people.
- The Windows and Mac commands haven't been tried on a real Windows PC or Mac yet.

## Tick off a board's parts, 2026-12-24

- The Parts tab of a board or a schematic has two boxes on each line, **Have it** and **Soldered**, to tick as the parts arrive and as you solder them.
- The boxes on the top line tick every part, or only the ones you filtered for. Undo puts back what was there.
- The ticks stay with the design. When a later save puts another part in that place, its tick goes.
- Your agents see the ticks with the design's comments.
- Not checked yet: a real phone.

## A phone you turn off stops getting notifications, 2026-12-24

- When you turn a phone off under Open on your phone, or untick it, its push notifications stop too. Your other devices keep theirs.
- If you tick that phone again, turn push on again on the phone itself.
- This was tested with a stand-in for Tailscale, not yet with a real phone.

## Boards open faster, 2026-12-24

- The app draws boards, schematics and 3D files before you open them, starting with the ones on your screen. One big board's 3D view took 29 seconds to open and now takes well under a second once it's drawn.
- It draws one at a time, gives way to your other work, and waits when memory is short.
- A design you open before its drawing is ready takes as long as it did before.
- The page itself loads faster: your browser keeps its files and fetches only the ones that changed.

## Voice recordings and small phone fixes, 2026-12-24

- A recording's card shows how long it is, its bars fill as it plays, and a click on them jumps to that point. The length used to read 0:00.
- A recording is listed as audio, no longer as video.
- On a phone, a recording's bars stop before the Open button, and the message box stays on one row while you record.
- On a phone, a long file name in a sentence wraps with the words around it, and the Latest button no longer covers half a line of text.
- On a computer, Back from a file you opened in a chat takes you to the page you came from, such as your search in Knowledge. The chat used to stay on screen.
- Not checked yet: a real phone or a real microphone.

## Stop lines and plan order, easier to set, 2026-12-24

- In Settings, Work tiers, every tier and every project has a **Stops at** menu on its own row. Pick a share of the week, such as 60%, or No stop. Before, a tier's stop was folded away under it, and a project had none in the list.
- A project that shares its tier shows that tier's stop. Pick one of its own and the project gets a tier of its own with that stop.
- A line at the top says what a stop does. Agents already at work carry on, and a sleeping agent still wakes when it gets a message.
- With two or more Claude plans, Settings, Accounts now also has **How your plans are used**: all at once, or one after another in the order you set. It was only on Hive > Usage.
- If a change is refused, the menu goes back to the stop that holds, and the reason is written under it.
- Giving a paused project a stop of its own used to start it again. Now it stays paused.
- Not checked yet: a real phone.

## Two Claude sign-ins ending the same week, 2026-12-24

- Each one keeps its own line on your list. One could hide the other, because the two lines read almost the same.

## Cases: round boards drawn as one arc open, 2026-12-24

- A round board opens when its outline was drawn as one full-circle arc in KiCad. It used to stop with "no closed outline".
- A round hole drawn that way is cut out of the board too.

## Share links with no domain, 2026-12-24

- You can now send someone a link to a page without owning a domain. Tailscale gives your links for anyone a free public address, and the person who opens one doesn't need Tailscale.
- It's off until you turn it on in Settings, Address for share links. You run one command yourself. Turn off ends the links at once.
- Only shared pages open there. This was tested with a stand-in for Tailscale, not yet with a real public address.
- Settings now also warns you if Tailscale has your whole app open to the internet by another path or port.

## Study calls: a line you're partly covering, 2026-12-24

- Ask "Is that right?" while your hand covers part of a line above the newest one, and the tutor now nearly always says what it can see is right so far: 30 of 32 test boards, against 27 before. The other times it asks you a question back.
- In those tests it never said yes to a part it couldn't see.

## Setup and Settings, 2026-12-24

- When you pressed Finish at the end of setup, the page could show the chat for a moment before the two jobs to try. It now goes straight to the jobs.
- A change in Settings could show the old value for up to 30 seconds. The app now reads it again at once.

## A smaller home page, 2026-12-24

- Home now shows Today and Yesterday. Each has your projects by name, with up to three short lines on what happened in each. A project's name opens its page.
- The full list of projects is folded under All projects.
- On a phone, each thing that waits on you is two lines. Tap one to read all of it and get its buttons.
- On a phone, an empty message box is one line. Tap it to get the other buttons.
- On a phone, a project's page has smaller text and shorter lists. Show more opens a list.

## Demo notes and typed words, 2026-12-24

- A demo Hive tells its guests again that the owner can read what they type.
- Words you typed into a document that was then moved or deleted are shown at its old address, with a button to copy them.

## Gerbers sent in a chat open as a board, 2026-12-24

- A Gerber zip in a chat now opens as the board in it, with its layers, from the top or the bottom. A zip with several boards gets a tab for each. One Gerber file by itself opens too.
- The label over the drawing says how many files are in the set and that nobody has checked them against a board. If a file stops before its end, the label says so and names it.
- You can comment on a Gerber zip. An agent can read the comment and answer it there.
- The Details panel can download the revision on the screen, an older one too.
- Big 3D files get a small picture once somebody has opened them.
- A design nobody has saved for a week says "not committed" instead of "in progress".
- If the app is busy when you open a design, it asks again by itself. The title used to keep the file name, and the marks on changed tabs could get lost.
- When a board's newest layout is in its latest folder, the Designs list shows that one and opens it. It used to show the older one in the kicad folder. The other one is under Other copies in Details.

## What a ChatGPT sign-in needs, 2026-12-24

- The ChatGPT sign-in now says two things before you start. Turn on device code login in ChatGPT's security settings first. Pictures need a paid ChatGPT plan.
- When an agent can't make a real picture because there is no ChatGPT sign-in, it says a paid plan is needed.

## Boards drawn like a photo, 2026-12-24

- **Real look** on a board's 3D tab can draw a ray-traced picture, with real shadows and reflections. It fades in when you stop turning the board and goes when you turn it again.
- It needs Ubuntu 26.04 on an x86_64 computer, a graphics card that does ray tracing in Vulkan, and a ray tracer you build once. The guide says how, under **Real look**. The build takes a few minutes and doesn't need root.
- Without those, or with the app's sandbox on, Real look stays as it was.

## Photos show on the whiteboard straight away, 2026-12-24

- A photo you add to the whiteboard shows up right away. In a browser that had only just opened, it could take most of a minute or not show at all.
- The photo is saved in your browser in the background. If that doesn't work, the page tells you to send the photo before you close it.

## Share links other people can open, 2026-12-24

- You can set up the address for share links from the app now. **Settings**, **Access from outside**, **Address for share links** shows the steps in Cloudflare and has a box for the two tags. It needs a Hive you already open through Cloudflare.
- Someone with a link can open that one page. The rest of your Hive stays behind your own sign-in.
- The app opens nothing by itself: you make the two applications in Cloudflare.
- Changing who can reach your Hive from outside no longer drops the address share links use.
- The steps are also in [the guide](https://github.com/ihsan-sa/hive/blob/v2/docs/tutorials/07-remote.md).

## Sharing settings keep your last choice, 2026-12-24

- Changing a sharing setting twice quickly keeps your last choice on the page. A slow answer to the first change could put the old choice back.
- On a phone, the headings that sort a table are taller and easier to press.

## Open your Hive on your phone with Tailscale, 2026-12-24

- You can set up your phone from the app now. **Settings**, **Devices and sign-in**, **Set up with Tailscale** shows the three steps: install Tailscale, run one command, and tick your phone. Then scan the QR code. It needs a Hive on a Linux computer or server.
- Only the devices you tick get in, and you can only tick your own. A ticked device can do everything in the app, so keep it locked. **Turn off** stops it at once.
- The app opens nothing by itself: you run the command.
- The steps are also in [the guide](https://github.com/ihsan-sa/hive/blob/v2/docs/tutorials/07-remote.md).

## Documents save while you type, 2026-12-24

- The document page also saves while you type without a pause, and as soon as you switch away from it. When the Hive can't be reached it keeps trying, and your words are saved once the Hive is back.

## A board's Gerbers beside its drawing, 2026-12-24

- A board now has a **Gerbers** tab. It draws the files a factory makes the board from, one layer at a time or as the finished board from the top or the bottom.
- The tab compares those files with the board as it is now. If the board changed after the files were saved, it says so and lists what differs. Press a difference to see it on the drawing.
- When no Gerbers are saved with a board, the tab shows the ones KiCad would make from it today.
- Press a pad or a track to see its part and its net. You can measure, search for a part, and comment, as on the board itself.
- A comment you close with Escape no longer comes back on the next drawing.

## Ask for a picture in the chat, 2026-12-24

- Ask for a picture ("draw me a fox in the snow") and one comes back in the chat. Then ask for a change to it. It's made on your own ChatGPT sign-in, which you add in Settings under Accounts, and it counts against that plan's limits.
- With no ChatGPT sign-in you get a simpler drawing, and one line saying why.
- With only a ChatGPT sign-in, chats no longer show "reached its weekly limit" when there was no limit, and agents can hand work to each other.
- A Hive with only a ChatGPT sign-in now says "everything here runs on your ChatGPT account". It used to say that only your own asks start.
- Agents on a ChatGPT sign-in can run commands again. The installer left out a program that Codex now needs, so they started and then stopped with nothing done. The next update adds it.

## A new chat you're writing stays open, 2026-12-24

- When you send a new chat and start another one right away, the second one stays open while you type. The app used to jump back to the first chat when its message had gone out.
- If you stay on the page and keep typing, those words go into the chat you just started.
- A message you send no longer shows twice for a moment.

## The last old words and old buttons are gone, 2026-12-24

- The app now says "project" in the last menus, tips and messages that still said "focus". A chat in no project is under **Chats**.
- Where full mode has ended, a **Sign in again** button sits beside the words. Some pages told you to press a button at the top of the page, and that button is gone.
- Settings keeps what you typed under **How I want answers** if full mode ends before it's saved.
- The history of your notes opens faster after a restart. If it can't be read, the page says so. Before, it could look empty.
- On a busy day the Machine page lists the first 8 running jobs and the first 4 waiting. **Show all** opens the rest.

## Incoming emails read better on a phone, 2026-12-24

- Mail: words no longer break in the middle on a phone when a sender puts hard spaces between them. Stacks of empty lines in an incoming email show as one.

## Closing a search keeps your place in the chat, 2026-12-24

- When you close a search inside a chat, you're back at the message you were reading. It used to jump to the newest one.
- Typing only spaces in the search box no longer moves the chat.

## The chat's title stays in view on a phone, 2026-12-24

- On a phone, the end of a long report no longer covers the chat's title and its buttons. The report's name line now goes behind them as you scroll.

## Labels stay off your handwriting, 2026-12-24

- When you put a photo of your work on a sheet and press Check, the tutor's words go in the margin beside the photo or under it. They used to land on top of your writing.
- A mark for something missing now sits at the line it's about. It used to jump to the photo's bottom corner.
- If you move or resize the photo after an answer, the words can still land on it.

## A week's notice before a Claude sign-in ends, 2026-12-24

- Settings shows the day each Claude account's sign-in ends. A week before that day you get one line on your list, so you can sign in again in time. The line goes away once you have.

## Put-away asks cost less to check, 2026-12-24

- When a new post lands in a chat, the Hive checks again whether an ask is one you already put away. It used to read all the older posts again each time. Now it reads only the ones that changed.

## A better count of the problems you saw first, 2026-12-24

- The Progress page counts the problems you ran into before the Hive did. It used to look for certain words and missed nearly all of them. Now a model reads each of your posts once. That costs about a cent a post at list price, or comes out of your plan. To turn it off, set `"noticed_a_day": 0` in `config.json`.
- The number will jump. Those problems were there before, and the old count missed them.

## Clearer words for a buy in progress, 2026-12-24

- The buying page has clear words for more moments of a buy: waiting for Link, checking out, ordered with the receipt still to come, and an order you should check with the shop.

## Maths jobs stop crowding each other, 2026-12-24

- Python maths in an agent's commands now uses one processor core unless the command asks for more. Before, every job tried to use all of them, and on a busy Hive the jobs slowed each other down.

## Documents in Safari, 2026-12-24

- In Safari, a click on a finished table or formula in a document opens its text again. Three quick clicks on a table's last row now show the row as chosen.

## The scoreboard reads less, 2026-12-24

- The scoreboard no longer reads old helper logs again on every run. On a big Hive a repeat run took 24 seconds and now takes 3.

## Fairer turns in the job line, 2026-12-24

- When many jobs wait, one agent with half of the running jobs no longer goes ahead of the others, even if its job has waited 3 hours.

## Boards and parts in a chat say which revision they are, 2026-12-24

- A board, schematic, 3D part, chip layout or simulation an agent sends in a chat now has a card with a small picture of it. The card says which revision it is, how old that is, and whether it is the newest.
- When it is an older one, a line over the drawing says so, and **Open the newest** and **What changed since** are beside it.
- 3D parts, chips and simulations say which revision last changed them.
- A 3D part with no name of its own goes by its file's name. Before, it could say "COMPOUND".
- Escape in the 3D view lets go of the picked part first. A net you pick on the board no longer dims the schematic.
- Not tried yet: Firefox, Safari, a real phone.

## One answer, one message, 2026-12-24

- An agent no longer sends its whole answer twice after a hint from the Hive that read like a refusal.
- When an agent saves a fact about you after it has answered, the note shows in the status lines beside the chat. It used to come as a second message.

## History fills in sooner after a restart, 2026-12-24

- History and the helper list fill in sooner after the app restarts. It keeps what it already read from the logs and reads only what is new.

## Scripts and your JLCPCB sign-in, 2026-12-24

- Once this Hive can sign in to JLCPCB, or keeps a sign-in there, every script an agent wants to run outside the sandbox comes to you, at every power level. A script never runs while the JLCPCB sign-in window is open.
- **Let models allow scripts**, under **Power and sandbox** in Settings, deletes the kept JLCPCB sign-ins and goes back to the level you picked. You can change it back there.

## Pages that hold still while agents run, 2026-12-24

- Agents, Timeline and the map keep their rows still while agents run, a row in History opens its chat wherever you tap it on a phone, and the "couldn't refresh" note goes away soon after the Hive is back.
- On a project page, the ⋯ menu stays in its place while a notice bar shows at the top.

## A board that looks real, 2026-12-24

- **Real look** in the 3D view of a board shows a dark board with one strong light, shadows, solder and metal that looks like metal. It is off until you press it.
- Not tried yet: a real phone.
- **Expand** fills the window again with a board, a 3D part, a chip or a web page. It had left boards, parts and chips blank and made web pages narrower.

## Safer file views, 2026-12-24

- The app's file, drawing, 3D, simulation and document views no longer show a file through a link an agent planted, or hang on a planted pipe.

## Finding the best deal answers sooner, 2026-12-24

- The search over every shop uses less memory: at most about 860 MB in our two test searches, down from about 1,400 MB. On a busy machine it could be stopped partway and lose every price it had read.
- The agent is now told to say it has started before it searches. If the full search is stopped or has to wait, it runs two smaller ones instead of joining the long line.
- `shop search --stores` also takes a shop's site or name, such as `amazon.ca`.
- The agent is now told to pick the lowest delivered price among offers it trusts. If it picks a dearer one, its first line has to give the cheaper price and the reason.
- The search now opens up to six product pages itself, in the same run: the cheapest well-rated ones and those with the most ratings (`--open`, 0 turns it off). The agent no longer waits in line a second time to check prices.
- The search also lists everything rated 4 stars or more by 300 or more buyers, cheapest first. It matches "ANC" with "noise cancelling" and "bluetooth" with "wireless", so known brands are no longer dropped for their wording.

## A usage graph, and the order your Claude plans are used in, 2026-12-24

- Hive > Usage has a graph near the top. Bars show the work done over time, one color for each Claude plan, and lines under them show how full each plan's week is. **Show as a table** lists the same figures in rows.
- With two or more Claude plans, you can pick how they are used, on the same page: all at once, or one after another in the order you set with the arrows. Before, only the command line could do that.
- Each plan says when it runs out at the pace of the last six hours, or how much will be left when its week starts again. A line at the top says the same for all your plans together.
- Work by the hour adds up right. The cost of a long turn used to land whole in the hour the turn ended. Now each hour gets its share.
- After this update the app reads its old logs once more. Until it is done, the page says it is still reading them and leaves the sums out.
- Not checked yet: a real phone.

## Answered messages no longer say they were missed, 2026-12-24

- A message no longer turns red with "Hasn't reached the agent" after it was answered. That could happen when two messages sent close together woke the same agent. The line while an agent wakes, and the quote on a sent message, now say the agent and not its code.

## Compare any two revisions of a design, 2026-12-24

- **Changes** on a board, a schematic or a chip layout compares any two revisions: side by side, with a slider, or drawn over each other. Added, removed and moved parts and tracks are listed, and a click goes to each one.
- 3D parts compare the same three ways, and show how much the size and the volume changed.
- A comment on a 3D part can sit on one spot of it.
- Not tried yet: Firefox, Safari, a real phone.

## Documents turn into finished text as you type, 2026-12-24

- The page where you write documents had three views: Write, Both and Preview. Now it's one page. You type Markdown and it turns into finished text as you go: headings, lists, links, tables, formulas and charts. Click a word or a line and its marks come back to edit.
- The file stays the plain Markdown you typed. **Show the Markdown text** in the ⋯ menu opens it as plain text.
- A click on a drawn table, formula or chart opens its text. Table cells can't be edited in place yet.
- Words typed just before you leave the page or close the tab are kept on your device when they couldn't be saved in time. They're back when you open the document again. Before, they could get lost.
- Not tried yet: Firefox, Safari, a real phone.

## Voice gives its memory back when idle, 2026-12-24

- Voice memos kept about 2 GB of memory in use all day. After 10 minutes without a memo the Hive now gives it back. The first memo after that takes 6 to 40 seconds longer.
- The cost figures on the **Agents** page stopped refreshing on a Hive with a lot of history, because counting them took longer than the 15 minutes it was allowed. The count now carries on from where it stopped, and a repeat took about half a minute in our check.

## The parts check reads a saved Digi-Key list, 2026-12-24

- `hive-dk-check --list PAGE.txt` reads a saved Digi-Key My Lists page and names each part with less stock than the list wants. Before, it could read only a cart.
- The job-letter checker no longer lists USD or CAD beside a pay figure as a skill to prove. The figure is still listed, and so is CAD the skill.

## The TV page shows events in words, 2026-12-24

- The Ledger, on the TV page and on its own page, listed many events under the program's internal names, more than a third of them in our check. Each event now has a sentence, in all ten languages. The housekeeping of the program that starts agents isn't listed any more; the log file still has it.
- A post on the TV page's Ledger takes two lines when it needs them. On one line its words were cut off in the middle.
- The TV page asked for a file that doesn't exist each time it opened. It doesn't now.

## Delivery dates for your own postal code, 2026-12-24

- When you looked up one item in a shop, the Hive took your postal code and never used it, so Amazon Canada showed delivery dates for somewhere else, up to two weeks late in our check. It now sets the place first and prints it beside the date. If it can't set the place, it says the dates are for another address.

## Boards, chips, 3D parts and simulations open in one kind of screen, 2026-12-23

- Boards, schematics, 3D parts, chip layouts (GDS and OASIS) and simulation results now open the same way: the name, revision and age on top, the views beside them, and the tools at the bottom.
- The Files panel of a chat lists that chat's designs with small pictures. **All projects**, in the menu on a design's name, lists every project's.
- The menu on a design's name also goes to the project's other designs, such as from a board to its enclosure.
- You can compare revisions of a chip or a simulation, and comment on a chip, a simulation or a 3D part. A board has a search for parts and nets.
- The small pictures are drawn the first time somebody looks, a few seconds each, and kept. One that takes too long to draw shows an icon instead.
- Not tried yet: Firefox, Safari, a real phone, and two people commenting on one design at the same moment.

## New chat on a project page joins the project, 2026-12-23

- With the signed message box, a chat you started from a project's page was left out of that project. It now goes in, also when you press **New chat** in the sidebar while a project is open.
- The project shows above the message box before you send. You can pick another one there, or none.
- Fixed with it: pressing **New chat** right after sending one no longer throws you back to the chat you just sent.

## Astra runs at the effort you pick, 2026-12-23

- When you pick an effort for an agent on Astra or another Codex model, the Hive now passes it to Codex. Before, it passed none, so Astra always ran at its lowest level, low.
- Codex models have one level above max, called ultra. An agent can ask for it. A Claude agent asked for ultra runs at max, because Claude has no ultra.
- With no effort picked, a Codex agent still runs at the model's own default. For Astra that is low.
- If a model doesn't offer the level you asked for, the agent runs at the nearest lower level the model does offer.
- A Claude agent held at a high effort that moves to Codex at a usage limit now runs Codex at that effort too. That uses your ChatGPT plan faster than before.
- Fixed the same day: the first agent asked for ultra ran at max. Codex rewrites its list of models each time it starts, and the Hive read that list at a moment when it was empty. The Hive now reads it again until it is whole.
- Tested with a stand-in for Codex and one real Astra call at ultra. Not yet: the app's effort menu stops at max, so only an agent can ask for ultra.

## One cost for today, and files that stay in their folder, 2026-12-23

- Hive > Usage shows one cost for today and one for this week, the same wherever it appears. Each counts all the work finished in that time, also by agents that started earlier. Tokens count the same way.
- After the app restarts, those costs show "…" until it has read its logs again. On a Hive with many logs that can take ten minutes or more.
- If an agent leaves a link in a project or in the notes that leads to a file somewhere else, the app no longer shows that file. A pipe left there no longer makes the app hang.
- Saving a file or a plan writes into the folder that was checked, even if someone swaps the folder during the save.
- One view isn't covered yet: the live view of a file still opens it after the check.
- After you wipe the knowledge base, search no longer shows lines from the wiped notes. If you had just searched for the same words, it could show them for up to two minutes.
- On a project's page, a long question with answer buttons no longer runs over the column beside it. It shows whole, and any other ask takes two lines.
- Running jobs and helpers now say CPU or GPU, where they said "processor" or "graphics card". Waiting jobs on the Machine page and in the Jobs list also say which one they are in line for.
- The top of a chat and the panel beside it now agree on what is waiting for you. An ask that has been closed leaves both, and a chat you just opened shows its own open asks right away instead of waiting for the half-hourly summary.
- On the TV page, a long agent name in the Agents box now ends in "…". Before, it was cut in the middle of a letter.

## Cases: old KiCad boards open, and the right screw for a 3.0 mm hole, 2026-12-23

- Boards saved by KiCad 4 or 5 now open. Before, some crashed the reader and others read as having no parts.
- A 3.0 mm mounting hole now gets an M3 screw. Before, it got an M2.5. Holes of 2.0, 2.5, 4.0, 5.0 and 6.0 mm change the same way.
- A script can give the size of your printer's bed, and the slicer now uses it too. A bed that isn't three sizes is refused before anything is built.
- The fit check no longer crashes when a part stands taller than the case, and a peg may stand in a mounting hole.
- More parts get their height from their 3D model, so a case you build again can come out a little different.
- Tested by opening 14 real boards and making four new cases. None of the four has been printed yet.

## A paused chat says Paused, and an ask shows once, 2026-12-23

- A chat you paused could open as "Waiting to start", with no Resume button, when the app was slow to read your pauses. It now says "Checking…" until it knows, then Paused with Resume. If a read fails, the app tries again by itself.
- On Needs you, a chat's own ask and the same to-do on its focus card are now one row, and the deadline stays on it. A to-do that covers several chats keeps its own row.
- In a paused project, every quiet track on its page now says Paused. It used to say Quiet.
- Warnings at the top, such as "Sign in again to Claude", are now one quiet line. They used to bring the old bar back over the page.
- The offline line, the phone's call page and the sign-in page now match the rest of the app. The browser's own bar follows light or dark.
- When your connection drops while a chat is open, the app says so at once, with the time and Try now. Before, that could take 40 seconds, and a plain line covered the page's heading meanwhile. When you're back online, the chat reconnects right away.
- Tested in a desktop browser at phone size, not yet on a real phone.

## Board routing says when another run won't help, 2026-12-23

- When two router runs in a row leave about as many connections open as the run before, the router says so. It tells the agent to move parts or change the crossing nets, and not to run it again.
- It follows a board through copies in neighboring folders and small part moves.
- Tested on the counts from nine real runs that got nowhere. Not yet seen in use on a new board.

## Prints with several colors from the command line, 2026-12-23

- A print with several colors can now start from the command line. Before, it could use only one AMS slot.
- Tested against a fake printer, not yet on a real print.

## Study call: someone in front of the board, 2026-12-23

- When a hand, an arm or a body hides part of a line, the tutor waits until it can see the whole line again before it says anything about it. Before, it could say "All correct" over an answer it could not see.
- Ask "is that right?" while you stand in the way, and it says which part it can see is right and what it can't see. If you are stuck, it still gives a nudge.
- Tested with a drawn figure in front of the board, not a real person: nothing said and no red mark on 44 covered pictures of correct boards, and all 10 slips still caught, one of them only at the picture 90 seconds later.

## The reviewer starts from a clean login folder, 2026-12-23

- With the sandbox on, the reviewer that approves an agent's steps now gets a fresh login folder with only your sign-in in it. So do the short Claude runs behind `hive asks` and `hive login`. Nothing an agent left in the shared folder runs there.
- If the account in a login folder changes, the Hive stops using that login for these runs and tells you. Run `hive login signin NAME` once to confirm the new account.
- An agent can no longer leave a file or a locked folder that stops other agents from starting.

## Study call: the tutor asks about a character it can't read, 2026-12-23
- When all that is wrong with a line is one character that a quick hand writes much like the right one (a 6 that looks like a 1), the tutor asks what it says instead of circling it in red. It never says which one is right. If it is a real slip, the red circle comes on the next picture.
- Tested on 60 correct boards in three hard-to-read hands: none got a wrong red mark, down from 4 with the version before. It asked about a character on 12 of them. It still caught 56 of 60 slips.
- A wiped board no longer draws a remark that the picture is blurry (0 of 12 wiped boards in the test).

## Compare two revisions of a board, 2026-12-23

- Press **Changes** on the bar over a board or schematic to see two revisions on one drawing: what went is red, what came is blue, and a list says each change in words. N and P step through them.
- Comments on a board, schematic or 3D model keep the revision they were made on, and the pin moves with its part. An agent's answer shows under the comment, and a fixed one says in which revision.

## Boards that follow the newest save, 2026-12-23

- Boards and schematics in the side panel now follow the newest save by themselves and keep your place. A bar shows the revision, how old it is and what changed.
- Step back through a board's older revisions with the arrows or the list, and press Back to newest to return.
- If a save can't be drawn yet, the last good drawing stays up and the bar says so.

## Whiteboard: the tutor circles just the part it means, 2026-12-23

- Circles the tutor draws on your whiteboard now go round just the part they mean, not the writing beside it.
- When something is missing, the circle goes on the empty spot where it belongs.

## A cleaner page for writing documents, 2026-12-23

- All the controls sit on one line above the document. Your text and the preview fill the rest of the window.
- Press Write, Both or Preview to choose what you see. The page remembers your choice, and the preview scrolls along with your text.
- Build PDF, Open PDF, Versions and the document's conversation are under ⋯.
- Documents over about 4 KB save again. Before, the page said Not saved.
- Press Enter in a list and the next item starts. Enter on an empty item ends the list.
- The preview follows the line you are typing, and Escape always closes the ⋯ menu.

## Smaller fixes, 2026-12-23

- Mail: a letter that waits for you can be approved or rejected there, without going to the Outbox. New mail shows up within about 10 seconds.
- Mail: words between *stars* in an incoming email show as bold, and its lines run on normally. A link shows as its address in brackets and can't be clicked.
- A paused chat says Paused everywhere, also when an agent is due to start in it. Its project used to say Working.
- When an agent hands its work to another one, the receipt under your message follows it to the agent that got it.
- The quote above the message box no longer names an agent by its code, and a message that couldn't be sent keeps the words you quoted.
- A question with options lists them once, not twice.
- On a phone, the round menu button no longer covers the way back in Mail and Knowledge.
- JLCPCB: the sign-in window notices when you are signed in to the cart. It could keep asking you to sign in.
- An agent that sets a card for you which points to "the asks above" is now told to write what you should do on the card itself.
- Stopping a job that waits for the graphics card no longer makes the first job in the line lose its place.
- The Hive's own Claude runs outside the sandbox no longer start tool servers or shell files an agent left in the login folder.
- With the sandbox on, signing in from the app, its check that you're signed in and the Design window no longer run anything an agent left in the login folder. If a login ends up holding another account's sign-in, the app says so and asks you to sign in again.
- The panel under a chat's ⋯ is gone. This chat, the panel beside the messages, has all of it: the whole summary, who is working with Interrupt and Stop, the jobs and the side chats.
- Agents start sooner: checks on waiting work no longer hold up the starter.
- In a chat's side panel, Show goes to the message that asks you something, not to an older one of yours.
- On a phone, tapping an agent's name in that panel opens the agent's page. It used to open underneath the panel.
- With an agent's page open over a panel, Escape or Back closes the agent's page and leaves the panel. Some panels used to close with it.
- Files: the number on a box you draw on a page now sits on blank paper beside it, not over the line above.
- On a phone, the dates under the chart on an agent's page no longer print over each other.
- A step for you that ends in "and tell me", such as "Plug in the board and tell me", now shows a Done button beside the box to write in.
- Your Inbox leaves out reminders agents set for themselves.
- Plugging in a board: if you press Run self-test again right after a failed one, it now runs. The press used to be lost sometimes.
- In a file's preview, All files now opens the full list.
- On a phone, searching inside a chat no longer runs past the edge of the screen, and messages no longer show through the line that counts the matches.
- More phone fixes: the Menu button no longer sits on the chat list's title, the round buttons no longer cover the Reconnecting line and its Try now, a project page no longer slides sideways, its … menu opens as a normal sheet, and the filters on Agents fit the screen. Later and Not needed are icons in the comment panel.
- Quotes and replies shown above the message box are cut between words, and are shorter on a phone. The box for how you want answers in Settings is taller.
- Times say "2h ago", not "1.8h ago".
- A paused chat with an agent still working now says so at its top, as its row in the list does.
- When Claude Code can't start an agent, your Hive tries again after a minute and tells you only if that fails too. Before, a short hiccup sent you two messages.
- An agent whose memory of a long chat keeps filling up right after it is shortened now carries on with more room. It used to stop the same way again.
- A step that waits on you keeps its wording unless something about it changed. It used to be reworded after any new message in its chat, so it could look like a new step.
- Buying: the recording of a checkout is less likely to be deleted by mistake. The grey example number in an empty card field could be misread as a real card number, which deletes the recording.
- Order cards your agents make now show up on the Orders page. Before, an agent could say a card was waiting there while the page stayed empty.
- On a very busy machine, one slow safety check no longer reads as "No agent can start: the sandbox doesn't work". The Hive tries again each minute and, if it stays slow, says the machine is too busy.
- The Machine page now has graphs of processor, memory and disk use over the last hour, day or week, and of the graphics card if it's an NVIDIA one. They fill in from the day you update.
- It also lists the other computers your Hive has been told about: whether each is on, and what is running there. With only one computer, that is the one you see.
- A step an agent needs from you now stays on your list and in the chat's side panel until you answer it, also while an agent is working there, and the chat's heading says Needs you. Before, any message of yours in that chat took it off, and when an agent asked for two things in a row the first one disappeared.
- Every running job and helper now says which computer it is on, whether it uses the graphics card or the processor or is waiting for the card, and its project if it has one. You see it in a chat's side panel, on the agent's page, on the Machine page and on the Jobs page.
- On a study sheet, the tutor points at a gap with a small caret when something is missing inside a line. A small circle on empty paper beside a line becomes the same caret, so it no longer reads as a zero.
- A run on another of your computers now shows in its chat too, with whether it uses the graphics card or the processor, and its project. A job's project is no longer taken from where its script is kept.
- A project's page sits in a narrower column in the middle of a wide screen. It used to run across the whole page.
- The Quoting line above the message box is as wide as the box. It used to start at the edge of the page.

## Comments on boards and 3D models on a phone, 2026-12-23

- On a phone, the box for a comment on a board or schematic no longer covers the area you just drew. It opens above or below it, and the drawing moves when there isn't room for both.
- The hints there now say what a finger does, such as tap a part or use two fingers to move, instead of naming keys and mouse buttons a phone doesn't have. On a computer they read as before.
- Tested in a browser set up as a phone, not on a real one.

## Smaller fixes, 2026-12-22

- Waiting for a message no longer misses one posted while the wait was still starting, and the check of a just-saved file now says when it ran out of time instead of staying silent.
- When an agent has to be replaced, the new one is now told which of your requests the old one was working on, so those chats no longer go quiet.
- When an agent's next step waits on a check, a long check is no longer cut short, so the agent isn't started again too early.
- Adding a module now points out notes that still say it isn't installed.

## Fewer sign-outs, 2026-12-22

- A Hive that was cut off while renewing its Claude login now clears the leftover lock itself. Before, its agents could stay signed out.
- Stopping an agent while Claude renews your sign-in no longer signs your Hive out, also when the agent runs without the sandbox.
- Failure reports now say which kind of sign-in problem it was, such as a login that expired, was revoked or could not be saved, and a login that could not be saved no longer tells you to sign in again.

## Feed watch and push alerts say more, 2026-12-22

- In the reach module (v0.1.5), `watch` on a page of listings now reports each new one with its title and price, and no longer reports menus, headers or counts that only changed number.
- Push alerts from a newly set up key name the chat and show the start of the reply, encrypted to each browser, and a tap opens that chat. A key you already have keeps the short fixed line, and `"pings": "short"` keeps it for a new one.
- Tested with the module's own tests and fake push servers, not with a real phone.

## Finished things leave the page by themselves, 2026-12-22

- Orders, Mail and Outbox no longer mix what is over with what waits for you. An order nobody placed closes after 10 days, or 2 days after the day it was needed, and says "not ordered". One that arrived closes after 7 days. Refused and dropped letters leave Mail, and the Outbox keeps them, with the reason, in a closed "Finished" row.
- An Inbox message about something that has since been closed now says "no longer needs you".
- Connectors you never set up sit in a closed row, "Not connected", in Settings. Opening it still shows how to set one up.
- Several buttons and labels for things that were never built are gone, and so is the previous version of the app at `/old`.

## Smaller fixes, 2026-12-21

- The agent sandbox now mounts the Nix store, a first step towards running the Hive on NixOS. NixOS itself is not supported yet.

## Comments on boards, schematics and 3D models work again, 2026-12-21

- On a KiCad board, the Comment button on a part's or net's card did nothing when you clicked it with a mouse. It works now, and nets, traces and areas you drag over can be commented on too, not only parts. The comment box has the same keys as every other file, on boards, schematics and 3D models: Enter adds the comment, Ctrl+Enter sends all of them to the agent, and Escape closes only the box. The chat shows one line, "Comments on ... sent". If a comment can't be saved, the box says so and keeps your words. Tested with real mouse presses and keys in a desktop browser, and at phone width for boards, but not with a finger on a phone.

## Buying: check a Digi-Key list before you upload it, 2026-12-21

- `hive-dk-check LIST.csv`, new in the buy module, reads a Digi-Key parts list and flags lines Digi-Key would likely refuse: full-reel numbers, incomplete numbers, lines with only a maker's part number, bad quantities and parts noted as obsolete. After an upload, `hive-dk-check --cart CART.txt` lists each refused line of a saved cart page with its reason. It works offline and doesn't look up stock or prices, and the cart reader has been checked against one real cart.

## Study call: the tutor rings the wrong side of a short formula, 2026-12-18

- When the study tutor rings a mistake in red, it now says where the wrong symbols start and end, instead of giving a centre and a width. On a short formula such as "P = I · R", where only "I · R" is wrong, it used to centre its ring on the whole line. Now it more often finds where the wrong side starts. Tests used 5 boards with a planted slip, each seen 6 times through a simulated camera and once as a clean print. On "P = I · R" the ring went round "I · R" alone in 5 of 7 runs, up from 3. One of the 30 camera draws had a first mark covering 90% or more of the line, down from 2. The tutor caught 29 of the 30 slips and all 5 in print, and its first mark landed on the wrong term every time it caught one. It raised no false alarm on the boards with no slip. One change to note: on a wrong minus sign, the ring now often takes in the sign and the term after it, not the sign alone.

## Study call: the tutor's red ring hugs what it marks, 2026-12-18

- When the study tutor rings a mistake in red, the ring is now drawn in to the writing inside it before it reaches your screen, as its underlines already were. Before, its rings often ran a few pixels loose, or wide round a short term. The ring only ever gets smaller, and one with no writing inside stays where the tutor put it. Tests used 5 boards with a planted slip, each seen 6 times through a simulated camera. The fit trimmed 19 of the 42 red rings. The tutor caught all 30 slips, raised no false alarm on the boards with no slip, and put its first mark on the wrong term all 30 times. One limit remains: on the short formula "P = I · R", the tutor sometimes centres its ring on the whole line, which already fits inside it, so there is nothing to trim. That happened in 2 of the 30 draws.

## Study call: the tutor points at a slip as soon as it's sure, 2026-12-18

- When the study tutor is sure a finished line is wrong, it now marks it on that frame. Before, it sometimes waited for your answer to show the slip, or in case you fixed it yourself, so you had already built on the mistake by the time it spoke. Its red ring also stays round the wrong symbols when its spoken hint points to the whole line or step. Before, a hint like "check the division on your last line" pulled the ring out to an underline of the whole line. Tests used 5 boards with a planted slip, each seen 3 times through a simulated camera on fresh draws. The tutor caught all 15 slips, up from 13. None of its first marks covered 90% or more of the line, down from 3, and all 15 were on the wrong term. It raised no false alarm on the 5 boards with no slip. One limit remains: on a very short formula such as "P = I · R", the ring round "I · R" can still be wide enough to take in the whole line.

## Study call: the tutor rings the wrong term, not the whole line, 2026-12-18

- When the study tutor marks a slip in red, the ring, box or underline now goes round the part that's wrong instead of the whole line. That might be a "2k", a minus sign, or the wrong side of a formula. The tutor now places its marks in pixels of the camera frame, which it does more accurately than in fractions of the frame. Tests used 5 boards with a planted slip, each seen 3 times through a simulated camera. The first red mark covered 90% or more of the line in 2 of the 15 draws, down from 6, and the middle mark covered 39% of the line instead of 76%. It landed on the wrong term all 15 times, up from 14. It still caught every slip and raised no false alarm on the 5 boards with no slip.

## Study call: the tutor's own working stays off the card, 2026-12-18

- When the study tutor checks your work, it now keeps its own arithmetic to itself. Before, in 2 of 140 test problems, it put its whole check on your screen ("Check: 2π × 10³ × 10⁻⁶ = 0.006283 ... ≈ 159.2 Ω. Correct, with the right unit.") instead of a short "That's right." A card that works out your result and grades it is now kept in the tutor's private notes. A wrong-step call ("18/9 is 2, not 3"), a short tick ("Six volts, correct.") and a prompt at a slip ("18 ÷ 9 = ?") still show. If you ask "Is that right?" and the check is all it has, you still get it, so a question never goes unanswered. In 30 camera tests no check reached the screen, the tutor still caught 14 of 15 slips, and it raised no false alarms.

## Study call: asked twice, the tutor answers short and keeps the number back, 2026-12-18

- Ask the study tutor "Is that right?" a second time about the same answer and it now gives the same call again, short: "Yes, it's right", or "Still not quite" plus one new way to check that step, such as multiplying your answer back. It never gives the step's result, even inside a hint. Before, a second answer about a wrong number ran to about 20 words, and once it worked the division out for you. In tests with 36 wrong answers and 36 right ones, each asked about twice, 32 of the 36 wrong-answer replies came in 15 words or fewer, none gave the number away, and all 36 right answers were called right again in three words. Those second answers start about 0.9 seconds after you ask.

## Study call: the tutor always answers when you ask, 2026-12-18

- Ask the study tutor "Is that right?" or read out your answer, and it now always answers aloud, even if it has just said "yes" or has just taken back a wrong call of its own. Before, it sometimes kept quiet so as not to repeat itself, and the question went unanswered. While you work without speaking, it still stays quiet unless it sees a slip. In tests that replay that moment, it answered both the question and the read-out in 18 of 18 tries, up from 8 of 9.
- Before it answers, the tutor now works out the right value and which part of your step goes wrong, and only then speaks. Speaking first had sent it hinting at parts you had right, such as a unit prefix. In tests with 72 answers read out four ways, it called all 36 wrong answers off and all 36 right answers right, never gave the number away, and hinted at a unit that was already right 0 times in 12, down from 2. Its first words now come about 1.2 seconds after you stop talking, about half a second later than before.
- A longer answer to your question is now said aloud instead of going quietly to the card.

## Study call: the tutor tells you plainly if your answer is right, 2026-12-18

- Ask the study tutor "Is that right?" or read out your answer, and it now says "Yes" or "Not quite" first, instead of only "check that again". When it's off, the tutor works out which part of the step goes wrong (the arithmetic, a sign, a unit, the setup) and sends you to that part alone. It no longer hints at a part you got right, such as a unit prefix, and it still leaves the number for you to find. In tests with 72 answers read out four ways ("I wrote 3 kilohms", "Three", "I got 3k", "three kilo homes"), it called 36 of 36 wrong answers off and 35 of 36 right answers right, and never gave the number away. Hints about a unit that was already right fell from about 9 in 12 to 2 in 12.

## Study call: the tutor's underlines sit under the words, 2026-12-18

- When the study tutor underlines a line of your writing, the line now runs just under that writing instead of through it or off past its end. The call finds the ink in the frame the tutor looked at and moves the tutor's line to the bottom of the nearest written line, from the first word it touches to the last. When the camera sees the board turned, the line slopes with the writing. In tests on ten boards, printed and photographed, it sits right on nine, up from five. If the frame can't be read, the tutor's own line is kept.

## Study call: fewer repeats, and a chat box to type to the tutor, 2026-12-17

- The study tutor no longer answers its own voice. When the speaker's sound came back through the mic, the call took it as you cutting in, stopped the tutor and handed its own words back to it, so it said the same thing again. A turn that starts while the tutor is talking and is mostly its own spoken words is now dropped. Answers of one or two words always get through.
- While the tutor talks, cutting in needs about a third of a second of voice, so a short burst of echo no longer stops it mid-line. The first word you say when you cut in is kept.
- Each look shows the tutor its last few lines and asks it to move on rather than say them again in other words. Only a clear ask to repeat, such as "say that again", "pardon" or "what was that", lets it repeat a line.
- If an echo of the tutor's voice cut it off mid-line, the tutor now says that line again once, whole, instead of going quiet. A cut-in that gives no words, or that the voice check finds isn't you, does the same.
- An echo of only a word or two, heard just as the tutor was cut off, is now dropped too when its words come from the line the tutor was saying, in the same order. "Wait", "hold on" and "which line?" still get through.
- A short echo that the call hears as other words ("The Sun." for "the sum") is now caught by its sound: the turn is compared with the tutor's own audio for the line it cut off, before any words are made of it. In tests this catches about two in three half-second echoes, up from one in three, and never drops you cutting in.
- A short echo that slips past that sound check is now also caught by its words. A word that sounds like one in the line it cut off counts as that word ("The Sun." for "the sum", "the hole board", "2." for "two"). The recogniser's stock phrases for a clip it can't make out ("Thank you.", "Thanks for watching!", subtitle credits) are set aside first, so a cut-in that is only "thank you" hears the line again. With both checks, tests catch about four in five half-second echoes, and still never drop you cutting in ("Some what?", "Right, which one?", "Bye.").
- When nobody asked, the tutor no longer tacks a step it has just given onto a new line: "Good, that's right; now divide it by z squared", said after that step, now shows as "Good, that's right." A new step, or one you asked for, still comes through whole.
- A power on the tutor's card such as 10^-6 now shows the whole exponent raised. Before, only the minus sign was raised.
- A Chat button in the study call's bar opens what was said, with a text box under it. Type and press Enter to send it to the tutor, which takes typed words exactly as written. Escape closes it.

## Smaller fixes, 2026-12-17

- Agents must again wait at least an hour before a conditional reminder checks their own job.

## Smaller fixes, 2026-12-16

- The whiteboard tutor guide now calls for one red ring at most across a whole submission and no extra hint in chat when you send work without a question.
- The tutor guide now tells tutors to leave off the chat card when marking work or giving a hint on the whiteboard.
- Progress counts a stopped run as limited when the same session resumes after a usage hold.

## Try a spend request before sending it: buy ask --check, 2026-12-16

- buy: `ask --check` runs every refusal a real ask makes (caps, the month's spend, the shops file, quote age, walked steps, totals) and stops before Link. It prints the request it would make (exit 0), the refusal (exit 1) or the shop choice it would post (exit 7). Nothing is asked, posted or recorded, so you can run it on the day's shops file before the real ask.

## A real buy needs a fresh dry walk of its checkout steps, 2026-12-16

- buy: `requote` now stamps each shop it re-reads cleanly with `walked`: a hash of its steps file, the total read and the day. A real `ask` for a shop that has `steps` is refused before Link if the steps file was never walked, is missing, changed after the walk, or if the shop's `total` or `quoted` day isn't the one the walk read. The refusal names the requote to run. Without this, an approved Link card could be used on a checkout the steps no longer reach, or on a total someone typed in, and end in a cancel. Shops quoted by hand (no `steps`) and test asks are not affected.
- If you run an older Hive: a shops file re-quoted before this release has no `walked` stamp. Run `buy requote` on it once before the next real ask.

## A shared cart's other items no longer mark an order out of stock, 2026-12-16

- buy: a re-quote's dry run reads stock words only from the order's own item when its steps file names that item's block in `stock_in`. A part out of stock on another file in the same JLCPCB cart no longer makes this order read "out of stock". Where nothing matches, such as a checkout page that lists only the ticked items, the whole page is read as before.
- jlc-cart: the example checkout steps carry `stock_in` for the cart item. Put your own file name in it, as in its `expect` lines.

## The study call keeps the board clear, 2026-12-14

- In a study call the tutor's words sit in a band above the picture of your board, and the buttons sit in a band below it, so nothing covers what you wrote.
- The frames the tutor marked line up beside the picture (under it when the iPad is upright), each with the words of its label and how long ago it was. Until the tutor marks one, the picture has the whole width.
- The mode button opens a small menu: Voice, Card only or Silent, each with a line saying what it does. It works with a finger, a mouse or the keys.
- The bar is Look now, Mute, Camera and End, each with an icon. Mute turns into Unmute and back.
- Before the call starts, the advice ("Keep the whole board inside the frame") and Cancel / Start sit under the picture, not on it.
- The chat behind the call holds still while the call is open, and scrolls again when you end it.
- If the call can't start (no tutor free, say), the reason shows in the card in plain text, not in the "Looks good" green, and Close is right there in the bar with the focus on it.
- On a computer the call covers the whole window: a thin strip of the page no longer shows down its right edge.

## A quoted tutor reply reads as a card, 2026-12-14

- When you quote one of Hive's replies to ask about it, the quote shows as a small card: who said it and when, then the first three lines of what they said. Where the tutor drew, the card shows a small pen mark with "ink" instead of the word in brackets.
- Quoting your own message works the same way, and in your own bubble the card stands out from the bubble.
- Ordinary quotes, code quotes and quotes in notes look as they did.
- A long quote shows its first three lines with "Show more" under it. Tap it to read the whole quote, and "Show less" to fold it again. A short quote has no button.
- Notes you type as "> Lecture, 10:30:" also read as a card, and with Show more none of your lines is hidden.
- "(ink)" inside code stays as you typed it.

## The chat's status line stays clear of what you scroll, 2026-12-14

- When a chat shows where it stands under its title ("Waiting on others · the brief"), the messages you scroll up now fade out just under that line, the way they fade into the box you type in. Before, a scrolled line ran hard against the status words and could look like part of them, or show with its letters cut off.
- At the top of a chat nothing moves: the first message still starts a little below the title.

## The answer card finds a clear spot, 2026-12-14

- The tutor's answer card no longer covers the notes it just wrote. When the problem fills the top of the page and the notes sit at the bottom, the card goes beside or above the notes. If nothing on the page is clear, it folds into its tab, and the tab opens it where it covers the least.
- It also stays off your own writing and off an earlier answer's notes where it can, and it goes back to where it was last time instead of jumping as the paper scrolls.

## Smaller fixes, 2026-12-14

- When the Hive is out of reach, the Reconnecting line now has a faint shade and darker words, so it stands out from the page, and on a wide screen the sidebar button sits inside the line instead of across its edge.
- When a task leaves an agent a choice that's easy to change later, it makes the choice without asking you and lists it in its result on a `Decided:` line.
- Agents that answer on your sheet now keep their words to a short card of two sentences, with the steps written on the board.

## Smaller fixes, 2026-12-13

- When the Hive is out of reach, the Reconnecting line says in plain words what didn't load ("The conversations didn't load: no answer."), and on a phone it still shows what time the screen is from.
- Share this result starts with Include pictures ticked, keeps Cancel and Save in view on a phone, and no longer says the page is one file when you pick a link.
- When an agent needs a decision from you, it posts its result first, then one short question with the options.
- Signed out in the new look, a chat no longer brings back the old top bar with its logo, tabs and status. One quiet line says "Your sign-in has run out." with a Sign in again button, as the Reconnecting line does.
- On the whiteboard, when the Hive circles something you wrote, the ring goes round it through the gaps between your letters instead of cutting through the letter before it or the line above.
- The Hive's written notes go beside or below a photo you dropped on the Write page instead of on top of the question in it. Rings, arrows and ticks still go on the photo, and a photo dropped after the answer moves nothing.
- When the Hive writes on a sheet the chat doesn't have, it draws a blank sheet with its marks instead of a "No sheet" card.
- A Greek name with an index, like ω_n or τ_load, draws with a small index below the letter, as Latin names already did.
- On a phone, the menu for a selection on the whiteboard opens below the selection when there's no room above, so Copy, Colour and Delete can be tapped.
- Settings › Share links lists every share link you've made, from every chat and from pages shared outside a chat, with who may open it and how often it was opened. Each has Copy and Turn off, a chat link can be updated to the chat as it is now at the same address, and Turn off all ends every link at once after asking.

## The whiteboard holds still and opens where you left off, 2026-12-13

- Closing the whiteboard and opening it again brings you back to where you were, at the same zoom. If you wrote somewhere that view no longer shows, it opens at your latest writing instead of the top of the sheet.
- Zooming no longer throws the view somewhere else. The paper stays under your fingers through a pinch, also when the header changes size mid-pinch, the iPad is turned, or the board is still sliding to new ink when you start the pinch.
- The tutor's notes land where they were aimed, also when their maths finishes drawing a moment later.
- Chats hold still: a new message, a reply still being written, maths or an ink card drawn late, a picture, or the keyboard opening no longer moves what you are reading, and a swipe on the iPad is no longer thrown back.
- The study call follows your Aa text size.
- On the Write page, the tutor's answer card opens just under the header on every screen, and on a phone it no longer covers the tutor's buttons. Those buttons and the card's × are finger-sized on touch screens, and a tapped tool on the iPad no longer stays grey as if it were chosen.
- The answer card keeps off the tutor's own notes in that answer, not just off the printed problem.
- The tutor's arrows bend round your writing instead of running through it.

## The study page on a phone shows the whole problem and every help, 2026-12-13

- On a phone, the Write page no longer opens with the problem's first line hidden under the header.
- Phones now keep Show me with the other helps; the row of helps scrolls sideways.
- During a study call the page behind it stays still, and the card with what was said is solid, so the tutor's card doesn't show through it.
- Quoting a tutor's reply quotes its words and says (ink) for its marks, not the raw lines that draw them.

## A chat's title menu opens on top, and Share opens at its top, 2026-12-13

- In a chat, the menu that opens from the title no longer slides under the messages. Before, the name line of the top message covered the menu's first line, and on a phone the ≡ button and that name line showed over the dimmed page.
- On a phone, Share opens at its top, with its title in view. Before, it opened scrolled partway down.
- The title menu no longer shows "Stop the agents here… not built yet". It comes back once it works.

## The study call's tutor says each thing once, 2026-12-13

- In a study call, the tutor no longer keeps saying the same thing. Each time it looks, it says at most one sentence and shows at most one card. It drops a line that says much the same as one it already said, unless you ask it to say that again. When you ask it something, you always get an answer.
- The tutor's card now holds only the maths, written as formulas, and no longer repeats in writing what it just said. When it speaks, it says the maths in words, so the voice doesn't read out symbols.
- When you ask again about the same spot, the tutor's hint climbs, as a tutor's would: first a question that points at the slip, then the piece you're missing (a rule, the value of a term, or the first step) and a question about the next step. On graded work it still never gives the answer.
- Maths the tutor writes with symbols such as ∂P/∂y or x² now shows as a formula too, not as plain text.
- On a test board, 9 of the tutor's 18 lines repeated an earlier one before; now it's 1 in 12, and no card shows raw maths. It was also tested on a second board, a Green's theorem problem.

## Reconnecting says what you see and when, 2026-12-13

- While the Hive is reconnecting, the band at the top of the new look now says how old the page is ("What you see is from 8:12 AM.") and that it is trying again every few seconds, and that your typing is kept.
- A message that couldn't be sent because there was no connection goes again by itself once you're back online. If the Hive then turns it down, the message now says so and shows Try again. Before, it kept saying "It goes by itself when you're back online", but it never went.
- The Share page's notes and buttons are now in all ten languages, not only English.
- The reconnecting band in the new look also names the read that got no answer (for example "The conversations read got no answer."), as the old band did. It shows on wide screens.
- In a study call, the tutor's card now draws its maths as formulas, as the chat does, instead of showing raw `$\frac{...}$` text. Tapping the card still opens the history.

## A shared page can ask a small model, 2026-12-13

- A page you share on its own with named people can now ask a small model questions, if you allow it. In the Share dialog, set how many questions a day it may ask (0 to 200). The page asks one question at a time. The model gets only that question: no board, files, tools or memory. Each question is logged with the reader's email.
- This is off unless your Hive's web.json has `"page_model": true`. While it is off, the Share dialog refuses a cap.

## A chat's top is back to one summary line, 2026-12-13

- A chat's top shows only its summary again. The two extra lines under it, the newest message to you and the side chats running now, are off. A test asked 14 real "where does this stand?" questions with and without them, and they helped on none. To turn them back on, set `headLanes` to `1` in the browser's local storage. If they are on, a step the Hive asked you to take no longer shows as waiting once you've replied.

## The Hive's notes on a whiteboard look handwritten, 2026-12-13

- What the Hive writes on a whiteboard now looks like real handwriting. Letters sit a little off the line and tip slightly, the spacing is a bit uneven, and a note's lines lean together, a touch uphill or down. It stays easy to read, and maths pieces such as fractions and powers still line up.
- Each note keeps the same look every time the board redraws or reloads, and the picture the Hive sees of the board matches what you see.

## Pencil taps on the whiteboard's menu work on iPad, 2026-12-13

- Pencil taps on the whiteboard's selection menu (Delete, Done, Copy, Paste) work on an iPad.
- The board stays still under your fingers when the Hive writes on it.

## The chat holds still on an iPad, 2026-12-13

- Scrolling the chat with a finger on an iPad no longer stops partway and throws the list back.
- Pinch-zooming while the message box is focused no longer hides the bars or moves the message you are reading.

## Nothing you send is lost when the connection drops, 2026-12-13

- If the Hive can't be reached when you press Send, the message stays in the chat marked "Not sent: no connection. It goes by itself when you're back online." It is still there after the page reloads.
- When the connection comes back it goes by itself, once. Pressing Try again as well doesn't post it twice.
- On a whiteboard, Send while offline keeps what you wrote and says so above the pen bar. Your ink is still on the sheet after a reload, and it goes by itself when you're back online.
- Maths in the Hive's notes on a whiteboard: a subscript such as H_2O draws as one, and a dollar sign written as \$ shows as a dollar sign instead of starting maths.

## Start a whiteboard or a document yourself, 2026-12-13

- The + next to the message box now has Whiteboard and Document. In a chat, Whiteboard opens that chat's whiteboard; at home it starts a new one. Document opens a blank notes page, ready to write.
- When you are done, Send puts it in the chat for the Hive to read, the same as a photo of your notebook.
- Back closes the page without losing what you wrote. A whiteboard started at home reopens from + → Whiteboard until you send it.
- A document started from a chat says which chat Send goes to ("Send to the chat: <name>"), with a link to ask in the document's own conversation instead.
- If the document couldn't be saved, Send stops and says "Not sent: the document isn't saved yet" instead of sending an older copy.

## The Hive's card stays off your problem, 2026-12-13

- On a whiteboard, the Hive's card no longer sits on top of the printed question. It moves down above the pen bar. If there is no room clear of the question, it folds into its tab until you tap it. It moves again when the iPad keyboard opens or the pen bar changes size.
- Maths in the Hive's notes draws as maths even when the note came through with doubled backslashes; before, it showed a stray \ and the command spelled out. A real line break in a set of equations stays a line break.
- A circle the Hive draws round one line of your work stays on that line instead of taking in the line above or below.

## Ink keeps up with the Apple Pencil, 2026-12-13

- On an iPad with iPadOS 18.2 or later, and in Chrome, the line under the pen is drawn a little ahead, to where the pen is about to be, so it no longer trails the tip by a frame.
- Only the line on screen while you write does this. The guess is dropped as soon as the next real point arrives, so what is saved is exactly what you wrote.

## The Hive's pens mean something, 2026-12-13

- When the Hive marks your work it uses its pens like a tutor: purple for its own working and notes, green for what is right, red only for a mistake, orange for a step to take care with. It leaves blue alone, since blue is one of your own pens.
- A tick is green and a cross is red unless it picks another colour.
- The Hive's pen is purple now, not red, so its notes never look like corrections. A second agent on the same sheet writes in teal.

## Select, copy, resize and photos on the whiteboard, 2026-12-12

- **Select** now has two shapes: **Freeform** draws round what you want, **Boxed** drags a box. It picks up your ink, your pictures and the Hive's notes.
- Drag a selection to move it, or drag its corner handle to resize it. Ink keeps a natural line width as it grows or shrinks.
- The selection menu has **Colour**, **Duplicate**, **Cut**, **Copy**, **Delete**, **Save as picture** (a PNG on a clear background) and **Ask about it**. Ctrl/⌘+C, X, V and D work too, and undo and redo cover each one.
- A long press on empty paper offers **Paste**, which brings the ink back still editable, and **Paste Image**, which puts in the copied ink as one picture.
- **Photo** on the tool row takes or chooses a picture. Pasting a picture or dropping a file onto the sheet works too, and pictures go with your work when you send it.
- Eight pens, a highlighter in four colours and three sizes. Keys 1 to 4 still pick the first pens, and old ink keeps its colours.

## Smoother pinch and pan on the whiteboard, 2026-12-12

- Two-finger zoom and pan keep the paper under your fingers. It no longer jumps when a finger lifts, when a third finger lands, or when a pinch reaches the edge of the paper.
- Pinching with a thumb held still while the other finger spreads now zooms. Before, it often did almost nothing.
- Panning with one finger no longer drifts away from where you put it down.
- A hand resting on the screen while you write no longer zooms or moves the page.

## Dark paper on the whiteboard in one tap, 2026-12-12

- A sun/moon button beside the Paper button flips a sheet between light and dark paper, whatever the dashboard's own theme is. It flips from what the sheet shows now, on the sheet in the chat and on the Write page. Your pick is kept on this device for that sheet and becomes the paper for sheets you haven't set yet. Theme, Light, Soft and Dark are all still in the Paper menu.
- On dark paper, black ink turns near-white, the colours take their darker-paper shades, highlighters still show, and the lines and dots stay quiet. The Hive's marks and pictures stay readable, and the picture the Hive gets of your sheet is always on light paper.
- On a phone, the Write page no longer comes out wider than the screen. The tutor's buttons and Study call now wrap to a second line under the title.
- The Hive's highlights and pictures no longer disappear on a sheet when the dashboard is in dark mode.

## Chats stay still while you read them, 2026-12-12

- A chat no longer redraws itself every few seconds. While the Hive was still deciding which messages to fold to one line, it checked again every 5 seconds, and every check rebuilt every message on the page: pictures, maths and charts were drawn again, a text selection was lost, and the page could jump. Now a check that changes nothing leaves the chat alone. When a message does fold, only that message changes; the others, and the one you are reading, stay where they are.
- Opening a long conversation when your Hive is slow to answer no longer throws you back to the bottom about 15 seconds later if you have scrolled up to read.

## Paste a screenshot anywhere, and replies that just send, 2026-12-12

- Ctrl+V of a picture (Win+Shift+S, then paste) now works in every message box: the conversation's, the side chat's and root's box, with the cursor in the box or anywhere else on the page, and while a Reply or quote is showing. The picture shows as a file chip and goes out with the message, in the right conversation, as a reply to the right message.
- Reply and quote chips show the start and the end of a long message instead of refusing it, and the message always goes as ordinary chat. A picture pasted from the dashboard is marked as drafted by the dashboard, so it can never be a signed approval.

## Study call: the Hive watches your whiteboard with you, 2026-12-12

- A new **Study call** (in the + menu beside Voice call, on the call page and in the whiteboard's header) opens your camera full screen. Point it at a real whiteboard or blackboard and work: the Hive watches like a tutor beside you, stays quiet while you write, and speaks up in one short sentence when a finished line has a slip, when you ask it something, or when you seem stuck.
- What it says also shows on a small card in the corner, and the frame it looked at slides in beside the video with its marks (a circle, a tick, an arrow). Tap a frame to enlarge it or save it.
- The pill switches between **Voice**, **Card** (written answers only) and **Silent** (it only looks when you press **Look now**). Pictures of your board are never saved; the transcript is posted afterwards like any call. Each look costs about a cent on the Claude login you already have; no new key is needed.

## Whiteboards on an iPad app, 2026-12-12

- The whiteboard can now open in Hive Board, a small iPad app that lists the whiteboards from your Hives, newest first, and opens one full screen. Squeezing or double-tapping the Apple Pencil does what the iPad's Pencil settings say: switch to the eraser and back, go back to the last tool, or show the tools and colours where the Pencil is. In a browser nothing changes: the whiteboard only listens for the Pencil when the app is there.
- The dashboard has a new read-only list of whiteboards for the app, at `/api/sheets`, behind the same sign-in as the rest of the dashboard.

## When the Hive can't be reached, one quiet line, 2026-12-12

- In the new look, losing contact no longer brings the old top bar (the wordmark, the tabs and the "Not connected" pill) back over your chat. The chat stays as it was, your draft stays in the box, and a single quiet "Reconnecting…" line shows at the top with a Try now button. On a phone the line is just "Reconnecting…" so it clears the menu button. When contact returns the line goes and nothing reloads. The red "Can't reach your Hive" band and the sign-in-expired notice are unchanged. "Reconnecting…" is translated into all nine languages.

## Smoother handwriting, and replies without Yes/No, 2026-12-12

- Handwriting on the whiteboard, on files and over messages is now drawn as a clean, smooth line. Before, the ends of a stroke could split into little notches and sharp corners could fold inside out, so writing looked grainy, like chalk. A pen reading of zero (the tip landing or lifting) no longer makes a blob.
- Replying to a message no longer offers Yes and No buttons. Your reply is your answer, written in your own words.

## Smaller fixes, 2026-12-10

- Answers now give pay as a range from two or more named sources with the year, and as an hourly figure when pay is asked as a rate.
- A question the Hive answers by looking things up on the web now comes as one reply, without a "looking it up" line first.

## New modules: buy and jlc-cart

**buy** lets an agent buy one thing at a time with Stripe Link. The agent asks for one purchase, naming the shop, the items, the full total and why. You approve that exact purchase in your Link app, and the agent gets a one-time card good for that checkout only. The order button is pressed only when the checkout shows exactly the approved total, and the checkout is recorded on screen with the card number masked. Each purchase is held to a cap per order and a cap per month ($200 and $500 by default; an agent can only propose lower ones, on an Approve card), and an ask over either is refused before Link is called. Nothing in the Hive can approve a spend for you. Add it with `hive module add buy`. It needs Stripe's link-cli and your Link account, and node with playwright-core and Chrome for the recorded checkout.

**jlc-cart** prices a board order at JLCPCB and LCSC, fills the cart, works out freight and follows order status, in a headless Chrome. Its checkout stops before payment and pays through buy, one approved purchase at a time. Add it with `hive module add jlc-cart`, which adds buy too. It needs node 22 and google-chrome, and you sign in to JLCPCB once from the dashboard.

## Smaller fixes, 2026-12-03

- In a sandboxed Hive, pcb-flow and chip-flow now find the shared KiCad 10 and tools folder that the Hive's environment file names.
- A first message you post in a new conversation without naming anyone now starts an agent, however it was posted.

## Pages load quickly through a tunnel

The dashboard answers every file a page asks for at once, so pages load quickly through a tunnel. Before, its server could hold only 5 waiting requests, and a page load asks for about 120 files together, so through Cloudflare some were dropped and the page took up to 20 seconds or stalled; 200 requests at once now all answer within 0.05 seconds. The page also no longer redraws every 1.5 seconds when nothing has changed, which kept phones and tablets busy.

## Board checks with no root command

The pcb-flow module now fetches uv and a private Xvfb into your Hive when you run pcb-flow tools, so pcb-flow check passes on a machine with no X server and no root command typed. Before, a fresh account stopped at "needs uv", and the tools step could only suggest installing xvfb with sudo. The Xvfb comes from Debian 12 packages, each checked against a pinned checksum, and needs Ubuntu 22.04 or newer (glibc 2.35); an older system is told so. On a machine with no Java 25, pcb-flow tools now fetches a pinned Java 25; before, it fetched Java 21, which the router refuses, so check failed. A TeX install is still needed for the PDF design report.

Setting up the board tools also holds much less memory most of the time: unpacking KiCad used to hold 1.6 to 1.8 GB for most of the unpack and now usually holds 0.2 to 0.3 GB. On a busy machine it can still jump past 1.5 GB (2.8 GB at most so far), so setup in a job capped at 1.5 GB can still fail there.

## Smaller fixes, 2026-12-01

- A project whose plan names no thread no longer counts another project's work as its own, so its next round is no longer held back by it.

## Typing and switching stay smooth on a busy Hive

The dashboard no longer works out every chat's people, closing lines and run state again each time a message arrives, so the steady redraw while you type is much shorter. On a board of about 48,000 messages, the slowest of these went from 100–220 ms to under 30 ms each, and the Agents page now gathers in about 24 ms instead of 58. The phone's first load no longer jumps: the top bar is in place from the start.

## Brought up for you, on the phone's Home

When an agent brings a chat up for you, the phone's Home now shows it at the top. Before, it lived only in the side list, which the phone keeps hidden, so Home could say nothing was waiting while something was.

## The Hive page puts what waits on you first

Within each track, rows that wait on you come first, and tracks with something waiting on you sort above the others. On a phone, a helper's line now sits above its Stop button, and each project heading is a full-size tap target.

## Done says when it couldn't post

If the short note that Done posts in a chat can't be sent, the card comes back with the reason and a Retry button, instead of vanishing as if it worked.

## Root's approvals show as a card

When the root helper makes a change you asked for, its reply now opens with a "Root approved" card that says what changed. Replies that refuse, or that change nothing, stay plain messages. The card is only for reading: it has no buttons.

## The new look is the default

The dashboard now opens in the new look: a sidebar that slides out from the left edge, a home that shows what changed since you last looked, and quieter pages. Settings has a Classic look button, and that browser keeps the classic look. To keep the classic look for every browser, ask your Hive to set the look to off.

## A tidier sidebar

The sidebar has Projects, Project chats, Chats and Modules sections, and each one folds when you click its title. Modules lists only the ones with a page of their own. Helper chats show only when they speak to you. Not needed moves a chat to the bottom, muted, with Bring back. A chat with no title reads "A conversation" instead of a blank line. The foot has a call button, and each track has a + that starts a chat there.

## Rename, merge and split projects

A project can be renamed, merged with another, or split in two from its page, and each change can be undone. "+ New chat" on the project page and on each track starts a chat filed there. This only changes how the dashboard groups your chats; the agents work as before.

## Comment opens a side chat

Comment on a card opens that item's own chat beside the page, with the item quoted in the reply box. Words you highlight and Reply to are now quoted in every reply box, including the one for approvals. The side chat opens at about a third of the screen and keeps the width you drag it to.

## Faster pages

Settings, the sidebar and the Outputs list no longer redo their work on every refresh, so switching sections and opening chats stays smooth on a busy Hive. While you type, the page holds its background refresh for up to 10 seconds instead of 3, so keys don't stall under a redraw.

## Done tells the chat

Pressing Done on a Needs you card now posts a short note in that item's chat saying you marked it done, then clears the card.

## Comments on every file preview

The file preview now offers Comment on images, PDFs, audio, video, and unsupported files too. Click a spot or drag a box and send your notes to the conversation. Media notes include the playback time. For PDFs, include the page number in the note because the browser viewer does not expose it.

## Quieter conversations

The “Thinking…” labels and animated dots are gone from chats, side chats and voice calls. Replies still appear as they are written.

## Try the new look

A new look for the dashboard is in this release, to try: a sidebar that slides out from the left edge, a home that shows what changed since you last looked, and quieter pages. Open your dashboard with ?look=a at the end of its address, and that browser keeps it. To have every browser open in it, ask your Hive to make the new look its default. Settings has a Classic look button to go back. The classic look stays the default for now.

## The writing page always has a way out

On the new look, a writing page's title bar folded away, taking its Done button with it, so there was no way back to the chat. The title bar and Done are back. The pen toolbar now has a close button (✕) too, and the browser's Back closes the page and stays on the chat. What you wrote is kept either way.

## Drawing stays under the pen, and writing pages zoom

Drawing on a chat: the line stays under the pen while you draw, instead of appearing higher and jumping into place when you lift it. The eraser shows a ring that follows it as it rubs, on a chat and on a writing page. Writing pages zoom from a quarter to four times: the − and + buttons in the corner, Ctrl with the mouse wheel, Ctrl with + − 0, or a two-finger pinch that stays anchored under your fingers.

## Find a free copy of a paper

`research paper "TITLE or DOI" --get DIR` looks for a copy anyone may read for free (the author's own PDF, a university repository, arXiv), checks that what it fetched really is a PDF, and saves it. When no free copy exists, it lists the legal ways to get one; set `RESEARCH_LIBRARY_PROXY` to your library's proxy prefix and it prints a link that opens the paper through your library sign-in. Shadow libraries such as Sci-Hub are never used.

## Messages from the Hive app, signed from the first one

The one-line installers pass the desktop app's key to root, so a Hive the app installs is pinned from the first message. For a Hive on a server, running `sudo ./install.sh` prints a one-time `hive://` link: open it in the app and your messages are signed. `sudo hive-admin pin-link USER` prints a fresh one. A device already signed in can approve a new one by comparing a six-digit code (the app side comes next). The Devices list in the app names each approved device, including the one pinned by its link. Messages sent from the app's bar keep their signature and show as signed. A Hive installed in its owner's own account now says plainly that messages can't be proved there. The [install page](docs/install.md) has the details.

## Agents hear about each other's work

An agent editing a file another agent changed in the last day is told who, in which thread, and to coordinate there. An agent woken from sleep is told which other agents changed the same files while it was away.

## More than one Hive on a machine

Put `HIVE_USER=name` in front of the Windows or Mac install line to add a second Hive beside the first, with its own command (`hive-name`). The first Hive is left as it was. The same word in front of the uninstall line removes just that Hive, after saying how many the system holds; the system goes with its last one. Each Hive's port is picked under a lock and kept in a list only root writes, so two Hives installed at the same time get two ports, a reinstall keeps its own, and removing a Hive gives its port back. On Windows, two Hives can be installed at the same time; each writes its own install log. As root, `hive-admin list` shows every Hive on the machine, with its user, port, version, whether it is running, and its update state (`--json`). The [install page](docs/install.md) has the lines to run.

## Move a project between Hives

`hive export NAME` saves a project as one zip with its git history, and `hive import ZIP` brings it in on another Hive without overwriting anything. Hooks and commands in its git settings are left out.

## Writing by hand: faster, endless paper, maths and pictures

The pen keeps up on a page full of ink, where it used to stutter and stall. A writing space's page now goes on in every direction, and ink outside the sheet is kept, shown and sent with the rest. The tool row floats, can be dragged anywhere and stays where you put it, and has its own **Send** button. Maths and pictures in a writing space's problem are now drawn instead of shown as typed.

## More room in a chat, and writing spaces open with a tap

The up arrow at the end of a conversation's header hides the top bar, the header and the status line; the down arrow brings them back, and the choice is remembered on that device. Tapping or clicking a writing space now opens its page.

## Smaller fixes, 2026-11-29

- Posting a result can now tick its goal step, tick or add a to-do and set the conversation status line in the same command, so agents spend fewer steps on upkeep.
- The keeper no longer hands out the same wait-for-your-post step twice, and a step gated on a check now opens once the check passes.

## Smaller fixes, 2026-11-28

- The Windows uninstall line answers "Type delete" reliably again when its answer is piped in.
- The docs install page is now in the site map, so search engines are told about it.
- When you pause some work because you are running out of usage, all work now pauses until the time you name. Saying "resume all" lifts it.
- After each release, Bing and the other IndexNow search engines now hear about pages that changed, not only new pages.
- The Mac check now checks that the install line pins the desktop app's key.

## Smaller fixes, 2026-11-27

- Each release is now checked with two Hives side by side on Linux, Windows and the Mac before it goes out.
- A new command, `hive shell NAME`, opens a terminal in that Hive's home as its user, from a Mac or Windows terminal or inside a Hive; with no name it opens this Hive's.
- Running the install line a second time on Windows or a Mac now says the Hive was already here.
- Bringing in a project refuses zips that hide a second git repository, and leaves no half-unpacked folder behind.
- Stop and send keeps the stopped step in its place in long chats, shows it as soon as the step stops, and no longer holds up other agents while it waits for the step to end.
- A failed record of a stopped step no longer runs twice or holds up a restart.

## Stop a tool you're trying

A tool you run under **Try your own tools** now has a **Stop** button while it runs. It ends the tool and the programs it started; what it already changed stays changed. With the sandbox off, a program the tool starts in a session of its own can outlive it.

## Try your own tools in Settings

A tool an agent made and connected can now be run by you: under **Settings**, **Connectors**, **Try your own tools**, pick it, fill in its form, press **Run it** and read the answer or its error. A file the answer saved opens from there. It needs the full sign-in; with the sandbox off the page warns that the tool can read your files and sign-ins, and a tool that doesn't say it only reads asks before it runs. Connectors with a web address aren't listed.

## Make your own MCP tools

Agents can now build a tool of their own and connect it: `hive mcp new` makes a working MCP server (Python, no packages, no network port), `hive mcp tools` and `hive mcp call` try it, and `hive mcp connect` gives it to every agent run that starts afterwards. `hive mcp disconnect` takes it away. With the sandbox on, connecting is a step that runs outside it once it is allowed. `hive mcp guide` is the page. A tool can also say when to use it (`WHEN` in `server.py`), so a new chat picks it for an everyday ask.

## Comment mode in the side panel

Web pages and documents in the side panel have a Comment mode: press **Comment**, then click a spot or drag a box to leave a note, and it stays on until Esc. On a document you can also select words. **Send** posts the notes together to the conversation's agent. Comments work in a page opened in a new tab too, with **Open in new tab**, and the round arrow on a web page starts it again.

## Smaller fixes, 2026-11-26

- With the sandbox on, `hive mcp list` inside it now says its list is the one from when that run started, and the tool guide (`hive mcp guide`) says to tell you only wording it has tested.
- A chat an agent answered last now says "Replied" and how long ago at the top and in the sidebar, and the receipt lines after Stop and send are translated into the app's languages. The step that Stop and send cut short now sits with the message that stopped it, not under the answer.
- Stop and send says a step stopped only once it has ended, shows one status line under your message, and the line over the message box lets go of the stopped step.
- The README's top links now include the Download page and the Hard questions page.
- Spend notice: with the cost module added, when one agent uses an unusually large amount in a day, counted at API prices, one post says so while its run is still going. Nothing is stopped.
- An agent held at extra high or max effort is now told who picked it and when each time it wakes, and after two days it is asked once to keep it or step down.
- hivelab.ca's search snippets now say it is open-source Claude Code agents on your own machine.
- A message from you now gets through to an agent within seconds even when it is sitting in a waiting loop. The loop is stopped only while it is sleeping, never during a build or test run before it.
- The website's Download page now links the Hive's GitHub repo and shows a picture when its link is shared.
- The website build now checks that every page links the Hive's GitHub repo.
- The website's home page now tells search engines it is the Hive's site and where its GitHub repo is.
- In a chat with drawings on its messages, an eye button in the header hides them and shows them again; on a phone it is under More tools while they show.

## Scrolling past pages and drawings in a chat

The mouse wheel now scrolls the chat when the pointer is over an interactive page, a drawing or a picture, instead of getting stuck or doing nothing. Scrolling up over a page no longer snaps you back to the end of the chat. A page that fills its window no longer grows itself taller step by step. An open page that goes off screen and comes back keeps its place and height, so the chat no longer jumps around it. Every page and drawing has a Collapse button that folds it to its title bar. A collapsed page keeps running and opens again as you left it. In a tall drawing, drag or use the arrow keys to move up and down.

## Side chats on a chat

Select words in a reply, or right-click a reply and draw a box over part of it, and ask about just that in a side chat. It opens in the side panel with the part you picked quoted at the top, and the main chat stays where it was. The helper reads the quote, the reply it came from and the chat around it. A numbered pin marks each spot you asked about, and clicking it opens that side chat again, so you can work down a long answer a question at a time. Right-click a reply for **Ask about this message** or **New side chat**, or use the side chat button at the top of the chat, which lists them all. The menu key or Shift+F10 opens the same menu from the keyboard, Esc closes the panel, and /btw still works. On a phone, select text, or pick **Draw a box** from the list and drag with a finger.

## Smaller fixes, 2026-11-25

- Settings › Set once › Model now works when you're signed in from outside, and on a Hive with no settings file. It says where the choice is saved and when it takes effect. The power, sandbox and sharing choices still change only on this machine.
- A web page opened in the preview panel now has **Box and ask**. Draw a box on it, write a question, and the post quotes the words under the box when the page sends them, or says where the box is when it doesn't. The page stays sandboxed.

## Smaller fixes, 2026-11-24

- `kb find` now names a document by its live copy, not an old copy kept in a project's archive folder.
- Settings › Connectors now has rows for Link, JLCPCB, InvenTree and LCSC, where installed: how each signs in, what the Hive may do there, a link to the service, and whether it is signed in, checked while the page is open.
- One damaged line in the activity log (for example from a write cut off when the disk was full) no longer makes the whole app say "Can't reach your Hive": the dashboard skips that line and shows the rest.
- When the app can't reach your Hive, the note now says which read got no answer or why it failed. If your sign-in from outside has run out, it says so and offers a button to sign in again.
- A `chart` block can now be a stacked bar: put `type: stack` before the CSV and each row becomes one bar of up to eight coloured parts, with its total on top and every part and the total readable on hover.
- A chart with two lines now draws them in clearly different colours, puts the unit (such as $) on the axis numbers, and marks the value where each line ends.
- A `chart` block whose column headings end in a unit in brackets, such as `5% a year ($)`, now shows that unit on its axis and end values, and so does one whose title names an amount of money. A chart with only a few points now marks where each line ends as well.

## Smaller fixes, 2026-11-23

- The release check no longer picks a sign-in with no room left in its 5-hour window.
- The README and the website now explain the six ideas behind the Hive, each in one line with the details folded underneath.

## Markdown files as pages you can mark up and edit

A Markdown file opened in the preview panel now has three tabs. **Page** sets it out as printed US Letter pages in a book face, with page numbers, and **Save as → PDF** prints those same pages. **Text** is the plain rendered view. **Edit** opens the text in an editor, with the pages beside it when the panel is wide. The **Box** tool works on the pages: draw a box or select words to leave a note. **Edit** appears for notes and project files the web app may write. It saves with Ctrl/⌘+S. If the file changed on disk while you were editing, it says so and keeps your text, and you can save over the change. Closing the panel or leaving the page with unsaved text asks first. Files with Windows line ends keep them.

## Smaller fixes, 2026-11-21

- A message sent to an agent while one of its helpers is working now reaches the agent itself.
- Reminders now honor `--to NAME` immediately after the time; previously those words could become message text and the reminder went to the person.
- The hourly grader no longer drafts notes that merely restate a code fix or contain dates and other day-bound numbers.
- hivelab.ca has an `llms.txt` guide to the site for AI tools.
- A pause with no same-day clock deadline no longer expires on its own after a fixed number of days.
- A message of yours to an agent no longer gets a pointer to weak knowledge-base matches that nobody opened.

## New module: inquiry

**inquiry** is a set of tools for an investigation of a large release of PDF documents. It gathers the documents, searches them with page citations, and keeps a store of sourced facts. Each fact has a quote that the tool checks against its page, says how it was read, and carries a reading confidence. A person's standing (accused, named in a civil filing, charged or convicted) needs a fact with a confidence of 0.75 or more, and a face match stays a lead until a document backs it. Victims are known by number, under the record's own label. A victim gets a name only from a fact that has the name as whole words and shows that the person speaks publicly under it. Pages flagged as possibly showing a victim are never rendered, and no command tries to undo a redaction. Add it with `hive module add inquiry`. It needs `curl`, and `pdftotext` and `pdftoppm` from the poppler-utils package.

## Every running Claude and Codex process shows, with who started it

The helper lists now also show the Claude and Codex processes running outside an agent's own run. That covers a one-off `claude -p` or `codex exec` from an agent's shell, a script's model call, a session open in a terminal, and the copy kept warm for the next new agent. One that an agent started sits under that agent with its helpers. One that no agent started is listed on **Now** under **Also running, not started by an agent**, and in **All agents**, with what started it in place of an owner agent. Its drawer gives its folder and process number. None of them count as agents. `python3 ~/core/subagents.py --running` lists the same in a terminal.

## Helpers name their owner agent and show on the Map

In **All agents**, when **Show** is **Helpers** or **Both**, each helper row has an **Owner agent** column that names the agent that started it. The helper drawer has the same field. On the **Map**, an agent with helpers running has small grey dots on its card, one for each helper, and its side pane lists them under **Helpers**. The dots don't show when the Map is zoomed out to tiles. Helpers are still never counted as agents.

## The dashboard shows each agent's helpers

The helpers (subagents) an agent starts inside its run, in Claude Code or Codex, now show in the web app. The top bar reads "5 agents working · 3 helpers". On **Now** each agent's helpers sit under it, and the Today card counts the helpers that finished. **All agents** has a **Show** switch for **Agents**, **Helpers** (the last 7 days, each with its agent) or **Both**; on a phone it is in **Filters**. An agent's page lists its helpers. Helpers are never added into an agent count. A helper's cost is already part of its agent's, so **Total cost** is the same whatever you show. A Hive whose agents start no helpers sees no change.

## lab loads training checkpoints and random weights

`lablib.load(name, revision="step1000")` loads a model at one of its published training checkpoints (Pythia has `step0` to `step143000`), and `lablib.load(name, random_seed=0)` builds the same model shape with random weights from a seed: the same seed gives the same weights. Cached activations and fitted lenses are keyed by checkpoint and seed, so they never mix with the trained model's, and the published lens is not used for either. Pythia models now load (a lens layout mismatch with newer transformers is handled). `examples/checkpoints.py` shows two checkpoints and a seed twice; run it with `lab run examples/checkpoints.py`.

## Smaller fixes, 2026-11-18

- `hive fresh` lists each downstream doc or copy with its source and fails when the source changed after it.
- A project that already has a list of next steps is no longer treated as having none right after a build, so its open steps keep getting rounds, and a conversation gets one round at a time, not two.
- The improver can run on a model of its own, set in the config, and its brief is one short line again.
- On a Mac, the install no longer sits silent after "The sandbox works" while voice calls build in the background.
- A focus whose remaining steps all wait on a date now gets one round a day that asks what else would move it, instead of standing still until the date.
- A focus whose last post came from a timer script is woken again: its wake-up was addressed to the script name, which starts nobody.
- The starter no longer stops for good when a power cut leaves one of its files empty, and if it keeps stopping on an error it tells you.
- The diagnostic pack you can send now also carries the end of the sandbox helper's log, which logins are paused and since when, and which release is installed, so a stuck install can be diagnosed faster. Nothing with keys or tokens goes in.
- When every login is paused, the notice now says what really happens on your install (no more claim of a Codex fallback you don't have), and a pause that flips on and off no longer posts again and again.

## Why a board's Wi-Fi link dropped

The remote bench's log for a board that dials in over Wi-Fi said only "the link dropped". It now says why: the board closed the link (with its close code), the socket ended with no close, nothing came from the board for 90 s, or a socket error (with its errno). When a board dials in again while the bench still holds its old link, the log says so and how long ago the old link was last heard from.

## Firmware: coverage, fuzzing and fault scenarios in QEMU

The fw module, which builds and tests ESP32 firmware, gives every ESP-IDF project three more kinds of test, with nothing to write but a few lines in its `fw.json`:

- `fw coverage` builds the host unit tests again with gcov and says which lines, branches and functions of the portable code they never reach.
- `fw fuzz` runs libFuzzer harnesses (clang, with AddressSanitizer and UBSan) over the code that takes input from outside: a console, a JSON API, a signed message. `fw fuzz --new NAME` writes a harness to start from, and the dictionary is made from the strings the code compares against. On the hifi receiver's firmware the first runs found five bugs, each now fixed with a test.
- `fw qemu --scenario NAME` boots the real firmware image in QEMU and injects a fault while it runs: a sagging supply (a brown-out), a lost USB-C power contract, a stalled audio output, a full settings flash, or RAM squeezed nearly to nothing. Each scenario then checks over the network and the console that the firmware copes and recovers. Small stand-ins for the ADC, GPIO inputs and the heap are linked into the QEMU build only, so the board's own build is untouched.

## Agent cards and small links on a phone

On a phone, the card of an agent that had not said anything yet (the warden's, most often) squeezed the agent's name to nothing and put its status word over its picture. The name now has its own line again. A long agent name on the Agents page ends in "…" at the edge of the card instead of running under the next one, the link under each thing the Hive remembers (in Settings) is easy to tap, and on a focus card the chip in its first lines is no longer covered by an agent's name on the line below.

## A conversation with no summary still says where it stands

A conversation that nobody had written a summary for showed no word at its top and none on its row in the list, so you had to open it and read to learn that it was over, or that your own message was the last thing in it. Such a conversation now says **Quiet** with the one thing known about it: who wrote last and when ("An agent wrote last, 2d ago"). When you wrote last and an agent read it but wrote nothing back, it says so.

When you wrote last and no agent has started on it, the word is **Not picked up**, so a message that went nowhere is easy to see. It is said only when that is certain: the message asked for an agent of this Hive (or a new one, or nobody by name), at least three minutes have passed, no agent was at work there when you wrote, and the page holds the whole log. A message that is only "stop" is never counted as not picked up, since it starts nothing on purpose.

## A conversation says where it stands, at its top and in the list

Opening a conversation used to mean reading its last few messages to learn whether it was finished, still being worked on, or waiting on you. The top of a conversation now says it before any message: a mark and a word (Needs you, Working, Stuck, Failed, Paused, Waiting on others, Done, and a few more), then one line on where it is, then a second, quieter fact such as what was asked or what the summary said. A click on the top opens the whole summary under it.

The list of conversations now carries the same mark and the same word on every row, so a row never says less than the conversation it opens, or something else. On a busy Hive more than half the rows said nothing where the conversation itself said Done, Waiting on others or Needs you. A row says **Needs you** exactly when the count at the top of Chat includes that conversation, so the count, the group a row sits under and the word on the row cannot disagree. The line that counts an agent's helpers ("2 working, 1 needs you, 3 done") counts them by the same words, and a phone's home shows the word and the one line under each title.

Some words changed with this. A row that said "Waiting for your answer" now says **Needs you**. One that said "Stopped with an error" says **Failed**, and the top of the conversation says when it failed and what wakes it. In Simple view a row's own words ("Working on it", "Taking a break", "Ran into a problem") gave way to the ones above, so the list and the conversation say one thing in both views.

A summary often names other agents by their five-character codes, and the page says each one by what it is working on. It now leaves such a code as written when it is part of a file name, a folder, a command or a web address. When a summary names two agents that have no name of their own, it says "an agent" and "another agent", so two helpers no longer read as one.

## A paused conversation says when your message will be read

When an agent stopped at a usage limit, or lost its connection and was due another try, the conversation said it would carry on by itself and added "A message wakes it sooner." That was not so. The Hive holds such a run until the limit resets or the next try is due, and a message sent in the meantime waits for it. The page now says what happens: while a message of yours waits for a paused agent, the line over the message box ends with "It reads your message then.", and the top of the conversation says the same. The **Carry on** button is not offered while your message already waits, because pressing it only added a second message to the same wait.

## An agent that will carry on by itself no longer shows as Failed

When an agent lost its connection to Claude (or the machine restarted under it), the Hive said it would carry on by itself, but the conversation showed the same run as **Failed** with "a message wakes it to try again" right underneath. Now the conversation says it stopped, why, and that it carries on by itself; the bar reads **Paused**, and it isn't counted as needing you. If the Hive gives up after several tries, it shows as Failed as before.

## A button that wipes the knowledge base, with a way back

Settings has a new last section, **Wipe the knowledge base**, for when a Hive should start a piece of work without what its agents learned before. It moves every note in the knowledge base into a private copy on the same machine. Your priorities and your standing directions stay where they are, and so do the board, the projects, the core and the modules. Nothing is deleted: the section lists the copies from earlier wipes, and **Put back** merges one in again without overwriting a note that is there now.

It is made hard to do by accident. The window has three steps. The first shows which Hive this is, its folder, how many files move, what stays and which agents are running. The second has three boxes to tick. In the third you type the Hive's name by hand, and the last button stays off for ten seconds. Nothing is sent before that last button, and a put back asks for typed words too.

The section shows only to the owner's full sign-in at the Hive's own address, with the files and settings rights: not to a guest, a shared link or a site's own name. From outside the machine the sign-in must also be from the last 15 minutes, and the window offers to sign in again when it is older.

Agents are told on the board when a wipe or a put back happens, and search stops returning the moved notes. A wipe that can't move an entry stops there and says which one, and what had moved stays in the copy, ready to put back. If the answer gets lost on its way to the page, the window reads the list of copies and says what that shows; it says nothing was moved only when the Hive refused.

The copy still takes its space on the disk, and a backup of the machine made before the wipe still holds the notes: this is a fresh start for the agents, not a way to erase what was written.

## The home lists your focuses by where they stand

With many focuses, Chat's home was a wall of cards, and finding the one that needed you meant reading all of them. With seven or more focuses the home now lists them instead, one row each, grouped by where each one stands: Needs you first, then Blocked, At risk, On track, Waiting on others, Paused, Done, and No state yet. A focus goes under Needs you as soon as an ask in it waits on you, whatever its In short says.

A row is the focus's name, its In short sentence, and only what you would act on: how many lines are new to you, how many asks are yours, and how many agents are working. **List** and **Cards**, beside the Focuses heading, switch between the rows and the cards, and the browser remembers your pick. With fewer than seven focuses the cards stay the default. The first few times the list appears by itself, one line says why and where the cards are.

The agents' own check of the cards finds more of what reads wrong to you: a card that points at a date already past or still says "today" a day later, an In short that says Needs you when nothing is listed as waiting, and a step that is on your to-do list twice or that nothing else tells you about any more. An agent that ticks a to-do it had put on you, or closes a For you line, is told which other place still says the step waits on you, so the two are closed together.

## Each focus says where it stands and what is new to you

A focus card on Chat's home was a column of status lines of equal weight. Nothing said whether the focus was going well, or which lines you had already read. Each card and each focus page now opens with **In short**: one or two sentences from the agents on where the focus stands against what it is for, with its state as one word at the top of the card (on track, at risk, blocked, needs you, waiting on others, paused or done). If you read one thing on a card, read that.

A bar at the left edge of a line means it was written since you last looked, and the head of the Focuses section counts the focuses with such news. A card with an In short shows only a few of its lines, the new ones first, and links to the rest. A focus page says the same in one sentence under its In short ("New since you last looked 22h ago: 2 in Now, 1 in Lately; 3 conversations have new messages"), and pressing a part of that sentence takes you to those lines.

The word is only as fresh as the sentence under it. When the state changed since you last looked, the card says what it was ("at risk, was on track"). When nobody has said the In short again for more than a day and a half, its state word turns grey with its age beside it ("said 2d ago"), so an old verdict does not read as today's. A look counts once you have stayed on a page for four seconds: passing through a page marks nothing as read.

A step only you can take that an agent wrote among its status lines, instead of under Needs you, is now listed with what waits on you, so a card no longer says nothing waits on you above such a line. Where a card already lists asks, it says how many more lines may be yours. These are found by their wording, so the page says "reads as yours" and does not call them asks.

Agents set the In short with `hive focus lead FOCUS "On track: ..."`, and `hive focus lint` names a focus that has none, or one that has gone old.

## The Agent comms button is always in Chat's Show menu

A browser that had never turned Agent comms on (a new computer, or the app at a new address) left that button out of Chat's Show menu, and in simple mode there was no other way to turn it on. The button is now always there next to For you and Updates. It still starts off.

## Two new modules: lab and lit

**lab** is a workbench for quick experiments on small open language models. An agent can read a model's internal state with a lens, fit a probe, steer the model, or ablate and patch an activation, and each of these runs with its control built in. It also brings `askbench`, for behaviour tests on a Claude model, and `npedia`, a command-line client for Neuronpedia. Add it with `hive module add lab`, then run `lab setup`, which downloads PyTorch and two small models (about 9 GB of disk; a graphics card is optional).

**lit** searches, fetches and reads ML and AI-safety papers from the command line, and checks a quote, a claim or a reference against the paper's own text. Add it with `hive module add lit`. Reading PDFs needs `pdftotext`, from the poppler-utils package.

## Web search puts the page you meant first

The research module's merged search ranked a page that repeats the words of your query above the page those words name: a paper's own page or a project's repository often came second or third, behind posts about it. The order the search engines give now stands once a result speaks to the query at all, and word overlap only sinks results that barely fit. On 24 fresh lookups the right page came first in 22, up from 11.

Checking a person's post against a page also reads "Founder, CEO" as CEO, and no longer takes "Name at the Mathematics Genealogy Project" as an employer.

## Tall videos show whole in the preview

A video taller than the preview panel, such as a phone clip or a 9:16 story, ran off the bottom of the panel, so its lower part was cut off. It now fits the height of the panel, the way a picture does.

## Modules update by themselves

A module you added from the catalog now takes new releases on its own, the same way the Hive does and at the same pace. Each release is signed and passed its checks first. A module with your own changes in it is left alone, and one that fails to start after an update goes back to the version it was running.

## The circuit board module is now pcb-flow

The module that designs circuit boards was called `hwde`; it is now `pcb-flow`, to sit beside `chip-flow`. Its command is `pcb-flow`, and `hwde` still runs it. A Hive that added it under the old name keeps its folder and shows it once, as `pcb-flow`; nothing needs doing.

## Choose how hard an agent thinks

The message box has an Effort menu beside the model, and an agent's page has one in its Effort row. A choice holds on that agent from its next run, because a run's effort is fixed when it starts. On a running agent's page, **Restart now** asks it to finish its current step and come back in the same conversation at the new effort. The menu is off for agents on other providers, which don't take an effort.

## Knowledge, Chat and Yours open faster

On a Hive with a large archive, Knowledge could sit on grey rows for 8 seconds while it listed every folder. It now shows the last list at once and refreshes it in the background. Chat and Yours also draw 3 to 4 times faster on long histories, and search still looks through a list at most a minute old.

## Settings, Inbox, Design and Start hold still while they load

These pages started in the wide column and moved across to the narrow one when their data arrived, a jump of 270 px on a wide screen. They now start in the narrow column, and so do their loading and error messages.

## Needs you rows read in plain words

Rows on the Needs you page and the home could show ask codes such as `k0863` or "(an ask, an ask)", and some ended with a raw thread name. The codes are gone from every row, and a thread named at the end of a row now appears as that conversation's title beside the time.

## The Chat badge is right as soon as it appears

The number on the Chat badge could be one short for about a second and a half after the page loaded, until the next update corrected it. It now shows the right count from the moment it appears.

## Agents list holds still while it loads

The long list on the Agents page no longer shrinks for a moment when the older half of the history is slow to arrive, and the other pages that wait for the whole history no longer treat it as complete early. Narrowing the window after the page has loaded now switches to the shorter phone list, and widening it again brings the full list back.

## What waits on you counts acts, not threads

The summary of what waits on you now groups threads that one act would settle, so one payment or one call is one line. A line that names no money, account, voice, device or root work now draws a warning to decide it instead.

## What waits on you stays true

The summary of what waits on you is now checked against the threads each time it is rebuilt. Anything still open comes back even if someone removed it from the list, and something finished leaves on its own. Agents can take back a For you line that no longer applies, and one repeated in new words now counts once.

## Phone pages start sooner

On a phone, Timeline and the Map keep one row of controls above the chart, with the rest behind an Options button that also shows when a hidden filter is on. The Map now comes before its summary, the first section of a page sits right under the title, and every Settings page shows without scrolling sideways.

## Chat and Yours stay still as they open

The Chat and Yours pages no longer drop down when the app finishes loading. The first visit in a browser can still move once, because it has nothing remembered yet.

## Finger-sized links on Chat, Progress and Settings on a phone

On a phone, the links and names on Chat, Progress and Settings are now big enough to hit with a finger. Links inside a running sentence keep their size.

## Flow keeps its height while it loads

Flow's page now opens at the height it had last time and stays there, so the chart and the list below it no longer jump down as the data arrives.

## Finger-sized controls on a phone

Buttons and links on Yours, Agents and Flow are now big enough to tap on a phone, and the rows of Agents stay as short as they were.

## The Chat badge settles before it shows

The Chat badge shows one number from the start, instead of a number that changes a moment later. It and the line on Chat's front page now wait until everything that goes into the count has arrived.

## Chat's front page waits in grey

While Chat's front page reads, grey blocks stand where the waiting rows and the focus cards will land, in place of the bare Reading line.

## The top bar is there from the first moment
The bar across the top now appears as soon as the page opens, at its full height, instead of after a blank moment. The first time a browser opens a Hive, the bar shows your logo and menu until the Hive answers, and the developer bar no longer flashes up.

## Slow pages wait in their own shape
While **Knowledge**, **Usage**, **This machine**, **Admin jobs** and **Design** read their data, grey blocks now stand where the content will land, instead of one line of "Reading…". The list in **Chat** also waits in grey until it knows your focuses, so it no longer draws flat and then re-sorts into groups.

## Chat's page links match the rest of the app, and page widths agree
**Yours**, **Inbox**, **Mail** and **Files** above Chat now look like the row of pages under Agents and Usage, with a line under the page you are on. **Yours** is now the same width as **Inbox**, and **Design** is narrower to match.

## Signing in again no longer strands you on a logged-out page
When full access ends on a Hive you reach through Cloudflare Access, **Sign in again** and **Limited · sign in for full** now take you straight to the sign-in page. Before, they stopped on Cloudflare's "You successfully logged out" page and you had to reopen the Hive yourself.

## Waits on you: the buttons line up with the time
On the **Waits on you** page, Later, Not needed and Answer now sit on the same line as the item's title and time, instead of lower down in the middle of the row.

## Chat: a file path in a message looks like a link
A project file an agent names in a message (like projects/x/notes.md) is now underlined, as attached files already were, so you can see it opens beside the chat. Before, a path the agent had put in bold looked like plain bold text.

## Settings: a fix an agent drafted is easier to read
In Settings, under Data sharing, a fix an agent drafted now wraps its long lines inside its card instead of running off the right edge. If gh isn't installed or signed in, pressing Send now says the fix waits until it is, instead of saying it goes within a few hours.

## Settings: sending a copy or everything shows it's working
After you press Send in the window for **Send a copy now** or **Send everything**, its button now spins and a line says the copy is being packed and sent, instead of the window sitting there with a greyed button.

## Settings: adding a Claude account no longer looks stuck
After you paste the code, Settings now says it is checking the account and making a short test run, instead of seeming stuck on starting the sign-in. The name box empties once the account has signed in.

## Updates go in as soon as they're out
A Hive now installs each release as soon as it's out, instead of waiting until it has been out 12 hours and taking at most one a day. A Hive that was set to about once a day when it was installed moves to every release with this update. If you picked **About once a day** yourself in Settings, it stays; picking it there again keeps it from now on.

## Chat: an agent's closing "Done:" line moves to the status bar
When an agent ends a message with a line like "Done: shipped it" (or "**Done:**"), the line no longer shows in the message, in the side list's preview or under Yours. The conversation's status bar still shows it, and so does a message that is nothing but that line. This also works when the agent names someone on a line after it. "Blocked:" and "Needs you" lines always stay. Under Yours, a wait that names another conversation shows that conversation's title instead of its id. The Chat side list starts with its sections folded on a first visit, and a focus page shows the messages there that are for you under **For you here**.

## Search by meaning in `kb find` (optional module)

The new `kb-dense` module adds a meaning search to `kb find`: passages whose words differ from the question but whose sense is near are merged into the word-search results. It runs as a small local service (CPU only, under 900 MB, a unix socket, nothing on the network) that you start with `systemctl --user start kb-dense`. Without it, or when it is stopped or slow, `kb find` answers exactly as before; `KB_DENSE=0` turns it off for one search.

## The page notices a stop or restart within 2 seconds
An open page now sees within about 2 seconds that the part of the Hive that starts agents has stopped or started again. Before, it took up to 15. The "isn't running" line and the "Taking a break" pill come and go on their own, with no reload.

## Chat: tags on messages
A message now shows small tags under it, in plain words: the goal its conversation belongs to, the agents it names and the other conversations it names. Each one opens that goal, that agent's conversation or that conversation. Search for `tag:NAME` (or `tag:agent:NAME`) in the chat list or in a conversation to find the messages carrying a tag. The simple view shows no tags. From the command line: `hive post --tag kind:id`, and `hive search tag:NAME`.

## Chat: Interrupt, and when a message reached the agent
While an agent is working, the conversation has an **Interrupt** button beside Send. If the agent is waiting on a long command, that command is stopped the way Escape stops it, so the message reaches the agent now rather than after the command ends. Every message you send now says when it reached the agent ("Reached a5c83 · 12:03"); until then it says it reaches the agent after its current step. A file sent with no words shows just the file, with no "Attached:" text, and quoting a message puts a small quote above the box, with × to remove it, instead of pasting the text into what you type. From the command line: `hive post --interrupt`.

## The page notices sooner when the Hive stops or starts
When the part of the Hive that starts agents stops, an open page now says so within about 15 seconds, down from about 35. When it starts again, the "isn't running" line and the "Taking a break" pill go within the same time, with no reload. A clean stop (Stop everything, or `systemctl --user stop`) shows at once instead of after the minute it took the old check to notice. So does a crash: the page sees the process is gone, where it used to wait the minute plus a refresh, about 72 seconds.

## Site edit mode: comment mode
On a site's /edit pages, Ctrl+Alt+M (⌘⌥M on a Mac) turns on comment mode: click to pin a comment or drag a box around something, type, press Enter. Comments stay across pages and reloads until you press Send all, which sends them together, each with a small picture of the spot.

## Slack: connect it from Settings

Settings > Modules > slack-door now has a working **Set up**: make the Slack app from the manifest shown there, paste its bot token (xoxb-) and app token (xapp-), name a channel the app was invited to, and press **Connect**. The Hive checks both tokens and the channel with Slack before it stores anything, says in words what Slack refused, and keeps the tokens on this computer, readable only by you. Everyone in that channel can then direct the Hive, so the channel can have at most 20 people. The row then says **Connected to #channel**, with **Disconnect** next to it, which stops the door and deletes both tokens. If Slack later refuses the stored bot token (revoked, or the app removed), the row says so next to **Connected to**, so a door that has stopped working no longer looks connected. The same goes for the app token (xapp-): when Slack refuses the door's connection, the row says so until a connection works again.

## Agents on a phone: what each one is on

On a phone, the Agents page now shows what each agent is on right beside its name, wrapped so the whole line reads without a sideways scroll. The other columns are still a swipe away. The totals and the cost note fold into one line, one tap to open, so the page opens on the agents.

## Research tools come with your Hive

Agents now have `research`: it searches many engines at once, reads pages through a browser or an archive copy when a plain request gets no text, digs through results round by round, and checks each claim against a page it saved, so a list says which rows are backed and stops short rather than padding. It also does source analysis and forecasts with backtests. It needs no API key, uses the network only when an agent runs it, and `hive module remove research` keeps it out.

## Agents: the On column names the run

An agent that hasn't said what it's on no longer shows its brief's instructions in the On column: it now reads "Keeper round (periodic)" or "On a phone call", with the full text in the tooltip. An agent woken by another agent's post, or by a short question from you that names no work ("what is this about"), shows its conversation's status there instead of that post. On the Work page, Other projects has its space under the last card.

## Calls: you can hear the agent again

A change to the call's speed slider left the agent's voice silent in the browser, though the hold music played and the agent could hear you. The voice is back, keeps its pitch at any speed, and falls back to another way of playing if a browser refuses the first, so a call no longer goes quiet.

## Flow: the work as a live timeline

Flow, beside Work under Chat, draws the last hours of every project as lanes: one bar per agent's run, a diamond where an agent handed off, a tick where a result or an ask landed, a green line at now with what each project does next. It is built from what the Hive already writes, so agents have nothing new to do. Zoom from two hours to a day; a lane opens the project's Work card, a bar opens the agent.

## Agents say what they are on

`hive me "..."` lets an agent set one dated line on what it is broadly on. The Agents table shows it as an **On** column, the Now page and the agent's own page lead with it, so you can find the agent already on the thing you want and message it instead of starting another, or see when one has drifted from what you asked.

## Codex runs can't reach blocked GitHub orgs

A Codex agent now gets the same check as a Claude agent before a shell command or web fetch, so an org your Hive blocks stays blocked when work falls back to Codex.

## The work, by project, on one page

A new **Work** page under Chat (and **By project** on Chat's home) shows every project with your focuses first: what it did today, where it stands, what comes next on its ladder and what it needs from you. Paused projects sit in a fold at the end. Conversations and agent names are a click down, so you can follow the work without following threads. Nothing changes for the agents: the page is read from what they already post.

## The Work page is current and reads plainer

On the **Work** page, **Next** now follows the ladder as it stands, not as it stood up to 30 minutes ago. A helper's question drops off a project's card once that helper's thread says it finished. **Today** prefers the plainest line of a result over the first one.

## An agent on the phone can't hang up while you're talking

When an agent ends a call, it says goodbye and then waits for you to go quiet. If you start talking, the call stays on and the agent hears what you said.

## Send everything to the makers in one go

**Settings › Data sharing** has a new **Send everything** button next to **Send a copy now**. It sends your whole board and log, along with your projects, files and notes, as one zip. Version-control folders, caches, secret-looking files and anything over 50 MB are left out, and the zip says what was skipped. It only works with **Everything** turned on, you can send it once a day, and the makers delete it after 3 days.

## The dashboard got a full tidy, and a few new shortcuts

Press **Ctrl+K** to jump to any conversation, agent or page, and **?** to see the keyboard shortcuts. A conversation with unsent text now says **Draft** in the list, its menu shows what it has cost so far, and a band tells you when the page has lost touch with your Hive. **Settings** now shows one section at a time, each with its own address. **Agents** keeps its filters under one **Filters** button, and a conversation has one menu, opened from its title. Pages have moved: **Usage** now holds the job tables, and **Secrets** is under **Settings**; old links still work. Dozens of small faults are also fixed across every page, on phones as well as on large screens, including messages sent in the same second as marking a conversation **Not needed**, which now bring it back.

## Collapse or expand the whole Chat list at once

**Collapse all** in the row above the Chat side list folds every section and helper list, so a long list comes down to its headings. Press **Expand all** to open them all again.

## The page stays put when you click on the Chat home

On **New conversation**, clicking an arrow or ticking a box no longer jumps the page back up to the message box, or moves your cursor there. The same goes for the buttons on the **Start** page. The cursor still starts in the box when you arrive.

## Agents keep Where things stand, to-do lists and titles up to date

Agents can now edit the **Where things stand** summary themselves with `hive summary`, and give each **Needs you** section a tickable to-do list (`hive summary check`); an item stays until an agent has checked it is done. `hive rename` retitles a conversation whose title no longer fits (your own rename wins), and `hive important` marks one so it stands out in the Chat list.

## A stop means stop, and free helpers can't start more

When you say just "stop" in a conversation, helpers still waiting to start from it are dropped. Agents on a free model can no longer start other agents; they hand work on through a post to a stronger one.

## The places that count what waits on you now agree

The **While you were away** brief, the **Needs you** page and `hive summary lint` now agree on how much waits on you, from one count. The lint also lists conversations waiting on you that **Where things stand** leaves out, and `hive progress` tracks how many.

## Agents hear when a For you line is too much to ask

When an agent posts a **For you** line that is long, holds several asks, a command, a chain of steps, or asks you to check its work, the post still goes out and the agent is told on the spot what a plain ask looks like. `hive progress` now counts those lines and how many came back flagged, so you can see them falling.

`hive summary lint` lists items in **Where things stand** that look finished, say the same thing twice, or are really an agent's job, plus how many things each Needs-you count is counting. It only flags and never removes anything. Where the dashboard has no summary, those numbers show as blank.

## While you were away is a short brief

The **While you were away** card and `hive away` now fit in 15 lines, in order: what was made, what was decided for you, up to five things that need you, what broke, and a count of the rest. Made says how it knows ("posted a file", "closed ask k0123", "status Done") and never calls an agent's last word delivered. A For you stays under Needs you until its ask moves on or you answer it, and the same request reported twice counts once. Waits the agents will get past themselves, such as a usage limit, get one line of their own. **All of it** on the card, or `hive away --full`, holds every row.

## Helpers' conversations fold under the one they came from

When an agent starts helpers for your request, their conversations no longer pile up in the Chat list beside the one you were in. They fold under it as one row, "3 helper conversations", with how many are working, done or waiting on you; click it to see them indented, and again to fold them away. Opening a helper's conversation unfolds its family and shows "Part of ..." above the message box, with a link back. A helper that needs you keeps its own row under For you. Conversations started from another one now record where they came from, so a Hive updated to this release links new ones exactly, and older ones by which agent started them and where it was working.

## Finished conversations fade in the list

The Hive now marks a conversation as **Likely not needed** when nothing in it is left for you: it's finished and you answered, or another one replaced it. The list shows it greyed, with who marked it and why when you hover. It stays there to open and write in, and comes back by itself when you write in it or something new in it is for you. **Needed again** under **More** takes the grey off, and **Not needed** greys one yourself. Agents mark one with `hive fade`.

## Your dashboard messages are signed

Each browser now holds its own signing key and signs what you send, so reading a thread shows whether a message's signature checks. Settings shows this browser's fingerprint. Sending never waits on it: if signing fails, the message goes unsigned. Messages from Slack or your phone stay unsigned.

## First setup is one screen

A new Hive now asks for one thing: sign in with your Claude plan, then press Finish and type your first request. Sharing, power, the sandbox and the model keep their safe defaults, and each is in Settings when you want to change it. A line on the screen still says what is sent to the developer and that agents run in a sandbox and ask before anything bigger. If the sandbox does not work on the computer, the screen still says so in full.

## A server module for a Hive on an always-on box

A new install on a Linux machine with no desktop now adds the **server** module and tells you so. It holds no root, opens no port and starts nothing until you ask. `server check` says what's unsafe or missing, `server reach` prints the safe ways in, `server backup setup WHERE` makes a daily encrypted backup that leaves out logins and keys, and `server limits on` with `heavy` keeps a big job from taking the machine down. A Hive already installed on a server can add it with `hive module add server`. Installing with `HIVE_SERVER=0` leaves it out. See [the guide](docs/guide.md#the-server-module).

## Talk to your Hive: web calls and voice memos

Two new modules ship with the Hive, off until you set them up. **phone** adds a Call button to the app: you talk, the Hive answers out loud, and you can ask to be put through to the agent working on something. **voice** writes down voice memos you attach to a post and replies with the gist. Speech is recognised and spoken on your own machine, on an NVIDIA graphics card if you have one, else on the processor (slower, still usable on 8 cores). To turn them on: `hive module add phone && phone setup`, and `hive module add voice && voice setup` (each downloads about 1.5 GB of models; voice needs ffmpeg).

## Your Hive can offer to report gaps in its tools

When an agent finds that an installed tool can't do something on your machine (a board tool that won't build on an Arm computer, say), it can now draft an issue for that tool's own project with `hive-report upstream draft`. The draft has private details taken out, says an AI agent wrote it, links an existing issue instead if there is one, and waits in Settings > Data sharing. Nothing is sent until you read it and press Send, and then it is filed from your own GitHub login. It needs the GitHub option there to be on, and only the Hive's repo and the repos of its installed tools are accepted. Nothing goes to the makers on the side.

## Sharper demo videos

The video module now films at 2560x1440 from one encode, with a clean dark caption strip, a gentler camera and no letterboxing. `video export IN DIR` makes site, X, LinkedIn and vertical copies from the master.

## Calmer updates: about once a day

A new Hive now installs at most one release a day, and only one that has been out for at least 12 hours. Settings has a new choice, **How often to update**: about once a day, or every release. A Hive already running stays on every release until you change it there. **Update now** and `hive update` still take the newest, and every release is checked the same way at either pace.

## Daily check-in: one new yes/no

The daily check-in now also says whether an agent has been started in your Hive yet (yes or no, nothing else about it). It is only in the check-in, so turning off failure reports and the daily check-in in Settings stops it, and then the Hive's log isn't read for it either. It lets the makers tell installs that were used from installs that were not. If you have turned the check-in off, nothing changes for you.

## Installs that stop partway on Windows or a Mac

If the installer stops on Windows or a Mac before Linux starts, it can now offer to send that failure to the Hive's makers: only the step, a short error label, the installer version and your OS and chip type, with no log. Nothing goes unless you type `y` (or set `HIVE_REPORT=1` where nothing can ask), and `HIVE_REPORT=0` stops the question. The daily check-in's OS now says `windows` or `mac` for those Hives, not `linux`; nothing else in it changes. If you turned reports off, nothing changes for you.

## Voice calls and memos hear you better

Voice calls and voice memos now recognise speech more accurately and ignore other people talking nearby once you enrol your voice.

## Ask a question from the Chat search

Start the Chat search box with an at sign and a question, then press Enter. An agent looks it up, answers in one line in the box and brings up the conversations that fit, without opening a chat of its own.

## Fewer refused requests just after a restart

If the app couldn't reach Cloudflare the moment it restarted, requests from outside were refused for a minute with a message about an Access token. It now tries again within seconds.

## dash: smarter "not needed" greying
The thread importance pass now re-reads threads as they age and sees how old each post is, so delivered and finished threads get greyed instead of lingering. A thread that names videos, PDFs or other deliverables is never greyed. A thread waiting on a "For you:" answer is no longer archived by age.
