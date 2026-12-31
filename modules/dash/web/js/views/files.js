// Files (projects/dash-rethink/FILES-SHELL-CONTROL.md, part 1): the Hive's files in four places, browsed folder by folder; a file opens
// in the side panel (ui/preview.js, the redacted text Knowledge shows) and its Download is the file itself from /api/files/get, which
// refuses a text file holding a key; Download folder is /api/files/zip, with such files left out. Upload, inside a Projects folder only,
// sends a file through the chunked /api/upload with ?to=<this folder> (the dash refuses any other place, a name like a key's, a link, and a
// file already there unless Replace is chosen); nothing else on this page changes a file. Full sign-in only (the files capability).
import { h } from "../core/dom.js";
import { S, can, jget } from "../core/store.js";
import { ago } from "../core/format.js";
import { href } from "../core/router.js";
import { pageHeader, empty, needFull, waiting, button } from "../ui/kit.js";
import { confirm } from "../ui/dialog.js";
import { uploadFile } from "../core/upload.js";
import { icon } from "../ui/icons.js";
import { fileKind, kindIcon, FOLDER } from "../ui/filekind.js";
import { fsize } from "../ui/message.js";
import { openPreview } from "../ui/preview.js";
import { chatPlace } from "./comms.js";

// Each place: its name, one line on what it holds, and the folder it opens (System is a shelf of the Hive's own folders).
const PLACES = {
  projects: ["Projects", "Work the Hive is building, one folder for each project", "folder"],
  notes: ["Notes", "What the Hive has learned and filed", "doc"],
  attachments: ["Attachments", "Files sent in conversations", "file"],
  system: ["System", "The Hive's own code, modules and tools", "folder"],
};
const READ_ONLY = new Set(["notes", "attachments", "system"]);   // only a project's folder takes an upload
const F = { at: null, v: null, err: "", code: 0, zipno: "", up: "", upErr: false };

async function load(ctx, at) {
  if (F.at !== at) { F.up = ""; F.upErr = false; }
  F.at = at; F.err = ""; F.code = 0; F.zipno = "";
  try { const v = await jget("/api/files/list" + (at ? "?path=" + encodeURIComponent(at) : "")); if (F.at === at) F.v = v; }
  catch (e) { if (F.at === at) { F.v = null; F.err = e.message; F.code = e.status || 0; } }
  if (F.at === at) ctx.update();
}

const placeOf = path => { const top = path.split("/")[0]; return top === "system" ? "system" : top === "projects" ? "projects" : top === "kb" ? "notes" : top === "files" ? "attachments" : "system"; };
const placeHome = place => ({ projects: "projects", notes: "kb", attachments: "files", system: "system" })[place];

function crumbs(path) {
  const place = placeOf(path), home = placeHome(place), out = [h("a", { href: href("files"), "data-key": "c-files" }, "Files")];
  out.push(h("span", { class: "fl-sep", "aria-hidden": "true" }, "/"), path === home ? h("span", { "aria-current": "page" }, PLACES[place][0]) : h("a", { href: href("files", home), "data-key": "c-place" }, PLACES[place][0]));
  // Under System a root's own folder (core, modules…) comes next; in the other places the place is the root.
  const parts = path.split("/"), skip = place === "system" ? 0 : 1;
  for (let i = skip; i < parts.length; i++) {
    if (place === "system" && i === 0 && parts[0] === "system") break;
    const to = parts.slice(0, i + 1).join("/"), last = i === parts.length - 1;
    out.push(h("span", { class: "fl-sep", "aria-hidden": "true" }, "/"), last ? h("span", { "aria-current": "page" }, parts[i]) : h("a", { href: href("files", to), "data-key": "c-" + to }, parts[i]));
  }
  return h("nav", { class: "fl-crumbs", "aria-label": "Where you are" }, out);
}

function home() {
  const places = (F.v && F.v.places) || [];
  return h("div", { class: "fl-places", "data-key": "places" }, places.map(p => {
    const [name, about, ic] = PLACES[p.place] || [p.place, "", "folder"], to = placeHome(p.place), there = p.roots && p.roots.length;
    return h(there ? "a" : "div", { class: "fl-place", href: there ? href("files", to) : null, "data-key": "p-" + p.place, "data-place": p.place, "aria-disabled": there ? null : "true" },
      h("span", { class: "fl-pic", "aria-hidden": "true" }, icon(ic)),
      h("span", { class: "fl-pt" }, h("span", { class: "fl-pn" }, name), READ_ONLY.has(p.place) ? h("span", { class: "fl-ro" }, "Read-only") : null),
      h("span", { class: "fl-pa" }, there ? about : "Nothing here yet"));
  }));
}

