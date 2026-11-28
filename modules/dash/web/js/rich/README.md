# Rich blocks: how a reply's fences draw

Every fenced block in a post goes through `fenceBlock()` in `blocks.js`. Its first word picks a kind from `KINDS`; an unknown word draws as code. The look is the house look in `core/help/draw.md` (for agents) and `css/rich-a.css` (for the code).

## Add a kind

1. **One line in `KINDS`** (`blocks.js`): `mykind: myFigure`. The drawing lives in its own file, `mykind.js`.
2. **Wrap it in `figure(spec)`** from `figure.js`. That gives it, for free, the title bar, Collapse, zoom and full screen, Source and Copy, Ask, the note when it can't draw, keeping its size between polls, and drawing only near the screen. `spec` is `{ kind, label, title, src, reserve, draw }`; `draw()` is async and returns `{ svg }` (an SVG element, zoomable) or `{ own }` (any element), or throws an `Error` whose message is the one short line the reader sees.
3. **Load its library late**, inside `draw()`: `loading ||= import(new URL("../../vendor/x/x.min.js", import.meta.url).href)` (see `wave.js`). A thread without the kind never fetches it. Vendor the file; no CDN.
4. **Build nodes, never HTML.** Use `h()` from `core/dom.js`; run any SVG a library hands back through `cleanSvg()` (`sanitize.js`). No `innerHTML`.
5. **Take its tones from the `--fig-*` variables** in `css/rich-a.css` and the page tones (`--ink`, `--ink-2`, `--ink-3`, `--line`, `--accent`), so it follows light and dark and a later look changes it in one place. Its own CSS rules hang on `html[data-look=a] .rc-fig[data-block=mykind]`.
6. **A check in `test/drive_rich.mjs`**: a post with the fence in the rich fixture, and an assertion that it drew (and one that bad input shows the note, not a blank).
7. **One line in `core/help/draw.md`** under "Pick by intent", saying when to use it. The fence's syntax goes in the orientation's "What the chat draws", through rsi-lab.

## Or no code at all

An `html` fence is a page of its own, run sandboxed by `artifact.js` with the house kit: the tones as CSS variables, `hive.color`, `hive.svg()` and `hive.chart()`. A new kind of picture can start there and become a fence only if it keeps being wanted.

## What to keep

Be selective: no frame, card or shadow round a drawing; tools show on hover; one short line when it fails. If a new kind needs a rule that breaks one of these, say why in a comment beside it.
