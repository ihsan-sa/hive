// Every error a page throws goes to the app's own log with its file and line, so an agent sees it (dash.py record_page_error, POST /api/page-error).
// A plain script, not a module: it has to work when a module can't load. Each page's head starts window.h2Errors, a list that keeps what goes
// wrong before this file is here. Nothing of the page's text is meant to leave: the server keeps only the words of a message that stand in the code.
// `at`, not `t`: a page that is wrong a hundred times a second tells the server once a minute for each place.
(() => {
  const at = new Map(), list = window.h2Errors || []; let sent = 0;
  const FRAME = /((?:https?:\/\/|\/)[^\s()]*?):(\d+):(\d+)\)?\s*$/;
  const own = u => { try { const x = new URL(u, document.baseURI); return x.origin === self.origin ? x.pathname : ""; } catch (e) { return ""; } };   // the path alone: an address can hold a search. A frame made from text has no address of its own (location.origin is "null"), so its page's stands in
  const frames = s => String(s || "").split("\n").map(l => FRAME.exec(l)).filter(Boolean).map(m => ({ file: own(m[1]), line: +m[2], col: +m[3] })).filter(f => f.file).slice(0, 4);
  function read(e) {
    const el = e.target;
    if (el && el !== window && el.tagName) {   // a file of the page's own that didn't load; a picture that didn't is not a fault in the code
      const file = el.tagName === "SCRIPT" ? own(el.src) : el.tagName === "LINK" && el.rel === "stylesheet" ? own(el.href) : "";
      return file && { name: "LoadError", message: "", missing: file, frames: [] };
    }
    const x = e.type === "unhandledrejection" ? e.reason : e.error, obj = x && typeof x === "object";
    const message = String(obj && x.message || e.message || (typeof x === "string" ? x : "")).slice(0, 500), name = String(obj && x.name || "").slice(0, 60);
    if (/^(Script error\.?|ResizeObserver loop.*)$/.test(message)) return null;   // another site's script, which the browser hides; a layout note that is no error
    const stack = obj ? String(x.stack || "") : "";
    if (/\b[a-z-]+-extension:\/\//.test(stack + (e.filename || ""))) return null;   // the browser's own add-ons
    const fr = frames(stack), file = own(e.filename || "");
    if (!fr.length && file && e.lineno) fr.push({ file, line: e.lineno, col: e.colno || 0 });
    const url = /(?:https?:\/\/)[^\s"']+/.exec(message);
    return { name, message, missing: url && /import|module|script/i.test(message) ? own(url[0]) : "", frames: fr.slice(0, 4) };
  }
  function tell(e) {
    try {
      const r = read(e); if (!r) return;
      const f = r.frames[0], key = [r.name, f ? f.file + f.line + ":" + f.col : r.missing || r.message.slice(0, 80)].join(" "), now = Date.now();
      if (now - (at.get(key) || -1e9) < 60000 || sent >= 100) return;   // 100: a page that never stops says no more
      at.set(key, now); sent++;
      fetch("/api/page-error", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", "X-Hive-Dash": "1" }, body: JSON.stringify({ ...r, page: own(document.baseURI), view: location.hash.slice(1).split("/")[0] }) }).catch(() => {});
    } catch (x) { /* telling must never be an error of its own */ }
  }
  for (const e of list.splice(0)) tell(e);
  list.push = tell;
})();
