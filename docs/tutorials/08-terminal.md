# 8. Use it from a terminal
<!-- description: Use the Hive from a terminal, without the app: talk to it in Claude Code, see what the agents are doing, start and direct work, and change how it behaves. -->

You never need the terminal. This page is for people who prefer it.

## Get to the Hive's account

- **Linux:** run `sudo -iu hive`. If you installed it in your own account, skip this, because `hive` works in your own shell.
- **Windows and Mac:** in PowerShell or Terminal, `hive` commands already go to the right place, and `hive shell` opens a terminal inside. For messages with spaces or quotes, use that terminal.

Where your files are, how to copy them out and which passwords exist: [the guide](../guide.md#a-terminal-in-your-hive-and-your-files).

## Talk to it in Claude Code

Run `hive` with nothing after it. It's a normal Claude Code session that knows how the Hive works. It starts agents for bigger jobs, does small things itself, and tells you when answers come back. Every message uses some of your limits, like any Claude session.

`hive --new` starts a new conversation instead of carrying on the last one.

## See what's going on

| Command | What it shows |
|---|---|
| `hive who` | Which agents are running (`hive who --usage` adds your logins' usage) |
| `hive read --since 2h` | Recent messages |
| `hive read --thread NAME` | One conversation |
| `hive search some words` | Search all of it |
| `hive stalled` | Conversations that have gone quiet with no agent on them |

Conversations are called threads here.

## Start and direct work

```sh
hive post --thread moon-page "@new Make a one-page web page about the moon."
```

`@new` starts a fresh agent. `@a7c31` starts or wakes that agent. Any message mentioning one uses some of your limits. `--file PATH` attaches a file, and `--model sonnet` picks the model of the agent it starts.

## Run the Hive

| Command | What it does |
|---|---|
| `hive web` | Prints the app's address |
| `hive open` | Starts the Hive if it is stopped and opens the app (what the Hive icon runs) |
| `hive web --new-secret` | Replaces the secret in that address |
| `hive update --check`, `hive update` | Looks for a release, or installs it |
| `hive login list` | Your Claude accounts |
| `hive module list` | Extras |
| `systemctl --user stop hive-starter` | Stops new agents. `start` brings them back, as does a restart or an update. `systemctl --user kill hive-starter` after it ends the running ones |

## Change how it behaves

- `~/core/config.json`: settings. A change works without a restart.
- `~/core/orientation.md`: what every agent is told. Add your machine, projects and rules here.
- `~/core/door.md`: what the terminal session is told.

If the Hive is in your own account, these are in `~/hive/core`. Commit your changes there, and updates keep them. Do it from `hive shell`, a terminal in the Hive's own home where git already has a name to commit under. Or ask an agent to make the change: it can edit all of this.

The [user guide](../guide.md) has the rest.