function folder() {
  const v = F.v, rows = v.entries || [];
  const files = rows.filter(r => !r.dir);
  const items = files.map(r => ({ kb: r.path, name: r.name, size: r.size, t: r.mtime * 1000, dl: "/api/files/get?path=" + encodeURIComponent(r.path), ro: true }));   // part 1 is read only: no Edit tab, even in Projects (r.writable is for part 2)
  if (!rows.length) return empty("This folder is empty.");
  return h("div", { class: "fl-list", role: "list", "data-key": "list:" + v.path },
    h("div", { class: "fl-row fl-head", role: "presentation", "aria-hidden": "true" }, h("span", null, "Name"), h("span", { class: "fl-kind" }, "Kind"), h("span", { class: "fl-when" }, "Changed"), h("span", { class: "fl-size" }, "Size")),
    rows.map(r => {
      const k = r.dir ? FOLDER : fileKind(r.name), inner = [h("span", { class: "fl-name" }, h("span", { class: "fl-ic", "aria-hidden": "true" }, kindIcon(k)), h("span", { class: "fl-nt" }, r.name)),
        h("span", { class: "fl-kind" }, k.word), h("span", { class: "fl-when" }, ago(r.mtime * 1000)), h("span", { class: "fl-size" }, r.dir ? "" : fsize(r.size))];
      return h("div", { role: "listitem", "data-key": "r:" + r.path }, r.dir
        ? h("a", { class: "fl-row", href: href("files", r.path), "data-dir": "" }, inner)
        : h("button", { type: "button", class: "fl-row", "data-file": r.path, onclick: (e, b) => openPreview(items.map(x => ({ ...x, back: b })), items.findIndex(x => x.kb === r.path)) }, inner));
    }),
    v.more ? h("p", { class: "muted fl-more" }, "This folder has more files than shown here.") : null);
}

// The folder as a zip from /api/files/zip: ask it to check the folder's size first, so a refusal is said here and not saved as the zip.
// The zip itself loads in a hidden frame: a download fires no load there, so a load means the zip failed after the check (a key written
// in meanwhile, two zips already being made), and that is said here too instead of a page of JSON replacing this one.
function zip(ctx, at) {
  const url = "/api/files/zip?path=" + encodeURIComponent(at);
  const say = t => { if (F.at === at) { F.zipno = t; ctx.update(); } };
  fetch(url + "&check=1").then(r => {
    if (!r.ok) return say(r.status === 413 ? "Too big for one zip: download its files one by one." : r.status === 401 ? "Sign in again to download." : "Couldn't make the zip.");
    say("");
    document.querySelector("iframe.fl-zipframe")?.remove();
    const fr = h("iframe", { class: "fl-zipframe", hidden: "", title: "Download folder", tabindex: "-1" });
    fr.addEventListener("load", () => { say("Couldn't make the zip: try again in a minute."); fr.remove(); });
    fr.src = url; document.body.append(fr);
  }, () => say("Couldn't make the zip."));
}

// The name a file lands under: files_put_dest's rule (dash.py), every run of other characters made one "_", no leading dot or dash.
export const landName = n => String(n).replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^[.-]+/, "");

// Upload into this Projects folder: a file of the same name asks first and is replaced only on Replace; the dash checks it all again.
function upload(ctx, at) {
  const pick = h("input", { type: "file", hidden: "" });
  const say = (t, bad) => { if (F.at === at) { F.up = t; F.upErr = !!bad; ctx.update(); } };
  const send = async (f, replace) => {
    say("Uploading…");
    try { await uploadFile(f, { to: at, replace }); say("Uploaded."); load(ctx, at); }
    catch (e) { say(e.message, true); throw e; }
  };
  pick.addEventListener("change", () => {
    const f = pick.files[0]; pick.remove();
    if (!f) return;
    const as = landName(f.name);   // the name the dash gives it, so "My file.txt" over "My_file.txt" asks too
    if ((F.v.entries || []).some(r => !r.dir && r.name === as))
      return confirm({ title: "Replace this file?", body: [as, "A file with this name is in this folder already. Uploading replaces it."], ok: "Replace", kind: "danger", failText: "Nothing was uploaded", onOk: () => send(f, true) });
    send(f, false).catch(() => {});
  });
  document.body.append(pick); pick.click();
}

export default chatPlace("files", {
  enter(ctx) { load(ctx, ctx.arg || ""); },
  back(ctx) { load(ctx, ctx.arg || ""); },
  render(ctx) {
    const at = ctx.arg || "";
    if (S.app.can == null) return h("div", { class: "page", "data-width": "narrow" }, waiting(S.failed));
    if (!can("files") || ["view", "limited", "expired"].includes(S.app.mode)) return needFull("Files");
    if (F.at !== at) load(ctx, at);
    const ready = F.at === at && F.v && (F.v.path || "") === at;
    const ro = at && READ_ONLY.has(placeOf(at));
    const up = at.startsWith("projects/");   // Upload is for a project's folder only: never Notes, Attachments or System
    return h("div", { class: "page fl-page", "data-width": at ? "wide" : "narrow", "data-key": "files" },
      pageHeader({ title: "Files", lead: at ? null : "Everything the Hive keeps, in four places. Open a file to read it here or download it." }),
      at ? h("div", { class: "fl-top" }, crumbs(at), ro ? h("span", { class: "fl-ro" }, "Read-only") : null,
        ready && at !== "system" && ((F.v.entries || []).length || up) ? h("span", { class: "fl-zip" }, F.zipno ? h("span", { class: "meta fl-zipno", role: "status" }, F.zipno) : null,
          up && F.up ? h("span", { class: "meta fl-up", role: "status", "data-bad": F.upErr ? "" : null }, F.up) : null,
          up ? button("Upload", () => upload(ctx, at), { kind: "quiet", size: "s", icon: "upload", cls: "fl-upbtn", busy: F.up === "Uploading…", title: "Upload a file from this device into this folder" }) : null,
          (F.v.entries || []).length ? button("Download folder", () => zip(ctx, at), { kind: "quiet", size: "s", icon: "download", cls: "fl-zipbtn", title: "Download this folder as a zip. Files holding a key or password are left out and listed in MISSING.txt inside it." }) : null) : null) : null,
      F.err && F.at === at ? empty(F.code === 403 ? "This folder isn't shown here." : "Couldn't read this folder: " + F.err, { kind: "error" })
        : !ready ? waiting() : at ? folder() : home());
  },
});
