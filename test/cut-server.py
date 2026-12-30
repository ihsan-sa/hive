"""Ubuntu's image over a bad line, for winpre.ps1: gets the real file once, then serves it. The first request comes slowly (the test
closes the window on it), the second is cut after 100 MB, every later one is whole. Usage: cut-server.py FOLDER FILE..."""
import http.server, os, struct, socket, sys, time, urllib.request
U = 'https://cloud-images.ubuntu.com/wsl/releases/24.04/current/'; w = sys.argv[1]; n = 0; files = {}
def get(f):
    if f not in files: files[f] = urllib.request.urlopen(U + f, timeout=300).read()
    return files[f]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        global n
        f = self.path.strip('/'); b = get(f); r = self.headers.get('Range'); at = int(r[6:].split('-')[0]) if r else 0
        if at >= len(b): self.send_error(416); return
        self.send_response(206 if at else 200)
        if at: self.send_header('Content-Range', f'bytes {at}-{len(b)-1}/{len(b)}')
        self.send_header('Content-Length', str(len(b) - at)); self.end_headers()
        if f == 'SHA256SUMS': self.wfile.write(b); return
        n += 1; k = n; sent = 0
        end = min(len(b), at + (100 << 20)) if k == 2 else len(b)
        try:
            for i in range(at, end, 1 << 20):
                sent += self.wfile.write(b[i:min(i + (1 << 20), end)])
                if k == 1: time.sleep(.2)
            if k == 2:  # a reset, not a polite end
                self.wfile.flush(); time.sleep(1); self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('hh' if os.name == 'nt' else 'ii', 1, 0)); self.connection.close()
        except OSError: pass
        with open(os.path.join(w, 'served.txt'), 'a') as l: l.write(f'request {k}: from {at}, sent {sent} of {len(b)}\n')
s = http.server.ThreadingHTTPServer(('127.0.0.1', 8931), H)
for f in sys.argv[2:]: get(f)
open(os.path.join(w, 'ready'), 'w').close(); s.serve_forever()
