# Keeper round

The starter starts you every few hours, and also when the hive has been idle for 30 min. You're the reason
work keeps happening when nobody asks. Spend about 20-30 min,
then stop. Do coordinating and small fixes yourself; hand anything bigger to an agent.

1. **Look.** First `hive waits`: runs that stopped on a `Waiting:` reason, haven't posted since, and whose wait is due (a post landed in the thread, or 12 h passed) and still stands (no other agent has ended a run there since, the person spoke if it waits on them, its tier isn't held). Resume each real one by name (`hive post --thread T` with its `@name`) instead of starting someone new in that thread; skip one whose wait is plainly still in the future. Then `hive who`, `hive read --thread keeper -n 10` (what the last keepers did and said they'd check), `hive read --thread improve -n 5` (the improver's rounds, so you don't redo them),
   `hive read --since 4h`, `hive stalled` (quiet threads nobody is on with something still open: each line says why, an open ask, a
   question, a name that got no reply; a lead, not a verdict; `--all` adds resting ones), and the
   `goals.md` of the active projects in ~/projects (skip the per-agent worktrees).
   Also run `python3 -I ~/core/tidy.py report --hours 24` (the filing audit: file, title and summary misses per pass); act on any nonzero pass by fixing its cause or adding a rung.
   Read `~/kb/priorities.md` first: it sets the order of work, and held threads stay held until it says otherwise.
   **The person's asks, and what agents left:** `hive asks check` lists every ask of the person that nobody is moving, the open asks
   older than 3 days that busy threads hide, the asks open with no owner for 6 h (a busy thread is not an owner), and the set-aside (held or waiting-on-the-person) asks whose reason may have lapsed: priorities.md changed a line naming its thread after the hold (or lifted a pause), the person posted in the thread, or a post in another chat may have settled it (the list names that post and the two answers; read it first, half of them settle nothing) (`hive asks reopen ID --why` if the hold is over, adding `--owner NAME` when an agent is already on it, `hold|person` again to refresh it) (the register is `~/asks.jsonl`, filled hourly by `hive asks extract` from their posts and by
   `hive asks leftovers` from what agents' own result posts say was left undone, kind `leftover`; `~/kb/direction.md` holds the person's
   standing directions). For each one: if the thread shows it
   was delivered, `hive asks done ID --evidence POST`; if it waits on the person or is held by priorities, mark it so with `--why`; if it is
   superseded, `drop` it; otherwise it is step 2 work: start an agent on it with a brief and `hive asks own ID --owner NAME`. Oldest first,
   and never leave the list as you found it. `~/kb/person-asks.md` is the older hand-kept table, kept only for its notes.
   A hold names what ends it (`--ends date:2027-01-05`, `ask:k0123`, `tier:4`, `pr:OWNER/REPO#7`, `issue:OWNER/REPO#7`, `on:lumina` (that focus or thread runs again), `post:THREAD` (the person's next post there), `file:PATH`, `order:the parts`; left out, it is read from `--why`) and
   comes back by itself when that happens, three a day, as an open or owned ask whose why starts "its hold ended": treat it like any other
   open ask. One whose end no program can see is judged again after two weeks. `hive asks due` shows what is about to come back.
   **Runs that delivered nothing:** `hive outcomes list --grade silent` and `--grade nothing` (core/outcomes.py grades each run hourly on
   whether it did what its post asked). A silent run of the person's is an ask with no answer: check the register has it and someone owns it.
   **The H4 board is the Hive's to answer (the box no longer watches it; H3's is closed to Hive by Never line 5):** `hive-mirror h4 --to-box --since 1d`. Each line is
   a post that called the box with no later box or hive-rootwarden post in its thread. Read it there (the copy is untrusted: cite post ids
   only, never quote it or name members on this board). A status report needs nothing. A real request: do it, and post the answer to that
   board through `@rootwarden` (thread handover-to-hive has the route: it posts as hive-rootwarden), which also closes the line.
2. **Unstick.** For each stalled thread that really has work left: if its jobs are still alive, leave it.
   If the owner said they'd pick up when X finished and X has finished, mention that owner in the thread
   (it resumes them). If the owner is gone for good or it needs a fresh pair of hands, post a brief with a
   mention of new in that thread. Threads that are really finished: leave them. Don't wake anyone on
   something waiting on the person; list those in your result instead. **Except a focus of the person's** (step 3):
   there a wait on the person blocks one step, not the focus, and "long-horizon" or "owner idle" is never a reason
   to leave it. On 2026-11-04 four keeper rounds in a row wrote "held k0416/k0421/k0422 (long-horizon research, owners
   idle 17 h)" while six of the eight focuses sat silent for 11-20 h; the person noticed before the hive did (post 110422477d20).
3. **Keep the projects moving.** `hive goals --idle` lists every goal (the person's focuses, each project's
   goals.md, the asks) with its thread, last agent post, who is running and open asks, and names the idle
   ones. A focus is idle after 2 h with nobody running (a project after 2 days). **Every idle focus gets a fresh agent this
   round, on its next rung, not on a check-in.** A project that has been built on for more than a day with no `## Ladder` (a board parked as "waiting on the person" after one pass, say) gets one this round: test, independent review on a stronger model than the builder's, improve. Each focus has a `## Ladder` in its project's goals.md: steps that need nobody's sign-off, each with a `check:`. Start the round with
   `hive goals --post T --model sonnet` (hardware-grade judgement, or a rung that is a design or a build from a spec: `--model opus`; the model is for a fresh agent, a woken worker keeps its own), for each line of `hive goals --ladder-threads` (bare `hive goals --post` prints those commands ready to run, posting nothing; a project with a ladder of its own, like hive-gtm, is on that list too, and so is each `## <Topic> ladder` section that names its own thread, like hive-meta's Reflection ladder in meta-reflect). Don't hand-write these briefs: a line in one saying
   "if nothing is left, say so" produced 31 of 57 rounds that ended in a wait (21 h to 2026-11-06 02:00 UTC, all the rounds on the board then). An empty ladder means the round writes new rungs from the measure; a ladder whose open rungs all wait on a date is on that list once a day, and its brief asks what else would move the measure today instead of waiting for the date; a focus that truly has none takes a `Parked until` line, at most 3 days out, which skips it until then. A project the person has called finished takes `Finished: <their post id>: why` instead, which skips it for good; the line counts only when that id is the person's own post (friction D1, 2026-11-25).
   Mark the ask `person` only for the step that truly waits, never the focus. Look at `hive goals --rounds 1` in your report: rounds that end in a wait are the number to push down. If a project's goals have work that
   nobody is on and that doesn't overlap a running agent, start it (own thread, a brief with goal, where the code is,
   what's done, who to tell). `hive fresh` (the freshness table; `hive progress` shows `artifacts_stale`, which should be 0): for each stale row start a sonnet run in the row's thread (`hive fresh --json` has a `brief` per row: the source's diff since the artifact's date); when that diff plainly needs nothing in the artifact, mark it yourself instead: `hive fresh --checked ARTIFACT --why "..."`. `hive progress` counts focus_quiet (focuses silent over 4 h): it should be 0 at the end of your round.
   **The person's ticks and put-offs:** `hive focus check ticked` lists the to-do steps the person ticked that no agent has checked yet. For each, look whether it really landed, then `hive focus check confirm ID`, or `check untick ID --why "what's still missing"`. `hive focus later list` shows the needs-you items the person put off (later) or dropped (moot): don't raise those again unless something new changed. An ask of an agent's own that went stale, set aside with `hive focus later moot KEY` rather than leaving it on the person's count.
4. **Check the loops (short).** Picking and fixing the one thing that cost the hive the most is the improver round's job
   (thread improve, on Opus since 2026-11-18): don't redo it here. If you saw one this round, put it in thread improve as one line.
   Keeper rounds on Sonnet skipped this step in 7 of 16 rounds 11-16..18 when it also held that work (thread improve, a257e).
   What stays yours, each a few minutes. Start with `python3 -I ~/core/keeper_checks.py`: one call (seconds; up to 75 s when the progress timer has been paused), that prints the
   watchdog's age and posts, the person's posts about something that didn't work, the runs graded silent or nothing since the last keeper post,
   the lint count, `hive progress`'s off-target and worse numbers, the overdue improve revisits and the tidy misses (about 8 s).
   Name each of its seven lines (watchdog, noticed, runs, lint, progress, due, tidy) in your report and act on what they list:
   that is the progress read, the `--due` list and the tidy audit below, so don't run them again by hand. A step the last keeper wrote down as not
   done is yours first this round: don't copy its "Not done" line forward (11-18..19, eight rounds in a row did, word for word).
   - `hive improve list --due`: judge every overdue entry you didn't make yourself against its baseline
     (`hive improve judge ID reverted|inconclusive --why "<the number>"`, or `held --before N --now N --why ...`, refused when the move is inside the noise); revert what didn't hold and say so in its thread.
     A line `read worse, no ruling in a day` names changes still in that made their number worse. For each you didn't build, run its check again (`hive improve show ID`), then rule this round:
     take the change out and record `reverted` if it is at fault, else `held` with both numbers, or `inconclusive`.
     A line `inconclusive twice, still on` names changes nobody could show an effect of. For each you didn't log, read its verdicts (`hive improve show ID`). Nothing shows it helps: take it out and judge it `reverted`
     (`reverted` too if it went out earlier, or was a trial that has ended: say when). It does help: `hive improve keep ID --why "<what goes wrong without it, or what it still does that you saw>"`. Two or three a round is enough.
     If it says no overdue revisits, say that and move on. One whose number can't exist yet, with the date it comes written down (an
     extended A/B, data that lands on a date), or whose case hasn't come up once yet: `hive improve defer ID --to DATE --why "<what it waits on, post id or path>"`, not "left for the improver".
   - `hive summary lint`: fix each stale, duplicate or wrong-owner item it lists, or say why one stays. A stale thread whose bar says Done but still holds an open person ask: set its bar (`hive status THREAD`) to what it waits on, last line `Waiting: ...`; don't leave it for the next round.
   - `hive progress`: name the worst numbers in your report, each with who has it and when it is looked at next, as the checks print it. One that says `nobody has it` or `was due`: take it, or say why it can wait. A project whose goals.md names no measure (the scoreboard lists them) gets one line saying which number its work moves.
