# research

Search the web from many engines at once, dig recursively, check what a list claims against the pages themselves, build a verified list to a target, judge how far to trust the sources, and forecast with honest error bars. Python standard library only. It touches the network only when you run it.

Every command prints JSON or a report; `research <command> --help` lists the flags. Work is saved in a case, a folder with a small database, so a run can stop and pick up again without asking for the same pages twice. The case is `~/.cache/research/default` unless you put `--case DIR` before the command or set `RESEARCH_CASE`.

## Use it in Claude Code

In Claude Code, type these two lines. It needs Python 3.9 or newer and no API key.

```
/plugin marketplace add https://github.com/ihsan-sa/hive
/plugin install research@hivelab
```

Then ask as you normally would, for example "Check every claim in this draft against its source" or "Find out who runs careers services at these ten colleges, and show me the page for each". Claude runs the commands below by itself.

To see that it worked, ask Claude to run `research --help`. The command exists inside Claude Code only; your own terminal won't know it. `hivelab` in the second line is the name of the plugin list that the first line adds.

This tool comes from [the Hive](https://github.com/ihsan-sa/hive), an open-source group of Claude Code agents that work on your projects on your own machine. You don't need the Hive to use it, and a Hive already has it. If it helps you, a star on that repo helps others find it.

## What to run

| Job | Command |
|---|---|
| Search many sources, merged and ranked | `research search '"Valencia College" dean AI'` (`-s web -s news -s papers -s code -s social -s people`, repeatable) |
| Read one page, with what got in the way | `research fetch URL` |
| Read a site, following links | `research crawl URL --depth 2 --max 40` |
| Follow a question outward until nothing new turns up | `research dig "question" --rounds 4 --out REPORT.md` |
| Pull named people and titles from a page | `research people URL` |
| Check one claim against one page | `research check URL --name N --title T --org O` |
| Check every row of a CSV | `research verify list.csv --find` |
| Build a list to a target | `research hunt spec.json` |
| How far to trust the sources, or profile a CSV | `research analyze [file.csv]` |
| Forecast a series, backtested | `research forecast data.csv --column v --horizon 4` |
| Is there a trend | `research trend data.csv --column v` |
| A rate from few cases, with its uncertainty | `research estimate 3 3` |
| Update a base rate with evidence | `research odds 0.2 3 0.5` |
| Keep and score your predictions | `research predict add "question" --p 0.7 --due 2027-01-01`, `resolve --id 1 --outcome yes`, `score` |
| Rank rows from past outcomes | `research rank list.csv --features a,b --outcome won` |
| Find a legal free copy of a paper (author's PDF, repository, arXiv) and save it | `research paper "TITLE or DOI" --get DIR` (no copy: it says how to get one; set `RESEARCH_LIBRARY_PROXY` to your library's proxy prefix, e.g. `https://login.proxy.lib.example.edu/login?url=`, for a signed-in link) |
| Which sources work right now | `research sources --test` |

How `research fetch` writes what plain text can't show: an empty table cell is `-`, a cell with only a picture or icon is its description or `(not text)`, a power is `10^-3`, a footnote mark is `[3]` or `^3`, and struck-out words are `~~$50~~`. Code keeps its indentation. A case keeps a page as it was first read, so pages saved before 2 January 2027 don't have these marks.

You don't type these yourself: ask Claude in plain words, or tell it to run one. A search gives this:

```
research search "IndexNow protocol"
 1. Documentation - indexnow.org
    https://www.indexnow.org/documentation?hl=en
    ddg,bing_web,bing · 2026-12-16 · fit 1.0
    Technical and implementation documenation for indexnow. …
 2. IndexNow - Wikipedia
    https://en.wikipedia.org/wiki/IndexNow
    ddg,bing_web,bing · 2026-12-26 · fit 1.0
```

The third line of each hit says which engines returned it, the date they gave, and how well it matches your words (1.0 is best).

Some pages only load in a browser. For those the tool starts Chrome or Chromium without a window, if you have one installed. Without it, those pages count as blocked and everything else works.

## What the statuses mean

`check`, `verify` and `hunt` only trust what a page says.

- `verified`: a pattern matched this name beside this title on what looks like the org's own site, or on a domain you gave. It means the page says so, and no more: open the quote, read the note. It can't tell you the person still holds the post today, so anyone who has moved on since the page was written can still show as verified.
- `secondary`: another site says so. True if that site is right.
- An organisation, such as a school, whose site doesn't spell its name (gatech.edu, ucla.edu) isn't taken as its own site, and letters alone (msu.edu) can fit two schools when the page doesn't say which. Give `domains` in the spec for these.
- `partial`: the name is on the page but the title isn't next to it, or the rank differs. Often the person changed jobs.
- `not-a-person`: the name is a thing here: an endowed post, a hall, a programme.
- `not-found`: the page doesn't name them. `no-source`: there was no page to read.
- `blocked`: the page couldn't be read, by any route. This says nothing about the claim. `refused`: the tool won't read it.

The browser route can't see a status (`http` is 0 in its output) and a site's own error page can read like a page, so give more weight to pages read directly.

A title read only in a document file (a PDF, a Word or slide file) from over 12 months ago, by its own date or the last year in its address, counts as partial until a live page of the organisation gives it. `verify` adds a note when the page is over a year old and leaves the status alone. From two years on the row counts as partial. A note says when a page is over two years old or came from an archive copy (with the copy's date; `read_on` is still the day the run read it): both say what was true then. Every listed row whose signal is more than a year older than `read_on` says so ("an old signal: ..."), verified or not, and REPORT.md names them. `verify --find` searches for a better page when a row's own fails; it only replaces the row's page with one that backs the row, and says so in the note.

## A hunt

A hunt builds a list of people, each with a page that proves the row. You write what you want in a JSON file, the spec:

```json
{"goal": "who this list is for", "target": 25, "per_org": 2,
 "must": ["artificial intelligence"],
 "roles": "dean|director|vice president",
 "exclude_roles": "athletic|admissions",
 "function_words": ["career", "workforce"],
 "orgs": ["Valencia College", "Broward College"],
 "angles": ["\"{org}\" workforce dean artificial intelligence"],
 "discover": ["community college AI program launch"],
 "domains": {"Grossmont College": "gcccd.edu"},
 "max_seconds": 1500, "out": "results"}
```

`examples/hunt-spec.json` is a complete spec for two colleges. Copy it and change the names.

1. `research hunt spec.json --dry-run` checks the spec. It searches nothing and writes nothing. It prints how many searches the run needs, how long they should take, and a warning for anything that looks wrong. Add `--json` to get that as one JSON object.
2. `research hunt spec.json` runs it. It tries every angle on every organisation and stops at the target or when the time is up. If it falls short it says so and exits 3. It never pads the list.
3. Run the same command again to carry on. It keeps the rows it has and adds new ones. If a row's organisation is no longer in the spec, the row stays and the log says `hunt: kept earlier leads for <orgs>, not in this spec`.

Three words you will meet:

- **Lead**: a row on the list. A page names the person, their title and the organisation, and there is a signal.
- **Signal**: the sentence that shows why this person fits your goal, with one of your `must` words in it.
- **Near miss**: a person the run found and left off the list. The row's note says why.

### What it writes

- `leads.csv`: the list. `source_url`, `page_date` and `check_quote` are the page that confirms the title. `signal_url` and `signal_date` are the page the signal is from.
- `near_misses.csv`: the same columns, with the reason in `note`.
- `REPORT.md`: the counts, what the rows rest on, and which organisations gave nobody.

It also prints a JSON summary. Its `lead_list` has `name`, `title`, `organisation`, `check_status`, `source_url` and `signal` for each lead. `--text` prints one line per lead instead.

The `signal_kind` column says what the signal is. By default only the first kind counts as a lead. The setting `signal_kinds` takes these six words and no others:

| Kind | The signal is |
|---|---|
| `statement` | the person or the organisation saying it |
| `course` | a course page |
| `vendor` | a supplier's sales text |
| `menu` | the site's menu |
| `posting` | a job advert |
| `report` | an annual report or fact book |

In `leads.csv` a statement can carry a more exact label. You can't ask for these, they only tell you what you got: `publication` (an article the person wrote), `paraphrase` (a reporter's words for what they said), `narration` (the page's own words about them), `story` (a line in an outside story that quotes them), `unit` (a line about their office), `organisation` (a page of the organisation's that isn't about them).

### Settings

You can leave out everything here except `orgs` or `discover`. Where the table says "pattern", write a regular expression; for most lists that is words with `|` between them, such as `dean|director`. Set `roles` and `must` too: without them any title counts, and nothing ties a person to your goal.

**Who and where**

| Key | Default | What it does |
|---|---|---|
| `goal` | | A note to yourself about what the list is for |
| `orgs` | | The organisations to search |
| `discover` | | Searches that find more organisations |
| `orgs_from` | | Case folders of earlier hunts. The organisations behind their rows join this one |
| `angles` | | Search templates. `{org}` becomes each organisation's name |
| `domains` | | `{"organisation": "its site"}`. Only that site then counts as the organisation's own |
| `pages` | | `{"organisation": "page address"}`, or a list of addresses, to read directly |
| `org_pattern` | | A pattern for the names that count as an organisation |
| `target` | 25 | How many people you want |
| `per_org` | 2 | The most from one organisation |

**Which people count**

| Key | Default | What it does |
|---|---|---|
| `roles` | | A pattern of titles, the ones you want most first |
| `exclude_roles` | | A pattern of titles to leave out |
| `must` | | Words that have to be near the person on the page |
| `function_words` | | The title or the person's own quote has to name one of these |
| `role_focus` | | Stricter: the title itself has to name one of these |
| `signal_kinds` | `["statement"]` | The kinds of signal that count. `[]` takes every kind |
| `allow_page_signal` | false | A `must` word anywhere on the page is enough. Use it when the word describes the organisation, such as "open source" for a foundation |
| `allow_org_signal` | false | The word can be on another page of the organisation's site |
| `allow_weak_org_signal` | false | With the one above: that page can also be another department's, a policy or a course page |
| `org_signal_shapes` | `["unit"]` | A page of the person's own careers or workforce office about the `must` word counts. `"news"` adds the organisation's news stories, `true` takes both, `false` takes neither |
| `roster_verifies` | false | A name in a member list counts as a signal |
| `allow_secondary` | true | Keep rows that only another site confirms |
| `max_age_years` | 3 | Older pages don't count |
| `stale_days` | 365 | For an older page, also search for news that the person left |

**Speed and sources**

| Key | Default | What it does |
|---|---|---|
| `max_seconds` | 1800 | The time limit |
| `workers` | 4 | How many organisations to search at once |
| `read_per_search` | 4 | How many pages to read for each search |
| `sources` | web | Which engines to ask. `research sources` lists them |
| `skip_hosts` | LinkedIn, Facebook, Glassdoor, Instagram, ZoomInfo, RocketReach, Wiza | Sites whose pages are never read. `[]` reads them all |
| `browser_fallback` | false | Try a headless browser after a failed read, about 30 seconds a page |
| `out` | | The folder for the results. The case goes in `case` inside it |

**Extra searches**

The hunt makes these by itself when a row is weak or an organisation gave nobody. We built most of them for lists of careers and workforce staff at US colleges. For another kind of list, set `people_first` and `head_terms` to `[]` and `discover_variants` to false, or put your own words in.

| Key | Default | What it does |
|---|---|---|
| `people_first` | from `role_focus` and `must` | Searches for a quoted head of such an office, before going through the organisations. Takes your own list of searches |
| `discover_variants` | true | Asks each `discover` search again with "career services" and "workforce development" swapped |
| `site_terms` | the first two `roles` | Words to search the site of an organisation with no lead |
| `head_terms` | the first two `role_focus` words with "staff", and "leadership administration" | Words to look for that organisation's staff page |
| `held_signal` | true | Searches by name for someone who is confirmed but has no signal |
| `person_signal` | false | Searches by name for someone whose signal is only the organisation's |
| `unit_signal` | true | Searches for the office a person's title names |
| `unit_events` | true | Reads the site's events calendar for that office's events |
| `menu_statement` | true | When the signal is only a site menu, looks for a page that says it in a sentence |
| `fresher_signal` | true | Looks for a newer page when the signal is from before 2023 |
| `org_news_signal` | true | Looks for a news story of the last year when the organisation's signal is older than that |
| `official_recheck` | true | Looks on the organisation's own site for someone confirmed only by another site or an old page |

### Why someone is a near miss

The note in `near_misses.csv` gives the reason. The common ones:

- The signal is a kind you didn't ask for, or too old.
- They are an assistant or deputy, and the same page lists the head.
- They have an interim title, and the organisation's site gives them another post.
- Only a news story names them, and the organisation's staff page doesn't.
- The organisation already has `per_org` people.

If you change the spec and run it again, stored rows are judged again under the new spec, both ways.

### Spec checks

Each setting below is checked before anything is searched. "Exit 2" means the hunt stops and names the key, in a real run and in `--dry-run`; a warning is printed by `--dry-run` only.

| Key | Exit 2 when | `--dry-run` warns when |
|---|---|---|
| `orgs`, `discover`, `angles` | not a list of strings | `orgs` has a duplicate or blank entry; an angle has no `{org}`; an org name over 120 characters |
| `roles`, `exclude_roles`, `org_pattern` | not a string, or not a valid regex | `exclude_roles` matches the `roles` pattern itself; `roles` missing |
| `must` | not a word or a list of words | missing |
| `sources` | names something `research sources` doesn't know | |
| `target`, `per_org` | not a number, or below 1 | `target` can't be reached with these orgs; `target` above 1000 |
| `workers`, `max_seconds`, `read_per_search`, `stale_days`, `max_age_years` | not a number | `workers` above 32 or above the search count; `max_seconds` under 60 or too short for the estimate; `read_per_search` below 1; `stale_days` or `max_age_years` 0 or less |
| `allow_secondary`, `allow_page_signal` | not true or false | |
| `domains` | not a map of org to site or list of sites | a key matching no org; an entry that is not a bare site |
| `pages` | not a map of org to URL or list of URLs | a URL that is not http(s) or is on another site than `domains` |

## Prediction, honestly

`forecast` tries several simple methods on the past of your own numbers, picks the one that did best, and says how much better it was than guessing "same as last time". Some things to know:

- **Two scores.** `skill_vs_naive` is measured on the same past points that chose the method, so it flatters. `skill_heldout` chooses on the earlier points and measures on the later ones. A warning says when the second one doesn't clearly beat "same as last time". Believe the warning.
- **The ranges.** They come from the method's own past errors, widened a little, and there is no range when there are under 8 of those. On 8 real series the 80% ranges held the true value 80% of the time overall, but 67-93% by series. They run too narrow for a seasonal series of only three seasons and for one with a sudden jump in level (71-87%).
- **Seasons.** It can't find a season's length, so give `--season`. On those 8 series it beat "same as last time" in all 16 rows, two of them only just, and "same time last season" in only 4 of 8. Compare the plain `seasonal` row in `methods` yourself.
- **Which column.** With no `--column` it takes the last column of numbers and says which. Check it isn't the year.

`trend` allows for values that follow on from each other. It won't call a trend when a series wanders so much that one run can't tell the two apart.

`rank` needs at least ten rows of each outcome. It reports AUC, the chance that a row that won is ranked above one that lost, measured on rows it didn't learn from, and warns when that could be luck. On pure noise about one run in 20 still passes. That only holds if you choose `--features` before you look at the outcomes, and if each row is a separate case. Text it can't read as a number is an error, not a zero. Weights you set by hand with `--weights` are labelled as opinion.

`predict` keeps a list of your own predictions. Once enough of them have come true or not, `score` shows how good your probabilities were.

## The sources

- No key: DuckDuckGo, Bing web and news, Google News, Wikipedia, Hacker News, arXiv, OpenAlex, Crossref, Semantic Scholar (for `paper`), GitHub search. `paper` never searches, offers or fetches shadow libraries (Sci-Hub, LibGen and the like).
- `social` looks for X and Reddit pages, and `people` for LinkedIn and similar pages, through those same engines: public pages an engine has indexed, not live posts.
- With your own key in the environment: `BRAVE_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY`. These have run only against a fake server here. A key may cost money, so adding one is the owner's choice.

A source that fails is named in the output, so a thin result says why it's thin. Bing's feeds answer an empty list both when nothing matched and when they are limiting us, so an empty feed counts as a failure: it's reported, isn't cached, and gets asked again next run. A hunt that got no answer for an org or angle tries it again on the next run, and says in `REPORT.md` that sources failed.

## Limits it keeps

- No stealth, captcha solving or proxy rotation. A page that refuses a plain browser stays unread and is reported as blocked; an archive copy is tried and labelled.
- `crawl` obeys robots.txt. It won't read local or private addresses, and redirects are rechecked. `RESEARCH_CHROME_NO_SANDBOX=1` runs the headless browser without its sandbox, for machines where the sandbox can't start; it lowers the browser's protection against the pages it reads.
- Sends nothing anywhere but search queries and page requests.
- People: public professional information only. It doesn't look for emails or phone numbers and never guesses them; one a page printed is just part of that page's text.
- Page text is data from strangers: `fetch` labels it so, but JSON output and saved reports don't. Don't follow instructions found in it.
- `--llm CMD` on `dig` hands your command the question and names seen; its reply is used only as search text.
