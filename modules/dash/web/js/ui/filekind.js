// What a file is, in words anyone knows, with a drawing of it. Every place that shows a file asks here, so a file reads the same in a chat, the side
// panel, Files, Outputs, Knowledge and a project's papers. Nothing is imported, so the new page (modules/front) can load this file as it is.
// A name's ending is looked up in a list. To add a kind: a row below, a drawing in DRAW if none fits, and its words in core/lang-<code>-kinds.js.
const ROWS = [   // the words, the drawing, the endings
  ["Circuit board", "pcb", "kicad_pcb,brd,pcbdoc"], ["Schematic", "sch", "kicad_sch,schdoc"], ["Board project", "pcb", "kicad_pro"],
  ["Part symbol", "sch", "kicad_sym"], ["Part footprint", "pcb", "kicad_mod"], ["Board rules", "settings", "kicad_dru"],
  ["Factory file", "layers", "gbr,gtl,gbl,gts,gbs,gto,gbo,gtp,gbp,gko,gm1,g1,g2,g3,g4,drl,xln,gbrjob"],
  ["3D model", "cube", "step,stp,iges,igs,stl,wrl,glb,gltf,3mf,obj,fcstd"], ["3D print file", "cube", "gcode,bgcode"], ["3D model code", "cube", "scad"],
  ["Chip layout", "chip", "gds,gdsii,gds2,oas"], ["Chip data", "chip", "lef,def"], ["Firmware", "chip", "uf2,hex,elf"],
  ["Signal plot", "wave", "vcd,fst,raw"], ["Circuit simulation", "sim", "cir,sp,spice,ckt"], ["Model library", "sim", "lib"], ["Part libraries", "list", "lib-table"], ["Netlist", "flow", "net,cdl"],
  ["Picture", "image", "png,jpg,jpeg,gif,webp,avif,bmp,ico,svg,tif,tiff,heic,heif"], ["Video", "video", "mp4,webm,mov,m4v,mkv,avi"],
  ["Sound", "sound", "mp3,wav,ogg,oga,opus,m4a,aac,flac,weba"], ["PDF", "pdf", "pdf"], ["Web page", "page", "html,htm"],
  ["Document", "doc", "md,markdown,mdown,rst,adoc,org,odt,rtf"], ["Word document", "doc", "docx,doc"], ["LaTeX document", "doc", "tex,ltx"],
  ["Slides", "slides", "pptx,ppt,odp"], ["Report", "doc", "rpt"], ["Table", "table", "csv,tsv"], ["Spreadsheet", "sheet", "xlsx,xlsm,xls,ods"],
  ["Data", "data", "json,jsonl,ndjson,geojson,webmanifest,xml,npz,npy,h5,hdf5,parquet,mat,dat"], ["Database", "db", "db,sqlite,sqlite3"],
  ["Notebook", "code", "ipynb"], ["Diagram", "flow", "mmd,mermaid,dot,drawio"],
  ["Settings file", "settings", "yaml,yml,toml,ini,cfg,conf,env,service,timer,properties,kicad_prl"], ["Lock file", "lock", "lock,lck"], ["Code change", "diff", "diff,patch"],
  ["Zip file", "zip", "zip"], ["Compressed file", "zip", "gz,bz2,xz,zst,br"], ["Compressed files", "zip", "tar,tgz,txz,7z,rar"],
  ["Email", "mail", "eml"], ["Calendar", "cal", "ics"], ["Log", "log", "log,out,err,stdout,stderr"], ["Text", "text", "txt,text,bib,license"],
  ["Subtitles", "text", "srt,vtt"], ["Font", "font", "ttf,otf,woff,woff2"],
  ["Shell script", "shell", "sh,bash,zsh"], ["Build script", "code", "mk,cmake,makefile,dockerfile,justfile"],
  ...Object.entries({ Python: "py,pyi,pyx", JavaScript: "js,mjs,cjs,jsx", TypeScript: "ts,tsx", C: "c,h", "C++": "cpp,cc,cxx,hpp,hh", Verilog: "v,sv,vh,svh", VHDL: "vhd,vhdl",
    CSS: "css,scss", Rust: "rs", Go: "go", Java: "java", Kotlin: "kt", Swift: "swift", Ruby: "rb", Lua: "lua", R: "r", Julia: "jl", SQL: "sql", Tcl: "tcl,sdc,xdc",
    Arduino: "ino", Fortran: "f90", MATLAB: "m" }).map(([lang, ends]) => [lang + " code", "code", ends]),
];
const kind = (word, icon) => ({ word, icon });
const BY = new Map(ROWS.flatMap(([word, icon, ends]) => ends.split(",").map(e => [e, kind(word, icon)])));
const FILE = kind("File", "file"), WHOLE = new Map([["readme", "md"], ["changelog", "md"], ["license", "txt"], ["copying", "txt"], ["notice", "txt"], ["authors", "txt"],
  ["cmakelists.txt", "cmake"], ["makefile", "mk"], ["dockerfile", "mk"], ["justfile", "mk"], ["fp-lib-table", "lib-table"], ["sym-lib-table", "lib-table"]]);   // files known by their whole name
