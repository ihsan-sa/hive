// Upload one file to the dash: {ref} for /api/post. A 502 or 503 from the tunnel, or a dropped connection, means the file didn't land, so it's tried again for a while
// before the person is told. Anything else the dash says (too big, signed out) is an answer and goes straight back.
// A line that is connected but dead gives no answer at all, so every try has a time limit (k5054). A file bigger than `piece` goes in pieces: one that
// runs out of time is sent again half as big, and one that goes fast makes the next twice as big. Three tries out of time with nothing
// landed between them end the upload, so "Uploading…" never stands still for more than a minute and a half.
import { said } from "./store.js";
const WAIT_MS = [1000, 2000, 4000, 8000, 15000];
const pause = ms => new Promise(r => setTimeout(r, ms));

const PIECE_MAX = 32 * 1048576, PIECE_MIN = 131072;   // the tunnel in front of the dash refuses one request over 100 MB
const LIMIT_MS = 30e3, FAST_MS = 3000, LATE_MAX = 3;
let piece = 1048576;   // what this line takes; kept for the next file, so a resend on a slow line starts with the size that got through
// One request: {r, j} with its answer, {late: true} when the time ran out, {} when the connection dropped.
async function send(url, body, ms) {
  const stop = new AbortController(); let late = false;
  const t = setTimeout(() => { late = true; stop.abort(); }, ms);
  try {
    const r = await fetch(url, { method: "POST", headers: { "X-Hive-Dash": "1", "Content-Type": "application/octet-stream" }, body, signal: stop.signal });
    const j = await r.json().catch(() => null);
    return late ? { late } : r.ok && !j ? {} : { r, j: j || {} };   // a yes cut off half way is a dropped connection
  } catch (e) { return { late }; }
  finally { clearTimeout(t); }
}
// put {to: "projects/<path>", replace} lands the file in that Projects folder instead (the Files page): the answer is then its row, not a ref.
// fast: one try, no waits (a resend that went by itself, composer.js deliver: it has its own waits).
export async function uploadFile(f, put, fast) {
  // once: this upload's own id, so a retry whose first try landed but lost its answer (a 504) gets the landed file back, not "already there".
  const once = put ? [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, "0")).join("") : "";
  const extra = put ? "&to=" + encodeURIComponent(put.to) + (put.replace ? "&replace=1" : "") + "&once=" + once : "";
  // The first piece's reply names the upload (id); the last one's gives the ref.
  let id = "", off = 0, tries = 0, lates = 0;
  for (;;) {
    const whole = !id && f.size <= piece, end = Math.min(off + piece, f.size);
    const url = "/api/upload?name=" + encodeURIComponent(f.name) + (whole ? "" : "&total=" + f.size + "&off=" + off + (id ? "&id=" + id : "")) + extra;
    // The last piece's answer waits for the whole file to be moved to its place: a second more for each 50 MB of it.
    const t0 = Date.now(), { r, j, late } = await send(url, whole ? f : f.slice(off, end), LIMIT_MS + (end >= f.size ? f.size / 52428.8 : 0));
    if (r && ![502, 503, 504].includes(r.status)) {
      if (!r.ok) throw Error(j.error || "the upload of " + f.name + " failed: " + said(r.status));
      if (!whole && end - off === piece && Date.now() - t0 < FAST_MS) piece = Math.min(piece * 2, PIECE_MAX);
      if (end >= f.size) return put ? j : j.ref;
      id = j.id; off = end; tries = lates = 0; continue;
    }
    if (navigator.onLine === false) throw Error("your Hive couldn't be reached to upload " + f.name + ": this device is offline");   // no network at all: say so now, not after half a minute of "Uploading…"
    if (late) {
      piece = Math.max(Math.floor(Math.min(piece, end - off) / 2), PIECE_MIN);
      if (fast || ++lates >= LATE_MAX) throw Error("the connection to your Hive dropped while uploading " + f.name);
      continue;
    }
    if (fast || tries >= WAIT_MS.length) throw Error((r || fast ? "your Hive couldn't be reached to upload " : "the connection to your Hive dropped while uploading ") + f.name);
    await pause(WAIT_MS[tries++]);
  }
}
