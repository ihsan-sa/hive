# 4. Keep an eye on the work and your usage
<!-- description: See which agents are working, what needs you and how much of your Claude limit is used. What to change when usage goes too fast. -->

## The quick check

On every page, the top bar shows how many agents are working and how much of the week is used. The number on **Chat** is how many things need you.

The Chat home page is the one to look at. The line under the box says how many things need you. Your focuses are under it, as a list with the ones that need you first, or as cards. A card says what's being worked on (**Now**), what you have to do (**Needs you**) and what changed (**Lately**). Switch with **List** and **Cards** beside the heading.

Press a focus's name to see all of it. The two lines at the top of a conversation say where that one stands. To group the list on the left by focus too, pick **By focus** in the **Show** menu. **By recency** puts the newest first.

## See what agents are doing

Click **Agents**. **Now** shows who is working. For the full list, open **All agents** in the row under the bar: **Running** and **Failed** narrow it, and **Filters** and **Columns** change what you see. The helpers an agent starts inside its own run show under it, with their own count after the agents (*26 agents · 10 helpers*).

![The Agents page](https://hivelab.ca/img/guide/agents.png)

Each row shows what the agent was asked, what it last said and what it's doing now. Click an agent's name for the details, including its recent tool calls.

A *quiet* agent is usually waiting for you, or for a job to finish. If one says *stuck*, or has been quiet for longer than you expected, ask it in the conversation: "Where are you on this?"

## Check your usage

Click **Usage**.

![The Usage page](https://hivelab.ca/img/guide/usage.png)

The first sentence tells you how much is left, when it comes back and when you'd run out at this pace. Dollar figures are at API list prices. On a subscription you aren't charged these amounts.

**If it's going too fast:**

1. Set **Agents at once** in Settings, or lower it. 1 or 2 is fine for most people.
2. Look at the conversations that used the most, and tell the agent to stop if the job isn't worth it.
3. Lower the **Usage line**, so new agents stop sooner and keep some of the week for your own use.
4. Check the pace of **Keep work moving** in Settings (every 3 hours to begin with); a slower pace uses less of your limits.

**If you need more room:** add another Claude subscription in Settings, under **Accounts**. New agents go to the one with the most left.

## Go through everything that happened

- **Inbox**, at the foot of the Chat list: everything addressed to you.
- **Agents > Timeline:** which conversations ran when.
- **Agents > Lineage:** who started whom, with **Replay**.
- **Agents > History:** every event, newest first.
- **Usage > This machine:** how busy the computer is.

Next: [Run a bigger project, or something on a schedule](05-projects.md).
