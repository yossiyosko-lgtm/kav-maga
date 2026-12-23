"""Prepares a large map for the game: python art/map_server.py <folder, zip or model file> [port]
Then open http://localhost:PORT/prepare.html . The page reads the source, turns it into a light package, shows a report and writes it to maps/<id>/ through this server.
Only this computer can reach it, and it writes nowhere but maps/."""
import http.server, json, os, re, sys, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SRC = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else None; PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8141
SAFE = re.compile(r'^/save/([a-z0-9-]{1,40})/([a-z0-9-]{1,40}\.(?:bin|json))$')
def listing():
    if not SRC: return []
    if os.path.isfile(SRC): return [{'path': os.path.basename(SRC), 'size': os.path.getsize(SRC)}]
    return [{'path': os.path.relpath(os.path.join(d, f), SRC).replace(os.sep, '/'), 'size': os.path.getsize(os.path.join(d, f))} for d, _, fs in os.walk(SRC) for f in fs]
class Server(http.server.ThreadingHTTPServer): request_queue_size = 128
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
    def translate_path(self, path):
        p = urllib.parse.unquote(path.split('?')[0].split('#')[0])
        if not p.startswith('/source/') or not SRC: return super().translate_path(path)
        full = SRC if os.path.isfile(SRC) else os.path.abspath(os.path.join(SRC, p[8:])); return full if full == SRC or full.startswith(SRC + os.sep) else os.path.join(ROOT, 'none')
    def do_GET(self):
        if self.path != '/source.json': return super().do_GET()
        b = json.dumps({'name': os.path.splitext(os.path.basename(SRC or ''))[0], 'files': listing()}).encode(); self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_PUT(self):
        m = SAFE.match(self.path); n = int(self.headers.get('Content-Length') or -1)
        # Other sites open in the same browser must not be able to write here
        if not m or not 0 <= n <= 95_000_000 or self.headers.get('Origin') != f'http://localhost:{PORT}' or self.headers.get('Host') != f'localhost:{PORT}': return self.send_error(403)
        d = os.path.join(ROOT, 'maps', m[1]); os.makedirs(d, exist_ok=True); left = n
        with open(os.path.join(d, m[2]), 'wb') as f:
            while left > 0:
                b = self.rfile.read(min(left, 1 << 20))
                if not b: break
                f.write(b); left -= len(b)
        self.send_response(204); self.end_headers()
if __name__ == '__main__': print(f'http://localhost:{PORT}/prepare.html', flush=True); Server(('127.0.0.1', PORT), Handler).serve_forever()