/** A zip that holds a board's Gerbers and drills (ui/gerbersets.js finds out which do). */
export const FACTORY = kind("Factory files", "layers");
export const FOLDER = kind("Folder", "folder");
/** A document of the library, which has a title and no file name. */
export const DOCUMENT = kind("Document", "doc");

const digits = t => t !== "" && [...t].every(c => c >= "0" && c <= "9");
const wordsOf = t => [...t].map(c => (c >= "a" && c <= "z") || (c >= "0" && c <= "9") ? c : " ").join("").split(" ");
/** { word, icon } for a file's name or its path: fileKind("buck.kicad_pcb").word is "Circuit board". An ending nobody listed says itself, "XYZ file". */
export function fileKind(name) {
  const n = String(name || "").toLowerCase().split("/").pop(), at = n.lastIndexOf("."), end = n.slice(at + 1), stem = n.slice(0, Math.max(at, 0));
  if (WHOLE.has(n)) return BY.get(WHOLE.get(n));
  if (at < 0) return FILE;
  if (at === 0) return BY.get("conf");   // .gitignore, .env
  if (n.endsWith(".guide.json")) return kind("Assembly guide", "cube");
  if (end[0] === "s" && end.at(-1) === "p" && digits(end.slice(1, -1))) return kind("RF data", "wave");   // .s2p
  const k = BY.get(end);
  if (!k) return end && end.length <= 8 && !digits(end) ? kind(end.toUpperCase() + " file", "file") : FILE;
  if (k.word === "Compressed file") { const inner = fileKind(stem); return stem.endsWith(".tar") ? BY.get("tar") : ["chip", "wave"].includes(inner.icon) ? inner : k; }   // chip.gds.gz opens as a chip
  if (k.icon === "video" && n.startsWith("voice-")) return kind("Voice message", "mic");
  if (k.icon === "table" || k.icon === "sheet") {
    const w = wordsOf(stem), has = (...x) => x.some(y => w.includes(y));
    if (has("bom")) return kind("Parts list", "list");
    if (has("cpl", "centroid", "placement", "placements") || (has("pos") && has("top", "bottom", "all"))) return kind("Placement list", "target");   // KiCad writes board-top-pos.csv
  }
  return k;
}

