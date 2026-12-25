// Icons for the chrome (redesign 2026-11-04, thread ui-redesign). 24-unit grid, 1.7 stroke, styled by .ic in components.css.
// Each entry is one or more path strings. Built with createElementNS: no innerHTML.
const P = {
  chat: ["M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"],
  agents: ["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20a6.5 6.5 0 0 1 13 0", "M16 4.3a3.5 3.5 0 0 1 0 6.4", "M18.5 14.5a6.5 6.5 0 0 1 3 5.5"],
  usage: ["M4 20V10", "M10 20V4", "M16 20v-7", "M21 20H3"],
  settings: ["M4 7h10", "M18 7h2", "M4 17h4", "M12 17h8", "M16 5v4", "M10 15v4"],
  more: ["M5 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4", "M12 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4", "M19 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4"],
  search: ["M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z", "M20 20l-4.6-4.6"],
  new: ["M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6", "M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"],
  sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  moon: ["M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"],
  auto: ["M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M12 4v16"],
  expand: ["M15 4h5v5", "M9 20H4v-5", "M20 4l-6 6", "M4 20l6-6"],
  shrink: ["M19 10h-5V5", "M5 14h5v5", "M14 10l6-6", "M10 14l-6 6"],
  grid: ["M4 4h6.5v6.5H4z", "M13.5 4H20v6.5h-6.5z", "M4 13.5h6.5V20H4z", "M13.5 13.5H20V20h-6.5z"],
  slide: ["M9 7l-5 5 5 5", "M15 7l5 5-5 5"],
  arrow: ["M5 12h14", "M14 7l5 5-5 5"],
  cube: ["M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z", "M4.5 7.7L12 12l7.5-4.3", "M12 12v8.5"],
  chip: ["M7 7h10v10H7z", "M10 4v3", "M14 4v3", "M10 17v3", "M14 17v3", "M4 10h3", "M4 14h3", "M17 10h3", "M17 14h3"],
  wave: ["M4 4v16h16", "M7 14c2-8 4-8 6-2s3 4 6-3"],
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  upload: ["M12 15V4", "M7 9l5-5 5 5", "M5 20h14"],
  plus: ["M12 5v14", "M5 12h14"],
  image: ["M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "M9 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z", "M20 15l-5-5-9 9.5"],
  minus: ["M5 12h14"],
  home: ["M4 11 12 4l8 7", "M6 9.5V20h12V9.5", "M10 20v-5h4v5"],
  "arrow-up": ["M12 19V5", "M6 11l6-6 6 6"],
  reply: ["M9 14L4 9l5-5", "M4 9h10a6 6 0 0 1 6 6v5"],
  copy: ["M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z", "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"],
  link: ["M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1", "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"],
  info: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v5", "M12 8h.01"],
  check: ["M5 12.5l4.5 4.5L19 7"],
  box: ["M12 3l8 4.5v9L12 21l-8-4.5v-9z", "M4 7.5l8 4.5 8-4.5", "M12 12v9"],
  plug: ["M12 22v-5", "M9 8V2", "M15 8V2", "M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"],   // a connected tool (composer.js Your tools)
  bands: ["M4 6h16", "M4 12h10", "M4 18h13"],
  web: ["M6 6l12 2-1 9-9 1z"],
  orbit: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"],
  lineage: ["M4 12h5", "M15 6h5", "M15 18h5", "M9 12l6-6", "M9 12l6 6"],
  chevron: ["M6 9l6 6 6-6"],
  play: ["M8 5.5v13l11-6.5z"],
  pause: ["M8 5v14", "M16 5v14"],
  stop: ["M9 7h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"],   // filled by .btn-stop
  "chevron-down": ["M6 9l6 6 6-6"],
  "chevron-up": ["M6 15l6-6 6 6"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  sidebar: ["M5 4h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 4z", "M9.5 4v16"],
  "chevron-left": ["M15 6l-6 6 6 6"],
  "chevron-right": ["M9 6l6 6-6 6"],
  filter: ["M4 6h16", "M7 12h10", "M10 18h4"],
  lock: ["M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z", "M8 11V8a4 4 0 0 1 8 0v3"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
  shield: ["M12 3l7 3v6c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z"],
  dial: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 12l4-4", "M12 3v2", "M3 12h2", "M19 12h2"],
  board: ["M4 4h16v16H4z", "M4 9h16", "M9 9v11"],
  attach: ["M20 11.5l-8.1 8.1a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  star: ["M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"],
  pin: ["M9 4h6", "M10 4v5l-3 4h10l-3-4V4", "M12 13v7"],                       // threads: a3100
  file: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5"],
  open: ["M14 4h6v6", "M20 4l-8 8", "M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"],   // open elsewhere (the full Documents page)
  layers: ["M12 4l8 4-8 4-8-4z", "M4 12l8 4 8-4", "M4 16l8 4 8-4"],   // the KiCad viewer's layer list
  fit: ["M4 9V4h5", "M15 4h5v5", "M20 15v5h-5", "M9 20H4v-5", "M9 9h6v6H9z"],   // fit the whole drawing in view
  ruler: ["M3.5 15.5l12-12 5 5-12 12z", "M7 12l2 2", "M9.8 9.2l2.8 2.8", "M12.6 6.4l2 2"],   // measure on a drawing
  marquee: ["M4 8V4h4", "M16 4h4v4", "M20 16v4h-4", "M8 20H4v-4"],   // draw a box
  doc: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5", "M9 13h6", "M9 17h4"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  hive: ["M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z", "M12 8.5l3 1.75v3.5L12 15.5l-3-1.75v-3.5z"],
  archive: ["M4 5h16v4H4z", "M5 9v10h14V9", "M10 13h4"],
  trash: ["M4 7h16", "M9 7V4.5h6V7", "M6 7l1 13h10l1-13", "M10 11v6", "M14 11v6"],
  bell: ["M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z", "M10 20.5a2 2 0 0 0 4 0"],
  mic: ["M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z", "M6 11a6 6 0 0 0 12 0", "M12 17v4"],
  phone: ["M5 4h3.5l1.7 4.3-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2L20 15.5V19a1 1 0 0 1-1.1 1A16 16 0 0 1 4 5.1 1 1 0 0 1 5 4z"],
  edit: ["M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"],
  retry: ["M20 12a8 8 0 1 1-2.3-5.7", "M20 4v4h-4"],
  yours: ["M12 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z", "M5 20c1.2-3.5 4-5 7-5s5.8 1.5 7 5"],   // the rail's Yours, Inbox and Mail rows (R7b S2; the hand-off's icons)
  pen: ["M15.5 4.5l4 4L9 19l-5 1 1-5z", "M13.5 6.5l4 4"],   // ink: the pen (ink/over.js)
  scribble: ["M3 16c1.5-4 3.5-8 5-8 2 0-1.5 8 .5 8s2.5-5 4.5-5-.5 5 1.5 5 3-3 6-4", "M3 20h18"],   // ink: Write text (ink/type.js)
  highlighter: ["M14 4l6 6-7.5 7.5h-3L7 15v-3z", "M7 15l-3 5h5l1.5-2.5", "M11 7l6 6"],
  eye: ["M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z", "M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"],
  "eye-off": ["M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z", "M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z", "M4 4l16 16"],
  eraser: ["M8.5 19L4 14.5a1.5 1.5 0 0 1 0-2.1L12.4 4a1.5 1.5 0 0 1 2.1 0L20 9.5a1.5 1.5 0 0 1 0 2.1L12.5 19z", "M9 9.5l5.5 5.5", "M8.5 19H20"],
  lasso: ["M12 15c4.4 0 8-2.2 8-5s-3.6-5-8-5-8 2.2-8 5c0 1.6 1.2 3 3 4", "M7 14c-1 1.5-.5 3.5 1.5 3.5S10 16 9 15", "M8.5 17.5c0 1.2-.6 2.2-1.5 2.5"],
  undo: ["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  redo: ["M15 14l5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
  whiteboard: ["M4 5h16v11H4z", "M12 16v4", "M8 20h8", "M7.5 12.5c1.5-3 3-3 4.5-1s3 2 4.5-1.5"],
  inbox: ["M4 13l2.5-7h11L20 13v6H4v-6z", "M4 13h5l1 2h4l1-2h5"],
  mail: ["M4 6h16v12H4z", "M4 7l8 6 8-6"],
  outbox: ["M4 13v6h16v-6", "M4 13h5l1 2h4l1-2h5", "M12 3v8", "M8.5 6.5L12 3l3.5 3.5"],   // the Outbox page: a tray with a letter going up
};
const NS = "http://www.w3.org/2000/svg";
export function icon(name, { cls } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", cls ? "ic " + cls : "ic");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of P[name] || []) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); svg.appendChild(p); }
  return svg;
}
export const hasIcon = name => name in P;
