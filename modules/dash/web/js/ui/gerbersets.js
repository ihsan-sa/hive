// Which zips are a set of Gerbers. A name doesn't say, so the server looks inside (gerber.py is_set) and what it found is kept here: the cards
// ask about the zips on the screen (designmeta.js), the panel about the one it opens (preview.js). It imports nothing of theirs.
import { can } from "../core/store.js";

const KNOWN = new Map();   // key -> true | false, as preview.js keyOf names a file
const keyOf = it => it.kb ? "kb:" + it.kb + (it.ref ? "@" + it.ref : "") : it.id + "/" + it.name;

/** A zip this sign-in may ask about. */
export const isZip = it => /\.zip$/i.test(it.name || "") && (!!it.kb || !!it.id) && !it.box && can("files");
/** Known to be a set of Gerbers. */
export const isSet = it => isZip(it) && KNOWN.get(keyOf(it)) === true;
/** A set, or a zip nobody has looked inside yet. */
export const maybeSet = it => isZip(it) && KNOWN.get(keyOf(it)) !== false;
/** What the server said of one. True when that is news. */
export function told(key, is) { const news = KNOWN.get(key) !== is; KNOWN.set(key, is); return news; }

/** Asks about one, unless it is known. A project's zip may be written again with other files in it, so a no is asked again there; a post's file stays as it is. */
export async function askSet(it, signal) {
  const key = keyOf(it); if (KNOWN.get(key) === true || !it.kb && KNOWN.has(key)) return;
  const r = await fetch("/api/cad/state?" + new URLSearchParams({ path: it.kb || `files/${it.id}/${it.name}`, ...(it.ref ? { ref: it.ref } : {}) }), { cache: "no-store", signal }).catch(e => { if (e.name === "AbortError") throw e; });
  if (r && (r.ok || r.status === 404 || r.status === 400)) KNOWN.set(key, r.ok);   // anything else is the machine's trouble and says nothing about the file
}
