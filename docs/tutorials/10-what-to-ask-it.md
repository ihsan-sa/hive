# 10. What to ask it
<!-- description: Ten jobs to give a Claude Code agent, with messages to paste: a web page, a researched report, an overnight run that fixes failing tests, a circuit board. -->

Ten jobs to try. Paste the message and put your own words in the [brackets].

The times and usage are rough, from our own Hive. We've done each of these there with messages like these, but nobody new has tried them on a clean install yet. The **Usage** page shows what a job used on yours. Some need an extra, and [tutorial 6](06-extras.md) shows how to add one.

**Start with 1 if you have never used it.** Read [tutorial 5](05-projects.md) before the overnight ones.

## 1. A web page or small tool

> Make a one-page website for [what it is]. Put [the sections you want]. When it's done, attach it here.

A few minutes, small usage. You get a file that opens in your browser. Say "make the header blue" and the agent changes it.

## 2. A printable kit or document

> Make a [murder mystery for 8 guests, about one hour]. I need a host guide, character sheets and clues, as one PDF I can print.

10 to 30 minutes, small to medium usage. You get the pages as HTML and PDF.

## 3. A researched report with sources

> Find out [your question]. Use at least five sources, link each one, and say which claims you could not confirm. Give me a one-page summary first.

10 to 30 minutes, medium usage. You get a document. Open two of the links yourself, because agents can be wrong.

## 4. A spreadsheet from messy files

> I've attached [receipts, statements or a CSV]. Total them by category and month, flag anything odd, and give me a spreadsheet.

A few minutes, small usage. You get a .xlsx or .csv, and a list of what the agent could not read.

## 5. An overnight run that fixes failing tests

> Work in [path or repo]. Run the tests, fix the failures one at a time, and make a separate commit for each fix. Don't touch [what's off limits]. Stop after [N] fixes or when the tests pass. Write what you did and what is left in a file called MORNING.md.

Hours, so leave it overnight. It uses a lot, so ask for a plan and its cost first. You get the commits, and a note on what is done and what stopped. A second agent can check the first.

## 6. A second opinion on a design or code

> Review [attached design or repo] as a skeptical expert. List the five biggest risks, ranked, each with the evidence. Don't change anything.

10 to 20 minutes, medium usage. The agent only reads, and you get a ranked list.

## 7. A circuit board

Needs the **pcb-flow** extra.

> Design a small board: [what it does, size, power, connectors]. Check it, and give me the files to order it.

An hour or more, large usage. You get the board files and a check report. Complex high-speed routing is still best left to a person.

## 8. A chip block

Needs the **chip-flow** extra.

> Build [a small digital block] for [process] and run the checks. Report what passes and what fails.

Hours, large usage. You get the design, and a report on what passed and what failed.

## 9. A short film of your own project

Needs the **video** extra.

> Make a 30-second film showing [what the project does]. Use the files in [folder].

10 to 30 minutes, medium usage. You get a video file.

## 10. Something every morning

> Every morning at 7, [check X and write me a short note]. Tell me how you'll do it first.

The agent sets up a scheduled job, and you get a note each morning. A plain script uses none of your limits, and one that runs an agent uses a little. See [scheduled work](05-projects.md).

## When it goes wrong

- Ask "what did you do, and what is left?" in the conversation.
- If usage runs high, ask for a plan and its cost before big jobs, and check **Usage**.
- If it stops half way, say "carry on from where you stopped".

Back to the [guide](../guide.md#asking-well).
