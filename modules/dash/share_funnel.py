#!/usr/bin/env python3
"""E461: share links with no domain, over Tailscale Funnel, for shared pages only.

Funnel puts one loopback port of this computer on the internet. That port is never the app's: it is Door, a small server of its own here,
which answers GET and HEAD /s/ID for a live "anyone" link and gives everything else the same 404. It has no sign-in, cookie or other route.
The app runs no tailscale command. The owner presses Turn on (POST /api/share-funnel, this computer only) and runs the one command shown.

web.json share_funnel: {"host": "THIS_COMPUTER_ON_TAILSCALE:8443", "port": LOOPBACK_PORT, "on": true}. Turned off, the record stays with "on": false
and Door keeps its port, answering 404, until tailscaled says nothing leads there any more: a public address must never point at a free port.

Uses only what dash.py hands Door: web.json's reader and writer, tailscaled's local API (read only) and share_links.py. Tests: test_share_funnel.py."""
import contextlib, http.server, re, socket, socketserver, threading, time
from urllib.parse import urlsplit

PUBLIC = (8443, 10000)          # Funnel's ports, without 443: a browser leaves that one out of Host
PORTS = range(8471, 8500)       # Door takes the first free one, and keeps it
PATH = re.compile(r"/s/([A-Za-z0-9_-]{22})")
HOST = re.compile(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+:(?:%s)" % "|".join(map(str, PUBLIC)))
AT_ONCE, STALL_S, WHOLE_S = 24, 10, 25   # connections at a time; seconds one read or write may take; seconds a whole connection may
EVERY_S, FRESH_S = 20, 15       # how often Door looks after itself; how long an answer from tailscaled is reused for new links
GONE = b"This page isn't here.\n"
BUSY = b"HTTP/1.0 429 Too Many Requests\r\nRetry-After: 10\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"


# ---------- what tailscaled passes on, read from its serve-config ----------
def goes_to(t):
    """Where a serve target leads on this computer: ("port", 8077), ("unix", "/a.sock"), or None (elsewhere, a file, plain text)."""
    t = str(t or "").strip()
    if t.startswith("unix:"): return "unix", re.sub(r"^unix:/*", "/", t)
    if t.isdigit(): return "port", int(t)
    try: u = urlsplit(t if "://" in t else "//" + t); host, port = (u.hostname or "").lower(), u.port or {"http": 80}.get(u.scheme, 443 if u.scheme else None)
    except ValueError: return None
    here = host in ("", "localhost", "::1", "::", "0.0.0.0") or re.fullmatch(r"127(\.\d{1,3}){3}", host) or host.startswith("::ffff:127.")
    return ("port", port) if here and port else None


def leads(sv):
    """Every address tailscaled answers for: {"at": public port, "host": "name:port" or "", "path", "to", "public", "fg"}. fg: a command still
    running in a terminal (tailscaled keeps those under Foreground). Funnel opens a whole port, so one name on it makes all of it public."""
    d = lambda v: v if isinstance(v, dict) else {}
    sv = d(sv); parts = [(sv, False)] + [(d(v), True) for v in d(sv.get("Foreground")).values()]
    num = lambda s: int(s) if str(s).isdigit() else 0
    pub = {num(str(k).rpartition(":")[2]) for c, _ in parts for k, on in d(c.get("AllowFunnel")).items() if on}
    out = []
    for c, fg in parts:
        for hp, v in d(c.get("Web")).items():
            at = num(str(hp).rpartition(":")[2])
            out += [{"at": at, "host": str(hp).lower(), "path": str(p), "to": goes_to(d(h).get("Proxy")), "public": at in pub, "fg": fg} for p, h in d(d(v).get("Handlers")).items()]
        for p, v in d(c.get("TCP")).items():
            if d(v).get("TCPForward"): out.append({"at": num(p), "host": "", "path": None, "to": goes_to(v["TCPForward"]), "public": num(p) in pub, "fg": fg})
    return out


def exposed(sv, port, socks=()):
    """The first public address that leads to the app itself (its port, or a socket of its own), or None."""
    mine = {("port", port), *(("unix", str(s)) for s in socks if s)}
    return next((l for l in leads(sv) if l["public"] and l["to"] in mine), None)


def off_cmd(l, all_=()):
    """What closes one address, or "" when it runs in a terminal and ends there. Other paths on the same port stay as they are."""
    if l["fg"]: return ""
    if l["path"] is None: return f"sudo tailscale funnel --tcp={l['at']} off"
    more = l["path"] != "/" or sum(x["host"] == l["host"] and x["path"] is not None for x in all_) > 1
    return f"sudo tailscale funnel --https={l['at']}{' --set-path=' + l['path'] if more else ''} off"


def conf(web, port):
    """web.json's share_funnel if every part of it is right, else None: a wrong one opens nothing."""
    f = web.get("share_funnel") if isinstance(web, dict) and not web.get("broken") else None
    if not isinstance(f, dict) or not isinstance(f.get("host"), str) or not HOST.fullmatch(f["host"]): return None
    p = f.get("port")
    return {"host": f["host"], "port": p, "on": f.get("on") is True} if type(p) is int and p in PORTS and p != port else None


# ---------- the one thing that is public ----------
class Server(socketserver.ThreadingMixIn, socketserver.TCPServer):
    daemon_threads, block_on_close, allow_reuse_address, allow_reuse_port, request_queue_size = True, False, True, False, 64
    def __init__(self, port, page, seen):
        self.page, self.seen, self.room = page, seen, threading.BoundedSemaphore(AT_ONCE)
        super().__init__(("127.0.0.1", port), Page)
    def process_request(self, request, address):   # a connection over the cap costs no thread
        if not self.room.acquire(blocking=False):
            with contextlib.suppress(OSError): request.settimeout(.5); request.sendall(BUSY)
            return self.shutdown_request(request)
        try: super().process_request(request, address)
        except BaseException: self.room.release(); raise
    def process_request_thread(self, request, address):
        try: super().process_request_thread(request, address)
        finally: self.room.release()
    def handle_error(self, request, address): pass   # a visitor who hangs up isn't news


class Page(http.server.BaseHTTPRequestHandler):
    timeout = STALL_S
    def setup(self):
        super().setup(); self.clock = threading.Timer(WHOLE_S, self.cut); self.clock.daemon = True; self.clock.start()
    def finish(self):
        self.clock.cancel(); super().finish()
    def cut(self):
        with contextlib.suppress(OSError): self.connection.shutdown(socket.SHUT_RDWR)
    def log_message(self, *a): pass

    def answer(self, status, heads, body):   # written whole: no Server header, no version
        top = [f"HTTP/1.0 {status}", *(f"{k}: {v}" for k, v in heads.items()), f"Content-Length: {len(body)}", "Connection: close"]
        self.wfile.write(("\r\n".join(top) + "\r\n\r\n").encode("latin-1") + (b"" if getattr(self, "command", None) == "HEAD" else body))

    def send_error(self, *a, **k):   # also what the standard server calls for any other method, or a request it can't read
        self.close_connection = True
        with contextlib.suppress(OSError, ValueError, AttributeError):   # a small body is read first: closing on unread bytes could lose the answer
            n = int(self.headers.get("Content-Length") or 0); self.connection.settimeout(1)
            if 0 < n <= 65536: self.rfile.read(n)
        self.answer("404 Not Found", {"Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff"}, GONE)

    def do_GET(self):
        m = PATH.fullmatch(self.requestline.split()[1].partition("?")[0])   # as sent (self.path has //s/ID tidied); apps that pass a link on add ?things to it
        host = self.headers.get_all("Host") or []
        got = self.server.page(m[1], host[0].strip().lower()) if m and len(host) == 1 else None
        if not got: return self.send_error(404)
        heads, body = got
        self.answer("200 OK", {**heads, "Content-Type": "text/html; charset=utf-8"}, body)
        if self.command == "GET": self.server.seen(m[1])
    do_HEAD = do_GET


class Door:
    """The public server and what Settings shows about it. port: the app's own. main: this is the app itself, not a second copy on the same
    settings (a test, a trial), which may read where things stand but never takes the port. links: share_links.py. socks(): the app's sockets."""
    def __init__(self, port, main, read, write, get, links, home, socks=lambda: ()):
        self.port, self.main, self.read, self.write, self.get, self.links, self.home, self.socks = port, main, read, write, get, links, home, socks
        self.srv, self.lock, self.opens, self.olock, self.told = None, threading.RLock(), {}, threading.Lock(), (0, None)

    # the public side
    def page(self, sid, host):
        """(headers, body) of a live "anyone" link, or None. web.json is read each time, so turning off counts from the next request."""
        f = conf(self.read(), self.port)
        if not f or not f["on"] or host != f["host"]: return None
        rec, html = self.links.get(self.home, sid)
        return (self.links.HEADERS, html.encode()) if rec and rec.get("kind") == "anyone" else None

    def seen(self, sid):
        with self.olock: self.opens[sid] = self.opens.get(sid, 0) + 1

    # looking after itself
    def bound(self): return self.srv.server_address[1] if self.srv else None

    def bind(self, port):
        if self.bound() == port: return True
        try: srv = Server(port, self.page, self.seen)
        except OSError: return False
        self.close(); self.srv = srv; threading.Thread(target=srv.serve_forever, daemon=True, name="share-door").start(); return True

    def close(self):
        srv, self.srv = self.srv, None
        if srv: srv.shutdown(); srv.server_close()

    def config(self):
        """tailscaled's serve-config, or None when it can't be read: then nothing is taken as closed."""
        try: return self.get("serve-config")
        except (OSError, ValueError): return None

    def sync(self):
        """Holds the port while web.json names it, and lets go once it is turned off and tailscaled says nothing leads there."""
        with self.olock: opens, self.opens = self.opens, {}
        for sid, n in opens.items(): self.links.opened(self.home, sid, n)
        if not self.main: return
        with self.lock:
            web = self.read()
            if not isinstance(web, dict) or web.get("broken"): return
            f = conf(web, self.port); port = f["port"] if f else self.bound()
            if f: self.bind(port)
            if not port or f and f["on"]: return
            sv = self.config()
            if sv is None or any(l["to"] == ("port", port) for l in leads(sv)): return
            now = self.again(web)
            if now is None: return
            if f: self.write({k: v for k, v in now.items() if k != "share_funnel"})
            self.close()

    def again(self, was):
        """web.json as it is right before a write: asking tailscaled takes a while, and what was saved meanwhile (a phone's access removed) must
        stay. None when it can't be read or this feature's own part changed: then nothing is written."""
        now = self.read()
        return now if isinstance(now, dict) and not now.get("broken") and now.get("share_funnel") == was.get("share_funnel") else None

    def run(self):
        while True:
            try: self.sync()
            except Exception as e: print(f"hive-dash: share links over Tailscale: {type(e).__name__}: {e}", flush=True)
            time.sleep(EVERY_S)

    # Settings' side
    def anyone(self): return [{"id": l["id"], "title": l.get("title") or "", "made_at": l.get("made_at")} for l in self.links.links(self.home) if l.get("kind") == "anyone"]

    def view(self):
        """look(), and what new links use follows from it at once: "Check again" that finds it on isn't followed by a link with the old address."""
        v = self.look(); self.told = (time.monotonic(), v["host"] if v["state"] == "on" else None); return v

    def look(self):
        """Where it stands. state: "none" (no Tailscale here, or not signed in), "exposed" (the app's own port is public: close that first), "busy"
        (both ports are used by something else), "off", "run" (on here; the command hasn't run), "on", "closing" (off here; the address still
        leads to this computer), "taken" (another program has the port). warn: the app's own port is public, seen while this is on.
        others: what else answers on the same public address. links: the "anyone" links, which all open from the internet once it is on."""
        f = conf(self.read(), self.port)
        try: st = self.get("status")
        except (OSError, ValueError): st = {}
        me = st.get("Self") if isinstance(st.get("Self"), dict) else {}
        name = str(me.get("DNSName") or "").rstrip(".").lower()
        sv = self.config() if st.get("BackendState") == "Running" and name else None
        out = {"state": "none", "on": bool(f and f["on"]), "host": f["host"] if f else None, "cmd": "", "off": "", "warn": None, "others": [], "links": self.anyone()}
        if sv is None: return out
        all_ = leads(sv); bad = exposed(sv, self.port, self.socks())
        if bad: out["warn"] = {"off": off_cmd(bad, all_), "at": bad["host"] or f"{name}:{bad['at']}"}
        if not f:
            if bad: return {**out, "state": "exposed"}
            at = next((p for p in PUBLIC if self.free(sv, all_, p)), None)
            return {**out, "state": "off", "host": f"{name}:{at}"} if at else {**out, "state": "busy"}
        at, to = int(f["host"].rpartition(":")[2]), ("port", f["port"])
        ours = [l for l in all_ if l["to"] == to]
        rest = [l for l in all_ if l["at"] == at and l["to"] != to]
        out.update(cmd=f"sudo tailscale funnel --bg --https={at} http://127.0.0.1:{f['port']}", off=off_cmd(ours[0], all_) if ours else "", others=sorted({l["path"] or "TCP" for l in rest}))
        out["fg"] = bool(ours and ours[0]["fg"])   # it ends with its terminal, so there's no command that closes it
        if not f["on"]: return {**out, "state": "closing"} if ours else {**out, "state": "off", "on": False}
        if self.main and self.bound() != f["port"]: return {**out, "state": "taken"}
        if any(l["host"] == f["host"] and l["path"] == "/" and l["public"] for l in ours): return {**out, "state": "on"}
        return {**out, "state": "busy" if rest else "exposed" if bad else "run"}

    @staticmethod
    def free(sv, all_, at):
        """Nothing at all is set for this public port: the whole port becomes public, whatever else is on it."""
        return not any(l["at"] == at for l in all_) and not any(str(at) in (c.get("TCP") or {}) for c in [sv, *(v for v in (sv.get("Foreground") or {}).values() if isinstance(v, dict))] if isinstance(c.get("TCP") or {}, dict))

    def address(self):
        """"https://NAME:PORT" while links really open there, else None. For new links; asked of tailscaled at most every FRESH_S."""
        f = conf(self.read(), self.port)
        if not f or not f["on"]: return None
        t, was = self.told
        if time.monotonic() - t > FRESH_S or not t:
            self.view(); was = self.told[1]
        return "https://" + was if was == f["host"] else None

    def is_on(self):
        f = conf(self.read(), self.port); return bool(f and f["on"])

    def turn(self, d):
        """POST /api/share-funnel: {"on": true, "seen": [the "anyone" links the page listed]} or {"on": false}."""
        web = self.read()
        if not isinstance(web, dict) or web.get("broken"): raise ValueError("this app has no settings file to save to")
        if not self.main: raise ValueError("this is a second copy of the app. Turn it on in the app itself")
        if not isinstance(d.get("on"), bool): raise ValueError("on or off?")
        with self.lock:
            self.told = (0, None); web = self.read(); f = conf(web, self.port)
            if d["on"]:
                v = self.view()
                if v["state"] == "none": raise ValueError("Tailscale isn't running here, or isn't signed in")
                if v["warn"]: raise ValueError("this app's own address is open to the internet over Tailscale. Close that first")
                if v["state"] == "busy": raise ValueError("Tailscale already uses both ports for something else")
                if set(l["id"] for l in v["links"]) - set(x for x in d.get("seen") or [] if isinstance(x, str)): raise ValueError("a link was made since this list was shown. Look at the list again")
                port = f["port"] if f else next((p for p in PORTS if p != self.port and self.bind(p)), None)
                if not port or not self.bind(port): raise ValueError("another program on this computer has the port this needs")
                now = self.again(web)
                if now is None: raise ValueError("the settings changed meanwhile. Look again")
                self.write({**now, "share_funnel": {"host": f["host"] if f else v["host"], "port": port, "on": True}})
            elif f:
                self.write({**web, "share_funnel": {**f, "on": False}}); self.sync()
        return self.view()