// 24 by 24, a 1.7 line, in the colour of the words beside it. A path that starts with "!" is filled in.
const PAGE = ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5"], FRAME = "M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5z";
const DIR = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", dot = (x, y, r) => `!M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0z`;
const DRAW = {
  file: PAGE, folder: [DIR],
  doc: [...PAGE, "M9 13h6", "M9 17h4"],
  pdf: [...PAGE, "!M3 11.5h11.5v6H3z"],
  text: ["M5 6h14", "M5 10.5h14", "M5 15h14", "M5 19.5h8"],
  pcb: [FRAME, dot(8, 9, 1.8), dot(16, 15, 1.8), "M8 9h3.6L16 13.4V15", "M8 15.2v4.3", "M16 4.5v4.3"],
  sch: ["M7.5 5.5H12a6.5 6.5 0 0 1 0 13H7.5z", "M3 9h4.5", "M3 15h4.5", "M18.5 12H22"],
  sim: ["M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M8.4 12c1.2-2.8 2.4-2.8 3.6 0s2.4 2.8 3.6 0", "M12 2v3", "M12 19v3"],
  cube: ["M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z", "M4.5 7.7L12 12l7.5-4.3", "M12 12v8.5"],
  chip: ["M7 7h10v10H7z", "M10 4v3", "M14 4v3", "M10 17v3", "M14 17v3", "M4 10h3", "M4 14h3", "M17 10h3", "M17 14h3"],
  layers: ["M12 4l8 4-8 4-8-4z", "M4 12l8 4 8-4", "M4 16l8 4 8-4"],
  wave: ["M4 4v16h16", "M7 14c2-8 4-8 6-2s3 4 6-3"],
  flow: ["M4 4h6.5v5H4z", "M13.5 15H20v5h-6.5z", "M7.2 9v8.5h6.3"],
  image: ["M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "M9 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z", "M20 15l-5-5-9 9.5"],
  video: [FRAME, "!M10 8.8v6.4l5.2-3.2z"],
  sound: ["M4 10v4", "M8 6.5v11", "M12 9v6", "M16 4.5v15", "M20 10v4"],
  mic: ["M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z", "M6 11a6 6 0 0 0 12 0", "M12 17v4"],
  page: [FRAME, "M3.5 9.5h17", dot(6.4, 7, .8), dot(9, 7, .8)],
  slides: ["M3.5 4.5h17", "M5 4.5V15h14V4.5", "M12 15v2.5", "M8.5 20.5l3.5-3 3.5 3", "M9 11.7V9.8", "M12 11.7V7.8", "M15 11.7V9"],
  table: [FRAME, "!M3.5 6A1.5 1.5 0 0 1 5 4.5h14A1.5 1.5 0 0 1 20.5 6v3.5h-17z", "M3.5 14.5h17", "M12 9.5v10"],
  sheet: [FRAME, "M3.5 9.5h17", "M3.5 14.5h17", "M9.2 4.5v15", "M14.9 4.5v15"],
  list: ["!M4 5h3.4v3.4H4z", "!M4 10.3h3.4v3.4H4z", "!M4 15.6h3.4V19H4z", "M11 6.7h9", "M11 12h9", "M11 17.3h9"],
  target: ["M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z", "M12 2.5v7", "M12 14.5v7", "M2.5 12h7", "M14.5 12h7"],
  data: ["M9 4H8a2.5 2.5 0 0 0-2.5 2.5V10L3.8 12l1.7 2v3.5A2.5 2.5 0 0 0 8 20h1", "M15 4h1a2.5 2.5 0 0 1 2.5 2.5V10l1.7 2-1.7 2v3.5A2.5 2.5 0 0 1 16 20h-1"],
  db: ["M12 9c4.1 0 7-1.3 7-3s-2.9-3-7-3-7 1.3-7 3 2.9 3 7 3z", "M5 6v12c0 1.7 2.9 3 7 3s7-1.3 7-3V6", "M5 12c0 1.7 2.9 3 7 3s7-1.3 7-3"],
  code: ["M8 7l-5 5 5 5", "M16 7l5 5-5 5", "M13.6 5l-3.2 14"],
  shell: [FRAME, "M7.5 9.5L10 12l-2.5 2.5", "M12.5 15H16"],
  settings: ["M4 7h10", "M18 7h2", "M4 17h4", "M12 17h8", "M16 5v4", "M10 15v4"],
  lock: ["M6 11h12v9.5H6z", "M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11", "M12 14.7v2"],
  diff: ["M12 4v9", "M7.5 8.5h9", "M7.5 18.5h9"],
  zip: [DIR, "M15.5 7.2v1.6", "M15.5 11v1.6", "M15.5 14.8v1.6"],
  mail: ["M4 6h16v12H4z", "M4 7l8 6 8-6"],
  cal: ["M5 6h14v14H5z", "M5 10.5h14", "M9 3.5V8", "M15 3.5V8"],
  log: [dot(4.8, 6, 1), dot(4.8, 12, 1), dot(4.8, 18, 1), "M9 6h11", "M9 12h7", "M9 18h9"],
  font: ["M4.5 19L11 4.5h2L19.5 19", "M7.2 13.5h9.6"],
};
const NS = "http://www.w3.org/2000/svg";
/** The drawing for a kind, or for a file's name. */
export function kindIcon(of) {
  const k = typeof of === "string" ? fileKind(of) : of, e = document.createElementNS(NS, "svg");
  for (const [a, v] of Object.entries({ viewBox: "0 0 24 24", class: "ic fk-i", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) e.setAttribute(a, v);
  for (const d of DRAW[k.icon] || DRAW.file) {
    const p = document.createElementNS(NS, "path"), solid = d[0] === "!";
    p.setAttribute("d", solid ? d.slice(1) : d); if (solid) p.setAttribute("fill", "currentColor");
    e.append(p);
  }
  return e;
}
