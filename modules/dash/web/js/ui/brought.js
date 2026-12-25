// "Brought up for you": threads an agent raised with `hive show THREAD --why ...`, pinned in the Chat side list, over Conversations, until their time is up or the person dismisses them.
import { h, titled } from "../core/dom.js";
import { S, emit, loadShown, post } from "../core/store.js";
import { threadTitle, agentLabel, inConversation } from "../core/model.js";
import { threadHref } from "../core/router.js";
import { now } from "../core/format.js";
import { button } from "./kit.js";

// Gone at once; the server's note makes it stick on every page. If that note fails, the next poll brings it back.
function dismiss(th) {
  S.shown = S.shown.filter(r => r.thread !== th); S.ver++; emit({ names: true });
  post("/api/shown", { thread: th }).catch(() => {}).finally(() => loadShown(true));
}

// Who raised it: the app look names no code (E10), so the agent goes by its place in that conversation ("The agent"); the developer look keeps the code.
const who = r => { const n = inConversation(r.thread, () => agentLabel(r.from)) || ""; return n && n !== r.from ? n[0].toUpperCase() + n.slice(1) : n; };

export function brought() {
  const live = (S.shown || []).filter(r => r.until * 1000 > now());
  if (!live.length) return null;
  return h("div", { class: "brought", role: "region", "aria-label": "Brought up for you", "data-key": "brought" },
    h("b", { class: "brought-h" }, "Brought up for you"),
    live.map(r => h("div", { class: "brought-r", "data-key": r.thread },
      h("a", { class: "brought-i", href: threadHref(r.thread), title: r.why || null },
        h("span", { class: "brought-t" }, titled(threadTitle(r.thread))),
        h("span", { class: "meta brought-w" }, who(r) + (r.why ? ": " + r.why : ""))),
      button(`Dismiss ${threadTitle(r.thread)}`, () => dismiss(r.thread), { kind: "icon", icon: "close", size: "s", cls: "brought-x" }))));
}
