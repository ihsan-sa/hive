// A live chat link's page (guest.html) runs the app's own message and preview modules. This fence, imported first by guest.js, keeps
// every request they make under this link's own address (/si/<id>/): a fetch, an EventSource, a beacon or an XHR anywhere else is
// refused in the page, so a piece written for the app can't reach the app's /api/ from a guest's browser. data: and blob: stay allowed.
const BASE = (/^\/si\/[^/]+\//.exec(location.pathname) || [location.pathname])[0];
export const inLink = (u) => {
  try {
    const url = new URL(u instanceof Request ? u.url : String(u), location.href);
    if (url.protocol === "data:" || url.protocol === "blob:") return true;
    return url.origin === location.origin && url.pathname.startsWith(BASE) && !/(^|\/)\.\.?(\/|$)/.test(url.pathname.slice(BASE.length));
  } catch (e) { return false; }
};
const refuse = (u) => { console.warn("guest page: refused a request outside this link", String(u && u.url || u)); return new TypeError("outside this link"); };
const f0 = window.fetch.bind(window);
window.fetch = (u, o) => (inLink(u) ? f0(u, o) : Promise.reject(refuse(u)));
if (window.EventSource) { const E0 = window.EventSource; window.EventSource = function (u, o) { if (!inLink(u)) throw refuse(u); return new E0(u, o); }; window.EventSource.prototype = E0.prototype; }
if (navigator.sendBeacon) { const b0 = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = (u, d) => (inLink(u) ? b0(u, d) : (refuse(u), false)); }
const open0 = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (m, u, ...r) { if (!inLink(u)) throw refuse(u); return open0.call(this, m, u, ...r); };
