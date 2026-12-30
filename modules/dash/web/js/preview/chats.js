// Which chat a design's comments go to when it wasn't opened from one: the chats that wrote about the design, then those about its
// project, then the latest others. The person picks; the choice is kept for the design while the page is open.
import { S, can } from "../core/store.js";
import { inRest } from "../core/oldtext.js";
import { threadTitle, isSystemThread, btwParent, HOUSE_THREADS } from "../core/model.js";
import { archived } from "../ui/threadmeta.js";

export const NEW = "new";
export const maySend = () => can("post");
const CHOSEN = new Map();   // the design's folder → the chat picked for it, or the one its first comments started
const LOOK = 30000;         // posts looked through, newest first: enough for months, and read in a few ms
const folder = path => path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
const project = path => (/^projects\/[^/]+\//.exec(path) || [""])[0];
const listed = th => { const d = S.threads.get(th); return !!d && !isSystemThread(d) && !HOUSE_THREADS.has(th) && !btwParent(th) && !archived(th); };

let seen = { at: "", list: [] };
/** [{ th, title, about }] for a design at path. about: it wrote about this design's folder or its project. */
export function chatsFor(path) {
  const at = path + "|" + S.ver + "|" + S.posts.length; if (seen.at === at) return seen.list;
  const own = folder(path), pj = project(path), near = new Set(), far = new Set();
  for (let i = S.posts.length - 1, n = 0; i >= 0 && n < LOOK && near.size < 5; i--, n++) {
    const p = S.posts[i]; if (!p.th || near.has(p.th) || !p.text) continue;
    if (own && (p.text.includes(own) || inRest(p, own))) near.add(p.th); else if (pj && !far.has(p.th) && (p.text.includes(pj) || inRest(p, pj))) far.add(p.th);
  }
  const about = [...new Set([...near, ...far])].filter(listed).slice(0, 6), mine = new Set(about);
  const rest = [...S.threads.values()].filter(d => d.posts.length && !mine.has(d.name)).sort((a, b) => b.last - a.last).slice(0, 40).map(d => d.name).filter(listed).slice(0, 12);
  return (seen = { at, list: [...about.map(th => ({ th, title: threadTitle(th), about: true })), ...rest.map(th => ({ th, title: threadTitle(th), about: false }))] }).list;
}
/** The chat picked for a design; before a pick, the one that last wrote about it, or "" when none did. */
export const chosen = path => { const c = CHOSEN.get(folder(path) || path); if (c) return c; const f = chatsFor(path)[0]; return f && f.about ? f.th : ""; };
export const choose = (path, th) => { CHOSEN.set(folder(path) || path, th); };
export const titleOf = th => threadTitle(th);
