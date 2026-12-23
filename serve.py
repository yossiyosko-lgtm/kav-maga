"""Local game server: python serve.py [port]. Like http.server, but does not refuse a browser that asks for many files at once."""
import functools, http.server, os, sys
class Server(http.server.ThreadingHTTPServer): request_queue_size = 128
if __name__ == '__main__':
    root = os.path.dirname(os.path.abspath(__file__)); port = int(sys.argv[1]) if len(sys.argv) > 1 else 8140
    print(f'http://localhost:{port}', flush=True); Server(('127.0.0.1', port), functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)).serve_forever()
