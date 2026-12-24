// The address bar holds the view: #now, #jobs, #agent/<name>, #comms/<thread>. Back works; pages can be linked.
// #comms/<thread>/<post id> is a link to one message (Copy link): the page opens the conversation at it (app.js route()).
const POST_ID = /^[0-9a-f]{12,13}$/;
export function parse(hash = location.hash) {
  const [v, ...rest] = hash.slice(1).split("/");
  if (v === "comms" && rest.length === 2 && rest[0] && POST_ID.test(rest[1])) return { id: v, arg: decodeURIComponent(rest[0]), post: rest[1] };
  return { id: v || null, arg: rest.length ? decodeURIComponent(rest.join("/")) : null };
}
export const href = (id, arg) => "#" + id + (arg != null ? "/" + encodeURIComponent(arg) : "");
export function go(id, arg) { const h = href(id, arg); if (location.hash === h) dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = h; }
// How often the page has moved on. A send remembers it, and its new chat opens by itself only if it is still the same: you are where you sent
// it from (12240846d7e7). New chat pressed on the New chat page changes no address, so its click counts too.
let moved = 0;
export const moves = () => moved;
if (typeof document !== "undefined" && document.addEventListener) {
  addEventListener("hashchange", () => { moved++; });
  document.addEventListener("click", e => { const a = e.target.closest && e.target.closest("a[href]"); if (a && a.getAttribute("href") === href("comms", "~new") && !(e.ctrlKey || e.metaKey || e.shiftKey)) moved++; }, true);
}

// Where things open. Views and components call these, never location directly.
export const agentHref = n => href("agent", n);
export const threadHref = th => href("comms", th);
/** Where [words](#...) in a post leads when it names a conversation: #comms/<thread>[/<post id>], or #thread/<thread>, which agents write for it. null for anything else. */
export function chatAddress(to) {
  const m = /^#(?:comms|threads?|chat)\/(@?[A-Za-z0-9](?:[\w.:-]*\w)?)(?:\/([0-9a-f]{12,13}))?$/.exec(to);
  return m ? { th: m[1], post: m[2] || null } : null;
}
export const postHref = (th, id) => threadHref(th) + (POST_ID.test(id || "") ? "/" + id : "");   // the conversation, opened at one message
