CodeMirror 6, MIT (see LICENSE). The text editor of ui/livemd.js, which shows a Markdown document as
finished text while it is written.

codemirror.js is one minified ES module, bundled with esbuild from these npm packages (MIT, all of
them; fetched with npm pack --ignore-scripts, checksums compared with the registry's):

  @codemirror/state 6.7.6, @codemirror/view 6.43.15, @codemirror/commands 6.11.2,
  @codemirror/language 6.13.1, @codemirror/streamparser 6.0.0, @lezer/common 1.5.7,
  @lezer/highlight 1.2.5, @lezer/lr 1.4.14, style-mod 4.1.5, crelt 1.0.7, w3c-keyname 2.2.8,
  @marijn/find-cluster-break 1.0.4

It exports Annotation, Decoration, EditorSelection, EditorState, EditorView, Prec, RangeSet,
StateEffect, StateField, Transaction, WidgetType, history, historyKeymap, indentLess, indentMore,
isolateHistory, keymap, redo, standardKeymap and undo. No language, theme, search or completion.

One change to the bundle: its class names start with lmd- in place of cm-, because the app's chat
styles already use cm-.

@codemirror/view stays at 6.43.15. With 6.44.4 a row typed under an opened table lost the line breaks
after it. test/drive_doc_cells.mjs checks this ("a row typed there changes nothing after it"): run it
before you take a newer version.
