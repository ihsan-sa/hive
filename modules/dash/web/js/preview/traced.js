// A board's Real look ray-traced (cad.py pcb_ray, pcbray.py): a picture laid over the canvas once the view rests, a little grainy at first and then clean. It goes the
// moment the view moves, or a part is picked, hidden, moved or cut. Where there is no ray tracer, or it fails, the look stays as it is and nothing is said.
// While the graphics card is full the view says so (busy), and it is asked again every minute.
import { h } from "../core/dom.js";
import { untilLoose } from "../core/store.js";

const REST = 300, AGAIN = 250, LATER = 2000, FULL = 60000, TRIES = 3;   // ms until a view counts as at rest, ms until it asks again, after a failure, and while the card is full; failures in a row until it stops asking
const FADED = 1500;   // ms after which a picture has faded in for sure: a page that draws nothing more can leave animationend out
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** view(): what is looked at, in the server's words, or "" while no picture can stand for it. hold(): stops the camera where it is, for good.
 *  ask(view, step, who, signal) → { src, more }, { busy } while the graphics card is full, or null while that step is being drawn. busy(on): the card is full, or no longer. levels: the CSS filter that makes a picture as light as the look under it.
 *  → { drew(), called after each drawing; stop() }. */
export function traced({ canvas, view, hold, ask, levels, busy }) {
  const who = Math.random().toString(36).slice(2, 12);
  let at = "", timer = 0, job = null, bad = 0, pics = [], full = false;
  const wait = on => { if (on !== full) busy(full = on); };
  function clear() { clearTimeout(timer); if (job) job.abort(); job = null; for (const p of pics) p.remove(); pics = []; }
  function drew() {
    const v = view(); if (v === at) return;   // drawn again from the same place: a hover, or a comment's pin
    at = v; clear(); if (!v) { bad = 0; wait(false); } else if (bad < TRIES) timer = setTimeout(rests, REST);
  }
  async function rests() {
    hold(); at = view(); if (!at) return;
    const me = job = new AbortController(), from = at;
    for (let step = 1; step && bad < TRIES;) {
      try {
        const r = await ask(from, step, who, me.signal), p = r && r.src && h("img", { class: "m3d-ray", alt: "", src: r.src });
        if (p) await p.decode(); await untilLoose(); if (job !== me) return;
        if (p) { p.style.filter = levels; lay(p); bad = 0; step = r.more ? step + 1 : 0; wait(false); } else { wait(!!r); await sleep(r ? FULL : AGAIN); }
      } catch { if (job !== me) return; wait(false); bad++; await sleep(LATER); }
      if (job !== me) return;
    }
  }
  function lay(p) {
    const over = () => { for (const old of pics.splice(0, Math.max(0, pics.indexOf(p)))) old.remove(); };   // the one under it stays until this one has faded in
    p.addEventListener("animationend", over, { once: true }); setTimeout(over, FADED);
    (pics.at(-1) || canvas).after(p); pics.push(p);
  }
  return { drew, stop: () => { clear(); wait(false); } };
}
