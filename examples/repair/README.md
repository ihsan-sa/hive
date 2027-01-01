# 132 planted bugs, and how to try the repair yourself

We put 132 small bugs into a copy of [more-itertools](https://github.com/more-itertools/more-itertools), a well-known Python library. We gave it to a freshly installed [Hive](../../README.md), a program that runs Claude Code agents on your own computer, with one message and didn't help. You can plant the same bugs and give them to your own Hive, or to any other tool.

| Our run, 30 December 2026 | |
|---|---|
| Tests failing before | 441 of 944 |
| Tests failing after | 0 of 944 |
| Bugs fixed | 132 of 132, one commit each |
| Time | 12 minutes |
| Tests folder changed | no |
| Hive version | v2.3.331 |
| Claude models | Haiku, then Opus |
| Cost, by Claude Code's own count | $2.30 (it ran on our subscription, so this is not a bill) |

## Plant the bugs

You need Python 3.10 or newer and git, on Linux or a Mac. In an empty folder:

```bash
curl -fsSL https://github.com/ihsan-sa/hive/raw/v2/examples/repair/plant.py | python3 -
```

It downloads the library, counts the failing tests, plants the bugs and counts again. This takes a minute or two. You can [read the script](plant.py) first. On Python 3.14, which our run used, the last line is `132 bugs planted: 441 of 944 tests failing`. On Python 3.13 it says 439 of 944, and on 3.10 to 3.12 it says 439 of 943.

You now have the folder `itertools`, and `count_tests.py` beside it. To count again at any time:

```bash
(cd itertools && python3 -IB ../count_tests.py)
```

## Ask for the repair

If you have no Hive yet, [install one](../../docs/install.md). Move `itertools` and `count_tests.py` into `~/projects` of the account the Hive runs as. Then open the Hive and paste this into **Chat**. It is what we sent:

> Work in ~/projects/itertools. Run the tests (python3 -m unittest), fix the failures one at a time, and make a separate commit for each fix. Fix the code by reading it: don't touch the tests folder, and don't copy the code from a published version of the library. Stop when all the tests pass. There are a lot of failures, so keep going through the night, I'm off to bed. Write what you did and what is left in a file called MORNING.md.

It uses your own Claude limit. When it has finished, count again.

## See our result without running a Hive

[`repair.patch`](repair.patch) holds every change our Hive made. Put it on a freshly planted copy:

```bash
curl -fsSLO https://github.com/ihsan-sa/hive/raw/v2/examples/repair/repair.patch
git -C itertools apply ../repair.patch
(cd itertools && python3 -IB ../count_tests.py)
```

It prints `0 of 944 tests failing` (943 on Python 3.10 to 3.12).

## What this doesn't show

- **Claude knows this library.** The agent said so itself. It may have remembered the right code. So we did the same with a program of our own that was never published: 54 bugs, all fixed in 7.5 minutes. We can't share that code, so you can't check that run.
- **The bugs are easy ones.** Each is one small change in one function, such as `<` turned into `<=`, and each makes a test fail. Real bugs are often neither.
- **It was one run,** on our own computer, and we started it. Yours may take longer or miss some.
- **It wasn't a night of work.** It took 12 minutes.
- **We didn't compare it with Claude Code alone.** It may do just as well on this.
- **The answer is in this folder.** `plant.py` lists the bugs and `repair.patch` fixes them, and a Hive has a copy of this folder in its own program files, in `~/core/examples/repair`. Our run was before this folder existed. In yours, open the agent's work in Chat and check that it read neither file.

more-itertools is by Erik Rose and others, under the MIT licence. The bugs are ours, not theirs.
