// Settings › Buying › JLCPCB, before the first factory sign-in (goal-to-board G10q2b): the two things the owner does first, here instead of `hive login own`
// and `hive login clear` in a terminal. Agents get a Claude login folder of their own; then the owner sees what agents left in theirs and has it put aside.
// GET/POST /api/own-login (dash.py own_login), only in the owner's own app. The server masks any email address before it gets here.
import { h, tr } from "../core/dom.js";
import { jget, post } from "../core/store.js";
import { block, button, note, statusLabel } from "./kit.js";
import { confirm } from "./dialog.js";
import { startSignin, signinBox, signingIn } from "./signin.js";
import { ago } from "../core/format.js";

const O = { v: null, err: "", loading: false, timer: 0, said: null };
const KEY = "own-login";

async function load(update) {
  if (O.loading) return;
  O.loading = true;
  try { O.v = await jget("/api/own-login"); O.err = ""; } catch (e) { O.err = e.message; }
  O.loading = false; update();
}
export function forgetOwn() { clearTimeout(O.timer); O.timer = 0; O.v = null; O.err = ""; O.said = null; }

const DOES = { runs: "can start a program", tells: "tells Claude what to do", chats: "chats", other: "" };
const entry = e => h("li", { "data-key": "own-" + e.name },
  h("p", null, h("code", null, e.name), " ", DOES[e.does] ? h("span", { class: "muted" }, DOES[e.does]) : null),
  (e.says || []).map(s => h("p", { class: "field-h", translate: "no" }, s)),
  e.shut ? h("p", { class: "field-h" }, "It's closed, so it can't be read.") : h("p", { class: "field-h" }, e.files === 1 ? "1 file" : `${e.files} files`, e.newest ? [" · ", ago(e.newest * 1000)] : null));

function left(v) {
  return (v.folders || []).map(f => {
    const first = f.entries.filter(e => e.does === "runs" || e.does === "tells" || e.shut), rest = f.entries.filter(e => !first.includes(e));
    return h("div", { "data-key": "own-left-" + f.path },
      h("p", null, "Inside ", h("code", null, f.path), first.length ? ", what Claude reads when it starts:" : ", nothing that Claude reads when it starts."),
      first.length ? h("ul", { class: "own-left" }, first.map(entry)) : null,
      rest.length ? h("details", null, h("summary", null, `Chats and other files (${rest.length})`), h("ul", { class: "own-left" }, rest.map(entry))) : null);
  });
}

const aside = (v, reload, update) => confirm({ title: "Put your Claude folder aside?", ok: "Put it aside", busyText: "Moving it…",
  body: [tr("Everything in it moves to {x}. Nothing is deleted.").replace("{x}", v.kept), "Next time you open Claude yourself on this computer, you sign in again and your settings start fresh.", "Close any Claude you have open in a terminal first."],
  onOk: async () => { const r = await post("/api/own-login", { do: "clear", yes: true }); O.said = r.cleared || []; O.v = null; reload(); } });

/** The factory's row while one of the two steps is still to do. step: from /api/buy; reload reads that again. */
export function ownLoginBlock(step, update, reload) {
  const at = O.v && O.v.step || step, box = signinBox(KEY, update);
  if (step === "clear" && (!O.v || O.v.step !== "clear") && !O.err) load(update);
  if (step === "wait" && !O.timer) O.timer = setTimeout(() => { O.timer = 0; O.v = null; reload(); }, 15000);
  const go = () => startSignin(KEY, null, false, update, () => { O.v = null; reload(); }, false, "own");
  const body = step === "move" ? [
      h("p", null, "Your agents share your own Claude folder. One could leave something there that your Claude then runs. Before you sign in to JLCPCB, give them a Claude folder of their own."),
      box || h("div", { class: "frow" }, button("Sign in to Claude for your agents", go, { kind: "primary", size: "s", busy: signingIn() })),
      box ? null : h("p", { class: "field-h" }, "You can use the same Claude account. It ends with a short test run.")]
    : step === "wait" ? [box, h("p", { role: "status" }, "An agent may still be using your folder. This page looks again by itself.")]
    : [box,
      O.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, O.err) : null,
      O.err ? button("Try again", () => { O.err = ""; load(update); }, { size: "s" }) : null,
      !O.v && !O.err ? h("p", { role: "status" }, "Reading your Claude folder…") : null,
      O.v && at === "clear" ? [h("p", null, "Your agents have their own Claude folder now. They could write in yours before that. Look at what's there, then put it aside."),
        O.v.why ? h("p", { class: "fmsg", "data-tone": "bad", role: "status" }, O.v.why) : null,
        left(O.v),
        O.v.why ? button("Look again", () => load(update), { size: "s" }) : h("div", { class: "frow" }, button("Put it aside", () => aside(O.v, reload, update), { kind: "primary", size: "s" }))] : null];
  return block({ title: "JLCPCB", key: "shop-jlc", sub: step === "move" ? "Step 1 of 2 before you can sign in" : "Step 2 of 2 before you can sign in", state: statusLabel("off", "not signed in") }, body.flat());
}
/** Where the folder went, once, above the factory's sign-in. */
export const ownSaid = () => O.said && O.said.length ? note({ tone: "good", title: "Your Claude folder is put aside", key: "own-said" }, O.said.map(([, to]) => h("p", null, "It's in ", h("code", null, to), "."))) : null;
