// Recent documents for a project or a track (the person, 11301523ee39: "recent documents and stuff can also be accessed via the project and
// track stuff", so nobody scrolls a chat to find a file): the files given in its conversations, with the project folder's own files, newest
// first. Each opens in the preview beside the page, the list as its Prev/Next. Read from the board and the focus: no endpoint of its own.
// Pure part first (docsIn) so node can test it.
import { h, lit } from "../core/dom.js";
import { S, SYS, OUTSIDE } from "../core/store.js";
import { threadTitle } from "../core/model.js";
import { openPreview, remember, previewKey } from "./preview.js";
import { when } from "./when.js";
import { fileKind, kindIcon } from "./filekind.js";

const base = p => String(p).split("/").pop();

/** The files in the posts of these conversations and the given folder files ([{path, at (s)}]), newest first, one per key:
 *  [{key, name, t, th?, id?, size?, from?, kb?}], the newest copy of a name per conversation. threads: Map name -> {posts}. Agents' own system posts and other Hives' don't count. */
export function docsIn(threads, ths, folder = []) {
  const out = [], seen = new Set();
  for (const th of ths) {
    const d = threads.get(th); if (!d) continue;
    for (const p of d.posts || []) {
      if (OUTSIDE.has(p.from) && p.from !== "person" || SYS.has(p.from)) continue;
      for (const f of p.files || []) if (f && f.name) out.push({ key: p.id + "/" + f.name, id: p.id, name: f.name, size: f.size, from: p.from, t: p.t, th });
    }
  }
  for (const m of folder || []) if (m && m.path) out.push({ key: "kb:" + m.path, kb: m.path, name: base(m.path), t: (m.at || 0) * 1e3 });
  // A file posted again under the same name in the same conversation (a new "after.png" each round) is one document: its newest copy.
  return out.sort((a, b) => b.t - a.t).filter(x => { const k = x.kb ? x.key : x.th + "\n" + x.name; return !seen.has(k) && seen.add(k); });
}

// Kept until the board or the list changes: a page draws again on each poll.
const memo = new Map();
export function docsOf(ths, folder = []) {
  let n = 0; for (const th of ths) n += S.threads.get(th)?.posts.length || 0;
  const k = ths.join(","), sig = S.ver + ":" + n + ":" + folder.length + ":" + (folder[0]?.at || 0);
  const m = memo.get(k);
  if (m && m.sig === sig) return m.out;
  const out = docsIn(S.threads, ths, folder);
  if (memo.size > 40) memo.clear();
  memo.set(k, { sig, out });
  return out;
}

/** Where a document is from, when another in the list has the same name ("l34.png" twice): its chat's title, or its folder with as many
 *  parents as tell the two apart. "" when the name is enough. title: a chat's name -> its title. */
export function whereOf(x, list, title = threadTitle) {
  const same = list.filter(y => y.name === x.name && y.key !== x.key); if (!same.length) return "";
  if (!x.kb) return title(x.th);
  const dirs = p => String(p).split("/").slice(0, -1), mine = dirs(x.kb), tail = (d, n) => d.slice(-n).join("/");
  let n = 1; while (n < mine.length && same.some(y => y.kb && tail(dirs(y.kb), n) === tail(mine, n))) n++;
  return tail(mine, n);
}

const item = x => (x.kb ? { kb: x.kb, name: x.name, t: x.t } : remember({ id: x.id, name: x.name, size: x.size, from: x.from, t: x.t }));
/** One document as a link that opens in the preview (a plain click), or in its own place (a modified click). cls: the list's class prefix. */
export function docLink(x, list, cls = "pj-made") {
  const where = whereOf(x, list);
  const href = x.kb ? "#knowledge/" + encodeURIComponent(x.kb) : `/files/${x.id}/${encodeURIComponent(x.name)}`;
  return h("a", { href, "data-pv-key": x.key, "data-pv-on": previewKey() === x.key ? "" : null, title: x.kb ? x.kb : `${x.name}, in ${threadTitle(x.th)}`,
    onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); openPreview(list.map(item), list.indexOf(x)); } },
    kindIcon(x.name), h("span", { class: cls + "-t" }, lit(x.name), h("span", { class: "meta" }, fileKind(x.name).word, where ? lit(" · " + where) : null)), x.t ? when(x.t, "pj-time") : null);
}
